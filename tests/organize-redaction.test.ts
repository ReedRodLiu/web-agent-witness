/**
 * organize-redaction.test.ts — 票 15 验收测试：B 类脱敏（export-time redaction）
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（全部自造假值 DEMO_*，
 * 不引入真实凭证，工单 10 Q5 双轨纪律），断言 analysis/ 的外部可观察内容：
 *   - 四档动作（drop/placeholder/hash/mask）在 B 类各生效一例；mask 保留类型形状；
 *   - 介质矩阵：URL（netUrl）/ struct 标题 / action 标签各通道至少一例自动脱敏；
 *   - B 类全量文本按规则快照扫描，原始敏感值命中 = 0（正向对照证明该扫描可 FAIL）；
 *   - 脱敏日志三方对应（where 精确可回查 + seq）且不含原值；
 *   - 规则三件套：规则快照必落盘 + fingerprint + 用户覆盖文件生效；
 *   - review-checklist 两态（有命中 / 无命中如实形态）；suggestedFilenameRedacted 权威产出登记；
 *   - 幂等（含 redaction/ 三件）+ raw 只读。
 *
 * 定案来源：工单 10 Answer（四档/介质矩阵/规则三件套/日志三方对应）、工单 15 checklist、
 * spec §3 脱敏条、ADR-0002（capture-time 与 export-time 严格分离——本档案脱敏均为 export-time）、
 * schema CHANGELOG 工单 10 追记（index.redaction 声明字段）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { loadRedactionRules, createRedactionEngine, resolveRedactionWhere } from '../src/organize/redaction';
import { assertEvidenceReachable } from '../src/verify/evidence-reachability';
import { SECRET_KEY_RE_SOURCE } from '../src/capture/suppress';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


// ============================================================ 合成 raw 构造（仅走档案形态；敏感值全部 DEMO 假值）

const BASE_TS = 1788416000000;

/** 合成敏感值（DEMO 假值；形态真实、值虚构——工单 10 Q5 纪律：不引入真实凭证）。 */
const DEMO = {
  phone: '13800000000',
  phone2: '13911122223',
  idcard: '110101199001010011',
  email: 'zhangsanfeng@demo.example.com',
  intranetIp: '192.168.10.20',
  jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f',
  keyval: 'api_key=DEMOKEY12345678',
  privateKey: '-----BEGIN PRIVATE KEY-----DEMOPRIVBLOCK-----END PRIVATE KEY-----',
  employeeId: 'DEMO-EMP-1234',
  downloadFilename: '客户账单-13800000000.csv',
};

/** 主 fixture 页 URL：query 携带手机号 / 证件号 / 邮箱（值形态兜底通道）。 */
const URL_LIST =
  'https://demo-biz.example.com/list?mobile=' + DEMO.phone + '&idcard=' + DEMO.idcard + '&mail=' + DEMO.email;
/** 导出页 URL：内网 IP 主机 + JWT query（键名不命中 → 值形态兜底）。 */
const URL_EXPORT = 'http://' + DEMO.intranetIp + ':8080/export?jwt=' + DEMO.jwt;

interface TNode {
  tag?: string;
  t?: string;
  path?: string;
  kids?: Array<TNode | { t: string }>;
}

function divTree(nDiv: number, text: string): TNode {
  const kids: Array<TNode | { t: string }> = [];
  for (let i = 0; i < nDiv; i++) kids.push({ tag: 'div', path: `body>div:nth-of-type(${i + 1})` });
  kids.push({ t: text });
  return { tag: 'body', path: 'body', kids };
}

interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  structTitle: string;
  snapshotId: string;
  shotFile?: string;
}

function writeStruct(rawDir: string, snapshotId: string, url: string, title: string): void {
  const dir = path.join(rawDir, 'blobs', 'struct');
  fs.mkdirSync(dir, { recursive: true });
  const doc = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title,
    viewport: null, guardrails: {}, legend: {},
    tree: divTree(title.length % 3 === 0 ? 2 : 5 + title.length, 'x'.repeat(30 + title.length)),
    landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 3, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  fs.writeFileSync(path.join(dir, snapshotId + '.json'), JSON.stringify(doc), 'utf8');
}

/**
 * 主 fixture：3 个页面身份（登录 / 列表 / 导出）+ 归因链 + 视频 1 段 + 下载 1 条。
 * 敏感值分布：页 URL query（手机号/证件号/邮箱/JWT）、struct 标题（手机号/key=value/私钥块）、
 * 操作可见名（手机号）、endpoint 主机（内网 IP）、下载文件名（手机号）。
 */
function makeRedactionRun(): string {
  const runDir = path.join(createTempDir('ac-m15-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo',
    startedAt: BASE_TS,
    targetUrl: 'https://demo-biz.example.com/console',
    tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });

  const snaps: SnapSpec[] = [
    { seq: 3, ts: BASE_TS + 100, url: 'https://demo-biz.example.com/login', structTitle: '登录页', snapshotId: 'snap-00001', shotFile: 'blobs/shot/snap-00001-v.png' },
    { seq: 6, ts: BASE_TS + 300, url: URL_LIST, structTitle: '客户列表（联系 ' + DEMO.phone2 + '） ' + DEMO.keyval + ' 工号 ' + DEMO.employeeId, snapshotId: 'snap-00002', shotFile: 'blobs/shot/snap-00002-v.png' },
    { seq: 10, ts: BASE_TS + 500, url: URL_EXPORT, structTitle: '导出配置 ' + DEMO.keyval + ' ' + DEMO.privateKey, snapshotId: 'snap-00003', shotFile: 'blobs/shot/snap-00003-v.png' },
  ];

  const rows: object[] = [
    {
      v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS,
      page: { url: 'https://demo-biz.example.com/console', title: '' },
      runId: path.basename(runDir), targetUrl: 'https://demo-biz.example.com/console',
      startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo',
    },
    {
      v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 50, recv: BASE_TS + 51,
      page: { url: 'https://demo-biz.example.com/login', title: '' },
    },
  ];
  for (const s of snaps) {
    writeStruct(rawDir, s.snapshotId, s.url, s.structTitle);
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1,
      page: { url: s.url, title: '' },
      snapshotId: s.snapshotId, why: 'dom-change', important: 0,
      shot: { ref: { file: s.shotFile, sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/' + s.snapshotId + '.json', sha256: 'b'.repeat(8), size: 10 } },
    });
  }
  rows.push(
    {
      v: 1, seq: 4, kind: 'action.nav', ts: BASE_TS + 200, recv: BASE_TS + 201,
      page: { url: URL_LIST, title: '客户列表' },
    },
    {
      v: 1, seq: 7, kind: 'action.click', ts: BASE_TS + 400, recv: BASE_TS + 402,
      page: { url: URL_LIST, title: '客户列表' },
      target: { tag: 'button', name: '呼叫 ' + DEMO.phone, path: 'div>button' },
    },
    {
      v: 1, seq: 8, kind: 'net.request', ts: BASE_TS + 410, recv: BASE_TS + 411,
      page: { url: URL_LIST, title: '客户列表' },
      requestId: 'r1', url: 'http://' + DEMO.intranetIp + '/api/call?from=' + DEMO.phone,
      method: 'POST', resourceType: 'xhr',
    },
    {
      v: 1, seq: 9, kind: 'net.response', ts: BASE_TS + 420, recv: BASE_TS + 421,
      page: { url: URL_LIST, title: '客户列表' },
      requestId: 'r1', url: 'http://' + DEMO.intranetIp + '/api/call?from=' + DEMO.phone,
      resourceType: 'xhr', status: 200, statusText: 'OK',
      timing: { start: BASE_TS + 405, requestStart: BASE_TS + 406, responseStart: BASE_TS + 418, responseEnd: BASE_TS + 420 },
    },
    {
      v: 1, seq: 11, kind: 'video.seg', ts: BASE_TS + 600, recv: BASE_TS + 601,
      page: { url: URL_EXPORT, title: '' },
      seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 9000, size: 1000,
    },
    {
      v: 1, seq: 12, kind: 'download.record', ts: BASE_TS + 610, recv: BASE_TS + 611,
      page: { url: URL_EXPORT, title: '' },
      downloadId: 'd1', url: URL_EXPORT,
      suggestedFilename: DEMO.downloadFilename,
      suggestedFilenameRedacted: '客户账单-13800000000.csv',
      sourceType: 'content-disposition', state: 'finished',
      triggerSeq: 7, requestSeq: 8, size: 100, sha256: 'c'.repeat(8),
      magicBytes: '504b0304', textHeadSample: '', savedPath: null, error: null, stage: 'browser',
    },
    {
      v: 1, seq: 13, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001,
      page: { url: '', title: '' }, reason: 'float-stop', count: 13,
    },
  );
  // 下载/视频 blob 仅建占位文件（ref 可达性由票 16/19 核验，本票不依赖文件内容）
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  for (const s of snaps) if (s.shotFile) fs.writeFileSync(path.join(rawDir, s.shotFile), 'png');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'webm');

  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

/** 无命中 fixture：干净页面 + 截图 1 张 + 视频 1 段（review-checklist 无命中态）。 */
function makeCleanRunWithVisuals(): string {
  const runDir = path.join(createTempDir('ac-m15c-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  writeStruct(rawDir, 'snap-00001', 'https://fixture.local/home', '首页');
  const rows = [
    {
      v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS,
      page: { url: 'https://fixture.local/home', title: '' }, runId: path.basename(runDir),
      targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo',
    },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 50, recv: BASE_TS + 51, page: { url: 'https://fixture.local/home', title: '' } },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 100, recv: BASE_TS + 101,
      page: { url: 'https://fixture.local/home', title: '' },
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    {
      v: 1, seq: 4, kind: 'video.seg', ts: BASE_TS + 200, recv: BASE_TS + 201,
      page: { url: 'https://fixture.local/home', title: '' },
      seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 1000, size: 10,
    },
    { v: 1, seq: 5, kind: 'meta.seal', ts: BASE_TS + 1000, recv: BASE_TS + 1001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ];
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'webm');
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ============================================================ 测试侧零明文扫描（按规则快照；verify:sensitive 的 B 类半轨雏形）

function listAnalysisFiles(runDir: string): string[] {
  const root = path.join(runDir, 'analysis');
  const out: string[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), relPath);
      else out.push(relPath);
    }
  };
  if (fs.existsSync(root)) walk(root, '');
  return out.sort();
}

/** 按规则快照的值形态规则做全量文本扫描（介质无关——规则快照是本档案脱敏的唯一事实源）。 */
function scanValueRuleHits(ruleset: { valueRules: Array<{ id: string; pattern: string }> }, text: string): Array<{ rule: string; value: string }> {
  const hits: Array<{ rule: string; value: string }> = [];
  for (const r of ruleset.valueRules) {
    const re = new RegExp(r.pattern, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) != null) {
      hits.push({ rule: r.id, value: m[0] });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  return hits;
}

function scanAnalysisForOriginalValues(runDir: string): Array<{ file: string; rule: string; value: string }> {
  const { ruleset } = loadRedactionRules();
  const out: Array<{ file: string; rule: string; value: string }> = [];
  for (const rel of listAnalysisFiles(runDir)) {
    const text = fs.readFileSync(path.join(runDir, 'analysis', rel), 'utf8');
    for (const h of scanValueRuleHits(ruleset, text)) out.push({ file: rel, ...h });
  }
  return out;
}

function sha(buf: Buffer): string {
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

/**
 * 按日志 where（`<file>#<json-pointer>`）解析 B 类脱敏值。
 * 解析实现由 src 侧 `resolveRedactionWhere` 提供（**唯一实现**：票 16 起 where 还覆盖 evidence/*.ndjson，
 * ndjson 的指针约定为 `/rows/<行下标>/…`——测试与复核脚本共用同一处解析逻辑，不在测试里复制一份）。
 */
function resolveWhere(runDir: string, where: string): unknown {
  return resolveRedactionWhere(path.join(runDir, 'analysis'), where);
}

// ============================================================ 用例

test('票15 规则快照必落盘：rules.json 含 fingerprint / 介质开关 / capture 引擎同源登记', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const rulesFile = path.join(runDir, 'analysis', 'redaction', 'rules.json');
  assert.ok(fs.existsSync(rulesFile), 'run 规则快照必须落盘（工单 10 定案三件套之一）');
  const rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8'));
  assert.equal(rules.kind, 'redaction.rules-snapshot');
  assert.match(rules.rulesFingerprint, /^sha256:[0-9a-f]{8}$/, 'fingerprint = sha256 前 8 位');
  assert.ok(Array.isArray(rules.rules.keyRules) && rules.rules.keyRules.length > 0);
  assert.ok(Array.isArray(rules.rules.valueRules) && rules.rules.valueRules.length >= 8, '值形态规则 ≥ 8（VR01–VR08）');
  assert.ok(rules.rules.mediums && typeof rules.rules.mediums === 'object');
  assert.equal(rules.source.builtin, 'config/default-rules.json');
  assert.equal(rules.source.overrideApplied, false, '缺省无用户覆盖文件');
  // 同源登记（PROGRESS §3.1.2 NOTE 5）：与 capture 引擎词表（src/capture/suppress.ts）建立同源登记
  assert.ok(rules.captureEngineEquivalence, '必须登记与 capture 引擎词表的关系');
  assert.equal(rules.captureEngineEquivalence.captureSecretKeyWordlist, SECRET_KEY_RE_SOURCE, '登记词表 = capture 引擎统一秘密键词表（只读引用）');
  const kr00 = rules.rules.keyRules.find((r: { id: string }) => r.id === 'KR00');
  assert.ok(kr00, '默认库含 KR00：凭证类键名 = capture 词表同源规则');
  assert.equal(kr00.pattern, SECRET_KEY_RE_SOURCE, 'KR00 模式与 capture 引擎逐字同源');
  assert.equal(rules.captureEngineEquivalence.manifestSuppressionRulesFingerprint, null, '合成 fixture 无 capture suppression 指纹时如实记 null');
  // 术语纪律：规则快照描述 capture 引擎用 capture-time，描述本档案处理用 export-time，不得混用
  assert.ok(/export-time/.test(rules.profile));
  assert.ok(/capture-time/.test(rules.captureEngineEquivalence.note));
});

test('票15 四档动作各一例 + mask 保留类型形状（138****0000 / 192.168.*.* / 邮箱首字***/张*丰）', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const pages = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'pages.json'), 'utf8'));
  // mask：手机号前3后4（URL query 值形态兜底）
  const listPage = pages.pages.find((p: { repUrl: string }) => (p.repUrl ?? '').includes('mobile=138****0000'));
  assert.ok(listPage, 'mask 手机号保留类型形状 138****0000');
  assert.ok(listPage.repUrl.includes('idcard=<idcard>'), 'placeholder：证件号 → <idcard>（URL 内原样承载）');
  assert.ok(listPage.repUrl.includes('mail=z***@demo.example.com'), 'mask 邮箱：首字符 + *** + @域名保留');
  // mask：内网 IP 保网段（主机位）
  const exportPage = pages.pages.find((p: { repUrl: string }) => (p.repUrl ?? '').includes('192.168.*.*'));
  assert.ok(exportPage, 'mask 内网 IP 保留前两段网段 192.168.*.*');
  assert.ok(exportPage.repUrl.includes('jwt=sha256:'), 'hash：JWT query 值 → sha256:前8（同值同指纹）');
  // hash + drop：struct 标题（struct 通道）
  const listTitle = String(listPage.title);
  assert.ok(listTitle.includes('api_key=sha256:'), 'hash：自由文本内嵌 key=value 键保留值 hash（VR08）');
  assert.ok(listTitle.includes('139****2223'), 'mask：标题内手机号保留形状');
  assert.ok(listTitle.includes(DEMO.employeeId), '内置规则未覆盖的普通业务串如实保留（不过度拦截）');
  const exportTitle = String(exportPage.title);
  assert.ok(!exportTitle.includes('PRIVATE KEY'), 'drop：私钥块从 B 类删除');
  assert.ok(exportTitle.includes('api_key=sha256:'), 'drop 后其余内容仍按规则处理');
  // 同值同指纹：两个标题中同一 key=value 值 → 两条日志 valueFp 相等
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
  const kvFps = log.entries.filter((e: { rule: string }) => e.rule === 'VR08').map((e: { valueFp: string }) => e.valueFp);
  assert.ok(kvFps.length >= 2, 'VR08 至少命中两次（两个标题）');
  assert.equal(new Set(kvFps).size, 1, '同值同指纹（sha256 前 8 位）');
});

test('票15 介质矩阵：endpoint 主机（netUrl）/ 操作可见名（action）/ 标题（struct）各通道自动脱敏', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const endpoints = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'endpoints.json'), 'utf8'));
  const ep = endpoints.endpoints.find((e: { endpoint: string }) => e.endpoint.includes('192.168.*.*'));
  assert.ok(ep, 'endpoint 串内网 IP 掩码保网段（URL 文本介质）');
  assert.ok(ep.triggeredBy.length > 0 && ep.triggeredBy[0].action.includes('138****0000'), 'action 通道：触发操作可见名手机号掩码');
  const corr = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'correlation.json'), 'utf8'));
  assert.ok(corr.forward.length > 0 && corr.forward[0].actionName.includes('138****0000'), 'correlation.actionName 同通道掩码');
  assert.ok(corr.chains.length > 0 && corr.chains[0].actionName.includes('138****0000'), 'chains.actionName 同通道掩码');
  // index 概览（firstNav.url 为携带敏感 query 的页面 URL）
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.ok(index.overview.firstNav.url.includes('mobile=138****0000'), 'index.overview URL 字段过 netUrl 通道');
});

test('票15 B 类零明文扫描：analysis/ 全部文件按规则快照扫描原始敏感值命中 = 0（正向对照证明可 FAIL）', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const hits = scanAnalysisForOriginalValues(runDir);
  assert.deepEqual(hits, [], 'B 类全量文本按规则快照扫描命中必须为 0（已被处理的形态不算命中）');
  // 注入原值逐项不存在（含下载文件名与 capture 期弱预览值——票 15 权威覆盖纪律的反向面）
  const all = listAnalysisFiles(runDir).map((rel) => fs.readFileSync(path.join(runDir, 'analysis', rel), 'utf8')).join('\n');
  for (const v of [DEMO.phone, DEMO.phone2, DEMO.idcard, DEMO.email, DEMO.intranetIp, DEMO.jwt, DEMO.keyval, DEMO.privateKey, DEMO.downloadFilename]) {
    assert.ok(!all.includes(v), '原始假值不得出现在 B 类：' + v);
  }
  // 正向对照：同一扫描器对含原值文本必须命中（证明零明文断言有真实失败路径，非恒真）
  const { ruleset } = loadRedactionRules();
  const positive = scanValueRuleHits(ruleset, '联系 ' + DEMO.phone + ' 证件 ' + DEMO.idcard);
  assert.ok(positive.some((h) => h.rule === 'VR01'), '正向对照：手机号探测器命中');
  assert.ok(positive.some((h) => h.rule === 'VR02'), '正向对照：证件号探测器命中');
});

test('票15 脱敏日志三方对应：where 可解析回脱敏值 + seq 指向 A 类行 + 日志不含原值', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
  assert.equal(log.kind, 'redaction.log');
  assert.ok(log.entries.length >= 10, '本 fixture 命中应 ≥10 条');
  for (const e of log.entries) {
    assert.ok(typeof e.medium === 'string' && e.medium, '每条含 medium');
    assert.ok(typeof e.where === 'string' && /^[^#]+#\//.test(e.where), 'where = <file>#<json-pointer> 形态：' + e.where);
    assert.ok(typeof e.rule === 'string' && e.rule, '每条含 rule');
    assert.ok(['drop', 'placeholder', 'hash', 'mask'].includes(e.action), '每条含四档动作之一');
    assert.match(e.valueFp, /^sha256:[0-9a-f]{8}$/, 'valueFp = sha256 前 8 位（不含原值）');
    if (e.seq !== undefined) assert.ok(Number.isInteger(e.seq) && e.seq > 0, 'seq 指向 A 类时间线行');
  }
  // where 精确回查：解析指针得到的就是脱敏后形态（不再含原值）
  for (const e of log.entries) {
    const v = resolveWhere(runDir, e.where);
    assert.ok(typeof v === 'string', 'where 可解析到字符串叶子：' + e.where);
    assert.ok(!String(v).includes(DEMO.phone) && !String(v).includes(DEMO.idcard), '回查值已脱敏：' + e.where);
  }
  // 三方对应抽验：pages.json 列表页 repUrl 的命中 seq = 该身份代表快照行 seq（B 类 evidence 锚）
  const pages = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'pages.json'), 'utf8'));
  const listPage = pages.pages.find((p: { repUrl: string }) => (p.repUrl ?? '').includes('mobile=138****0000'));
  const urlEntries = log.entries.filter((e: { where: string }) => e.where === 'pages.json#/pages/' + pages.pages.indexOf(listPage) + '/repUrl');
  assert.ok(urlEntries.length >= 3, '列表页 repUrl 三条值形态命中（手机/证件/邮箱）');
  for (const e of urlEntries) assert.equal(e.seq, listPage.evidence[0], '日志 seq = B 类条目 evidence 锚（A 类原文 seq）');
  // 日志自身不含原值
  const logText = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8');
  for (const v of [DEMO.phone, DEMO.phone2, DEMO.idcard, DEMO.email, DEMO.intranetIp, DEMO.jwt, DEMO.privateKey]) {
    assert.ok(!logText.includes(v), '日志不含原值：' + v);
  }
});

test('票15 index.json.redaction 真实声明：{profile, rulesFile, log, mediaCoverage{textAuto[],manualReview[]}, stats} + sourceNote 诚实标注', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  const r = index.redaction;
  assert.ok(r && typeof r === 'object');
  assert.match(r.profile, /^export-time-redaction\//, 'profile 以 export-time 命名（术语纪律）');
  assert.equal(r.rulesFile, 'redaction/rules.json');
  assert.equal(r.log, 'redaction/log.json');
  assert.ok(Array.isArray(r.mediaCoverage.textAuto) && r.mediaCoverage.textAuto.length > 0);
  // textAuto 是**实际扫描过的通道**（未出现的介质不虚报，禁止静默覆盖上游标注）。
  // 票 16 修复后：本 fixture 含 `download.record` 行，其内容副本（textHeadSample /
  // suggestedFilenameRedacted）按 netBody 通道判定（工单 10 介质矩阵：网络 body 键名+值规则；
  // 修复前误落 struct 兜底，使 KR11–KR13 凭证/会话键名规则在该介质失效）→ netBody 如实出现。
  // 本 fixture 仍无 HTTP headers 行 → netHeader 不出现（「未出现的介质不列」由下一行显式锁住）。
  assert.deepEqual(
    r.mediaCoverage.textAuto,
    ['netUrl', 'netBody', 'struct', 'action'],
    'textAuto = 本档案实际过自动脱敏的文本介质通道（含下载记录内容副本的 netBody；无 headers 故不含 netHeader）',
  );
  assert.ok(!r.mediaCoverage.textAuto.includes('netHeader'), '无 headers 行 → netHeader 不虚报（未出现的介质不列）');
  const mr = r.mediaCoverage.manualReview;
  assert.ok(Array.isArray(mr) && mr.length === 2, 'manualReview 覆盖截图与视频两介质');
  const shot = mr.find((m: { medium: string }) => m.medium === 'screenshot');
  const video = mr.find((m: { medium: string }) => m.medium === 'video');
  assert.equal(shot.count, 3, '截图 3 张全部计入复核清单覆盖');
  assert.equal(shot.withHits, 2, '其中 2 张被规则命中标记');
  assert.equal(video.count, 1);
  assert.equal(video.withHits, 1);
  assert.equal(shot.checklist, 'redaction/review-checklist.md');
  assert.ok(r.stats.processed > 0 && r.stats.processed === r.stats.byAction.mask + r.stats.byAction.hash + r.stats.byAction.placeholder + r.stats.byAction.drop, 'stats 自洽');
  assert.ok(r.stats.byMedium.netUrl > 0 && r.stats.byMedium.struct > 0 && r.stats.byMedium.action > 0);
  assert.ok(/未自动脱敏|不做自动/.test(r.sourceNote), 'sourceNote 诚实标注截图/视频不做自动脱敏');
  assert.ok(/不外发/.test(r.sourceNote), 'sourceNote 诚实标注 A 类不外发（外发纪律）');
  assert.ok(/netHeader|netBody|console|storage|html/.test(r.sourceNote), 'sourceNote 如实声明本档案未涉及的文本介质（不虚报覆盖）');
  assert.ok(r.downloads && /票 ?16/.test(r.downloads.suggestedFilenameRedacted.consumer), 'suggestedFilenameRedacted 权威产出登记（消费方 = 票 16 证据包）');
});

test('票15 review-checklist 两态：命中态列出 ref + 命中上下文（时间线行 seq）；无命中态如实说明（不假装「无敏感」）', () => {
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const cl = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'review-checklist.md'), 'utf8');
  assert.ok(cl.includes('blobs/shot/snap-00002-v.png'), '命中截图 ref 进清单');
  assert.ok(cl.includes('blobs/shot/snap-00003-v.png'), '命中截图 ref 进清单');
  assert.ok(cl.includes('blobs/video/seg-00001.webm'), '视频 ref 进清单');
  assert.ok(/seq\s*6/.test(cl), '命中上下文携带时间线行 seq（snap-00002 的 seq=6）');
  assert.ok(cl.includes('VR01'), '命中规则 id 进清单');
  assert.ok(cl.includes('不做自动模糊') || cl.includes('不做自动脱敏'), '清单声明截图/视频不做自动脱敏（10 定案）');
  assert.ok(cl.includes('逐张过目') || cl.includes('逐张人工'), '全部视觉介质仍须人工过目（未列出不等于无敏感）');

  const cleanDir = makeCleanRunWithVisuals();
  runOrganize(cleanDir);
  const clean = fs.readFileSync(path.join(cleanDir, 'analysis', 'redaction', 'review-checklist.md'), 'utf8');
  assert.ok(clean.includes('blobs/shot/snap-00001-v.png'), '无命中态：截图 ref 仍如实盘点');
  assert.ok(/未命中/.test(clean), '无命中态：如实说明规则未命中');
  assert.ok(!clean.includes('VR01'), '无命中态不虚构规则命中');
  const cleanIndex = JSON.parse(fs.readFileSync(path.join(cleanDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(cleanIndex.redaction.stats.processed, 0, '无命中 run stats.processed = 0');
  assert.equal(cleanIndex.redaction.mediaCoverage.manualReview.find((m: { medium: string }) => m.medium === 'screenshot').withHits, 0);
  const cleanLog = JSON.parse(fs.readFileSync(path.join(cleanDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
  assert.deepEqual(cleanLog.entries, [], '无命中 run 日志为空数组（如实形态，仍落盘）');
});

test('票15 用户覆盖文件生效：fingerprint 变化 + 覆盖规则在 B 类命中（规则级 merge）', () => {
  const dir = createTempDir('ac-m15o-');
  const overrideFile = path.join(dir, 'my-redaction-overrides.json');
  fs.writeFileSync(overrideFile, JSON.stringify({
    valueRules: [
      { id: 'VR90', pattern: 'DEMO-EMP-[0-9]{4}', action: 'hash', mediums: ['netBody', 'netUrl', 'netHeader', 'struct', 'action', 'console', 'storage', 'html'], note: '用户扩展：内部工号' },
    ],
  }), 'utf8');
  const prev = process.env.AC_REDACTION_OVERRIDES_JSON;
  process.env.AC_REDACTION_OVERRIDES_JSON = overrideFile;
  try {
    const runDir = makeRedactionRun();
    runOrganize(runDir);
    const rules = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'rules.json'), 'utf8'));
    assert.equal(rules.source.overrideApplied, true);
    assert.equal(rules.source.overridesFile, 'my-redaction-overrides.json', '登记覆盖文件名（不含宿主绝对路径）');
    assert.ok(rules.rules.valueRules.some((r: { id: string }) => r.id === 'VR90'), '覆盖规则并入快照');
    // 无覆盖时的基线 fingerprint 必须不同（覆盖文件生效 → 指纹变化）
    const baseline = loadRedactionRules({ env: {} });
    assert.notEqual(rules.rulesFingerprint, baseline.fingerprint, '覆盖文件改变生效规则指纹');
    const pages = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'pages.json'), 'utf8'));
    const listPage = pages.pages.find((p: { repUrl: string }) => (p.repUrl ?? '').includes('mobile=138****0000'));
    assert.ok(!String(listPage.title).includes(DEMO.employeeId), '覆盖规则在 B 类命中：工号被处理');
    assert.match(String(listPage.title), /工号 sha256:[0-9a-f]{8}/, '用户规则动作 = hash 生效');
    assert.deepEqual(rules.rules.keyRules, loadRedactionRules({ env: {} }).ruleset.keyRules, '键名规则未被覆盖时保持内置（规则级 merge 语义）');
  } finally {
    if (prev === undefined) delete process.env.AC_REDACTION_OVERRIDES_JSON;
    else process.env.AC_REDACTION_OVERRIDES_JSON = prev;
  }
});

test('票15 suggestedFilenameRedacted：organize 期权威掩码产出能力（键名/值形态过 10 规则 + 占位符文件名安全化）', () => {
  const loaded = loadRedactionRules();
  const engine = createRedactionEngine(loaded);
  assert.equal(engine.redactFilename(DEMO.downloadFilename), '客户账单-138****0000.csv', '掩码保留扩展名与文件名结构');
  assert.equal(engine.redactFilename(DEMO.idcard + '.pdf'), '<idcard>.pdf', 'placeholder 按规则原样替换（掩码预览形态；落盘名映射由消费方负责）');
  assert.equal(engine.redactFilename('plain-report.csv'), 'plain-report.csv', '无命中文件名逐字保留');
  assert.equal(engine.redactFilename('data-192.168.3.5.json'), 'data-192.168.*.*.json', '内网 IP 掩码保网段');
  // 权威落点登记：当前 B 类无下载清单（不得虚构新 B 类文件），消费方 = 票 16 证据包
  const runDir = makeRedactionRun();
  runOrganize(runDir);
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(index.redaction.downloads.suggestedFilenameRedacted.authoritative, 'organize（export-time）');
  assert.match(index.redaction.downloads.suggestedFilenameRedacted.consumer, /票 ?16/);
  const all = listAnalysisFiles(runDir).map((rel) => fs.readFileSync(path.join(runDir, 'analysis', rel), 'utf8')).join('\n');
  assert.ok(!all.includes(DEMO.downloadFilename), 'raw 下载文件名原值不得进 B 类');
});

test('票15 幂等与只读：同 raw 反复整理 analysis/ 全部文件（含 redaction 三件）字节一致；raw 与 manifest 不动', () => {
  const runDir = makeRedactionRun();
  const rawBefore = snapshotTree(path.join(runDir, 'raw'));
  const manifestBefore = sha(fs.readFileSync(path.join(runDir, 'manifest.json')));

  runOrganize(runDir);
  const first = snapshotTree(path.join(runDir, 'analysis'));
  assert.ok(first.has('redaction/rules.json') && first.has('redaction/log.json') && first.has('redaction/review-checklist.md'), 'redaction 三件落盘');

  runOrganize(runDir);
  const second = snapshotTree(path.join(runDir, 'analysis'));
  assert.deepEqual([...second.keys()].sort(), [...first.keys()].sort(), '文件集合一致');
  for (const [rel, h] of first) assert.equal(second.get(rel), h, '字节一致：' + rel);

  const rawAfter = snapshotTree(path.join(runDir, 'raw'));
  assert.deepEqual([...rawAfter.keys()].sort(), [...rawBefore.keys()].sort());
  for (const [rel, h] of rawBefore) assert.equal(rawAfter.get(rel), h, 'raw 只读：' + rel);
  assert.equal(sha(fs.readFileSync(path.join(runDir, 'manifest.json'))), manifestBefore, 'organize 直调管线不改 manifest');
});

test('票15 术语纪律与规则装载：profile/注释严格 export-time；装载确定性（同输入同指纹）', () => {
  const a = loadRedactionRules({ env: {} });
  const b = loadRedactionRules({ env: {} });
  assert.equal(a.fingerprint, b.fingerprint, '同输入同指纹（无 Date.now/随机）');
  assert.equal(a.overridesFile, null, '缺省无覆盖文件');
  const engine = createRedactionEngine(a);
  // 键名规则（具名控件按键名）与匿名值形态兜底（engine 通用 pass，票 16 证据包接入时同一 pass、
  // 以 userDataKeys:true 覆盖证据副本文档；B 类六件 schema 键不适用键名规则——见 redaction.ts 注释）
  const doc: Record<string, unknown> = {
    username: '张三丰',
    password: 'Dem0!Pass',
    token: 'DEMO_token_value_123',
    nested: { realname: '欧阳锋锋' },
  };
  engine.redactDoc(doc, 'unit-test.json', { userDataKeys: true });
  assert.equal(doc.username, '张*丰', 'KR15 键名 mask：张*丰（首尾保留）');
  assert.equal(doc.password, '<password>', 'KR10 密码键 → <password>（capture 期已掩码的幂等兜底）');
  assert.equal(doc.token, 'sha256:' + crypto.createHash('sha256').update('DEMO_token_value_123').digest('hex').slice(0, 8), 'KR00 同源词表 hash');
  assert.equal((doc.nested as Record<string, unknown>).realname, '欧**锋', '嵌套对象键名规则递归生效');
});

// ============================================================ 票 16 端口核验发现的缺陷锁（2026-09-17）
// 含视频的旧 run（video.seg.path 带 raw/ 前缀，冻结前格式）会在 B 类 review-checklist.md 里
// 落出 raw/blobs/... 字面量 → 违反「ref 相对 raw/」列契约且被 E 项判为指向 raw。

test('端口锁：review-checklist.md 的 ref 须相对 raw/（无 raw/ 前缀字面量）', () => {
  const runDir = makeRedactionRun();
  // 注入一条带 raw/ 前缀的 video.seg 行（模拟冻结前格式的旧 run）
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const rows = fs.readFileSync(tlPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const seal = rows.pop()!;
  const maxSeq = Math.max(...rows.map((r) => Number(r.seq)), 0);
  rows.push({
    v: 1, seq: maxSeq + 1, kind: 'video.seg', ts: BASE_TS + 100, recv: BASE_TS + 101,
    page: { url: 'https://fixture.local/', title: '' },
    seg: 1, path: 'raw/blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 9000, size: 1000,
  });
  seal.seq = maxSeq + 2;
  seal.count = rows.length + 1;
  rows.push(seal);
  rows.sort((a, b) => Number(a.seq) - Number(b.seq));
  fs.writeFileSync(tlPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const cl = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'review-checklist.md'), 'utf8');
  // 说明性文字里的 `raw/` 允许（那是契约说明）；**具体文件路径不得带 raw/ 前缀**
  assert.ok(!/raw\/blobs\//.test(cl), '清单不得出现 raw/blobs/ 具体路径字面量（E 项会判为指向 raw）');
  assert.match(cl, /blobs\/video\/seg-00001\.webm/, '视频 ref 须按契约以相对 raw/ 的形态列出');
  // A–H 断言（含 E 项）须 PASS
  const r = assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline: tlPath });
  assert.equal(r.pass, true, 'A–H 全 PASS（E 项零 raw 实指）：' + JSON.stringify(r.checks.filter((c) => c.pass === false)));
});

test('端口锁边界：relToRaw 只剥 raw/ 前缀，非前缀子串不得误剥', () => {
  // 直接对引擎/清单构造入口施压：构造非前缀形态的 shot/video 路径，确认不被误剥
  // （复审 MUT4：去 ^ 锚后 myraw/、crawl/ 等会被误剥而无用例识破）
  const runDir = makeRedactionRun();
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const rows = fs.readFileSync(tlPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const seal = rows.pop()!;
  let seq = Math.max(...rows.map((r) => Number(r.seq)), 0);
  // 三种非前缀形态（不得误剥）+ 一种反斜杠前缀形态（应被剥）。反斜杠用 fromCharCode(92) 构造，
  // 避免源码转义把 `\b`/`\v` 变成控制字符。
  const BS = String.fromCharCode(92);
  const cases: Array<[string, string]> = [
    ['myraw/blobs/video/a.webm', 'myraw/blobs/video/a.webm'],
    ['crawl/blobs/video/b.webm', 'crawl/blobs/video/b.webm'],
    ['raw_blobs/video/c.webm', 'raw_blobs/video/c.webm'],
    ['raw' + BS + 'blobs' + BS + 'video' + BS + 'd.webm', 'blobs' + BS + 'video' + BS + 'd.webm'],
  ];
  for (const [input] of cases) {
    seq++;
    rows.push({
      v: 1, seq, kind: 'video.seg', ts: BASE_TS + 50, recv: BASE_TS + 51,
      page: { url: 'https://fixture.local/', title: '' },
      seg: seq, path: input, startMs: BASE_TS, endMs: BASE_TS + 9000, size: 1000,
    });
  }
  seal.seq = seq + 1;
  seal.count = rows.length + 1;
  rows.push(seal);
  rows.sort((a, b) => Number(a.seq) - Number(b.seq));
  fs.writeFileSync(tlPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  runOrganize(runDir);
  const cl = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'review-checklist.md'), 'utf8');
  for (const [input, expected] of cases) {
    assert.ok(cl.includes(expected), `路径须按预期呈现（${input} → ${expected}）`);
  }
  // 关键：非前缀形态不得被误剥（myraw/ 不得变成 blobs/video/a.webm）
  assert.ok(!/\|\s*blobs\/video\/a\.webm\s*\|/.test(cl), 'myraw/ 前缀不得被误剥');
  assert.ok(!/\|\s*blobs\/video\/b\.webm\s*\|/.test(cl), 'crawl/ 前缀不得被误剥');
});

// ============================================================ 缺陷最小 fixture（2026-09-17，T15→T16 Contract Recovery）
//
// 背景：票 16 证据包按票 15 头注释声明的接缝（内容副本走**同一 redactDoc pass**、按通道传
// userDataKeys / headerKeys / fallbackMedium）把 raw 行内容副本喂给本引擎。修复前（在票 15 原实现
// c9c106a 上实测）以下最小输入**明文穿透**——根因 = 工单 10「V1 实现必带」的设计缺口未在票 15 兑现：
// ① JSON 感知递归完全缺失（字符串内的 JSON 从不解析）；② 具名 pair 的兄弟 name 键名规则缺失
// （只按叶子自身键匹配）；③ KR11/KR12/KR13 介质面窄（缺 struct/action）。本锁 = 该失败形态的最小
// 复现（永久驻留本套件，不依赖票 16 实现文件）。

test('票15 缺陷最小 fixture（票16 暴露形态）：具名 pair 四态 / 串内 JSON / 截断 / 多层 / 头名靶层 / 副本通道——零明文 + 日志可回查 + 幂等', () => {
  // 语义：SESS = 会话标识、KEY = 接口密钥；两者都是**只有键名通道能兜底**的不透明随机串
  // （无任何值形态规则命中）——这正是票 15 原 fixture 缺失的对抗形态（原 fixture 的敏感值
  // 全部同时可被值形态规则命中，掩盖了键名通道的失效）。
  const SESS = 'Zq7xK2mVpR4t';
  const KEY = 'Qw3nB8sLdY6u';
  const fpOf = (v: string): string => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);
  const whereDir = createTempDir('ac-m15-min-');
  const writeNd = (rel: string, rows: Array<Record<string, unknown>>): void => {
    fs.mkdirSync(path.join(whereDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(whereDir, rel), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  };

  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  /** 脱敏前快照（阳性对照用：同一扫描器必须能在这批文本中发现原值）。 */
  const preTexts: string[] = [];

  // ① 具名 pair 四态（工单 10 介质矩阵 action 行「input.value / submit.fields：具名键名规则」
  //    + 票 15 checklist「action.input.value / submit.fields 在 B 类全量过规则（具名控件按键名…）」）
  const pair = { rows: [{ seq: 1, kind: 'action.submit', fields: [
    { name: 'jsessionid', value: SESS },
    { name: 'qty', value: '2' },
    { name: 'contact', value: '13800000000' },
    { name: 'idcard', value: DEMO.idcard },
  ] }] };
  preTexts.push(JSON.stringify(pair));
  eng.redactDoc(pair, 'evidence/actions.ndjson', { userDataKeys: true });
  writeNd('evidence/actions.ndjson', pair.rows);
  const f = (pair.rows[0].fields as Array<{ name: string; value: string }>);
  assert.equal(f[0].value, fpOf(SESS), '敏感 name + 普通形态 value：KR12 由**兄弟 name** 决定（值形态规则对随机串无命中）');
  assert.equal(f[1].value, '2', '安全 pair 不被误伤（非敏感 name + 普通值逐字节保持）');
  assert.equal(f[2].value, '138****0000', '普通 name + 敏感形态 value：值形态兜底（VR01）仍生效');
  assert.equal(f[3].value, '<idcard>', '敏感 name + 敏感 value：name 规则（KR14）优先');

  // ② 串内完整 JSON（net.ws.frame / body 副本的生产形态；工单 10 netBody 行「JSON 感知递归」）
  const ws = { rows: [
    { seq: 2, payload: { text: '{"jsessionid":"' + SESS + '","memo":"hello"}' } },
    // ③ 截断（值中途切断、无闭合引号）：截断后 JSON.parse 必失败——修复前键名规则永不生效
    { seq: 3, payload: { text: '{"jsessionid":"' + SESS.slice(0, 6) } },
    // ④ 多层序列化（内层引号逐层转义）：修复前单遍解析只见最外层
    { seq: 4, payload: { text: JSON.stringify(JSON.stringify({ token: KEY })) } },
    // 零命中字符串须逐字节保持（格式安全契约；不 re-stringify）
    { seq: 5, payload: { text: '{"memo":"hello"}' } },
  ] };
  preTexts.push(JSON.stringify(ws));
  eng.redactDoc(ws, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  writeNd('evidence/net-ws.ndjson', ws.rows);
  const wsText = JSON.stringify(ws.rows);
  assert.ok(!wsText.includes(SESS), '串内完整 JSON：会话值不得明文');
  assert.ok(!wsText.includes(SESS.slice(0, 6)), '截断形态：明文前缀不得残留（修复前原样穿透）');
  assert.ok(!wsText.includes(KEY), '多层序列化：内层凭证明文不得残留（修复前单遍只见最外层）');
  assert.equal((ws.rows[3].payload as { text: string }).text, '{"memo":"hello"}', '零命中字符串逐字节保持');
  assert.equal((ws.rows[0].payload as { text: string }).text, '{"jsessionid":"' + fpOf(SESS) + '","memo":"hello"}', '完整 JSON 命中后重编码（语义等价、确定性）');

  // ⑤ 头名靶层（net.request headers；工单 10 netHeader 行 KR01–KR05）
  const hdr = { rows: [{ seq: 6, headers: { 'x-app-key': KEY } }] };
  preTexts.push(JSON.stringify(hdr));
  eng.redactDoc(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  writeNd('evidence/network.ndjson', hdr.rows);
  assert.equal((hdr.rows[0].headers as Record<string, string>)['x-app-key'], fpOf(KEY), '头名 KR03 hash（x-app-key 为补复核 N2 登记的缺口）');

  // ⑥ 网络 body 副本通道（fallbackMedium=netBody；修复前这些键落 struct 兜底通道，KR11/12 介质面外）
  const body = { rows: [{ seq: 7, digest: { sampleText: '{"token":"' + KEY + '"}' } }] };
  preTexts.push(JSON.stringify(body));
  eng.redactDoc(body, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  writeNd('evidence/body-digests.ndjson', body.rows);
  assert.ok(!JSON.stringify(body.rows).includes(KEY), 'body 副本内凭证明文不得残留');

  // 三方对应：本 fixture 全部命中条目的 where 必须可回查且回查值无明文（修复前内联命中 where 不可解析）
  const log = eng.log();
  assert.ok(log.length >= 7, '本 fixture 命中应 ≥7 条（实测 ' + log.length + '）');
  for (const e of log) {
    const v = resolveRedactionWhere(whereDir, e.where);
    assert.ok(v !== undefined, 'where 必须可回查：' + e.where);
    assert.ok(!String(v).includes(SESS) && !String(v).includes(KEY), '回查值不得含明文：' + e.where);
  }
  assert.ok(log.some((e) => /fields\/0\/value$/.test(e.where) && e.rule === 'KR12'), 'pair 命中入日志（where 指向 pair value）');
  assert.ok(log.some((e) => /headers\/x-app-key$/.test(e.where) && e.rule === 'KR03'), '头名命中入日志');
  assert.ok(!JSON.stringify(log).includes(SESS) && !JSON.stringify(log).includes(KEY), '日志不含原值');

  // 幂等：同 doc 再跑一遍字节不变、不重复记账（capture 期指纹幂等护栏在 pair/内联路径同样生效）
  const before = JSON.stringify([pair, ws, hdr, body]);
  eng.redactDoc(pair, 'evidence/actions.ndjson', { userDataKeys: true });
  eng.redactDoc(ws, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  eng.redactDoc(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  eng.redactDoc(body, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  assert.equal(JSON.stringify([pair, ws, hdr, body]), before, '二次 pass 字节不变');
  assert.equal(eng.log().length, log.length, '二次 pass 不重复记账');

  // 阳性对照（消除恒真断言）：同一 includes 扫描器对**脱敏前**的同批文档必须命中
  // （preTexts 在 redactDoc 之前采集）——同一脚本「前命中、后零命中」的差分方证明零明文断言有区分度。
  const pre = preTexts.join('\n');
  assert.ok(pre.includes(SESS) && pre.includes(KEY), '阳性对照：脱敏前文档确实含原值（同一扫描器可发现）');
  assert.ok(!JSON.stringify([pair, ws, hdr, body]).includes(SESS) && !JSON.stringify([pair, ws, hdr, body]).includes(KEY), '阳性对照的另一半：同一扫描器对脱敏后文档零命中');
});
