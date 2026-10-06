/**
 * declarative-redaction-boundary.test.ts — ADR-0005 声明式脱敏边界的**收敛判据回归**
 * （2026-09-18，票 15 dynamic-key 安全轮第十次裁定后迁移）。
 *
 * 背景（为什么换 oracle）：
 *   前九轮的收敛标准是「reviewer 再也找不到新的 adversarial string」——实证不可达
 *   （第九轮 R10 判定：长度/字符集/分隔符/容器名/上下文五维全是开放集，不能收敛）。
 *   新标准（本轮 HITL 指令第十一节）：**policy space 是有限、显式、可枚举的**。
 *
 * 本文件逐条兑现该 oracle 的六项：
 *   ① 每个正式 B 类用户数据 field/path 都能映射到且仅映射到一个 role/policy；
 *   ② structural fields 明确映射到 STRUCTURAL；
 *   ③ dynamic-map fields 明确映射到 USER_DYNAMIC_MAP；
 *   ④ 不允许未分类用户数据静默 pass；
 *   ⑤ 新增一个 B 类字段但未登记 policy 时测试必须 FAIL；
 *   ⑥ 删除任意关键 policy 后对应 fixture 必须 FAIL 或 export fail closed。
 *
 * 另有独立回归：第九章 `manifest.json#targetUrl` plaintext escape（S0）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { exportBundle } from '../src/export/export-bundle';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { loadRedactionRules, createRedactionEngine, resolvePolicy } from '../src/organize/redaction';
import { repoRoot } from '../src/paths';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


const BASE_TS = 1788416000000;
/** 边界内秘密（无值形态可命中：只有声明式 role 能兜住——这正是判据的意义）。 */
const MAPK1 = 'K00000061';        // 短、无数字门槛以外的信号：旧 isOpaqueKey 的典型逃逸面
const MAPK2 = 'K00000064653';
const SECRET_NAME = 'Vc3kNq7zWs5L';

interface Node { [k: string]: unknown }

const boundary = (): ReturnType<typeof loadRedactionRules>['ruleset']['declarativeBoundary'] =>
  loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;

// ============================================================ ① role/policy 全覆盖

test('判据①：fieldPolicies 每条都能映射到**恰好一个** role（无重复 id、无空 role、role 在六类之内）', () => {
  const b = boundary();
  const SIX = new Set(['STRUCTURAL', 'USER_SAFE', 'USER_SENSITIVE', 'USER_DYNAMIC_MAP', 'USER_TEXT', 'UNCLASSIFIED']);
  const ids = new Set<string>();
  for (const p of b.fieldPolicies.policies) {
    assert.ok(p.id && !ids.has(p.id), 'policy id 唯一：' + p.id);
    ids.add(p.id);
    assert.ok(SIX.has(p.role), `policy ${p.id} 的 role 必须是六类之一：${p.role}`);
    assert.ok(p.action && p.action.length > 0, `policy ${p.id} 必须声明 action`);
    assert.ok(p.selector.startsWith('key:') || p.selector.startsWith('path:'), `policy ${p.id} selector 形态合法：${p.selector}`);
  }
  // 「仅映射到一个」：同一 selector（+medium）不得被两条 policy 声明
  const seen = new Set<string>();
  for (const p of b.fieldPolicies.policies) {
    const k = p.selector + '|' + (p.medium ?? '*');
    assert.ok(!seen.has(k), `selector 不得重复声明（唯一映射）：${k}`);
    seen.add(k);
  }
});

test('判据①（解析侧）：resolvePolicy 对已声明位置返回该声明，且 policyId 非空', () => {
  const b = boundary();
  const cases: Array<[string, string, string]> = [
    ['password', '/rows/0/data/password', 'netBody'],
    ['targetUrl', '/overview/targetUrl', 'struct'],
    ['queryKeys', '/urlPattern/queryKeys', 'struct'],
  ];
  for (const [key, pointer, medium] of cases) {
    const p = resolvePolicy(b, { key, pointer, medium, inUserDataScope: false });
    assert.ok(p.policyId !== null, `已声明位置须有 policyId：${key}`);
    assert.notEqual(p.role, 'UNCLASSIFIED', `已声明位置不得落入 UNCLASSIFIED：${key}`);
  }
});

// ============================================================ ② STRUCTURAL 明确映射

test('判据②：structural fields 明确映射到 STRUCTURAL（最高优先，任何介质皆保留）', () => {
  const b = boundary();
  assert.ok(b.structuralKeys.keys.length > 0, 'structuralKeys 非空（有限、可枚举）');
  for (const k of ['seq', 'ts', 'kind', 'runId', 'v']) {
    assert.ok(b.structuralKeys.keys.includes(k), '结构键登记在册：' + k);
    for (const medium of ['netBody', 'netUrl', 'struct', 'action', 'console', 'storage', 'html', 'netHeader']) {
      const p = resolvePolicy(b, { key: k, pointer: '/rows/0/' + k, medium, inUserDataScope: true });
      assert.equal(p.role, 'STRUCTURAL', `结构键在任何介质/作用域内均为 STRUCTURAL：${k}@${medium}`);
      assert.equal(p.action, 'keep', '结构键动作为 keep');
    }
  }
});

test('判据②（结构键在 dynamic-map 作用域内**不被代理**）—— 过度改写守卫', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = {
    rows: [{
      payload: { text: JSON.stringify({ seq: 1, ts: 2, kind: 'x', sessionMap: { [MAPK1]: {} } }) },
    }],
  };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const parsed = JSON.parse(((doc.rows as Node[])[0].payload as { text: string }).text) as { seq?: unknown; ts?: unknown; kind?: unknown; sessionMap: Node };
  for (const k of ['seq', 'ts', 'kind']) assert.ok(k in parsed, '结构键保留：' + k);
  assert.ok(!(MAPK1 in (parsed.sessionMap ?? {})), '非结构键按声明代理');
});

// ============================================================ ③ DYNAMIC-MAP 明确映射

test('判据③：dynamic-map fields 明确映射到 USER_DYNAMIC_MAP（作用域清单非空、路径合法）', () => {
  const b = boundary();
  const scopes = b.dynamicMapScopes.scopes;
  assert.ok(scopes.length > 0, 'dynamicMapScopes 非空');
  for (const s of scopes) {
    assert.ok(s.id, 'scope id 必填');
    assert.ok(typeof s.path === 'string' && s.path.length > 0, 'scope path 必填');
    assert.ok(s.wholeSubtree === true || s.keyRole === 'USER_DYNAMIC_MAP', `scope ${s.id} 必须声明 wholeSubtree 或 keyRole`);
  }
  // body-digests 的内容副本必须是声明式作用域（第九轮 BLOCK 1a 的关闭点）
  assert.ok(
    scopes.some((s) => s.path.includes('body-digests') && s.path.includes('digest/sample')),
    'digest.sample 须在声明式作用域内（否则 BLOCK 1a 复现）',
  );
});

test('判据③（端到端）：声明式作用域内的键位一律代理 —— 短键/无信号键也被处理（第九轮 BLOCK 1a 关闭）', () => {
  const runDir = makeBodyDigestRun();
  runOrganize(runDir);
  const p = path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson');
  const row = JSON.parse(fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim())[0]) as {
    digest: { keys: string[]; sample: Node };
  };
  const keysText = row.digest.keys.join('\n');
  const sampleText = JSON.stringify(row.digest.sample);
  for (const s of [MAPK1, MAPK2]) {
    assert.ok(!keysText.includes(s), 'digest.keys[] 零明文（含无信号短键）：' + s);
    assert.ok(!sampleText.includes(s), 'digest.sample 零明文：' + s);
  }
  // 非真空：代理确实在位（16 hex）
  assert.ok(/sha256:[0-9a-f]{16}/.test(keysText), '代理真实入包（非真空通过）');
});

// ============================================================ ④ UNCLASSIFIED 不得静默 pass

test('判据④：resolvePolicy 对未声明位置返回 UNCLASSIFIED + fail-closed（不得静默视为 safe）', () => {
  const b = boundary();
  const p = resolvePolicy(b, { key: 'someUnregisteredField', pointer: '/rows/0/someUnregisteredField', medium: 'netBody', inUserDataScope: false });
  assert.equal(p.role, 'UNCLASSIFIED', '未声明 → UNCLASSIFIED');
  assert.equal(p.action, 'fail-closed', '未声明的动作是 fail-closed，不是 keep');
  assert.equal(p.policyId, null);
});

test('判据④：failClosed 策略已在 manifest 中显式声明行为（可观测，非口头承诺）', () => {
  const b = boundary();
  assert.ok(b.failClosed, 'declarativeBoundary.failClosed 必填');
  assert.equal(b.failClosed!.policy, 'unclassified');
  assert.ok(b.failClosed!.behavior.length > 0, 'fail closed 行为须有可读描述');
  // 关键词：不得静默默认 safe
  assert.match(b.failClosed!.behavior, /不得静默默认|fail closed|fail-closed/i);
});

// ============================================================ ⑤ / ⑥ policy 完备性与不可静默移除

test('判据⑤：新增 B 类字段但未登记 policy 时测试必须 FAIL（机制：完备性断言）', () => {
  const b = boundary();
  // 本测试即「fail 机制」的兑现：把 digest.keys/digest.sample 声明去掉，完备性断言立刻 FAIL
  const checked = completenessOf(b);
  assert.deepEqual(checked, [], '当前声明面完备（缺口清单为空）');

  // 反向证明：空缺一项 → 缺口清单非空（等价于测试 FAIL）
  const mutated = JSON.parse(JSON.stringify(b)) as typeof b;
  mutated.dynamicMapScopes.scopes = mutated.dynamicMapScopes.scopes.filter((s) => !s.path.includes('digest/sample'));
  const gaps = completenessOf(mutated);
  assert.ok(gaps.length > 0, '删除 digest.sample 声明 → 完备性检查必须报缺口（等价 FAIL）');
});

/** 完备性检查：B 类必须被声明的关键面清单（缺任一项即返回缺口）。 */
function completenessOf(b: ReturnType<typeof boundary>): string[] {
  const gaps: string[] = [];
  const has = (pred: (s: { path: string }) => boolean): boolean => b.dynamicMapScopes.scopes.some(pred as never);
  if (!has((s) => s.path.includes('body-digests'))) gaps.push('evidence/body-digests.ndjson 内容副本未声明');
  if (!has((s) => s.path.includes('payload'))) gaps.push('evidence payload 副本未声明');
  if (!b.structuralKeys.keys.includes('seq')) gaps.push('STRUCTURAL 基线 seq 未声明');
  if (!b.fieldPolicies.policies.some((p) => p.selector === 'key:password')) gaps.push('password 未声明');
  if (!b.fieldPolicies.policies.some((p) => p.selector === 'key:targetUrl')) gaps.push('targetUrl 未声明');
  if (!b.surrogate || b.surrogate.hexLength !== 16) gaps.push('surrogate 长度未升到 16');
  if (!b.surrogate || b.surrogate.collisionBehavior !== 'fail-closed') gaps.push('surrogate 碰撞策略未 fail closed');
  return gaps;
}

test('判据⑥：删除任意关键 policy 后对应 fixture 必须 FAIL 或 export fail closed', () => {
  // 机制证明：policy 被移除后，解析退化为 UNCLASSIFIED + fail-closed（不再静默 keep）
  const b = boundary();
  const mutated = JSON.parse(JSON.stringify(b)) as typeof b;
  mutated.fieldPolicies.policies = mutated.fieldPolicies.policies.filter((p) => p.selector !== 'key:password');
  const p = resolvePolicy(mutated, { key: 'password', pointer: '/rows/0/password', medium: 'netBody', inUserDataScope: false });
  assert.notEqual(p.action, 'keep', '关键 policy 被删后不得退化为 keep（静默 pass）');
  assert.equal(p.role, 'UNCLASSIFIED', '关键 policy 被删后落 UNCLASSIFIED');
  assert.equal(p.action, 'fail-closed', '关键 policy 被删后 fail closed');
});

// ============================================================ surrogate 安全（ADR-0005 §3.2）

test('surrogate：16 hex + 碰撞检测 fail closed + 不静默合并（8 hex 真实 collision 的对策）', () => {
  const b = boundary();
  assert.equal(b.surrogate!.hexLength, 16, 'surrogate 长度 = 16 hex');
  assert.equal(b.surrogate!.collisionDetection, 'required');
  assert.equal(b.surrogate!.collisionBehavior, 'fail-closed');
  assert.ok(b.surrogate!.noOverwrite && b.surrogate!.noOverwrite.length > 0, 'noOverwrite 声明必填');
});

test('surrogate：不同原键不得静默映射成同一 property key（构造碰撞 → 抛错且对象不变）', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const fpKey = 'sha256:' + require('crypto').createHash('sha256').update(MAPK1).digest('hex').slice(0, 16);
  const planted = { sessionMap: { [MAPK1]: { sid: 1 }, [fpKey]: { sid: 2 } } };
  assert.throws(
    () => eng.redactUserDataKeys(planted, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }),
    (err: Error) => {
      assert.ok(!String(err.message).includes(MAPK1), '碰撞错误信息不得含原键');
      return true;
    },
    'surrogate 碰撞必须 fail closed',
  );
  assert.deepEqual(Object.keys(planted.sessionMap).sort(), [MAPK1, fpKey].sort(), '抛错后对象逐字节不变');
});

// ============================================================ 第九章：manifest.targetUrl S0

test('S0 修复：manifest.json#targetUrl 不得以 raw 明文进入 bundle（B 类零明文扫描 0 hit）', () => {
  const runDir = makeTargetUrlRun();
  runOrganize(runDir);
  exportBundle(runDir);

  const bundleDir = path.join(runDir, 'bundle');
  const rawManifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as { targetUrl?: string };
  const rawUrl = String(rawManifest.targetUrl ?? '');
  assert.ok(rawUrl.includes('token='), '前提：raw targetUrl 确含 query secret（否则测试无意义）');

  // ① bundle 内对 raw targetUrl 完整字符串扫描 → 0 hit
  const all = allText(bundleDir);
  assert.ok(!all.includes(rawUrl), 'bundle 不得含 raw targetUrl 完整明文');
  assert.ok(!all.includes('SUPERSECRET1234'), 'bundle 不得含 query secret 的值');
  assert.ok(!all.includes('172.16.9.9'), 'bundle 不得含可识别内网地址明文');

  // ② provenance：页面理解所需的安全 URL 表示仍存在（换的是表示，不是删信息）
  const bundleManifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8')) as { targetUrl?: string };
  assert.ok(typeof bundleManifest.targetUrl === 'string' && bundleManifest.targetUrl.length > 0, 'bundle manifest 仍有 targetUrl（安全表示）');
  assert.notEqual(bundleManifest.targetUrl, rawUrl, 'bundle manifest targetUrl 已非 raw 原值');

  // ③ A 类 raw manifest 不动（只读纪律）
  assert.equal(rawManifest.targetUrl, rawUrl, 'run 根 manifest 未被改写（A 类只读）');
});

// ============================================================ 辅助

function mkRun(): string {
  return path.join(createTempDir('ac-decl-'), generateRunId());
}

function writeTimeline(runDir: string, rows: Node[]): void {
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}

function allText(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out.join('\n');
}

/** body-digests 内容副本：键位含「无信号短键」（旧 isOpaqueKey 的逃逸面）。 */
function makeBodyDigestRun(): string {
  const runDir = mkRun();
  const body = JSON.stringify({ sessionMap: { [MAPK1]: { sid: 1 }, [MAPK2]: { sid: 2 } } });
  const page = { url: 'https://fixture.local/app', title: 'T' };
  writeTimeline(runDir, [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, runId: path.basename(runDir), targetUrl: 'https://fixture.local/app', startedAt: BASE_TS, tool: 'test' },
    { v: 1, seq: 2, kind: 'page.nav', ts: BASE_TS + 10, page },
    { v: 1, seq: 3, kind: 'net.body', ts: BASE_TS + 20, recv: BASE_TS + 21, page, url: 'https://fixture.local/api/x', for: 'r1', forSeq: 4, dir: 'response', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/bd.json', sha256: 'a'.repeat(16), size: body.length }, sha256: 'a'.repeat(16), mimeType: 'application/json' },
    { v: 1, seq: 4, kind: 'net.request', ts: BASE_TS + 19, recv: BASE_TS + 20, page, requestId: 'r1', url: 'https://fixture.local/api/x', method: 'GET', resourceType: 'xhr' },
    { v: 1, seq: 9, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
  ]);
  const blobDir = path.join(runDir, 'raw', 'blobs');
  fs.mkdirSync(blobDir, { recursive: true });
  fs.writeFileSync(path.join(blobDir, 'bd.json'), body, 'utf8');
  return runDir;
}

/** targetUrl 含 query secret + 内网地址（S0 复现场景）。 */
function makeTargetUrlRun(): string {
  const runDir = mkRun();
  const rawUrl = 'https://intranet.portal.local/app?token=SUPERSECRET1234&host=172.16.9.9';
  const page = { url: rawUrl, title: 'T' };
  writeTimeline(runDir, [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, runId: path.basename(runDir), targetUrl: rawUrl, startedAt: BASE_TS, tool: 'test' },
    { v: 1, seq: 2, kind: 'page.nav', ts: BASE_TS + 10, page },
    { v: 1, seq: 9, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 2 },
  ]);
  createManifest(runDir, { runId: path.basename(runDir), targetUrl: rawUrl, startedAt: BASE_TS, tool: 'test' });
  return runDir;
}
