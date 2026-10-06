/**
 * redaction-consumer-contract.test.ts — 票 15 → 票 16 最小消费者契约测试（2026-09-17，T15→T16 Contract Recovery）
 *
 * 目的（验收口径）：证明**票 15 的脱敏产物与引擎**向 downstream consumer 提供的 contract 真实成立，
 * 即票 16 所**合法依赖的属性**全部由本测试独立锁定。本文件**不实现、也不导入票 16 的实现**
 * （src/organize/evidence.ts / src/verify/evidence-reachability.ts 零引用）——消费者逻辑在本文件内
 * 以最小形态自行实现，保证该契约测试**独立于票 16 复杂实现存在**。
 *
 * 消费方式（与票 16 相同、即票 15 头注释声明的接缝）：raw 行内容副本 → 同一 redactDoc pass
 * （内容副本传 userDataKeys / headerKeys / fallbackMedium 通道选项）→ 产出「最小证据包」。
 * 生效规则集与 run 规则快照同源（fingerprint 相等，非复制副本）。
 *
 * 锁定的 consumer 依赖属性：
 *  P1 B 类零明文：消费者全部输出中不出现原始敏感值（含只有键名通道能兜底的不透明随机串）。
 *  P2 命中真实发生：输出含脱敏形态（sha256 指纹）+ 非敏感内容逐字节保持（不过度拦截）。
 *  P3 三方对应：引擎日志每条 where 均可回查、回查值无明文；日志与 rules.json 不含原值。
 *  P4 规则同源：消费者引擎指纹 === run 规则快照 rulesFingerprint；同源登记在快照内。
 *  P5 确定性与幂等：同输入两轮消费者输出字节一致；raw 字节级只读（A 类不变）。
 *  P6 阳性对照：同一扫描器对 raw（A 类，合法含原值）必须命中——证明零明文断言非恒真。
 *
 * 接缝纪律（PROGRESS §3.1.5 NOTE 1 / §1.4）：缺陷最小 fixture 驻留票 15 套件
 * （tests/organize-redaction.test.ts）；本文件是其 consumer-level 补充，不重复实现票 16。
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
import { loadRedactionRules, createRedactionEngine, resolveRedactionWhere, type RedactionLogEntry } from '../src/organize/redaction';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


const BASE_TS = 1788416000000;
/** 不透明随机串（无值形态规则命中——只有键名通道能兜底；票 15 原 fixture 缺失的对抗形态）。 */
const SESS = 'Zq7xK2mVpR4t';
const KEY = 'Qw3nB8sLdY6u';

/** 最小 raw run：1 个页面身份 + 票 16 暴露的失败形态行（submit pair / 串内 JSON / 截断帧 / 头名）。 */
function makeConsumerRun(): string {
  const runDir = path.join(createTempDir('ac-m15cc-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/console';
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: '控制台', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ t: 'x'.repeat(40) }] }, landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');
  const page = { url, title: '' };
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 50, recv: BASE_TS + 51, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 100, recv: BASE_TS + 101, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    {
      v: 1, seq: 4, kind: 'action.submit', ts: BASE_TS + 200, recv: BASE_TS + 201, page,
      target: { tag: 'form', name: '登录表单', path: 'body>form' },
      fields: [{ name: 'jsessionid', value: SESS }, { name: 'qty', value: '2' }],
    },
    // 生产形态 1：串内完整 JSON（WS 帧）
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: BASE_TS + 300, recv: BASE_TS + 301, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{"jsessionid":"' + SESS + '"}' } },
    // 生产形态 2：截断帧（值中途切断，JSON.parse 必失败）
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 400, recv: BASE_TS + 401, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 20, payload: { text: '{"jsessionid":"' + SESS.slice(0, 6) } },
    // 生产形态 3：请求头具名凭证键
    { v: 1, seq: 7, kind: 'net.request', ts: BASE_TS + 500, recv: BASE_TS + 501, page, requestId: 'r1', url: 'https://fixture.local/api/login', method: 'POST', resourceType: 'xhr', headers: { 'x-app-key': KEY } },
    { v: 1, seq: 8, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

interface MiniConsumerResult {
  files: Record<string, string>;
  log: RedactionLogEntry[];
  fingerprint: string;
  whereDir: string;
}

/**
 * 最小证据包消费者（本文件内自实现，勿导入票 16 实现）：从 raw 行取内容副本，
 * 按票 15 声明的接缝调同一 redactDoc pass，产出 ndjson 形态的最小包。
 */
function minimalBundleConsumer(runDir: string): MiniConsumerResult {
  const rows = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  const engine = createRedactionEngine(loadRedactionRules({ env: {} }));
  const whereDir = createTempDir('ac-m15cc-out-');
  const files: Record<string, string> = {};
  const emit = (rel: string, doc: { rows: Array<Record<string, unknown>> }): void => {
    const text = doc.rows.map((r) => JSON.stringify(r)).join('\n') + (doc.rows.length ? '\n' : '');
    fs.mkdirSync(path.join(whereDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(whereDir, rel), text, 'utf8');
    files[rel] = text;
  };

  const actions = { rows: rows.filter((r) => r.kind === 'action.submit').map((r) => ({ seq: r.seq, kind: r.kind, fields: r.fields })) };
  engine.redactDoc(actions, 'evidence/actions.ndjson', { userDataKeys: true });
  emit('evidence/actions.ndjson', actions);

  const ws = { rows: rows.filter((r) => r.kind === 'net.ws.frame').map((r) => ({ seq: r.seq, payload: r.payload })) };
  engine.redactDoc(ws, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  emit('evidence/net-ws.ndjson', ws);

  const net = { rows: rows.filter((r) => r.kind === 'net.request').map((r) => ({ seq: r.seq, headers: r.headers })) };
  engine.redactDoc(net, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  emit('evidence/network.ndjson', net);

  return { files, log: engine.log(), fingerprint: engine.fingerprint, whereDir };
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), relPath);
      else out.push(relPath);
    }
  };
  walk(dir, '');
  return out.sort();
}

function treeHashes(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const rel of listFiles(dir)) {
    m.set(rel, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex'));
  }
  return m;
}

test('15→16 契约：最小证据包消费者输出零明文（P1/P2）+ 非敏感保持 + 两轮字节一致（P5）', () => {
  const runDir = makeConsumerRun();
  runOrganize(runDir);
  const consumer = minimalBundleConsumer(runDir);
  const all = Object.values(consumer.files).join('\n');

  // P1：零明文（含只有键名通道能兜底的不透明随机串）
  assert.ok(!all.includes(SESS), 'submit pair / 串内 JSON 的会话值不得明文入包');
  assert.ok(!all.includes(KEY), '头名凭证明文不得入包');
  assert.ok(!all.includes(SESS.slice(0, 6)), '截断帧的明文前缀不得残留');

  // P2：命中真实发生（sha256 形态在位）+ 非敏感内容逐字节保持（不过度拦截）
  assert.ok(consumer.files['evidence/actions.ndjson'].includes('{"name":"qty","value":"2"}'), '安全 pair 的普通值逐字节保持');
  assert.ok(consumer.log.some((e) => /fields\/0\/value$/.test(e.where) && e.rule === 'KR12'), 'pair 命中入日志（KR12）');
  assert.ok(consumer.log.some((e) => /headers\/x-app-key$/.test(e.where) && e.rule === 'KR03'), '头名命中入日志（KR03）');

  // P5a：两轮消费者（独立引擎、独立输出目录）字节一致
  const second = minimalBundleConsumer(runDir);
  assert.deepEqual(second.files, consumer.files, '同输入两轮消费者输出字节一致');
  assert.deepEqual(second.log, consumer.log, '同输入两轮日志一致（确定性）');
});

test('15→16 契约：日志 where 三方对应 + 规则同源（P3/P4）+ raw 只读（P5b）+ 阳性对照（P6）', () => {
  const runDir = makeConsumerRun();
  const rawBefore = treeHashes(path.join(runDir, 'raw'));
  runOrganize(runDir);
  const consumer = minimalBundleConsumer(runDir);

  // P3：三方对应——日志每条 where 可回查、回查值无明文；日志不含原值
  assert.ok(consumer.log.length >= 3, '最小 fixture 命中应 ≥3 条（实测 ' + consumer.log.length + '）');
  for (const e of consumer.log) {
    const v = resolveRedactionWhere(consumer.whereDir, e.where);
    assert.ok(v !== undefined, 'where 必须可回查（修复前内联命中不可解析）：' + e.where);
    assert.ok(!String(v).includes(SESS) && !String(v).includes(KEY), '回查值不得含明文：' + e.where);
  }
  const analysisDir = path.join(runDir, 'analysis');
  const logText = fs.readFileSync(path.join(analysisDir, 'redaction', 'log.json'), 'utf8');
  const rulesText = fs.readFileSync(path.join(analysisDir, 'redaction', 'rules.json'), 'utf8');
  assert.ok(!logText.includes(SESS) && !logText.includes(KEY), '脱敏日志不含原值');
  assert.ok(!rulesText.includes(SESS) && !rulesText.includes(KEY), 'rules.json 不含运行时秘密（仅规则定义）');

  // P4：规则同源——消费者引擎指纹 === run 规则快照指纹；同源登记在快照内
  const rulesDoc = JSON.parse(rulesText) as { rulesFingerprint: string; captureEngineEquivalence: { relation: string } };
  assert.equal(consumer.fingerprint, rulesDoc.rulesFingerprint, '消费者引擎指纹 === run 规则快照指纹（同源非副本）');
  assert.equal(rulesDoc.captureEngineEquivalence.relation, 'same-source-registered');
  assert.equal(consumer.fingerprint, loadRedactionRules({ env: {} }).fingerprint, '无覆盖时 === 生效引擎指纹');

  // P5b：raw 字节级只读（organize + 消费者全程不改 A 类）
  assert.deepEqual([...treeHashes(path.join(runDir, 'raw')).entries()].sort(), [...rawBefore.entries()].sort(), 'raw 只读：字节与文件集不变');

  // P6：阳性对照——同一扫描器对 raw（A 类合法含原值）必须命中，证明零明文断言非恒真
  const rawText = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8');
  assert.ok(rawText.includes(SESS) && rawText.includes(KEY), '阳性对照：raw（A 类）原值在位——同扫描器对 analysis/ 零命中方有区分度');
  const analysisText = listFiles(analysisDir).map((rel) => fs.readFileSync(path.join(analysisDir, rel), 'utf8')).join('\n');
  assert.ok(!analysisText.includes(SESS) && !analysisText.includes(KEY), 'B 类 analysis/ 全量文本零明文（含证据包在入档路径的产物）');
});
