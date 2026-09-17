/**
 * organize-evidence.test.ts — 票 16 验收测试：证据包与 evidence 双写（ADR-0003 / 工单 14 定案）
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（时间线 + blobs + struct），
 * 断言 `<runId>/analysis/evidence/` 与七清单的外部可观察内容。全部敏感值用 DEMO 假值
 * （工单 10 Q5 双轨纪律：不引入真实凭证）。
 *
 * 定案来源（实现不得偏离）：
 *  - ADR-0003 三判据：必须可访问 / 必须自洽 / 两跳以内可读到；
 *  - 工单 14 Answer 1–8（HITL 拍板，约束力最高）：内容清单（必选五类 + 按需三类）、双写、
 *    `analysis/evidence/` 按类型分文件 + seq 索引、50MB 软上限、review-checklist 互认、
 *    `assertEvidenceReachable` 七类检查 A–H + 反向用例；
 *  - 票面 11 条 bullet（本文件逐条映射，见每条测试注释）；
 *  - 三条强制接缝（PROGRESS §3.1.5 NOTE 1/2、§3.1 `suggestedFilenameRedacted`、§3.1.2 NOTE 5）：
 *    submit.fields pair-aware / 权威掩码覆盖 capture 期预览 / rulesFingerprint 同源可验证。
 *
 * 纪律：raw 只读；证据包文本全部过同一 redactDoc pass；同 raw 反复整理字节一致；
 * 按需介质无内容时**如实不产出或如实空**（不伪造 demo 行）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { assertEvidenceReachable } from '../src/verify/evidence-reachability';
import { exportBundle } from '../src/export/export-bundle';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { loadRedactionRules, createRedactionEngine, resolveRedactionWhere } from '../src/organize/redaction';
import { SECRET_KEY_RE_SOURCE } from '../src/capture/suppress';

// ============================================================ 合成 raw（DEMO 假值）

const BASE_TS = 1788416000000;

/** 全部为虚构假值（形态真实）；不得引入真实凭证。 */
const DEMO = {
  phone: '13800000000',
  idcard: '110101199001010011',
  token: 'DEMOtoken12345678',
  session: 'DEMO_SESSION_VALUE_ABC',
  filenameIdcard: '对账单-110101199001010011.csv',
  /** capture 期弱掩码预览值（刻意与权威结果不同——用于判别消费方是否沿用旧 preview）。 */
  staleFilenamePreview: '对账单-138****0000.csv',
  plainName: 'zhangsanfeng',
};

const LOGIN_URL = 'https://fixture.local/login';
/** 列表页 URL 带敏感 query：证明六清单 URL 类字段同样过 netUrl 通道（定案 5 口径）。 */
const LIST_URL = 'https://fixture.local/list?mobile=' + DEMO.phone + '&token=' + DEMO.token;
const REQ_URL = 'https://fixture.local/api/query?mobile=' + DEMO.phone + '&token=' + DEMO.token;

interface Node {
  tag?: string;
  t?: string;
  path?: string;
  role?: string;
  name?: string;
  href?: string;
  value?: string;
  kids?: Array<Node | { t: string }>;
  [k: string]: unknown;
}

const LOGIN_TREE: Node = {
  tag: 'body', path: 'body',
  kids: [
    { tag: 'form', path: 'form#login', kids: [
      { tag: 'input', path: 'form#login>input#user', name: '用户名', role: 'textbox', value: 'demo_user' },
      { tag: 'input', path: 'form#login>input#pw', name: 'password', value: '<password>' },
      { tag: 'select', path: 'form#login>select#tenant', name: '租户', role: 'combobox' },
      { tag: 'button', path: 'form#login>button#submit', name: '登录', href: null as unknown as string },
    ] },
  ],
};

const LIST_TREE: Node = {
  tag: 'body', path: 'body',
  kids: [
    { tag: 'div', path: 'div#content', kids: [
      { tag: 'a', path: 'div#content>a#item-link', name: '明细', href: 'https://fixture.local/item/1' },
      { tag: 'button', path: 'div#content>button#export', name: '导出' },
      { tag: 'input', path: 'div#content>input#kw', name: '关键词' },
    ] },
    { t: '客户列表 DEMO' },
  ],
};

const REQUIRED = { actions: 0, network: 0, pageStates: 0 };

function sha8(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
}

interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  title?: string;
  snapshotId: string;
  why?: string;
  important?: 0 | 1;
  tree: Node;
  longShotChunks?: Array<{ index: number; file: string }>;
}

interface RowSpec {
  seq: number;
  ts: number;
  kind: string;
  url?: string;
  [k: string]: unknown;
}

function writeStruct(rawDir: string, snapshotId: string, url: string, title: string, tree: Node): string {
  const dir = path.join(rawDir, 'blobs', 'struct');
  fs.mkdirSync(dir, { recursive: true });
  const doc = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title,
    viewport: { width: 1280, height: 720 }, guardrails: {},
    // 07 冻结格式：每份 struct 文档内嵌 legend（释义）。其中「文本块 {t}」条的值逐字为 `{t:"…"}`，
    // 落盘后 JSON 转义成 `{t:\"…\"}`——E 项宿主路径检查必须不误伤它（见本文件「E 项非误报锁门」用例；
    // 真实 demo run 的 struct 副本即含此字面，此项曾以 `[A-Za-z]:[\\/]…*` 的零长路径体对每份副本假阳性）。
    legend: {
      '文本块 {t}': '{t:"…"} 是该位置的一段可见文本（已折叠连续空白、去首尾空白）。',
      kids: '节点子元素按文档序混排。',
    },
    tree, landmarks: [], dialogOpen: 0, frames: [],
    meta: { visited: 1, nodes: 9, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  const json = JSON.stringify(doc);
  fs.writeFileSync(path.join(dir, snapshotId + '.json'), json, 'utf8');
  return json;
}

/**
 * 主 fixture：登录页 + 列表页两身份、三张快照（含长图）、12 kind 的操作行、
 * 网络行（含 header/失败/body）、下载记录（文件名带证件号）、视频 1 段。
 */
function makeEvidenceRun(): string {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN_URL,
    tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop', suppression: { rulesFingerprint: 'sha256:' + 'a'.repeat(8) } },
  });

  const snaps: SnapSpec[] = [
    { seq: 3, ts: BASE_TS + 100, url: LOGIN_URL, title: '登录页 ' + DEMO.phone, snapshotId: 'snap-00001', why: 'submit-before', important: 1, tree: LOGIN_TREE },
    { seq: 7, ts: BASE_TS + 700, url: LIST_URL, title: '客户列表 ' + DEMO.plainName, snapshotId: 'snap-00002', why: 'nav', important: 1, tree: LIST_TREE,
      longShotChunks: [{ index: 0, file: 'blobs/shot/snap-00002-full.jpg' }] },
    { seq: 11, ts: BASE_TS + 1100, url: LIST_URL, title: '客户列表 ' + DEMO.plainName, snapshotId: 'snap-00003', why: 'dom-change', important: 0, tree: LIST_TREE },
  ];

  const rows: RowSpec[] = [
    { seq: 1, ts: BASE_TS, kind: 'meta.session', page: { url: LOGIN_URL, title: '' } },
    { seq: 2, ts: BASE_TS + 50, kind: 'action.page-open', url: LOGIN_URL },
    { seq: 4, ts: BASE_TS + 200, kind: 'action.click', url: LOGIN_URL, target: { tag: 'button', name: '登录 ' + DEMO.phone, path: 'button#submit < form#login < body' } },
    { seq: 5, ts: BASE_TS + 300, kind: 'action.input', url: LOGIN_URL, value: 'demo_user', valueLen: 9, target: { tag: 'input', name: '用户名', path: 'input#user < form#login < body', value: 'demo_user' } },
    { seq: 6, ts: BASE_TS + 400, kind: 'action.change', url: LOGIN_URL, target: { tag: 'select', name: '租户', path: 'select#tenant < form#login < body', value: '2' } },
    {
      seq: 8, ts: BASE_TS + 800, kind: 'action.submit', url: LIST_URL,
      target: { tag: 'FORM', action: 'https://fixture.local/api/query', path: 'form#query-form' },
      fields: [
        { name: 'username', type: 'text', value: DEMO.plainName },
        { name: 'password', type: 'password', value: '<password>' },
        { name: 'contact', type: 'text', value: DEMO.phone },
        { name: 'idcard', type: 'text', value: DEMO.idcard },
        { name: 'qty', type: 'text', value: '2' },
      ],
    },
    { seq: 9, ts: BASE_TS + 900, kind: 'action.click', url: LIST_URL, target: { tag: 'a', name: '明细', path: 'a#item-link < div#content < body' } },
    { seq: 10, ts: BASE_TS + 1000, kind: 'action.note', url: LIST_URL, note: 'DEMO 业务备注：核对订单 DEMO2026' },
    {
      seq: 12, ts: BASE_TS + 1200, kind: 'net.request', url: REQ_URL,
      requestId: 'r1', method: 'POST', resourceType: 'xhr',
      headers: { cookie: DEMO.session, authorization: 'Bearer ' + DEMO.token, 'user-agent': 'Mozilla/5.0 DEMO' },
      byActionSeq: 8,
    },
    {
      seq: 13, ts: BASE_TS + 1250, kind: 'net.response', url: REQ_URL,
      requestId: 'r1', resourceType: 'xhr', status: 200, statusText: 'OK', mimeType: 'application/json',
      headers: { 'set-cookie': DEMO.session, 'content-type': 'application/json' },
      timing: { start: BASE_TS + 1205, requestStart: BASE_TS + 1206, responseStart: BASE_TS + 1240, responseEnd: BASE_TS + 1250 },
      sizes: { requestBody: 20, requestHeaders: 100, responseBody: 200, responseHeaders: 80 },
      byActionSeq: 8,
    },
    { seq: 14, ts: BASE_TS + 1300, kind: 'net.failed', url: 'https://fixture.local/api/miss', requestId: 'r2', resourceType: 'xhr', failureText: 'net::ERR_ABORTED', byActionSeq: 9 },
    {
      seq: 15, ts: BASE_TS + 1350, kind: 'net.body', url: REQ_URL, for: 'r1', forSeq: 12, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: 120, declared: null },
      ref: { file: 'blobs/body-demo.txt', sha256: sha8('body'), size: 120 }, sha256: sha8('body'), mimeType: 'application/json',
    },
    {
      seq: 16, ts: BASE_TS + 1400, kind: 'download.record', url: 'https://fixture.local/export?token=' + DEMO.token,
      downloadId: 'd1', suggestedFilename: DEMO.filenameIdcard,
      // capture 期预览值（`previewRedactedFilename`，src/capture/download.ts:709 附近）：
      // 只处理手机号/IPv4 两类形状的**弱掩码**。此处刻意让预览与权威结果**不同**（stale preview，
      // 掩了一个本文件名里根本没有的手机形态串；证件号形态未被预览掩码）——这样「消费方实际用的是
      // 权威值还是旧 preview」才是可判别的（否则值形态兜底会把两者都改成同一结果，断言失去判别力）。
      suggestedFilenameRedacted: DEMO.staleFilenamePreview,
      sourceType: 'content-disposition', state: 'finished', ext: 'csv',
      triggerSeq: 9, requestSeq: 12, requestResourceType: 'document',
      size: 100, sha256: sha8('dl'), magicBytes: '504b0304',
      textHeadSample: 'DEMO 表头 ' + DEMO.phone, savedPath: null, error: null, stage: 'browser',
    },
    { seq: 17, ts: BASE_TS + 1500, kind: 'video.seg', url: LIST_URL, seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 1500, size: 1000 },
    { seq: 18, ts: BASE_TS + 1600, kind: 'action.route', url: LIST_URL },
  ];

  for (const s of snaps) {
    const docJson = writeStruct(rawDir, s.snapshotId, s.url, s.title ?? '', s.tree);
    const shotFile = 'blobs/shot/' + s.snapshotId + '-v.png';
    rows.push({
      seq: s.seq, ts: s.ts, kind: 'snap.mark', url: s.url, page: { url: s.url, title: s.title ?? '' },
      snapshotId: s.snapshotId, why: s.why ?? 'dom-change', important: s.important ?? 0,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: shotFile, sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/' + s.snapshotId + '.json', sha256: sha8(docJson), size: docJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 },
      ...(s.longShotChunks
        ? {
            longShot: {
              chunkCount: s.longShotChunks.length,
              chunks: s.longShotChunks.map((c) => ({ index: c.index, y: 0, heightPx: 2000, ref: { file: c.file, sha256: 'b'.repeat(8), size: 10 } })),
              pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 10485760, oversize: false,
            },
          }
        : {}),
      ...(s.snapshotId === 'snap-00002' ? { byActionSeq: 9 } : {}),
    });
  }
  rows.push({ seq: 19, ts: BASE_TS + 5000, kind: 'meta.seal', page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1 });

  // blobs（截图 / 长图 / 视频 / body）
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  for (const s of snaps) fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', s.snapshotId + '-v.png'), 'PNG-DEMO-' + s.snapshotId, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00002-full.jpg'), 'JPG-DEMO-FULL', 'utf8');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'WEBM-DEMO', 'utf8');
  // body 内容刻意带**凭证族键名**（jsessionid / appsecret / client_secret）：这些键名只登记在
  // netBody 介质的键名规则里（KR11 token/secret/appsecret、KR12 session/jsessionid、KR13 api_key 族）。
  // 证据包 body-digests.ndjson 若按 struct 兜底通道扫描，这些值会**明文穿透**——本 fixture 使
  // bullet5 的「零明文」断言对该路径具判别力（2026-09-17 独立审查后实证并修复的缺陷）。
  fs.writeFileSync(
    path.join(rawDir, 'blobs', 'body-demo.txt'),
    JSON.stringify({
      code: 0,
      data: {
        rows: [{ mobile: DEMO.phone, note: 'ok' }],
        jsessionid: DEMO.session,
        appsecret: DEMO.token,
        client_secret: DEMO.token,
      },
      total: 1,
    }),
    'utf8',
  );
  rows.sort((a, b) => a.seq - b.seq);
  const final: object[] = rows.map((r) => {
    const { url, ...rest } = r as RowSpec;
    const page = (rest.page as { url?: string; title?: string } | undefined) ?? { url: url ?? '', title: '' };
    // 真实 capture 行的形态：`url` 是**顶层字段**（net.*/download.record），`page.url` 是信封归属 —— 二者都保留
    return {
      v: 1,
      seq: r.seq,
      kind: r.kind,
      ts: r.ts,
      recv: r.ts + 1,
      page,
      ...(url !== undefined ? { url } : {}),
      ...Object.fromEntries(Object.entries(rest).filter(([k]) => !['seq', 'ts', 'page', 'kind'].includes(k))),
    };
  });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), final.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

/** 干净 run：无 net.body / WS / 下载 / 视频 / 长图（按需介质「如实不产出」的反向面）。 */
function makeMinimalRun(): string {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16min-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN_URL,
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  writeStruct(rawDir, 'snap-00001', LOGIN_URL, '登录页', LOGIN_TREE);
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG', 'utf8');
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page: { url: LOGIN_URL, title: '' } },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page: { url: LOGIN_URL, title: '' } },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page: { url: LOGIN_URL, title: '' },
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    { v: 1, seq: 4, kind: 'meta.seal', ts: BASE_TS + 100, recv: BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ============================================================ 读取辅助

function readJson(runDir: string, rel: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', rel), 'utf8')) as Record<string, unknown>;
}

function readNdjson(runDir: string, rel: string): Array<Record<string, unknown>> {
  const p = path.join(runDir, 'analysis', rel);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
}

function sha(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function snapshotTree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string, rel: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), relPath);
      else out.set(relPath, sha(fs.readFileSync(path.join(d, e.name))));
    }
  };
  walk(dir, '');
  return out;
}

function copyTree(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function allText(runDir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(json|ndjson|md|txt)$/.test(e.name)) out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(runDir, 'analysis'));
  return out.join('\n');
}

// ============================================================ bullet 1：必选/按需介质 + 索引

test('bullet1 必选五类介质齐备 + evidence/index.json（介质表 + 导航 + seqIndex）；按需介质「有则产出、无则如实不产出」', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const ev = path.join(runDir, 'analysis', 'evidence');
  for (const rel of ['index.json', 'actions.ndjson', 'network.ndjson', 'page-states.ndjson']) {
    assert.ok(fs.existsSync(path.join(ev, rel)), '必选介质存在：' + rel);
  }
  assert.ok(fs.existsSync(path.join(ev, 'structs')) && fs.readdirSync(path.join(ev, 'structs')).length === 3, 'structs/ 含 3 份结构树副本（structs=all 档）');
  // 截图默认档 rep-important：身份代表 + important 全留 —— snap-00001(important) / snap-00002(代表) 入包，
  // snap-00003（非代表且非 important）如实标 omittedInBundle（不假装已覆盖）
  assert.deepEqual(fs.readdirSync(path.join(ev, 'screenshots')).sort(), ['snap-00001-v.png', 'snap-00002-full.jpg', 'snap-00002-v.png'], 'screenshots/ = 2 张视口图 + 1 张长图（rep-important 档）');
  // 按需：本 run 有 net.body / download.record → 如实产出
  assert.ok(fs.existsSync(path.join(ev, 'body-digests.ndjson')), '有 net.body → 产出 body-digests.ndjson');
  assert.ok(fs.existsSync(path.join(ev, 'downloads.ndjson')), '有 download.record → 产出 downloads.ndjson');
  // 本 run 无 WS → 如实不产出（不伪造）
  assert.ok(!fs.existsSync(path.join(ev, 'net-ws.ndjson')), '无 WS 行 → 不产出 net-ws.ndjson（不得伪造）');
  const evIdx = readJson(runDir, 'evidence/index.json');
  assert.equal(evIdx.kind, 'b-archive.evidence.index');
  assert.equal(evIdx.selfContained, true);
  const media = evIdx.media as Record<string, { rows?: number; files?: number; produced: boolean; required: string }>;
  assert.equal(media['actions.ndjson'].rows, 8, 'actions 行数 = 8 条 action.* 行（click/input/change/submit/note/page-open/route…）');
  assert.equal(media['net-ws.ndjson'].produced, false, '未产出介质在介质表如实标 produced:false');
  assert.ok(typeof media['net-ws.ndjson'].required === 'string' && /按需/.test(media['net-ws.ndjson'].required));
  // seqIndex：每文件声明 kinds + rows + seqRange，且与实际内容一致（assert F 同口径）
  const seqIndex = evIdx.seqIndex as Record<string, { kinds: string[]; rows: number; seqRange: [number, number] }>;
  assert.deepEqual(seqIndex['page-states.ndjson'].seqRange, [3, 11]);
  assert.equal(seqIndex['page-states.ndjson'].rows, 3);
  assert.ok(seqIndex['actions.ndjson'].kinds.includes('action.change') && seqIndex['actions.ndjson'].kinds.includes('action.submit'));
  assert.ok(Array.isArray(evIdx.navigation) && evIdx.navigation.length >= 1, '导航说明（两跳读档路径）');
  // 视频/长图引用形态（按需、无样本不硬造）
  const video = evIdx.video as { segments: Array<{ seg: number; startMs: number; endMs: number }> } | undefined;
  assert.ok(video && video.segments.length === 1 && video.segments[0].seg === 1, '视频段引用登记（seg + 时间窗）');
  assert.ok(/人工复核/.test(JSON.stringify(evIdx.video)), '视频为视觉介质：声明走人工复核（不写 raw 路径）');
});

test('bullet1b 无按需内容时如实不产出（不伪造 demo 行）；必选介质可空但存在', () => {
  const runDir = makeMinimalRun();
  runOrganize(runDir);
  const ev = path.join(runDir, 'analysis', 'evidence');
  for (const rel of ['body-digests.ndjson', 'net-ws.ndjson', 'downloads.ndjson']) {
    assert.ok(!fs.existsSync(path.join(ev, rel)), '无该介质内容 → 不产出：' + rel);
  }
  const evIdx = readJson(runDir, 'evidence/index.json');
  const media = evIdx.media as Record<string, { produced: boolean; rows?: number }>;
  for (const k of ['body-digests.ndjson', 'net-ws.ndjson', 'downloads.ndjson']) {
    assert.equal(media[k].produced, false, k + ' 如实标未产出');
    assert.equal(media[k].rows ?? 0, 0, k + ' 行数如实为 0（不伪造）');
  }
  assert.ok(!/demoRow|DEMO_/.test(JSON.stringify(evIdx)), '索引内不得出现伪造的 demo 证据行');
  assert.ok(fs.existsSync(path.join(ev, 'actions.ndjson')), '必选介质存在（可为空文件）');
  const seqIdxMin = evIdx.seqIndex as Record<string, unknown>;
  assert.ok(seqIdxMin['actions.ndjson'], '有 action 行 → seqIndex 声明 actions.ndjson');
  assert.equal(seqIdxMin['net-ws.ndjson'], undefined, '无该 kind 行 → seqIndex 不虚报 net-ws.ndjson');
  assert.equal(seqIdxMin['body-digests.ndjson'], undefined, '无 net.body → seqIndex 不虚报 body-digests.ndjson');
  assert.equal(seqIdxMin['downloads.ndjson'], undefined, '无 download.record → seqIndex 不虚报 downloads.ndjson');
  // 未入包的截图如实标 omittedInBundle（不假装覆盖）
  const psMin = readNdjson(runDir, 'evidence/page-states.ndjson');
  assert.equal(psMin.length, 1, 'page-states 每 kept 快照一行');
});

// ============================================================ bullet 2 + 4：双写与顶层声明

test('bullet2 evidence 双写：evidence 保留 + evidencePack 新增（pages/flows/endpoints/correlation/snapshots/coverage 全覆盖）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const pages = readJson(runDir, 'pages.json') as { pages: Array<{ evidence: number[]; evidencePack: string[] }> };
  assert.ok(pages.pages.length >= 1);
  const pg = pages.pages[0];
  assert.ok(Array.isArray(pg.evidence) && pg.evidence.length > 0, 'evidence:[seq] 内网溯源保留');
  assert.deepEqual(pg.evidencePack, pg.evidence.map((s) => 'evidence/page-states.ndjson#' + s), 'evidencePack 与 evidence 逐条对应（外发必达）');

  const flows = readJson(runDir, 'flows.json') as { flows: Array<{ evidence: number[]; evidencePack: string[]; steps: Array<{ evidence: number[]; evidencePack: string[] }> }> };
  for (const fl of flows.flows) {
    assert.equal(fl.evidencePack.length, fl.evidence.length, '片段双写');
    for (const st of fl.steps) assert.equal(st.evidencePack.length, st.evidence.length, '步双写');
  }
  const endpoints = readJson(runDir, 'endpoints.json') as { endpoints: Array<{ evidence: number[]; evidencePack: string[] }> };
  for (const ep of endpoints.endpoints) {
    assert.ok(Array.isArray(ep.evidencePack), 'endpoint 双写');
    for (const ref of ep.evidencePack) assert.match(ref, /^evidence\/[^#]+#\d+$/);
  }
  const corr = readJson(runDir, 'correlation.json') as {
    forward: Array<{ actionSeq: number | null; reqSeq: number; actionPack?: string; reqPack?: string; evidence: number[]; evidencePack: string[] }>;
    chains: Array<{ actionSeq: number; reqSeq: number; actionPack?: string; reqPack?: string }>;
  };
  assert.ok(corr.forward.length > 0, '本 fixture 应有正向归因');
  const fwd = corr.forward[0];
  assert.equal(fwd.actionPack, 'evidence/actions.ndjson#' + fwd.actionSeq, 'correlation 逐条 actionPack（定案 4）');
  assert.equal(fwd.reqPack, 'evidence/network.ndjson#' + fwd.reqSeq, 'correlation 逐条 reqPack（定案 4）');
  assert.equal(fwd.evidencePack.length, fwd.evidence.length, 'correlation evidence 数组同样双写');
  const snaps = readJson(runDir, 'snapshots.json') as { groups: Array<{ evidence: number[]; evidencePack: string[] }> };
  for (const g of snaps.groups) assert.equal(g.evidencePack.length, g.evidence.length, 'snapshots 身份组双写');
  const cov = readJson(runDir, 'coverage.json') as { discovery: Array<{ seenInSnaps: number[]; evidencePack?: string[]; interactions: Array<{ seq: number }> }> };
  assert.ok(cov.discovery.length > 0);
  for (const d of cov.discovery) {
    assert.ok(Array.isArray(d.evidencePack), 'coverage.discovery 双写（bullet 11：覆盖报告引用同样必达）');
    assert.equal(d.evidencePack.length, d.seenInSnaps.length);
  }
});

test('bullet4 顶层 index.json：selfContained:true + entries.evidence + evidence 声明 + redaction.sourceNote 保留（禁止静默覆盖）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const index = readJson(runDir, 'index.json');
  assert.equal(index.selfContained, true, 'selfContained:true');
  assert.equal((index.entries as Record<string, string>).evidence, 'evidence/index.json', 'entries.evidence 指向证据包入口');
  const ev = index.evidence as { index: string; selfContained: boolean; mediaSummary: Record<string, number> };
  assert.equal(ev.index, 'evidence/index.json');
  assert.equal(ev.selfContained, true);
  assert.ok(ev.mediaSummary['actions.ndjson'] >= 1);
  const r = index.redaction as Record<string, unknown>;
  assert.ok(typeof r.sourceNote === 'string' && r.sourceNote.length > 20, 'redaction.sourceNote 保留（上游来源诚实标注）');
  assert.ok(/不外发/.test(String(r.sourceNote)), 'sourceNote 语义未被子代理覆盖');
  assert.ok(r.evidence && typeof r.evidence === 'object', 'additive：redaction.evidence 声明证据包覆盖（不改上游字段）');
  const stats = r.stats as { files: string[] };
  assert.ok(stats.files.includes('pages.json') && stats.files.includes('coverage.json'), '门票 15 统计字段未被篡改');
  // 词汇表 additive 增补证据包释义（读档方自包含）
  const vocab = index.vocabulary as Record<string, string>;
  for (const key of ['证据包（evidence/）', 'evidencePack', 'seqIndex', 'selfContained']) {
    assert.ok(vocab[key] && vocab[key].length > 10, 'vocabulary 须含「' + key + '」释义');
  }
});

// ============================================================ bullet 3 + 9：可达 + 落位

test('bullet3/bullet9 断言 A–H 全 PASS（两跳可达、悬空=0）；落位 <runId>/analysis/evidence 并同步进 bundle/analysis/', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  assert.ok(fs.existsSync(path.join(runDir, 'analysis', 'evidence', 'index.json')), '落位 = <runId>/analysis/evidence/（不落 bundle/ 独有）');
  const r = assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
  assert.equal(r.pass, true, '断言必须 PASS：' + JSON.stringify(r.checks.filter((c) => c.pass === false)));
  assert.deepEqual(r.danglingRefs, []);
  assert.deepEqual(r.seqRefDangling, []);
  for (const c of r.checks) assert.equal(c.pass, true, '检查项 ' + c.name + ' 必须 PASS：' + c.detail);
  // 七清单 + 入口同样可被 assert 覆盖（含 snapshots/coverage/index）
  assert.equal(r.seqRefs.scanned > 0, true, '数字 seq 引用扫描量非 0（防真空）');
  // bundle 同步进包（export-bundle 递归复制 analysis/）
  const res = exportBundle(runDir);
  assert.ok(fs.existsSync(path.join(res.bundleDir, 'analysis', 'evidence', 'index.json')), 'bundle/analysis/evidence/index.json 同步进包');
  assert.ok(fs.existsSync(path.join(res.bundleDir, 'analysis', 'evidence', 'screenshots')), 'bundle 内含截图副本');
  const rb = assertEvidenceReachable(path.join(res.bundleDir, 'analysis'));
  assert.equal(rb.pass, true, 'bundle/analysis 单独拷贝（无 raw）仍 PASS——自包含判据');
});

// ============================================================ bullet 5：脱敏

test('bullet5 证据包全部文本介质过同一 redactDoc pass：原始敏感值零命中 + 六清单 URL 类字段补过 netUrl 通道', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const text = allText(runDir);
  for (const v of [DEMO.phone, DEMO.idcard, DEMO.token, DEMO.session, DEMO.filenameIdcard]) {
    assert.ok(!text.includes(v), '原始假值不得出现在 analysis/（含 evidence/）：' + v);
  }
  const actions = readNdjson(runDir, 'evidence/actions.ndjson');
  const click = actions.find((a) => a.kind === 'action.click')!;
  assert.ok(String((click.target as { name?: string }).name).includes('138****' + DEMO.phone.slice(-4)), 'action 通道：可见名内手机号掩码');
  const net = readNdjson(runDir, 'evidence/network.ndjson');
  const req = net.find((r) => r.kind === 'net.request')!;
  assert.ok(String(req.url).includes('token=sha256:'), 'netUrl 通道：query 键名规则命中（token → hash，值非明文）');
  assert.ok(!String(req.url).includes(DEMO.token));
  assert.ok(String(req.url).includes('mobile=138****0000'), 'netUrl 通道：query 值形态兜底（手机号掩码）');
  const headers = req.headers as Record<string, string>;
  assert.match(headers.cookie, /^sha256:[0-9a-f]{8}$/, 'netHeader 通道：cookie 头值 hash（headerKey 靶向规则）');
  assert.match(headers.authorization, /^sha256:[0-9a-f]{8}$/, 'netHeader 通道：authorization 头值 hash');
  const structs = fs.readdirSync(path.join(runDir, 'analysis', 'evidence', 'structs'));
  const st = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'structs', structs[0]), 'utf8'));
  assert.ok(JSON.stringify(st).includes('138****' + DEMO.phone.slice(-4)), 'struct 通道：结构树副本内文本值形态兜底（标题内手机号掩码）');
  const digests = readNdjson(runDir, 'evidence/body-digests.ndjson');
  assert.equal(digests.length, 1);
  assert.ok(!JSON.stringify(digests[0]).includes(DEMO.phone), 'netBody 通道：body 摘要内手机号已被掩码');
  // netBody 通道专属键名规则（KR11/KR12/KR13）：body 内的会话/凭证键值必须被 hash，不得因
  // 落到 struct 兜底通道而明文穿透（独立审查后实证并修复的缺陷的回归锁）。
  const bodySample = ((digests[0].digest as { sample?: Record<string, unknown> })?.sample ?? {}) as Record<string, unknown>;
  const bodyData = (bodySample.data ?? {}) as Record<string, unknown>;
  for (const k of ['jsessionid', 'appsecret', 'client_secret']) {
    assert.match(String(bodyData[k] ?? ''), /^sha256:[0-9a-f]{8}$/, `netBody 通道专属键名规则命中（${k} → hash，值非明文）`);
  }
  assert.ok(!JSON.stringify(digests[0]).includes(DEMO.session), 'body 内 jsessionid 原值零命中');
  assert.ok(!JSON.stringify(digests[0]).includes(DEMO.token), 'body 内 appsecret/client_secret 原值零命中');
  // 六清单 URL 类字段补过 netUrl 通道（定案 5 的 213 处口径）——pages.repUrl 携带敏感 query 必须被处理；
  // endpoints.endpoint 无 query（M4 归一只出 host+path 模式）故为幂等 no-op，断言其不含原值即可。
  const pagesDoc = readJson(runDir, 'pages.json') as { pages: Array<{ repUrl: string }> };
  const listPage = pagesDoc.pages.find((p) => String(p.repUrl).includes('/list'));
  assert.ok(listPage, '列表页身份存在');
  assert.ok(listPage.repUrl.includes('mobile=138****0000'), 'pages.repUrl 过 netUrl 通道（键名+值形态）');
  assert.ok(listPage.repUrl.includes('token=sha256:'), 'pages.repUrl 的 token query 过键名规则');
  assert.ok(!listPage.repUrl.includes(DEMO.token));
  const endpoints = (readJson(runDir, 'endpoints.json') as { endpoints: Array<{ endpoint: string }> }).endpoints;
  assert.ok(endpoints.every((e) => !String(e.endpoint).includes(DEMO.token)), 'endpoints.endpoint 不含原值（无 query，幂等）');
  // snapshots.groups.repUrl 同通道
  const snapsDoc = readJson(runDir, 'snapshots.json') as { groups: Array<{ repUrl: string }> };
  assert.ok(snapsDoc.groups.every((g) => !String(g.repUrl).includes(DEMO.token)), 'snapshots.groups.repUrl 过 netUrl 通道');
  // 日志三方对应：证据包命中进同一 log.json（medium 含 netHeader）
  const log = readJson(runDir, 'redaction/log.json') as { entries: Array<{ medium: string; where: string }>; stats: { byMedium: Record<string, number> } };
  assert.ok(log.entries.some((e) => e.where.startsWith('evidence/')), '证据包命中记入同一脱敏日志');
  assert.ok((log.stats.byMedium.netHeader ?? 0) > 0, 'netHeader 通道命中记账');
  assert.ok((log.stats.byMedium.netBody ?? 0) > 0, 'netBody 通道命中记账（body 摘要键名规则实际生效，非仅值形态兜底）');
});

// ============================================================ bullet 6：视觉引用互认

test('bullet6 证据包内每个视觉引用都能在 redaction/review-checklist.md 定位（含长图与视频时间窗）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const cl = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'review-checklist.md'), 'utf8');
  const shotsDir = path.join(runDir, 'analysis', 'evidence', 'screenshots');
  for (const f of fs.readdirSync(shotsDir)) {
    assert.ok(cl.includes('evidence/screenshots/' + f), '清单可定位包内截图：' + f);
  }
  assert.ok(cl.includes('evidence/screenshots/snap-00002-full.jpg'), '长图（-full）同样进清单（视口图 + 长图）');
  const evIdx = readJson(runDir, 'evidence/index.json');
  const video = (evIdx.video as { segments: Array<{ seg: number; startMs: number; endMs: number }> }).segments[0];
  assert.ok(cl.includes(video.startMs + '–' + video.endMs), '视频段按时间窗可在清单定位');
  // page-states 行的 shot/struct/longShot 引用只指向实际入包文件
  const ps = readNdjson(runDir, 'evidence/page-states.ndjson');
  for (const row of ps) {
    for (const key of ['shot', 'struct'] as const) {
      const ref = (row[key] as { ref?: string } | undefined)?.ref;
      if (ref) assert.ok(fs.existsSync(path.join(runDir, 'analysis', ref)), '锚点可打开：' + ref);
    }
    const ls = row.longShot as { chunks?: Array<{ ref: string }> } | undefined;
    for (const c of ls?.chunks ?? []) assert.ok(fs.existsSync(path.join(runDir, 'analysis', c.ref)), '长图锚点可打开：' + c.ref);
  }
});

// ============================================================ bullet 7 + 11：覆盖守卫

test('bullet7/bullet11 raw kind → 包内覆盖守卫：契约必发 kind 不缺失、数字 seq 引用全解析、flows/coverage 引用 action.* 种类齐全', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const r = assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
  assert.equal(r.rawKindsEnumerated > 0, true, '枚举了 raw kind（防真空）');
  assert.deepEqual(r.rawKindMissing, [], 'raw 有 → 包内必有（契约必发 kind）');
  assert.deepEqual(r.rawKindMissingSeqs, [], 'raw 每条契约必发 seq 都可在包内解析');
  assert.deepEqual(r.actionKindMismatches, [], 'flows.step.actions{} 与 coverage.interactions[] 引用的 action.* 种类在包内齐全');
  // 显式点名：change / submit / note 三类不得缺（票面第 11 条）
  const kinds = new Set(readNdjson(runDir, 'evidence/actions.ndjson').map((a) => a.kind));
  for (const k of ['action.change', 'action.submit', 'action.note']) assert.ok(kinds.has(k), '包内 action 种类齐全：' + k);
});

// ============================================================ bullet 8：50MB 软上限

test('bullet8 整包软上限 50MB：默认 50MB；超限给切裁剪档提示且不静默截断', () => {
  const runDir = makeEvidenceRun();
  const prev = process.env.AC_EVIDENCE_CAP_BYTES;
  process.env.AC_EVIDENCE_CAP_BYTES = '1024'; // 测试注入小阈值（走同一代码路径；默认冻结值不变）
  try {
    runOrganize(runDir);
  } finally {
    if (prev === undefined) delete process.env.AC_EVIDENCE_CAP_BYTES;
    else process.env.AC_EVIDENCE_CAP_BYTES = prev;
  }
  const evIdx = readJson(runDir, 'evidence/index.json');
  const size = evIdx.size as { measuredBytes: number; softCapBytes: number; softCapDefaultBytes: number; withinCap: boolean; warning: string | null };
  assert.equal(size.softCapDefaultBytes, 50 * 1024 * 1024, '默认软上限 = 50MB（工单 14 用户拍板；注入小阈值时本字段仍如实上报冻结默认值）');
  assert.equal(size.softCapBytes, 1024, '生效上限 = 注入值（走同一代码路径）');
  assert.equal(size.withinCap, false);
  assert.ok(/裁剪|档/.test(String(size.warning)), '超限给出切裁剪档提示（不静默截断）：' + size.warning);
  // 不静默截断：介质与行数完好
  assert.equal((evIdx.media as Record<string, { rows: number }>)['actions.ndjson'].rows, 8, '超限不截断行');
  assert.equal(fs.readdirSync(path.join(runDir, 'analysis', 'evidence', 'screenshots')).length, 3, '超限不丢介质文件（rep-important 档 = 3 个视觉介质）');
});

// ============================================================ bullet 10：确定性 + raw 只读

test('bullet10 确定性：同 raw 反复整理 analysis/ 全部文件（含 evidence/ 与二进制副本）字节一致；raw 只读（sha）', () => {
  const runDir = makeEvidenceRun();
  const rawBefore = snapshotTree(path.join(runDir, 'raw'));
  runOrganize(runDir);
  const first = snapshotTree(path.join(runDir, 'analysis'));
  assert.ok(first.has('evidence/index.json') && first.has('evidence/page-states.ndjson') && first.has('evidence/screenshots/snap-00001-v.png'));
  runOrganize(runDir);
  const second = snapshotTree(path.join(runDir, 'analysis'));
  assert.deepEqual([...second.keys()].sort(), [...first.keys()].sort(), '文件集合一致');
  for (const [rel, h] of first) assert.equal(second.get(rel), h, '字节一致：' + rel);
  const rawAfter = snapshotTree(path.join(runDir, 'raw'));
  assert.deepEqual([...rawAfter.keys()].sort(), [...rawBefore.keys()].sort());
  for (const [rel, h] of rawBefore) assert.equal(rawAfter.get(rel), h, 'raw 只读：' + rel);
});

// ============================================================ 三条强制接缝

test('seam1 submit.fields pair-aware：name 决定 value 规则（敏感名/普通名/敏感+敏感/非敏感 pair 四态）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const actions = readNdjson(runDir, 'evidence/actions.ndjson');
  const submit = actions.find((a) => a.kind === 'action.submit')!;
  assert.ok(Array.isArray(submit.fields) && (submit.fields as unknown[]).length === 5, 'submit 证据行保留 fields（「提交了什么」的唯一证据）');
  const fields = submit.fields as Array<{ name: string; value: string }>;
  const by = (n: string): string => String(fields.find((f) => f.name === n)?.value);
  // (a) 敏感 name + 普通形态 value：只有「name 决定规则」才能命中（值形态规则对 zhangsanfeng 无命中）
  assert.equal(by('username'), 'z' + '*'.repeat(DEMO.plainName.length - 2) + 'g', 'KR15 键名 mask（pair-aware：name=username 决定 value 规则）');
  // (b) 敏感 name + 已掩码 value：幂等（capture 期指纹/占位符不二次改写）
  assert.equal(by('password'), '<password>', 'KR10 密码键幂等');
  // (c) 普通 name + 敏感形态 value：值形态兜底仍生效
  assert.equal(by('contact'), '138****0000', '普通 name + 手机号形态 → VR01 值形态兜底');
  // (d) 敏感 name + 敏感形态 value：name 规则优先（证件号 → 占位符，而非 VR02 的相同占位符路径）
  assert.equal(by('idcard'), '<idcard>', 'KR14 键名 placeholder');
  // (e) 非敏感 pair 原样保留（不过度拦截）
  assert.equal(by('qty'), '2', '非敏感 pair 保持');
  assert.equal(submit.target && (submit.target as { value?: string }).value, undefined, 'target 无 value 时不虚构');
  // 反向证明 pair-aware 非恒真：把同一 value 放到普通 name 下必须不被 key 规则处理
  const log = readJson(runDir, 'redaction/log.json') as { entries: Array<{ where: string; rule: string }> };
  const usernameHit = log.entries.find((e) => /fields\/0\/value$/.test(e.where));
  assert.ok(usernameHit && usernameHit.rule === 'KR15', '日志逐条承载 pair-aware 命中（where 指向 fields/0/value）');
  assert.ok(log.entries.some((e) => e.rule === 'VR01' && /value$/.test(e.where)), '普通 name 的敏感形态值由值形态规则承载（两机制各有其位）');
});

test('seam2 suggestedFilenameRedacted 权威值：organize 期权威掩码覆盖 capture 期预览（不得沿用旧 preview）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const dl = readNdjson(runDir, 'evidence/downloads.ndjson');
  assert.equal(dl.length, 1, 'downloads.ndjson 含 1 条 download.record 证据行');
  const row = dl[0];
  // capture 期预览值（弱掩码，与权威结果不同）不得作为最终结果——若消费方沿用 preview，本断言必 FAIL
  assert.notEqual(row.suggestedFilenameRedacted, DEMO.staleFilenamePreview, '不得沿用 capture 期 preview 值');
  assert.notEqual(row.suggestedFilenameRedacted, DEMO.filenameIdcard, '不得沿用 raw 原名');
  assert.equal(row.suggestedFilenameRedacted, '对账单-<idcard>.csv', '权威掩码 = organize 期 10 值规则（证件号 → <idcard>）');
  assert.equal(row.suggestedFilenameRedactedSource, 'organize-export-time', '行内如实标注权威产出点');
  assert.equal(row.contentIncluded, false, '下载文件内容不进包（15 定案）');
  assert.equal(row.savedPath, undefined, 'A 类 savedPath 不进包（不外发路径字面量）');
  const index = readJson(runDir, 'index.json');
  const reg = (index.redaction as { downloads: { suggestedFilenameRedacted: { authoritative: string } } }).downloads.suggestedFilenameRedacted;
  assert.equal(reg.authoritative, 'organize（export-time）', 'index.redaction.downloads 权威产出登记保持');
  // consumer 登记从「当前 B 类无下载清单」更新为实际消费方（本票落 downloads.ndjson）
  assert.ok(/evidence\/downloads\.ndjson|downloads/.test(JSON.stringify(index.redaction).slice(0, 4000)), '消费落点登记为证据包下载清单');
  assert.ok(!allText(runDir).includes(DEMO.filenameIdcard), 'raw 文件名原值不得进包');
});

test('seam3 rulesFingerprint 同源兑现：证据包声明指纹 === redaction/rules.json.rulesFingerprint === 生效引擎指纹；覆盖文件生效后同步变化', () => {
  const base = loadRedactionRules({ env: {} });
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const evIdx = readJson(runDir, 'evidence/index.json');
  const evRed = evIdx.redaction as { rulesFile: string; rulesFingerprint: string; captureEngineEquivalence: { relation: string; ruleId: string; captureSecretKeyWordlist: string } };
  const rulesDoc = readJson(runDir, 'redaction/rules.json') as { rulesFingerprint: string; captureEngineEquivalence: { captureSecretKeyWordlist: string } };
  assert.equal(evRed.rulesFile, 'redaction/rules.json', '证据包指向 run 规则快照（同源落点）');
  assert.equal(evRed.rulesFingerprint, rulesDoc.rulesFingerprint, '证据包指纹 === 规则快照指纹（同一生效规则集）');
  assert.equal(evRed.rulesFingerprint, base.fingerprint, '无覆盖时 === 生效引擎指纹');
  assert.equal(evRed.captureEngineEquivalence.relation, 'same-source-registered');
  assert.equal(evRed.captureEngineEquivalence.captureSecretKeyWordlist, SECRET_KEY_RE_SOURCE, '与 capture 引擎词表逐字同源（可验证）');
  const kr00 = (readJson(runDir, 'redaction/rules.json') as unknown as { rules: { keyRules: Array<{ id: string; pattern: string }> } }).rules.keyRules.find((r) => r.id === 'KR00');
  assert.equal(kr00?.pattern, SECRET_KEY_RE_SOURCE, 'KR00 与 capture 词表逐字相同');

  // 覆盖文件生效 → 证据包声明的指纹必须同步变化（证明「同源」非「复制一份副本」）
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16o-'));
  const overrideFile = path.join(dir, 'ovr.json');
  fs.writeFileSync(overrideFile, JSON.stringify({
    valueRules: [{ id: 'VR90', pattern: 'DEMO-EMP-[0-9]{4}', action: 'hash', mediums: ['netUrl', 'struct', 'action', 'netBody', 'netHeader'] }],
  }), 'utf8');
  const prev = process.env.AC_REDACTION_OVERRIDES_JSON;
  process.env.AC_REDACTION_OVERRIDES_JSON = overrideFile;
  try {
    const runDir2 = makeEvidenceRun();
    runOrganize(runDir2);
    const ev2 = readJson(runDir2, 'evidence/index.json').redaction as { rulesFingerprint: string };
    const rules2 = (readJson(runDir2, 'redaction/rules.json') as unknown as { rulesFingerprint: string }).rulesFingerprint;
    assert.equal(ev2.rulesFingerprint, rules2, '覆盖生效后证据包与规则快照仍同值');
    assert.notEqual(ev2.rulesFingerprint, base.fingerprint, '覆盖生效 → 证据包声明指纹随之变化（非硬编码副本）');
  } finally {
    if (prev === undefined) delete process.env.AC_REDACTION_OVERRIDES_JSON;
    else process.env.AC_REDACTION_OVERRIDES_JSON = prev;
  }
});

// ============================================================ 断言反向用例（证明非真空）

test('assertEvidenceReachable 反向用例：删截图 / 坏 seq / raw 路径注入 / 丢 kind / 篡改 seqIndex / 清单缺行 逐条抓到', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const rawTimeline = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.equal(assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline }).pass, true, '阳性对照：原包 PASS');

  const clone = (tag: string): string => {
    const dst = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16neg-')), tag);
    copyTree(path.join(runDir, 'analysis'), dst);
    return dst;
  };

  // ① 删一张被 page-states 引用的截图（视觉锚点悬空）
  const d1 = clone('a');
  fs.rmSync(path.join(d1, 'evidence', 'screenshots', 'snap-00002-v.png'));
  const r1 = assertEvidenceReachable(d1);
  assert.equal(r1.pass, false, '① 删截图必须 FAIL');
  assert.ok(r1.unanchoredShots.length >= 1 && r1.unanchoredShots.some((u) => String(u.ref).includes('snap-00002-v.png')), '抓到悬空视觉锚点：' + JSON.stringify(r1.unanchoredShots));

  // ② evidencePack 指向不存在的 seq
  const d2 = clone('b');
  const pagesPath = path.join(d2, 'pages.json');
  const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
  pages.pages[0].evidencePack[0] = 'evidence/page-states.ndjson#999999';
  fs.writeFileSync(pagesPath, JSON.stringify(pages, null, 1));
  const r2 = assertEvidenceReachable(d2);
  assert.equal(r2.pass, false, '② 坏 seq 引用必须 FAIL');
  assert.equal(r2.danglingRefs.length, 1, '抓到 1 条悬空 evidencePack：' + JSON.stringify(r2.danglingRefs));

  // ③ 注入 raw/ 实指路径
  const d3 = clone('c');
  const covPath = path.join(d3, 'coverage.json');
  fs.writeFileSync(covPath, fs.readFileSync(covPath, 'utf8').replace('"knownBlindSpots"', '"xNote": "raw/timeline.ndjson",\n "knownBlindSpots"'));
  const r3 = assertEvidenceReachable(d3);
  assert.equal(r3.pass, false, '③ raw 实指路径注入必须 FAIL');
  assert.equal(r3.rawPointerHits.length, 1, '抓到 raw 实指：' + JSON.stringify(r3.rawPointerHits));

  // ④ 丢一个 kind（删掉 change 行）→ raw 有、包内缺
  const d4 = clone('d');
  const ap = path.join(d4, 'evidence', 'actions.ndjson');
  const kept = fs.readFileSync(ap, 'utf8').split('\n').filter((l) => l.trim() && !/"kind":"action.change"/.test(l));
  fs.writeFileSync(ap, kept.join('\n') + '\n');
  const r4 = assertEvidenceReachable(d4, { rawTimeline });
  assert.equal(r4.pass, false, '④ 丢 kind 必须 FAIL');
  assert.ok(r4.rawKindMissing.some((m) => m.kind === 'action.change'), '抓到缺失 kind：' + JSON.stringify(r4.rawKindMissing));

  // ⑤ 篡改 seqIndex 区间声明
  const d5 = clone('e');
  const evIdxPath = path.join(d5, 'evidence', 'index.json');
  const evIdx = JSON.parse(fs.readFileSync(evIdxPath, 'utf8'));
  evIdx.seqIndex['actions.ndjson'].seqRange = [1, 2];
  fs.writeFileSync(evIdxPath, JSON.stringify(evIdx, null, 1));
  const r5 = assertEvidenceReachable(d5, { rawTimeline });
  assert.equal(r5.pass, false, '⑤ seqIndex 不自洽必须 FAIL');
  assert.ok(r5.seqIndexMismatches.length >= 1, '抓到 seqIndex 不一致：' + JSON.stringify(r5.seqIndexMismatches));

  // ⑥ 清单缺行（包内截图无法在 review-checklist.md 定位）
  const d6 = clone('f');
  const clPath = path.join(d6, 'redaction', 'review-checklist.md');
  fs.writeFileSync(clPath, fs.readFileSync(clPath, 'utf8').split('\n').filter((l) => !l.includes('evidence/screenshots/snap-00002-v.png')).join('\n'));
  const r6 = assertEvidenceReachable(d6);
  assert.equal(r6.pass, false, '⑥ 视觉引用无法在清单定位必须 FAIL');
  assert.ok(r6.unlistedScreenshots.includes('snap-00002-v.png'), '抓到未定位截图：' + JSON.stringify(r6.unlistedScreenshots));

  // ⑦ 数字 seq 引用悬空（coverage 交互行改指向不存在的 seq）
  const d7 = clone('g');
  const covPath2 = path.join(d7, 'coverage.json');
  const cov = JSON.parse(fs.readFileSync(covPath2, 'utf8'));
  const withInt = cov.discovery.find((x: { interactions: unknown[] }) => x.interactions.length > 0);
  assert.ok(withInt, '前提：本 fixture 覆盖报告有交互行');
  withInt.interactions[0].seq = 999999;
  fs.writeFileSync(covPath2, JSON.stringify(cov, null, 1));
  const r7 = assertEvidenceReachable(d7, { rawTimeline });
  assert.equal(r7.pass, false, '⑦ 数字 seq 悬空必须 FAIL');
  assert.equal(r7.seqRefDangling.length, 1, '抓到 1 条悬空数字引用：' + JSON.stringify(r7.seqRefDangling));

  // ⑧ 宿主绝对路径注入（E 项第二半：盘符路径不得进包）
  const d8 = clone('h');
  const epPath = path.join(d8, 'endpoints.json');
  fs.writeFileSync(epPath, fs.readFileSync(epPath, 'utf8').replace('"kind": "b-archive.endpoints"', '"kind": "b-archive.endpoints",\n "xNote": "D:\\\\host\\\\secret\\\\path.txt"'));
  const r8 = assertEvidenceReachable(d8);
  assert.equal(r8.pass, false, '⑧ 宿主绝对路径注入必须 FAIL');
  assert.ok(r8.hostPathHits.length === 1 && r8.hostPathHits[0].hits[0].startsWith('D:'), '抓到盘符路径：' + JSON.stringify(r8.hostPathHits.slice(0, 2)));
});

test('E 项非误报锁门：struct-v0.1 legend 的 `{t:\\"…\\"}` 文本块示例不得被判为宿主路径', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  // 前提：结构树副本确实含该 legend 字面（07 冻结格式内嵌于每份 struct 文档）
  const stDir = path.join(runDir, 'analysis', 'evidence', 'structs');
  const withLegend = fs.readdirSync(stDir).filter((f) => fs.readFileSync(path.join(stDir, f), 'utf8').includes('{t:\\"'));
  assert.ok(withLegend.length > 0, '前提：结构树副本含 legend 文本块示例（否则本锁门无对象）');
  const r = assertEvidenceReachable(path.join(runDir, 'analysis'));
  assert.deepEqual(r.hostPathHits, [], 'legend 文档示例不得被判为宿主盘符路径（E 项无假阳性）');
  assert.equal(r.pass, true, '整包断言仍 PASS');
});

// ============================================================ 审查补锁（独立审查 N1/N2，2026-09-17）

test('审查锁 N1：双写被整体删除时 B/B2 项必须 FAIL（防真空——「悬空=0」不得被零引用满足）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const rawTimeline = path.join(runDir, 'raw', 'timeline.ndjson');
  // 前提：阳性对照下确有引用被扫到（否则「应 > 0」断言无对象）
  const base = assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline });
  assert.equal(base.pass, true, '阳性对照：原包 PASS');
  assert.ok(base.seqRefs.scanned > 0, '前提：原包有数字 seq 引用被扫到，实测=' + base.seqRefs.scanned);

  // 变异：把全部 evidencePack / actionPack / reqPack 双写字段整体删除（模拟「双写没实现」）
  const dst = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16n1-')), 'noplus');
  copyTree(path.join(runDir, 'analysis'), dst);
  let removed = 0;
  for (const f of ['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json']) {
    const p = path.join(dst, f);
    const doc = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
    const strip = (n: unknown): void => {
      if (n == null || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(strip); return; }
      const o = n as Record<string, unknown>;
      for (const k of ['evidencePack', 'actionPack', 'reqPack', 'evidencePackTotal', 'evidencePackCapped']) {
        if (k in o) { delete o[k]; removed++; }
      }
      Object.values(o).forEach(strip);
    };
    strip(doc);
    fs.writeFileSync(p, JSON.stringify(doc, null, 1));
  }
  assert.ok(removed > 0, '前提：确实删除了双写字段，实测删除=' + removed);
  const r = assertEvidenceReachable(dst, { rawTimeline });
  assert.equal(r.pass, false, '双写整体缺失必须 FAIL（不得因「零引用 ⇒ 零悬空」而 PASS）');
  const b = r.checks.find((c) => c.name === 'B.double-write-reachable');
  assert.ok(b && b.pass === false, 'B 项点名 FAIL：' + JSON.stringify(r.checks.map((c) => ({ n: c.name, p: c.pass }))));
});

test('审查锁 N2：显式传入不可读的 rawTimeline 时 H 项必须 FAIL（不得静默 SKIP 成整包 PASS）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const analysisDir = path.join(runDir, 'analysis');

  // 阳性对照 1：未传参 → 合法 SKIP（pass=null，不参与判定）
  const r0 = assertEvidenceReachable(analysisDir);
  const h0 = r0.checks.find((c) => c.name === 'H.raw-kind-coverage');
  assert.equal(h0?.pass, null, '未提供 rawTimeline = 合法 SKIP（pass:null）');
  assert.equal(r0.pass, true, '未传参不阻塞整包判定');

  // 阳性对照 2：传真实 raw → H 项真验证且 PASS
  const r1 = assertEvidenceReachable(analysisDir, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
  const h1 = r1.checks.find((c) => c.name === 'H.raw-kind-coverage');
  assert.equal(h1?.pass, true, '带真实 raw：H 项 PASS（非 SKIP）');
  assert.ok(r1.rawKindsEnumerated > 0, '前提：确实枚举到 raw kind，实测=' + r1.rawKindsEnumerated);

  // 变异：显式传入**不存在**的 raw 路径 → 必须 FAIL（不得被当作「未提供」而 SKIP）
  const r2 = assertEvidenceReachable(analysisDir, { rawTimeline: path.join(runDir, 'raw', 'timeline-missing.ndjson') });
  const h2 = r2.checks.find((c) => c.name === 'H.raw-kind-coverage');
  assert.equal(h2?.pass, false, '显式传入但不可读 → H 项 FAIL（不留 N/A 逃逸口）');
  assert.equal(r2.pass, false, '不可读 raw 必须使整包判定 FAIL');
  assert.ok(String(h2?.detail ?? '').includes('不可读'), 'detail 如实说明原因：' + h2?.detail);
});

// ============================================================ 同类介质泄漏回归锁（复审 BLOCK 后，2026-09-17）
// 复审证伪：body-digests 之外，WS 载荷 / 下载样本 / submit 具名凭证键 / struct 具名控件值
// 仍走 struct 兜底或缺少凭证键规则 → 会话/凭证键值明文穿透。四项逐条锁定。

/** 同类泄漏探针 fixture：四个真实可达的泄漏向量（capture 侧 suppressText 只做值形态、不拦 JSON 键）。 */
function makeLeakProbeRun(): string {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16leak-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN_URL,
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });

  // struct 具名控件值带凭证键名（appsecret）——pair-aware 路径，介质应落 struct（KR11 现已含 struct）
  const tree: Node = {
    tag: 'body', path: 'body',
    kids: [
      { tag: 'form', path: 'form#cfg', kids: [
        { tag: 'input', path: 'form#cfg>input#s1', name: 'appsecret', value: DEMO.token },
        { tag: 'input', path: 'form#cfg>input#s2', name: 'jsessionid', value: DEMO.session },
      ] },
    ],
  };
  const structJson = writeStruct(rawDir, 'snap-00001', LIST_URL, '配置页', tree);
  const shotFile = 'blobs/shot/snap-00001-v.png';
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG', 'utf8');

  // WS 帧载荷 = JSON 字符串（含会话/凭证键）→ 须经 JSON 感知递归 + netBody 通道
  const wsPayload = JSON.stringify({ jsessionid: DEMO.session, appsecret: DEMO.token });
  // 下载 textHeadSample = JSON 字符串（含凭证键）→ 同 netBody 通道
  const headSample = JSON.stringify({ appsecret: DEMO.token, rows: [{ mobile: DEMO.phone }] });

  const rows: Array<Record<string, unknown>> = [
    { seq: 1, kind: 'meta.session', ts: BASE_TS, page: { url: LOGIN_URL, title: '' } },
    { seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, url: LOGIN_URL },
    // submit 具名凭证键（jsessionid / client_secret）——工单 10 明写 submit.fields 走具名键名规则
    {
      seq: 3, kind: 'action.submit', ts: BASE_TS + 100, url: LIST_URL,
      target: { tag: 'FORM', action: 'https://fixture.local/api/cfg', path: 'form#cfg' },
      fields: [
        { name: 'jsessionid', type: 'text', value: DEMO.session },
        { name: 'client_secret', type: 'text', value: DEMO.token },
      ],
    },
    {
      seq: 4, kind: 'snap.mark', ts: BASE_TS + 200, url: LIST_URL, page: { url: LIST_URL, title: '配置页' },
      snapshotId: 'snap-00001', why: 'submit-before', important: 1,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'bypass-important', prevSeq: null },
      shot: { ref: { file: shotFile, sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha8(structJson), size: structJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 },
    },
    {
      seq: 5, kind: 'net.ws.open', ts: BASE_TS + 300, url: LIST_URL, wsUrl: 'wss://fixture.local/ws', direction: 'sent', opcode: 1, size: 20,
    },
    {
      seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 350, url: LIST_URL, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: wsPayload.length,
      payload: { text: wsPayload },
    },
    {
      seq: 7, kind: 'download.record', ts: BASE_TS + 400, url: 'https://fixture.local/export?token=' + DEMO.token,
      downloadId: 'd1', suggestedFilename: DEMO.filenameIdcard, sourceType: 'content-disposition', state: 'finished', ext: 'csv',
      size: 100, sha256: sha8('dl'), magicBytes: '504b0304', textHeadSample: headSample, savedPath: null, error: null, stage: 'browser',
    },
    { seq: 8, kind: 'meta.seal', ts: BASE_TS + 5000, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
  ];
  const final = rows.map((r) => {
    const { url, ...rest } = r as { url?: string; [k: string]: unknown };
    const page = (rest.page as { url?: string; title?: string } | undefined) ?? { url: url ?? '', title: '' };
    return {
      v: 1, seq: r.seq, kind: r.kind, ts: r.ts, recv: (r.ts as number) + 1, page,
      ...(url !== undefined ? { url } : {}),
      ...Object.fromEntries(Object.entries(rest).filter(([k]) => !['seq', 'ts', 'page', 'kind'].includes(k))),
    };
  });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), final.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

test('同类介质泄漏锁：WS 载荷 / 下载样本 / submit 具名凭证键 / struct 具名控件值 均不得明文入包', () => {
  const runDir = makeLeakProbeRun();
  runOrganize(runDir);

  // ① 全包零明文（DEMO.session / DEMO.token 是最强判据：四个向量都用了它们）
  const text = allText(runDir);
  for (const [label, v] of [['session', DEMO.session], ['token', DEMO.token]] as const) {
    assert.ok(!text.includes(v), `原始凭证值不得出现在 analysis/（${label}=${v}）——四向量覆盖 WS/下载/submit/struct`);
  }

  // ② WS 帧载荷：JSON 感知递归 + netBody 通道
  const ws = readNdjson(runDir, 'evidence/net-ws.ndjson');
  const frame = ws.find((r) => r.kind === 'net.ws.frame');
  assert.ok(frame, '前提：fixture 含 net.ws.frame 行');
  const wsText = String((frame?.payload as { text?: string } | undefined)?.text ?? '');
  const wsParsed = JSON.parse(wsText) as Record<string, string>;
  assert.match(wsParsed.jsessionid, /^sha256:[0-9a-f]{8}$/, 'WS JSON 载荷内 jsessionid → hash（JSON 感知递归 + KR12）');
  assert.match(wsParsed.appsecret, /^sha256:[0-9a-f]{8}$/, 'WS JSON 载荷内 appsecret → hash（KR11）');
  assert.ok(!wsText.includes(DEMO.session) && !wsText.includes(DEMO.token), 'WS 载荷零原始凭证值');

  // ③ 下载 textHeadSample：同 netBody 通道
  const dl = readNdjson(runDir, 'evidence/downloads.ndjson');
  assert.equal(dl.length, 1, '前提：fixture 含下载记录');
  const head = String(dl[0].textHeadSample ?? '');
  assert.ok(!head.includes(DEMO.token), '下载样本零原始 token');
  const headParsed = JSON.parse(head) as Record<string, unknown>;
  assert.match(String(headParsed.appsecret), /^sha256:[0-9a-f]{8}$/, '下载样本内 appsecret → hash');

  // ④ submit 具名凭证键（pair-aware，介质 action/struct）
  const actions = readNdjson(runDir, 'evidence/actions.ndjson');
  const submit = actions.find((a) => a.kind === 'action.submit');
  assert.ok(submit, '前提：fixture 含 action.submit 行');
  const fields = (submit?.fields ?? []) as Array<{ name: string; value: string }>;
  const byName = new Map(fields.map((f) => [f.name, f.value]));
  assert.match(String(byName.get('jsessionid')), /^sha256:[0-9a-f]{8}$/, 'submit.fields 具名 jsessionid → hash');
  assert.match(String(byName.get('client_secret')), /^sha256:[0-9a-f]{8}$/, 'submit.fields 具名 client_secret → hash');

  // ⑤ struct 具名控件值（pair-aware）
  const stDir = path.join(runDir, 'analysis', 'evidence', 'structs');
  const stText = fs.readFileSync(path.join(stDir, fs.readdirSync(stDir)[0]), 'utf8');
  assert.ok(!stText.includes(DEMO.token) && !stText.includes(DEMO.session), 'struct 副本零原始凭证值');
  const stDoc = JSON.parse(stText) as { tree: { kids: Array<{ kids: Array<{ name: string; value: string }> }> } };
  const ctrls = stDoc.tree.kids[0].kids;
  const stByName = new Map(ctrls.map((c) => [c.name, c.value]));
  assert.match(String(stByName.get('appsecret')), /^sha256:[0-9a-f]{8}$/, 'struct 具名控件 appsecret → hash（KR11 含 struct）');
  assert.match(String(stByName.get('jsessionid')), /^sha256:[0-9a-f]{8}$/, 'struct 具名控件 jsessionid → hash（KR12 含 struct）');
});

// ============================================================ 复审 BLOCK 第二轮回归锁（2026-09-17）
// 第二轮复审发现：JSON 递归只在「整串可 JSON.parse」时生效 → 截断形态（生产常态）与散文内嵌 JSON
// 仍明文；递归命中的 where 指针在 resolveRedactionWhere 下不可解析。四项逐条锁定。

test('复审锁②：截断/内嵌形态——WS 帧超 200B 截断、下载样本 256B 截断、散文内嵌 JSON 均不得明文', () => {
  const runDir = makeLeakProbeRun();
  runOrganize(runDir);
  // 前提：本 fixture 的两个内容副本介质确实入包
  const wsPath = path.join(runDir, 'analysis', 'evidence', 'net-ws.ndjson');
  const dlPath = path.join(runDir, 'analysis', 'evidence', 'downloads.ndjson');
  assert.ok(fs.existsSync(wsPath) && fs.existsSync(dlPath), '前提：WS 与下载介质均入包');

  // 直接对引擎施压：真实生产形态（截断发生在**键值之后**的大载荷上，键值本身在截断区内）
  // 生产路径的截断点在 evidence.ts（WS slice(0,200)）与 capture（head 256B），此处按同形态构造：
  // 键值在前、超长 padding 在后 —— 截断后键仍可见但整串已不可 JSON.parse（这正是复审报告的场景）。
  const eng = createRedactionEngine(loadRedactionRules());
  const secret = 'REVTRUNC_' + 'a'.repeat(20);
  const longJson = JSON.stringify({ jsessionid: secret, appsecret: secret, pad: 'x'.repeat(300) });
  const truncated = longJson.slice(0, 200); // 与 evidence.ts 的 slice(0,200) 同形态
  assert.ok(truncated.includes(secret), '前提：截断后仍含密钥值（否则本锁无对象）');
  assert.throws(() => JSON.parse(truncated), '前提：截断串确实不可 JSON.parse');
  const doc = { rows: [{ payload: { text: truncated } }, { textHeadSample: '{"appsecret":"' + secret }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  assert.ok(!out.includes(secret), '截断形态（含值截断在中间）零明文——内联键值对扫描兜底');

  // 散文内嵌 JSON（不以 { 开头 → 递归不适用）
  const eng2 = createRedactionEngine(loadRedactionRules());
  const prose = { rows: [{ note: '备注 {"jsessionid":"' + secret + '"} 结束' }] };
  eng2.redactDoc(prose, 'evidence/actions.ndjson', { userDataKeys: true });
  const proseOut = JSON.stringify(prose);
  assert.ok(!proseOut.includes(secret), '散文内嵌 JSON 零明文');
  assert.match(proseOut, /sha256:[0-9a-f]{8}/, '内嵌键名规则实际命中（非仅值形态）');
});

test('复审锁③：递归/内联命中的 where 指针必须可被 resolveRedactionWhere 解析（三方对应不回断）', () => {
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const analysisDir = path.join(runDir, 'analysis');
  const log = readJson(runDir, 'redaction/log.json') as { entries: Array<{ where: string }> };
  assert.ok(log.entries.length > 0, '前提：本次整理确实产生脱敏日志');
  let checked = 0;
  for (const e of log.entries) {
    const v = resolveRedactionWhere(analysisDir, e.where);
    assert.notEqual(v, undefined, `日志 where 必须可回查：${e.where}`);
    assert.notEqual(v, null, `日志 where 回查值不得为 null：${e.where}`);
    checked++;
  }
  assert.ok(checked > 0, '前提：至少校验了一条（防真空）');

  // JSON 递归命中形态：字符串内键的 where 指针（历史缺陷：/payload/text/<key> 无法下钻）
  const eng = createRedactionEngine(loadRedactionRules());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16where-'));
  const rel = 'evidence/net-ws.ndjson';
  fs.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
  const secret = 'REVWHERE_' + 'b'.repeat(16);
  const row = { seq: 1, payload: { text: JSON.stringify({ jsessionid: secret }) } };
  fs.writeFileSync(path.join(tmp, rel), JSON.stringify(row) + '\n', 'utf8');
  const doc = { rows: [row] };
  eng.redactDoc(doc, rel, { userDataKeys: true, fallbackMedium: 'netBody' });
  const hits = eng.log().filter((e) => e.where.includes('/payload/text'));
  assert.ok(hits.length > 0, '前提：递归命中确实产生字符串内 where 指针');
  // 用落盘后的真实文件回查（doc 已脱敏；where 指向脱敏后的叶子）
  fs.writeFileSync(path.join(tmp, rel), JSON.stringify(doc.rows[0]) + '\n', 'utf8');
  for (const h of hits) {
    const v = resolveRedactionWhere(tmp, h.where);
    assert.match(String(v), /^sha256:[0-9a-f]{8}$/, `字符串内 where 可下钻到脱敏值：${h.where}`);
  }
});

test('复审锁④：规则介质面「加」方向守卫——每条键名规则的 mediums 必须落在声明枚举内（不得悄悄多加介质）', () => {
  const rules = loadRedactionRules();
  const ALLOWED = new Set([
    'netHeader', 'netUrl', 'netBody', 'struct', 'action', 'console', 'storage', 'html', 'screenshot', 'video',
  ]);
  const keyRules = (rules.ruleset.keyRules ?? []) as Array<{ id: string; mediums: string[] }>;
  assert.ok(keyRules.length > 0, '前提：内置规则库有键名规则');
  for (const r of keyRules) {
    for (const m of r.mediums) {
      assert.ok(ALLOWED.has(m), `规则 ${r.id} 的介质 ${m} 不在声明枚举内（防悄悄扩大脱敏面）`);
    }
  }
  // 定向锁：console 只做值形态（工单 10 明写「仅值形态兜底（自由文本无键名）」）→
  // KR11/KR12/KR13 不得含 console（这正是复审变异④「给 KR11 多加 console 无用例识破」的缺口）。
  for (const id of ['KR11', 'KR12', 'KR13']) {
    const r = keyRules.find((x) => x.id === id);
    assert.ok(r, `前提：规则库含 ${id}`);
    assert.ok(!r!.mediums.includes('console'), `${id} 不得含 console（工单 10：console 仅值形态兜底）`);
  }
});

// ============================================================ 第三轮复审 BLOCK 回归锁（2026-09-17）
// 复审证实：内联扫描原被 userDataKeys 门挡住，而七清单调用不传该门 → 内嵌 JSON 形态的用户文本
// （target.name → correlation.actionName / coverage.name / endpoints.action；标题 → pages / snapshots）
// 明文穿透。修复 = 内联扫描对全部文本生效（与 VR08 同族）。四处锁定如下。

/** 七清单内嵌 JSON 泄漏 fixture：动作名 / 结构控件名 / 页面标题均内嵌 `"key":"value"` 形态。 */
function makeSevenListLeakRun(): string {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-m16l7-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN_URL,
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const SEC = 'L7SECRET_' + 'c'.repeat(16);
  const embedded = '按钮 {"appsecret":"' + SEC + '"}';
  const titleEmbedded = '标题 {"jsessionid":"' + SEC + '"}';
  const tree: Node = {
    tag: 'body', path: 'body',
    kids: [
      { tag: 'div', path: 'div#c', kids: [
        { tag: 'button', path: 'div#c>button#go', name: embedded, href: null as unknown as string },
      ] },
    ],
  };
  const structJson = writeStruct(rawDir, 'snap-00001', LIST_URL, titleEmbedded, tree);
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG', 'utf8');
  const rows: Array<Record<string, unknown>> = [
    { seq: 1, kind: 'meta.session', ts: BASE_TS, page: { url: LOGIN_URL, title: '' } },
    { seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, url: LOGIN_URL },
    // 动作可见名内嵌 JSON（传导至 correlation.actionName / endpoints.action / coverage.name）
    { seq: 3, kind: 'action.click', ts: BASE_TS + 100, url: LIST_URL, target: { tag: 'button', name: embedded, path: 'div#c>button#go' } },
    {
      seq: 4, kind: 'snap.mark', ts: BASE_TS + 200, url: LIST_URL, page: { url: LIST_URL, title: titleEmbedded },
      snapshotId: 'snap-00001', why: 'nav', important: 1,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha8(structJson), size: structJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 },
    },
    { seq: 5, kind: 'meta.seal', ts: BASE_TS + 5000, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ];
  const final = rows.map((r) => {
    const { url, ...rest } = r as { url?: string; [k: string]: unknown };
    const page = (rest.page as { url?: string; title?: string } | undefined) ?? { url: url ?? '', title: '' };
    return {
      v: 1, seq: r.seq, kind: r.kind, ts: r.ts, recv: (r.ts as number) + 1, page,
      ...(url !== undefined ? { url } : {}),
      ...Object.fromEntries(Object.entries(rest).filter(([k]) => !['seq', 'ts', 'page', 'kind'].includes(k))),
    };
  });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), final.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

test('复审锁⑤：七清单内嵌 JSON 形态的用户文本不得明文（pages / snapshots / coverage 点名；correlation/endpoints 视承载）', () => {
  const runDir = makeSevenListLeakRun();
  runOrganize(runDir);
  const SEC = 'L7SECRET_' + 'c'.repeat(16);
  const text = allText(runDir);
  assert.ok(!text.includes(SEC), '七清单（含 evidence/）内嵌形态的密钥值零明文');

  // 前提：本 fixture 的标题确实内嵌了该形态（否则本锁无对象）
  assert.ok(allText(runDir).includes('标题'), '前提：页面标题进入产物');
  const pgText = JSON.stringify(readJson(runDir, 'pages.json'));
  assert.match(pgText, /sha256:[0-9a-f]{8}/, 'pages 标题内嵌形态已脱敏（键名规则实际命中）');
  assert.ok(!pgText.includes(SEC), 'pages 标题零明文');
  const snText = JSON.stringify(readJson(runDir, 'snapshots.json'));
  assert.ok(!snText.includes(SEC), 'snapshots 标题零明文');
  const covText = JSON.stringify(readJson(runDir, 'coverage.json'));
  assert.ok(!covText.includes(SEC), 'coverage.name 零明文');
  // 本 fixture 有 struct 控件名（内嵌 JSON）→ coverage.discovery 承载，须已脱敏
  assert.match(covText, /sha256:[0-9a-f]{8}/, 'coverage 内嵌形态已脱敏');
  // correlation/endpoints 只在有归因链（网络行）时承载动作名——本 fixture 无网络行，故如实不强求；
  // 但其文本仍不得含明文（若承载也必须已脱敏）。
  assert.ok(!JSON.stringify(readJson(runDir, 'correlation.json')).includes(SEC), 'correlation（若承载）零明文');
  assert.ok(!JSON.stringify(readJson(runDir, 'endpoints.json')).includes(SEC), 'endpoints（若承载）零明文');
});

test('复审锁⑤b：有归因链时 correlation.actionName / endpoints.action 的内嵌形态同样必须脱敏', () => {
  // 在锁⑤ fixture 基础上补一条网络行，使动作名进入归因链（correlation/endpoints 承载）
  const runDir = makeSevenListLeakRun();
  const rawDir = path.join(runDir, 'raw');
  const SEC = 'L7SECRET_' + 'c'.repeat(16);
  const emb = '按钮 {"appsecret":"' + SEC + '"}';
  const tl = fs.readFileSync(path.join(rawDir, 'timeline.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const seal = tl.pop()!; // meta.seal 暂存
  const clickTs = Number((tl.find((r) => r.kind === 'action.click') as { ts: number }).ts);
  tl.push(
    { v: 1, seq: 90, kind: 'net.request', ts: clickTs + 20, recv: clickTs + 21, page: { url: 'https://fixture.local/list', title: '' }, url: 'https://fixture.local/api/invoke', requestId: 'r1', method: 'POST', resourceType: 'xhr', headers: {}, byActionSeq: 3 },
    { v: 1, seq: 91, kind: 'net.response', ts: clickTs + 80, recv: clickTs + 81, page: { url: 'https://fixture.local/list', title: '' }, url: 'https://fixture.local/api/invoke', requestId: 'r1', resourceType: 'xhr', status: 200, statusText: 'OK', headers: {}, timing: { start: clickTs + 25, requestStart: clickTs + 26, responseStart: clickTs + 60, responseEnd: clickTs + 80 }, sizes: { requestBody: 1, requestHeaders: 1, responseBody: 1, responseHeaders: 1 }, byActionSeq: 3 },
  );
  const maxSeq = Math.max(...tl.map((r) => Number(r.seq)), 0);
  seal.seq = maxSeq + 1;
  seal.count = tl.length + 1;
  tl.push(seal);
  tl.sort((a, b) => Number(a.seq) - Number(b.seq));
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), tl.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const text = allText(runDir);
  assert.ok(!text.includes(SEC), '有归因链时仍零明文（含 correlation.actionName / endpoints.action）');
  const corrText = JSON.stringify(readJson(runDir, 'correlation.json'));
  const epText = JSON.stringify(readJson(runDir, 'endpoints.json'));
  assert.ok(!corrText.includes(SEC) && !epText.includes(SEC), 'correlation / endpoints 零明文');
  // 前提：动作名确实进入了归因链（否则本锁无对象）
  assert.ok(corrText.includes('按钮') || corrText.includes('sha256:'), '前提：correlation 承载了动作可见名');
  if (corrText.includes('按钮')) {
    assert.match(corrText, /sha256:[0-9a-f]{8}/, 'correlation.actionName 内嵌形态已脱敏');
  }
});

test('复审锁⑥：内联扫描误伤守卫——非敏感键名与其相邻文本必须逐字节不变', () => {
  const eng = createRedactionEngine(loadRedactionRules());
  const cases: Array<[string, string]> = [
    ['普通键值', '{"a":"b"}'],
    ['代码片段', 'const x = {"name":"value"};'],
    ['UI 文案', '提示：{"ok":"done"}'],
    ['截断普通', '{"a":"b"'],
    ['含转义', '{"a":"b\\"c"}'],
    ['Unicode', '{"备注":"完成"}'],
    ['多键混合', '{"a":"b","c":"d"}'],
  ];
  for (const [label, text] of cases) {
    const doc = { rows: [{ v: text }] };
    eng.redactDoc(doc, 'pages.json');
    assert.equal((doc.rows[0] as { v: string }).v, text, `非敏感文本逐字节不变（${label}）`);
  }
  // struct-v0.1 legend 的文档示例（07 冻结格式）不得被判为命中
  const legendDoc = { legend: { '文本块 {t}': '{t:"…"} 是该位置的一段可见文本。' } };
  createRedactionEngine(loadRedactionRules()).redactDoc(legendDoc, 'evidence/structs/s.json', { userDataKeys: true });
  assert.ok(String(legendDoc.legend['文本块 {t}']).includes('{t:"…"}'), 'legend 示例不得被改写');
});

test('复审锁⑦：值以孤立反斜杠收尾（截断切断转义序列）仍须完成脱敏', () => {
  const BS = String.fromCharCode(92);
  const SEC = 'BSECRET_' + 'd'.repeat(16);
  const eng = createRedactionEngine(loadRedactionRules());
  const doc = { rows: [{ payload: { text: '{"token":"' + SEC + BS } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  assert.ok(!out.includes(SEC), '孤立反斜杠收尾的截断值仍须脱敏（不得明文）');
  assert.match(out, /sha256:[0-9a-f]{8}/, '确实按规则改写');
});

test('复审锁⑧：键名规则介质面黄金快照（同时锁「加」「减」两方向）', () => {
  const rules = loadRedactionRules();
  const keyRules = (rules.ruleset.keyRules ?? []) as Array<{ id: string; mediums: string[] }>;
  const actual: Record<string, string[]> = {};
  for (const r of keyRules) actual[r.id] = [...r.mediums].sort();
  // 黄金快照：任何介质面的增删都必须在此显式更新（防「悄悄多加介质」与「悄悄收窄」）
  const expected: Record<string, string[]> = {
    KR01: ['netHeader'], KR02: ['netHeader'], KR03: ['netHeader'], KR04: ['netHeader'], KR05: ['netHeader'],
    KR10: ['action', 'netBody', 'storage', 'struct'],
    KR11: ['action', 'html', 'netBody', 'netUrl', 'storage', 'struct'],
    KR12: ['action', 'html', 'netBody', 'netUrl', 'storage', 'struct'],
    KR13: ['action', 'html', 'netBody', 'netUrl', 'storage', 'struct'],
    KR14: ['action', 'netBody', 'netUrl', 'storage', 'struct'],
    KR15: ['action', 'netBody', 'storage', 'struct'],
    KR20: ['storage'], KR21: ['storage'],
    KR00: ['action', 'console', 'html', 'netBody', 'netHeader', 'netUrl', 'storage', 'struct'],
  };
  for (const [id, exp] of Object.entries(expected)) {
    assert.deepEqual(actual[id], exp, `规则 ${id} 的介质面须与黄金快照一致（增删都要显式更新本锁）`);
  }
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), '键名规则集合不得增删');
});

test('复审锁⑨：多层序列化 JSON 任意嵌套深度零明文（obj-wrapper / bare re-encode / 非-{ 前缀 / 截断 四支）', () => {
  const S = 'DEEPSECRET_' + 'e'.repeat(16);
  const check = (label: string, file: string, doc: Record<string, unknown>, opts?: { userDataKeys?: boolean; fallbackMedium?: string }): void => {
    createRedactionEngine(loadRedactionRules()).redactDoc(doc, file, opts);
    const out = JSON.stringify(doc);
    assert.ok(!out.includes(S), `${label} 不得明文`);
    assert.match(out, /sha256:[0-9a-f]{8}/, `${label} 确实按规则脱敏`);
  };
  // ① obj-wrapper：每层包一层 {payload: <inner>}
  let wrap = JSON.stringify({ token: S });
  for (let i = 1; i <= 5; i++) {
    check(`①obj-wrapper L${i}`, 'pages.json', { pages: [{ title: wrap }] });
    check(`①obj-wrapper L${i}(net-ws)`, 'evidence/net-ws.ndjson', { rows: [{ payload: { text: wrap } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
    wrap = JSON.stringify({ payload: wrap });
  }
  // ② bare re-encode：JSON.stringify(字符串) 而不包对象（复审证伪的形态）
  let bare = '{"token":"' + S + '"}';
  for (let i = 1; i <= 5; i++) {
    bare = JSON.stringify(bare);
    check(`②bare re-encode L${i}`, 'pages.json', { pages: [{ title: bare }] });
  }
  // ③ 外层非 {/[ 起始（socket.io 帧 42[...]）
  const inner = JSON.stringify({ payload: JSON.stringify({ token: S }) });
  check('③socket.io 42[...]', 'evidence/net-ws.ndjson', { rows: [{ payload: { text: '42["msg",{"d":' + JSON.stringify(inner) + '}]' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
  // ④ 截断 + 转义深度 ≥2（密钥须在截断窗口内——前提断言先行）
  const longL3 = JSON.stringify({ payload: JSON.stringify({ payload: JSON.stringify({ token: S, pad: 'x'.repeat(400) }) }) });
  const trunc = longL3.slice(0, 200);
  assert.ok(trunc.includes(S), '前提：截断后仍含密钥值');
  assert.throws(() => JSON.parse(trunc), '前提：截断串不可 JSON.parse');
  check('④截断200+转义深度2', 'evidence/net-ws.ndjson', { rows: [{ payload: { text: trunc } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
});

test('复审锁⑩：多重嵌套下的误伤守卫——非敏感键与零命中文本逐字节不变', () => {
  const eng = createRedactionEngine(loadRedactionRules());
  const cases: Array<[string, string]> = [
    ['单层普通键', '{"a":"b"}'],
    ['双层普通键', JSON.stringify({ p: JSON.stringify({ a: 'b' }) })],
    ['三层普通键', JSON.stringify({ p: JSON.stringify({ p: JSON.stringify({ a: 'b' }) }) })],
    ['空对象', '{}'],
    ['空数组', '[]'],
    ['排版保留', '{ "a" :  1,  "b":"keep" }'],
    ['数组元素', '["a","b"]'],
  ];
  for (const [label, text] of cases) {
    const doc = { pages: [{ title: text }] };
    createRedactionEngine(loadRedactionRules()).redactDoc(doc, 'pages.json');
    assert.equal((doc.pages[0] as { title: string }).title, text, `非敏感/零命中文本逐字节不变（${label}）`);
  }
  void eng;
});


// ============================================================ 复核 NOTES 补锁（2026-09-17）
// 票 15 补复核 N1/N3/N4 + 票 16 验收 NOTE（省略原因诚实性）逐条锁定。

test('复核锁⑪：KR03 须覆盖 x-app-key（补复核 N1——该头名原无任何回归锁）', () => {
  const SEC = 'XAPPKEY_' + 'f'.repeat(16);
  const rules = loadRedactionRules();
  const kr03 = (rules.ruleset.keyRules ?? []).find((r) => r.id === 'KR03') as { pattern: string } | undefined;
  assert.ok(kr03, '前提：规则库含 KR03');
  assert.match('x-app-key', new RegExp(kr03.pattern), 'x-app-key 须被 KR03 模式命中');
  // 生产路径：header 值须被 hash
  const eng = createRedactionEngine(loadRedactionRules());
  const doc = { rows: [{ headers: { 'x-app-key': SEC, 'x-custom': 'ok' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const h = (doc.rows[0] as { headers: Record<string, string> }).headers;
  assert.match(h['x-app-key'], /^sha256:[0-9a-f]{8}$/, 'x-app-key 头值须 hash');
  assert.ok(!JSON.stringify(doc).includes(SEC), 'x-app-key 原值零残留');
  assert.equal(h['x-custom'], 'ok', '非敏感头名不得误伤');
});

test('复核锁⑫：转义键名与数组内字符串 JSON 均不得明文（补复核 N3）', () => {
  const S = 'ESCKEY_' + 'g'.repeat(16);
  // ① 转义键名（\u0074oken 即 token）——内联/递归路径都须识别
  const esc = '{"to\\u006ben":"' + S + '"}';
  const d1 = { pages: [{ title: esc }] };
  createRedactionEngine(loadRedactionRules()).redactDoc(d1, 'pages.json');
  assert.ok(!JSON.stringify(d1).includes(S), '转义键名形态零明文');

  // ② 数组内字符串 JSON（["{...}"]）
  const arr = '["' + JSON.stringify({ token: S }).replace(/"/g, '\\"') + '"]';
  const d2 = { pages: [{ title: arr }] };
  createRedactionEngine(loadRedactionRules()).redactDoc(d2, 'pages.json');
  assert.ok(!JSON.stringify(d2).includes(S), '数组内字符串 JSON 零明文');

  // ③ 对照：对象内字符串 JSON
  const obj = JSON.stringify({ a: JSON.stringify({ token: S }) });
  const d3 = { pages: [{ title: obj }] };
  createRedactionEngine(loadRedactionRules()).redactDoc(d3, 'pages.json');
  assert.ok(!JSON.stringify(d3).includes(S), '对象内字符串 JSON 零明文');
});

test('复核锁⑬：空/纯空白敏感值不得产出无意义指纹（补复核 N4）', () => {
  const d = { pages: [{ title: '{"token":""}' }, { title: '{"token":"   "}' }] };
  createRedactionEngine(loadRedactionRules()).redactDoc(d, 'pages.json');
  const out = JSON.stringify(d);
  assert.ok(!out.includes('sha256:e3b0c442'), '空值不得被 hash 成 sha256("") 的指纹');
  assert.equal((d.pages[0] as { title: string }).title, '{"token":""}', '空值串逐字节不变');
  assert.equal((d.pages[1] as { title: string }).title, '{"token":"   "}', '纯空白串逐字节不变');
});

test('复核锁⑭：page-states 省略原因须如实区分（不得把 blob 缺失/信封不识标成裁剪档）', () => {
  // 构造：一张快照的 struct/shot 用**旧版扁平信封** {file}（无 ref.file）→ envelope-unrecognized；
  // 另一张在裁剪档下决定不留 → crop-policy。两者 reason 必须不同。
  const runDir = makeEvidenceRun();
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const rows = fs.readFileSync(tlPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  // 把第一张快照的 struct 信封改成旧版扁平形态（无 ref.file）
  const snap = rows.find((r) => r.kind === 'snap.mark' && r.struct) as { struct: unknown } | undefined;
  assert.ok(snap, '前提：fixture 含带 struct 的快照');
  const origStruct = JSON.stringify(snap.struct);
  const legacy = JSON.parse(origStruct) as { ref?: { file?: string } };
  const fileRel = legacy.ref?.file ?? '';
  snap.struct = { file: fileRel, size: 1, format: 'struct-v0.1' }; // 扁平信封
  fs.writeFileSync(tlPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const ps = readNdjson(runDir, 'evidence/page-states.ndjson');
  const withOmit = ps.filter((r) => {
    const st = r.struct as { omittedInBundle?: boolean; reason?: string } | undefined;
    return st?.omittedInBundle === true;
  });
  assert.ok(withOmit.length > 0, '前提：存在被省略的 struct');
  for (const r of withOmit) {
    const st = r.struct as { reason?: string };
    assert.equal(st.reason, 'envelope-unrecognized', '旧版扁平信封须标 envelope-unrecognized 而非 crop-policy，实测=' + st.reason);
  }
});


test('复核锁⑮：longShot 省略原因须独立判定（不得沿用视口图 map 误标裁剪档）', () => {
  // 构造：视口图正常、struct 正常、**长图 chunk blob 缺失**（shots=rep-important，裁剪档不解释该缺失）
  const runDir = makeEvidenceRun();
  const rawDir = path.join(runDir, 'raw');
  const tlPath = path.join(rawDir, 'timeline.ndjson');
  const rows = fs.readFileSync(tlPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  // 给一张快照挂 longShot，chunk 指向不存在的 jpg
  const snap = rows.find((r) => r.kind === 'snap.mark') as Record<string, unknown> | undefined;
  assert.ok(snap, '前提：fixture 含快照');
  snap.longShot = {
    chunkCount: 1,
    chunks: [{ index: 0, y: 0, heightPx: 2000, ref: { file: 'blobs/shot/missing-full.jpg', sha256: 'b'.repeat(8), size: 10 } }],
    pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 1, oversize: false,
  };
  fs.writeFileSync(tlPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const ps = readNdjson(runDir, 'evidence/page-states.ndjson');
  const withLong = ps.filter((r) => r.longShot != null);
  assert.ok(withLong.length > 0, '前提：存在 longShot 行');
  const ls = withLong[0].longShot as { omittedInBundle?: boolean; reason?: string };
  assert.equal(ls.omittedInBundle, true, '前提：长图确实被省略');
  assert.equal(ls.reason, 'blob-missing', '长图 chunk blob 缺失须报 blob-missing 而非 crop-policy，实测=' + ls.reason);
  // 视口图仍正常引用（不受长图缺失影响）
  const sh = ps.find((r) => r.longShot != null)?.shot as { ref?: string } | undefined;
  assert.ok(sh?.ref, '视口图引用不受长图缺失影响');
});

test('复核锁⑯：pair-aware 路由的空值同样不得产出无意义指纹', () => {
  // action.submit.fields 与 struct 具名控件的 {name,value} 对：空值不得被 hash 成 sha256("")
  const S = 'PAIRSECRET_' + 'h'.repeat(16);
  const eng = createRedactionEngine(loadRedactionRules());
  const doc = {
    rows: [{
      fields: [
        { name: 'sessionid', value: '' },
        { name: 'token', value: '' },
        { name: 'password', value: '   ' },
        { name: 'token', value: S },
      ],
    }],
  };
  eng.redactDoc(doc, 'evidence/actions.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  assert.ok(!out.includes('sha256:e3b0c442'), 'pair-aware 空值不得产出 sha256("") 指纹');
  const fields = (doc.rows[0] as { fields: Array<{ name: string; value: string }> }).fields;
  assert.equal(fields[0].value, '', '空值逐字节不变');
  assert.equal(fields[1].value, '', '空值逐字节不变');
  assert.equal(fields[2].value, '   ', '纯空白值逐字节不变');
  assert.match(fields[3].value, /^sha256:[0-9a-f]{8}$/, '敏感非空值仍须脱敏');
  assert.ok(!out.includes(S), '敏感值零明文');
  // 日志不记空值命中（只记 1 条真实命中）
  assert.equal(eng.log().length, 1, '空值不得产生命中台账，实测=' + eng.log().length);
});

test('复核锁⑰：longShot 支内优先级与空 chunks 的 reason 语义固定', () => {
  const runDir = makeEvidenceRun();
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const rows = fs.readFileSync(tlPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const snaps = rows.filter((r) => r.kind === 'snap.mark') as Array<Record<string, unknown>>;
  assert.ok(snaps.length >= 2, '前提：fixture 含 ≥2 张快照');
  // 快照 A：chunk 缺 ref.file（malformed）→ envelope-unrecognized（优先于裁剪档）
  snaps[0].longShot = { chunkCount: 1, chunks: [{ index: 0, y: 0, heightPx: 2000, ref: {} }], pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 1, oversize: false };
  // 快照 B：chunks 为空数组 → 回落 crop-policy（无语义可归因）
  snaps[1].longShot = { chunkCount: 0, chunks: [], pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 1, oversize: false };
  fs.writeFileSync(tlPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const ps = readNdjson(runDir, 'evidence/page-states.ndjson');
  const reasons = ps
    .map((r) => (r.longShot as { omittedInBundle?: boolean; reason?: string } | undefined))
    .filter((l) => l?.omittedInBundle === true)
    .map((l) => l!.reason)
    .sort();
  assert.ok(reasons.length >= 2, '前提：至少两条 longShot 被省略，实测=' + reasons.length);
  assert.ok(reasons.includes('envelope-unrecognized'), 'malformed chunk（缺 ref.file）须归 envelope-unrecognized，实测=' + JSON.stringify(reasons));
  assert.ok(reasons.includes('crop-policy'), '空 chunks 须回落 crop-policy，实测=' + JSON.stringify(reasons));
});

// ============================================================ T15→T16 Contract Recovery 轮补锁（2026-09-17）
// 独立复审 NOTE 3：三个内容副本 ndjson（net-ws / body-digests / downloads）的
// `fallbackMedium:'netBody'` 接线此前**无独立回归锁**——单独移除任一接线，全部测试仍绿
// （KR11/12/13 介质面含 struct，兜底通道取 netBody 或 struct 键名规则都命中，零明文断言
// 不可观测其差异；复核实测：body-digests/net-ws 单独移除各 51/51 全绿）。
// 本锁 = 对**日志 medium 归属**的直接断言：内容副本命中必须记在 netBody 通道——
// 兜底介质声明失效（回落 struct）即失败。

test('复核锁⑱：内容副本命中按 netBody 通道归属（fallbackMedium 接线独立回归锁）', () => {
  // ① WS 帧（makeLeakProbeRun）与下载样本（makeLeakProbeRun）：内容副本命中须记 netBody
  const probeDir = makeLeakProbeRun();
  runOrganize(probeDir);
  const probeLog = readJson(probeDir, 'redaction/log.json') as { entries: Array<{ medium: string; where: string; rule: string }> };
  const wsHits = probeLog.entries.filter((e) => e.where.startsWith('evidence/net-ws.ndjson#'));
  assert.ok(wsHits.length > 0, '前提：WS 帧内容副本产生命中台账');
  assert.ok(wsHits.some((e) => e.medium === 'netBody' && /jsessionid|appsecret|client_secret/.test(e.where)), 'net-ws.ndjson 命中按 netBody 归属（fallbackMedium 接线在位），实测=' + JSON.stringify(wsHits.map((e) => e.medium)));
  assert.ok(wsHits.every((e) => e.medium !== 'struct'), 'net-ws.ndjson 命中不得落 struct 兜底通道（接线失效的特征）');
  const dlHits = probeLog.entries.filter((e) => e.where.startsWith('evidence/downloads.ndjson#'));
  assert.ok(dlHits.length > 0, '前提：下载样本内容副本产生命中台账');
  assert.ok(dlHits.some((e) => e.medium === 'netBody' && /token|appsecret|client_secret|session/.test(e.where)), 'downloads.ndjson 命中按 netBody 归属，实测=' + JSON.stringify(dlHits.map((e) => e.medium)));

  // ② body 摘要（主 fixture）：内容副本命中须记 netBody
  const runDir = makeEvidenceRun();
  runOrganize(runDir);
  const log = readJson(runDir, 'redaction/log.json') as { entries: Array<{ medium: string; where: string; rule: string }> };
  const bodyHits = log.entries.filter((e) => e.where.startsWith('evidence/body-digests.ndjson#'));
  assert.ok(bodyHits.length > 0, '前提：body 摘要内容副本产生命中台账');
  assert.ok(bodyHits.some((e) => e.medium === 'netBody' && /jsessionid|appsecret|client_secret/.test(e.where)), 'body-digests.ndjson 命中按 netBody 归属，实测=' + JSON.stringify(bodyHits.map((e) => e.medium)));
  assert.ok(bodyHits.every((e) => e.medium !== 'struct'), 'body-digests.ndjson 命中不得落 struct 兜底通道（接线失效的特征）');

  // ③ 日志自洽：entries 逐条按 medium 归集必须与 stats.byMedium 完全一致（若 stats 在证据包
  //    pass 之前被快照，本断言失败——覆盖「统计早于证据包接线」这一类错误）。
  const byMedium = (readJson(runDir, 'redaction/log.json') as { stats: { byMedium: Record<string, number> } }).stats.byMedium;
  const bodyEntries = (readJson(runDir, 'redaction/log.json') as { entries: Array<{ medium: string }> }).entries;
  const grouped: Record<string, number> = {};
  for (const e of bodyEntries) grouped[e.medium] = (grouped[e.medium] ?? 0) + 1;
  assert.deepEqual(byMedium, grouped, 'stats.byMedium 与 entries 逐条归集一致（含证据包各通道命中）');
});

