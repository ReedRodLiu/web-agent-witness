/**
 * redaction-dynamic-key.test.ts — T15 SECURITY DEFECT「dynamic user-data key redaction gap」
 * 的修复回归（2026-09-17，动态键安全轮）。
 *
 * 缺陷（修复前实测，见提交说明与 .scratch/dynkey/）：user-data JSON 中**动态/映射键**
 * （map key，如 `sessionMap[opaqueSecret] = ordinaryObject`）在 export-time redaction 后
 * 仍以**原文**进入 B 类：`digest.keys[]`（不透明串原样）、`digest.sample`（属性名），
 * 且 log 零条目——违反工单 10 介质矩阵「JSON 感知递归（键名 + 值）」与「B 类不得保留明文
 * 高危秘密」安全目标。
 *
 * 本轮同时收口的相邻 S0（同轮分诊，见 PROGRESS §1.6（S0/S1/S2 分类表））：
 *  - 裸 `key` 头名（netHeader KR01–KR05 未覆盖）→ 明文穿透；
 *  - 单引号伪 JSON `{'token':'…'}` / 无引号键 `{token:"…"}` / 百分号编码 JSON（canonical
 *    编码形态）——三者此前登记为边界，本轮实测「键锚定秘密」在其下仍可恢复 → 收口。
 *
 * 语义（本轮定案，登记于 schema 2026-09-17 末条追记）：
 *  1) 仅在 **user-data 作用域**内识别 dynamic key：对象来自 (a) 字符串内解析出的 JSON
 *     （任意深度、多层序列化），或 (b) 声明式入口（证据包 `digest.sample` 预置换名）。
 *     **schema 结构键永不参与**——行结构、struct 文档、七清单键均在作用域之外。
 *  2) 识别判据 = 键名自身命中值形态规则（VR*），或**其父容器键名命中 jsonKey 键名规则**
 *     （凭证/会话/接口密钥容器 ⇒ 其映射键按同类数据判定）。
 *  3) 命中后的表示 = **确定性指纹代理** `sha256:<sha256(原键) 前 8 位>`（复用现有指纹体系：
 *     不含原文、同键同指纹可跨介质关联、不同原键经碰撞检测绝不静默合并；mask/placeholder
 *     会引入合并风险故不用于键）。
 *  4) 同一对象重写中若两个不同原键得到同一代理名（含与既有兄弟键名碰撞）→ **fail closed**
 *     （抛错），不静默覆盖。
 *  5) provenance：log `where` 使用**脱敏后**的键段（可回查 B 类叶子），`valueFp` = 原键指纹；
 *     日志任何位置不含原键。
 *  6) 相邻收口：单引号/无引号键值对扫描（键必须命中规则才改写）；canonical 百分号编码字符串
 *     解码一层→常规管线→命中才重编码；`resolveRedactionWhere` 同步支持解码下钻。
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
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


const BASE_TS = 1788416000000;
/** 秘密（DEMO 假值；全部为无值形态可命中的不透明混合串——只有键名/上下文通道能兜底）。 */
const S1 = 'Zq7xK2mVpR4t';   // sessionMap 映射键（主例）
const S2 = 'Hm3pLd9wXc2Q';   // 同容器第二个秘密（不同原键不得合并）
const S5 = 'Bn6vRt4yUi8O';   // 多层序列化内
const K1 = 'Wq5zNc7mLk3J';   // 单引号伪 JSON 的 token 值
const K2 = 'Pv2xSf8nQa6D';   // 无引号键的 token 值
const K3 = 'Tb4rYe9uIo1P';   // 百分号编码 JSON 的 token 值
const HQ = 'Vc3kNq7zWs5L';   // 裸 `key` 头值

const fp = (v: string): string => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);
/**
 * **键位代理**（ADR-0005 §3.2）：16 hex —— 8 hex 有真实 collision 实证
 * （`K00000061514` / `K00000064653` 撞同一 surrogate），故 property identity 用更长前缀。
 * `fp()`（8 位）仍是日志 valueFp 与值指纹的形态，两者不可混用。
 */
const fpk = (v: string): string => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 16);

interface Node { [k: string]: unknown }

/** 合成 raw：身份 + net.body（动态键主例）+ WS 帧（串内/多层/单引号/无引号/编码）+ headers。 */
function makeDynRun(): string {
  const runDir = path.join(createTempDir('ac-dynk-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/console';

  // body：schema 结构同名键（page/url/method/steps/evidence，普通值，须逐字保留）+
  //       安全映射键（regionsMap.beijing，须逐字保留）+ 动态秘密键（sessionMap 下两个，
  //       外加 second 分支复用 S1 验证「同键同代理」稳定性）
  const body = JSON.stringify({
    page: { url: 'https://ignored.example/x', method: 'GET', steps: 3, evidence: 'e-1' },
    regionsMap: { beijing: { pop: 1 } },
    data: {
      sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } },
      second: { sessionMap: { [S1]: { sid: 3 } } },
    },
  });
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-dyn.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: '控制台', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) }] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');

  const page = { url, title: '' };
  const rows: Array<Record<string, unknown>> = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    {
      v: 1, seq: 4, kind: 'net.request', ts: BASE_TS + 100, recv: BASE_TS + 101, page,
      requestId: 'r1', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr',
      headers: { key: HQ, 'user-agent': 'demo' }, // 裸 `key` 头名：本轮收口（KR03 补 ^key$）
    },
    {
      v: 1, seq: 5, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body-dyn.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    // 串内 JSON object（JSON string 解码后的 dynamic key）
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{"sessionMap":{"' + S1 + '":{"sid":9}}}' } },
    // 多层序列化（2 层）内的 dynamic key
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 210, recv: BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: JSON.stringify(JSON.stringify({ sessionMap: { [S5]: {} } })) } },
    // 单引号伪 JSON（键锚定秘密）
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 220, recv: BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'token':'" + K1 + "'}" } },
    // 无引号键（双引号值 + 单引号值 + 裸值三形态）
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE_TS + 230, recv: BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{token:"' + K2 + '"}' } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE_TS + 240, recv: BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{token:' + K2 + '}' } },
    // canonical 百分号编码 JSON
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: BASE_TS + 250, recv: BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent('{"token":"' + K3 + '"}') } },
    { v: 1, seq: 12, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 12 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

const ALL_SECRETS = [S1, S2, S5, K1, K2, K3, HQ];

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

function treeHashes(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (d: string, rel: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), relPath);
      else m.set(relPath, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'));
    }
  };
  walk(dir, '');
  return m;
}

// ============================================================ 主回归：B 类零明文（修复前 FAIL）

test('dynamic-key 主回归：map key 秘密在 B 类全量零明文（digest.keys / digest.sample / log / 证据包）', () => {
  const runDir = makeDynRun();
  runOrganize(runDir);
  const analysisText = allText(path.join(runDir, 'analysis'));

  // ① 全部秘密（含三类编码变体与裸 key 头）在任何 B 类文本中零命中
  for (const s of ALL_SECRETS) {
    assert.ok(!analysisText.includes(s), 'B 类不得保留该秘密的原文/可恢复形态：' + s);
  }

  // ② 非真空：代理指纹真实入包（digest.keys 与 digest.sample 同一代理）
  const digests = fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8')
    .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as { digest: { keys: string[]; sample: Node } })[0];
  const keysText = digests.digest.keys.join('\n');
  assert.ok(keysText.includes(fpk(S1)), 'digest.keys[] 含 S1 的确定性代理（修复前为明文）');
  assert.ok(keysText.includes(fpk(S2)), 'digest.keys[] 含 S2 的确定性代理');
  assert.ok(!keysText.includes(S1) && !keysText.includes(S2), 'digest.keys[] 零明文');
  const sample = digests.digest.sample as { data: { sessionMap: Node; second: { sessionMap: Node } } };
  const smKeys = Object.keys(sample.data.sessionMap);
  assert.deepEqual(smKeys.sort(), [fpk(S1), fpk(S2)].sort(), 'digest.sample 的 sessionMap 键 = 两个代理（不同原键不得合并）');
  assert.deepEqual(Object.keys(sample.data.second.sessionMap), [fpk(S1)], '同键二次出现 → 同一代理（稳定性）');

  // ③ 日志：命中确有条目、where 可回查、日志零明文、valueFp 为原键指纹
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8')) as {
    entries: Array<{ medium: string; where: string; rule: string; action: string; valueFp: string }>;
  };
  const keyHit = log.entries.find((e) => e.where.includes('/digest/sample/') && e.where.includes(fpk(S1)));
  assert.ok(keyHit, 'dynamic key 命中须入日志（where 使用脱敏后的键段）：' + JSON.stringify(log.entries.map((e) => e.where).slice(0, 40)));
  assert.equal(keyHit.valueFp, fp(S1), 'valueFp = 原键指纹（非原键）');
  assert.equal(keyHit.action, 'hash', '键代理动作 = hash（统一指纹代理）');
  for (const e of log.entries.filter((x) => x.where.includes('/digest/sample/') || x.where.includes('/payload/text'))) {
    const v = resolveRedactionWhere(path.join(runDir, 'analysis'), e.where);
    assert.ok(v !== undefined, 'where 必须可回查（含重命名键段/串内路径）：' + e.where);
  }
  const logText = JSON.stringify(log);
  for (const s of ALL_SECRETS) assert.ok(!logText.includes(s), '日志任何位置不含原键/原值：' + s);
});

// ============================================================ 结构保护 / 安全键 / 稳定性

test('structural key 保护：schema 结构键与安全 dynamic key 逐字保留（不过度改写）', () => {
  const runDir = makeDynRun();
  runOrganize(runDir);

  // ① 归档自身 schema 结构：证据行键 / struct 文档键 未被改动
  const actions = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8').split('\n')[0]) as Node;
  for (const k of ['seq', 'ts', 'kind', 'digest']) assert.ok(k in actions, '证据行 schema 键保留：' + k);
  const stFiles = fs.readdirSync(path.join(runDir, 'analysis', 'evidence', 'structs'));
  const st = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'structs', stFiles[0]), 'utf8')) as Node;
  for (const k of ['format', 'v', 'tree', 'legend', 'landmarks']) assert.ok(k in st, 'struct 文档 schema 键保留：' + k);
  const tree = st.tree as Node;
  for (const k of ['tag', 'path', 'kids']) assert.ok(k in tree, 'struct 节点 schema 键保留：' + k);

  // ② 用户对象中的 schema 同名键（page/url/method/steps/evidence）与安全映射键（regionsMap.beijing）
  //    在非凭证容器下逐字保留
  const digests = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0]) as { digest: { keys: string[]; sample: Node } };
  const kt = digests.digest.keys.join('\n');
  for (const k of ['page', 'page.url', 'page.method', 'page.steps', 'page.evidence', 'regionsMap', 'regionsMap.beijing', 'regionsMap.beijing.pop']) {
    assert.ok(kt.includes(k), '安全键/结构同名键保留于 keys[]：' + k);
  }
  const sample = digests.digest.sample as { page: Node; regionsMap: { beijing: Node } };
  assert.deepEqual(Object.keys(sample.page), ['url', 'method', 'steps', 'evidence'], 'schema 同名用户键不改写');
  assert.ok('beijing' in sample.regionsMap, '安全映射键不改写（非凭证容器）');
});

test('determinism/只读：同 raw 两轮 organize 字节一致 + raw 逐字节只读 + 幂等（代理不再二次改写）', () => {
  const runDir = makeDynRun();
  const rawBefore = treeHashes(path.join(runDir, 'raw'));
  runOrganize(runDir);
  const first = treeHashes(path.join(runDir, 'analysis'));
  runOrganize(runDir);
  const second = treeHashes(path.join(runDir, 'analysis'));
  assert.deepEqual([...second.entries()].sort(), [...first.entries()].sort(), '两轮 analysis/ 全部文件字节一致（含代理名）');
  assert.deepEqual([...treeHashes(path.join(runDir, 'raw')).entries()].sort(), [...rawBefore.entries()].sort(), 'raw 逐字节只读');
  // 幂等：代理名已是指纹形态，二次 pass 不产生新日志条目
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8')) as { entries: Array<{ where: string }> };
  assert.ok(!log.entries.some((e) => /\/digest\/sample\/(?:data\/)?sha256:.*sha256:/.test(e.where)), '不存在「代理的代理」嵌套重写');
});

// ============================================================ 引擎级：判据 / 碰撞 / 边界

test('引擎级判据：value-form 键 / 凭证容器映射键 / 多层嵌套；安全键与结构键不动；同键同代理', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = {
    rows: [{
      payload: { text: JSON.stringify({ data: { tokenMap: { [S1]: { x: 1 } }, regionsMap: { beijing: { y: 2 } } } }) },
    }, {
      payload: { text: JSON.stringify({ deep: { nested: { sessionMap: { [S2]: {} } } } }) },
    }],
  };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  assert.ok(!out.includes(S1) && !out.includes(S2), '串内 JSON 的 dynamic key 零明文（含多层嵌套）');
  const t1 = (doc.rows as Node[])[0].payload as { text: string };
  const parsed1 = JSON.parse(t1.text) as { data: { tokenMap: Node; regionsMap: { beijing: Node } } };
  assert.deepEqual(Object.keys(parsed1.data.tokenMap), [fpk(S1)], '凭证容器（tokenMap）→ 映射键代理');
  assert.deepEqual(Object.keys(parsed1.data.regionsMap), ['beijing'], '安全容器（regionsMap）→ 键逐字保留');
  const t2 = (doc.rows as Node[])[1].payload as { text: string };
  const parsed2 = JSON.parse(t2.text) as { deep: { nested: { sessionMap: Node } } };
  assert.deepEqual(Object.keys(parsed2.deep.nested.sessionMap), [fpk(S2)], '多层嵌套中的凭证容器映射键同样代理');

  // 同键同代理：与另一处出现的 S1 代理一致
  const eng2 = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc2 = { rows: [{ sample: { sessionMap: { [S1]: {} } } }] };
  eng2.redactUserDataKeys(doc2, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  assert.ok(JSON.stringify(doc2).includes(fpk(S1)), '声明式入口（digest.sample）使用同一确定性代理');
});

test('复核锁⑲：首轮复审 4 类 BLOCK 全覆盖——嵌套容器 / 根级 / 截断与前缀 / 编码变体键位', () => {
  // 背景：首轮实现对「扁平 sessionMap[<秘密>]」有效，但复审挖出四类真实穿透（均已亲手复现）：
  //  BLOCK-1 容器链断裂（改名后下游以新键名判容器、作用域不继承）；
  //  BLOCK-2 根级/无容器信号的 map 键（判据只认值形态与直接父容器）；
  //  BLOCK-3 文本路径只处理值不处理键位（截断副本、socket.io 前缀帧）；
  //  BLOCK-4 三类编码变体只收口了键锚定的值、未收口键位。
  // 本锁 = 四类向量的直接回归（判据 = B 类零明文 + 代理在位）。
  const S = 'Rk11Zq7xT2mVp';   // 不透明秘密（≥12、字母+数字、无空白）
  const run = (label: string, doc: Node, opts: { userDataKeys?: boolean; headerKeys?: boolean; fallbackMedium?: string }): string => {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const before = JSON.stringify(doc);
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', opts);
    const after = JSON.stringify(doc);
    assert.ok(!after.includes(S), label + '：不得明文（' + after.slice(0, 160) + '）');
    assert.ok(before.includes(S), label + '：前提断言——改写前确实含秘密（防真空用例）');
    // 返回**脱敏后**的 payload 文本（改名前读取的字符串是不可变旧值，不能反映改写）
    return (doc.rows as Array<{ payload?: { text?: string } }>)[0]?.payload?.text ?? after;
  };
  const W = { userDataKeys: true, fallbackMedium: 'netBody' } as const;
  const wrap = (text: string): Node => ({ rows: [{ payload: { text } }] });

  // ① BLOCK-1：容器链（中间层非凭证键名；含 id 型映射键）
  const b1a = run('BLOCK-1a sessionMap.user-1001.<secret>', wrap(JSON.stringify({ sessionMap: { 'user-1001': { [S]: {} } } })), W);
  assert.ok(b1a.includes(fpk(S)), 'BLOCK-1a：深层代理在位');
  run('BLOCK-1b sessionMap.data.<secret>', wrap(JSON.stringify({ sessionMap: { data: { [S]: {} } } })), W);
  // ② BLOCK-2：根级 map 键（无任何容器信号）
  const b2 = run('BLOCK-2 根级 {<secret>:{}}', wrap(JSON.stringify({ [S]: { a: 1 } })), W);
  assert.ok(b2.includes(fpk(S)), 'BLOCK-2：根级代理在位');
  // ③ BLOCK-3：截断副本（键在前 200 内、值被截断）+ 非 JSON 前缀帧
  const full = JSON.stringify({ sessionMap: { [S]: { sid: 1 }, filler: 'x'.repeat(400) } });
  run('BLOCK-3a 截断副本', wrap(full.slice(0, 200)), W);
  run('BLOCK-3b socket.io 前缀', wrap('42' + JSON.stringify([{ sessionMap: { [S]: {} } }])), W);
  // ④ BLOCK-4：三类编码变体的**键位**
  run('BLOCK-4a 单引号伪 JSON 键位', wrap("{'sessionMap':{'" + S + "':{}}}"), W);
  run('BLOCK-4b 无引号键的键位', wrap('{sessionMap:{' + S + ':{}}}'), W);
  const b4c = run('BLOCK-4c 百分号编码的键位', wrap(encodeURIComponent(JSON.stringify({ sessionMap: { [S]: {} } }))), W);
  assert.ok(decodeURIComponent(b4c).includes(fpk(S)), 'BLOCK-4c：编码体解码后代理在位');
  // ⑤ 声明式入口的嵌套容器（证据包 digest.sample 形态）
  const decl: Node = { data: { sessionMap: { [S]: { sid: 9 } } } };
  const engD = createRedactionEngine(loadRedactionRules({ env: {} }));
  engD.redactUserDataKeys(decl, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  assert.ok(!JSON.stringify(decl).includes(S), '声明式入口嵌套零明文');
  assert.ok(JSON.stringify(decl).includes(fpk(S)), '声明式入口嵌套代理在位');
});

test('复核锁㉑：作用域继承的**独立**证据——非不透明 id 键在凭证容器深层仍被改名', () => {
  // 背景：`复核锁⑲` 的秘密全部是不透明串，会先被 KEY-OPAQUE 支命中——该支与作用域支的
  // **纵深冗余**使「禁用作用域继承」的变异在 ⑲ 下存活（实测 n1_no_scope_inherit SURVIVED）。
  // 本锁用**非不透明**（短纯字母数字，不满足 isOpaqueKey）的 id 键单独考验作用域继承：
  // 仅当「凭证容器作用域跨层继承」成立时，深层 id 键才被改名（无作用域时两支判据皆不命中）。
  const IDS = ['ab12', 'cd34'];   // 4 字符：不满足 isOpaqueKey（≥12）——排除不透明支的兜底
  const deep = { sessionMap: { wrapper: { [IDS[0]]: { sid: 1 }, [IDS[1]]: { sid: 2 } } } };
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = { rows: [{ payload: { text: JSON.stringify(deep) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const text = (doc.rows as Array<{ payload: { text: string } }>)[0].payload.text;
  for (const id of IDS) {
    assert.ok(!text.includes('"' + id + '"'), `凭证容器深层的 id 键须被改名（作用域继承），实测=${text}`);
    assert.ok(text.includes(fpk(id)), `id 键代理在位（${id}）`);
  }
  // 对照组：**同一 id 键置于安全容器**则不得被改名（证明改名由作用域驱动，非键名形态驱动）
  const safe = { regionsMap: { wrapper: { [IDS[0]]: { pop: 1 } } } };
  const doc2: Node = { rows: [{ payload: { text: JSON.stringify(safe) } }] };
  createRedactionEngine(loadRedactionRules({ env: {} })).redactDoc(doc2, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const text2 = (doc2.rows as Array<{ payload: { text: string } }>)[0].payload.text;
  assert.ok(text2.includes('"' + IDS[0] + '"'), '安全容器内的同一 id 键不被改名（作用域驱动，非形态驱动）');
  // 声明式入口的作用域继承（digest.sample 路径）
  const decl: Node = { wrapper: { sessionMap: { [IDS[0]]: { sid: 3 } } } };
  const eng3 = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng3.redactUserDataKeys(decl, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  assert.ok(JSON.stringify(decl).includes(fpk(IDS[0])), '声明式入口同样继承作用域（wrapper 层的 sessionMap 向下生效）');
  assert.ok(!JSON.stringify(decl).includes('"' + IDS[0] + '"'), '声明式入口深层 id 键零明文');
});

test('复核锁⑳：过度改写守卫——描述性键名与结构键不得被代理改写（复审 NOTE-2 收口）', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = {
    rows: [
      // 凭证容器内的**纯字母词标量**（记录字段名形态）：不得被改名
      { payload: { text: JSON.stringify({ token: { type: 'bearer', alg: 'HS256' } }) } },
      // 凭证容器内的纯字母词 + 对象值：仍按 map 键处理（id→记录 映射）
      { payload: { text: JSON.stringify({ sessionMap: { alpha: { sid: 1 } } }) } },
      // 安全容器中的描述键：任一形态均不得改名
      { payload: { text: JSON.stringify({ regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } } }) } },
      // 普通文本里的键值对（非凭证键）：逐字保留
      { payload: { text: '{"memo":"hello","count":2}' } },
    ],
  };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const texts = (doc.rows as Array<{ payload: { text: string } }>).map((r) => r.payload.text);
  assert.ok(texts[0].includes('"type"') && texts[0].includes('"alg"'), '凭证容器内的记录字段名（纯字母词 + 标量）不被改名');
  assert.ok(!texts[1].includes('"alpha"'), '凭证容器内的纯字母词 + 对象值仍按 map 键处理（id→记录）');
  assert.ok(texts[2].includes('"beijing"') && texts[2].includes('"shanghai"'), '安全容器内的描述键不被改名');
  assert.equal(texts[3], '{"memo":"hello","count":2}', '普通文本键值对逐字节保持');
});

test('复核锁㉒：键代理的幂等性——同一内存文档二次 pass 键名稳定、不二次哈希（护栏必要性的直接证据）', () => {
  // 背景：代理名 `sha256:<8位>` **本身满足不透明键形态**（≥12、字母+数字），若无幂等护栏
  // （REDACTED_FORM_RE 跳过）会在二次 pass 被再次判定为「不透明键」→ 二次哈希（sha256 的 sha256）。
  // 生产路径虽每轮从 raw 重新解析（实测两轮字节一致），但同内存对象二次处理是真实可达形态
  // （证据包 build 期改名 + 行 pass 的先后关系、以及未来调用方复用），故必须锁住。
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const first = JSON.stringify((doc.rows as Array<{ payload: { text: string } }>)[0].payload.text);
  const logAfterFirst = eng.log().length;
  assert.ok(first.includes(fpk(S1)) && first.includes(fpk(S2)), '首轮：两个键各自代理');
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const second = JSON.stringify((doc.rows as Array<{ payload: { text: string } }>)[0].payload.text);
  assert.equal(second, first, '二次 pass 键名逐字节稳定（无代理的代理）');
  assert.equal(eng.log().length, logAfterFirst, '二次 pass 不产生新台账（幂等护栏生效）');
  // 显式反例：代理形态字符串不得被当作「不透明键」再次改写
  assert.ok(!/sha256:[0-9a-f]{16}":\{"sha256:/.test(second), '不存在嵌套双哈希形态');
  // 声明式入口同样幂等
  const decl: Node = { sessionMap: { [S1]: { sid: 3 } } };
  const eng2 = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng2.redactUserDataKeys(decl, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const once = JSON.stringify(decl);
  eng2.redactUserDataKeys(decl, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  assert.equal(JSON.stringify(decl), once, '声明式入口二次调用键名稳定');
});

test('复核锁㉓：第二轮复审 4 类**名字位**穿透全覆盖（URL 参数名 / query 整键 / 头名 / 字段名与文本名位）', () => {
  // 背景：首轮收口覆盖了「对象键位」与「文本值位」，但**名字位**（名-值对的名、URL 参数名、
  // HTTP 头名、form/multipart/HTML 属性名）从未纳入 —— 第二轮复审据此挖出四类真实穿透（均已复现）。
  // 判据 = B 类零明文 + 代理在位；`paramKeys[].key`（键名以值形态存放）亦覆盖。
  const S = 'Rk11Zq7xT2mVp';
  const PHONE = '13911112222';
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));

  // ① URL query 参数名：整键 = 秘密 / 内嵌 map 序列化形态（编码与未编码两态）/ 无值整键
  const urls: Node = { pages: [
    { repUrl: 'https://f.local/list?' + S + '=1' },
    { repUrl: 'https://f.local/list?' + PHONE },
    { repUrl: 'https://f.local/api?data[sessionMap][' + S + ']=1' },
  ], rows: [
    { url: 'https://f.local/api?data%5BsessionMap%5D%5B' + S + '%5D=1' },
    { url: 'https://f.local/api?' + PHONE + '=1' },
  ], endpoints: [{ endpoint: '/x', paramKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] }] };
  eng.redactDoc(urls, 'pages.json');
  const urlsOut = JSON.stringify(urls);
  assert.ok(!urlsOut.includes(S) && !urlsOut.includes(PHONE), 'URL 参数名（整键/内嵌/编码三态）与 paramKeys[] 零明文：' + urlsOut.slice(0, 200));
  assert.ok(urlsOut.includes(fpk(S)) && urlsOut.includes(fpk(PHONE)), 'URL 参数名代理在位');

  // ② HTTP 头名 = 秘密（不透明串 / 手机号形态）
  const hdrs: Node = { rows: [{ headers: { [S]: 'v', [PHONE]: 'v2', 'user-agent': 'demo' } }] };
  eng.redactDoc(hdrs, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const hdrOut = JSON.stringify(hdrs);
  assert.ok(!hdrOut.includes(S) && !hdrOut.includes(PHONE), '头名键位零明文');
  assert.ok(hdrOut.includes('"user-agent"'), '安全头名不被误改');

  // ③ 字段名（name 位）+ form-urlencoded / multipart / HTML 属性名（文本名字位）
  const names: Node = { rows: [
    { kind: 'action.submit', fields: [{ name: S, value: 'ordinary' }] },
    { payload: { text: 'a=1&data%5BsessionMap%5D%5B' + S + '%5D=2' } },
    { payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + S + ']"' } },
    { payload: { text: '<div ' + S + '="v">x</div>' } },
  ] };
  eng.redactDoc(names, 'evidence/actions.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const namesOut = JSON.stringify(names);
  assert.ok(!namesOut.includes(S), '名字位（字段名/form/multipart/HTML 属性）零明文：' + namesOut.slice(0, 220));
  assert.ok(namesOut.includes(fpk(S)), '名字位代理在位');

  // ④ 过度改写守卫：名字位判定不得误伤安全名位（对照）
  const safe: Node = { rows: [
    { kind: 'action.submit', fields: [{ name: 'username', value: 'u' }, { name: 'qty', value: '2' }] },
    { payload: { text: 'a=1&regularParam=x&_csrfToken=y' } },
    { payload: { text: '<div class="a" id="b">x</div>' } },
  ] };
  eng.redactDoc(safe, 'evidence/actions.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const safeOut = JSON.stringify(safe);
  for (const k of ['username', 'qty', 'regularParam', 'class', 'id']) {
    assert.ok(safeOut.includes(k), '安全名位不被误改：' + k);
  }
});

test('复核锁㉔：分段判据的**独立**证据——整键因含 CJK 不满足不透明判据、仅内嵌片段为秘密', () => {
  // 背景：`复核锁㉓` 的 `data[sessionMap][<秘密>]` 整串**恰好也满足**不透明串判据（长度/字符集），
  // 故「禁分段判据」的变异 p6 存活（实测）。本锁用**整键必然不满足**不透明判据的形态单独考验
  // 分段支：键名含 CJK（`isOpaqueKey` 排除中日韩文字）→ 整键看似描述性，秘密只在内嵌片段。
  const SEG = 'Kk7xT2mVpR4t';   // 不透明段（≥12、字母+数字、无空白）
  const prefix = '配置';          // CJK 前缀：使整键不满足 isOpaqueKey
  const whole = prefix + '[cache][' + SEG + ']';
  // 前提断言：整键确实不满足不透明判据（长度/字母/数字/无空白/无 CJK 中，CJK 一项失败）
  assert.ok(/[\u4e00-\u9fff]/.test(whole), '前提：整键含 CJK（不满足不透明判据）');
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = { rows: [{ url: 'https://f.local/api?' + encodeURIComponent(whole) + '=1' }] };
  eng.redactDoc(doc, 'pages.json');
  const out = JSON.stringify(doc);
  assert.ok(!out.includes(SEG), '内嵌片段秘密不得明文（分段判据）：' + out);
  assert.ok(out.includes(fpk(whole)), '整键按指纹代理替换（整键语义，非仅片段替换）');
  // 对照：纯安全的分段名字位（含 CJK）不被误改
  const safe: Node = { rows: [{ url: 'https://f.local/api?' + encodeURIComponent(prefix + '[cache][base]') + '=1' }] };
  createRedactionEngine(loadRedactionRules({ env: {} })).redactDoc(safe, 'pages.json');
  assert.ok(JSON.stringify(safe).includes(encodeURIComponent(prefix + '[cache][base]')), '安全分段名位不被误改');
  // 文本名字位同样受益（form-urlencoded 形态）
  const txt: Node = { rows: [{ payload: { text: encodeURIComponent(whole) + '=1' } }] };
  createRedactionEngine(loadRedactionRules({ env: {} })).redactDoc(txt, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  assert.ok(!JSON.stringify(txt).includes(SEG), '文本名字位的分段判据同样生效');
});

test('复核锁㉕：第三轮复审 BLOCK-A–E 全覆盖（头名 provenance / query 分隔符 / 分段扩面 / 内联语法面 / 头名碰撞）', () => {
  const S3 = 'Rk11Zq7xT2mVp';
  // ① BLOCK-A：头名命中的**台账 provenance**——where 用脱敏后头名（可回查），日志不含原键
  {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ headers: { [S3]: 'v' } }] };
    eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
    const log = eng.log();
    assert.equal(log.length, 1, '头名命中须入台账');
    assert.ok(!log[0].where.includes(S3), 'where 不得含原头名（修复前泄原键）：' + log[0].where);
    assert.match(log[0].where, /headers\/sha256:[0-9a-f]{16}$/, 'where 用脱敏后头名段（键位 surrogate = 16 hex，ADR-0005 §3.2）');
    assert.equal(log[0].valueFp, fp(S3), 'valueFp = 原头名指纹');
    const dir = createTempDir('ac-dynA-');
    fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'evidence/network.ndjson'), JSON.stringify((doc.rows as Node[])[0]) + '\n', 'utf8');
    assert.ok(resolveRedactionWhere(dir, log[0].where) !== undefined, 'where 必须可回查');
  }

  // ② BLOCK-B：URL query 名分隔符扩面（`;` / `|` / `~` / 编码空白），字节形态保留
  for (const sep of [';', '|', '~', '%20']) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ url: 'https://f.local/api?a=1' + sep + S3 + '=2' }] };
    eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true });
    const out = String((doc.rows as Array<{ url: string }>)[0].url);
    assert.ok(!out.includes(S3), `分隔符 ${sep}：参数名零明文（${out}）`);
    assert.ok(out.includes(sep) && out.includes(fpk(S3)), `分隔符 ${sep}：分隔符与代理并存（${out}）`);
  }

  // ③ BLOCK-C：对象路径**分段扩面**（CJK / 空格 / 连字符前缀）
  for (const key of ['配置[' + S3 + ']', 'user map[' + S3 + ']', '配置.map.' + S3, 'x-' + S3]) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: JSON.stringify({ container: { [key]: { a: 1 } } }) } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(S3), `分段形态零明文：${key}`);
  }

  // ④ BLOCK-D：内联名字位扩展语法面（数字起始键 / 计算属性 / dataset / GraphQL / Content-ID）
  const cases: Array<[string, string]> = [
    ['数字起始键', '{sessionMap:{9' + S3 + ':{}}}'],
    ['括号键', '{' + S3 + '[a]:{}}'],
    ['dataset', "el.dataset['" + S3 + "']=1"],
    ['计算属性', "{['" + S3 + "']:1}"],
    ['GraphQL', 'query($' + S3 + ':String){x}'],
    ['Content-ID', 'Content-ID: <<' + S3 + '>>'],
  ];
  for (const [label, text] of cases) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(S3), `内联名字位零明文（${label}）`);
  }
  // 误伤守卫（行首通配吞结构的实测教训）：非键结构不得被改写
  for (const safeText of ['query($userId:String){x}', 'const x = 1; let y = 2;', 'div { color: red; font-size: 12px; }']) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: safeText } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.equal((doc.rows as Array<{ payload: { text: string } }>)[0].payload.text, safeText, '非键结构逐字节保持：' + safeText);
  }

  // ⑤ BLOCK-E：头名代理碰撞 **fail closed**（修复前静默合并、丢一个头的值）
  //
  // 【ADR-0005 §3.2 更新】改用 **16 hex** surrogate 后，历史碰撞对不再碰撞——
  // 本断言据实改写为「两段证据」：
  //   (a) 8 hex 下该对**确实**碰撞（这就是延长 surrogate 的**理由**，保留为原因断言）；
  //   (b) 16 hex 下该对**不再**碰撞（延长生效的**直接证据**）；
  //   (c) 人为构造 16 hex 层面的碰撞 → 仍必须 fail closed（检测机制未被长度改动削弱）。
  {
    const a = 'K00000061514', b = 'K00000064653';   // 真实 sha256-8 碰撞对
    assert.equal(fp(a), fp(b), '(a) 前提：该对在 8 hex 下确为同代理（延长 surrogate 的理由）');
    assert.notEqual(fpk(a), fpk(b), '(b) 16 hex 下不再碰撞（ADR-0005 §3.2 延长生效）');

    // (c) 构造 16 hex 层面的碰撞：植入「B 的键名恰好等于 A 的 16 hex 代理名」→ 必须抛错
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ headers: { [a]: 'vA', [fpk(a)]: 'vB' } }] };
    assert.throws(() => eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }),
      (err: Error) => !String(err.message).includes(a),
      '头名碰撞必须 fail closed 且错误信息不含原键');
    assert.deepEqual(Object.keys((doc.rows as Array<{ headers: Record<string, string> }>)[0].headers).sort(), [a, fpk(a)].sort(), '抛错后头集合不变（无静默合并/丢值）');
  }
});

test('复核锁㉖：第四轮复审 BLOCK-A–D 全覆盖（name 位无 value 兄弟 / queryKeys 派生视图 / URL fragment / 文本名字位语法族）', () => {
  const S4 = 'Rk11Zq7xT2mVp';
  const PH4 = '13911112222';

  // ① BLOCK-A：**name 位与 value 兄弟无关**——`action.focus`/`click` 的 `target.name`、
  //    struct 无 value 的 button/summary、landmarks[].name。同一 struct 内并置最小反例。
  {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { tree: { kids: [
      { tag: 'input', name: 'jsessionid', value: S4 },        // 有 value：pair-aware 路径
      { tag: 'button', name: S4 },                             // 无 value：第四轮 BLOCK-A
      { tag: 'summary', name: PH4 },                           // 无 value + 手机号（值位语义 → mask）
    ] } };
    eng.redactDoc(doc, 'evidence/structs/s.json', { userDataKeys: true, fallbackMedium: 'struct' });
    const out = JSON.stringify(doc);
    assert.ok(!out.includes(S4), '无 value 兄弟的 name 位零明文（修复前明文）');
    assert.ok(out.includes(fpk(S4)), '不透明名 → 指纹代理');
    assert.ok(out.includes('139****2222'), '名字是值位语义：手机号按值形态规则 mask（保持既有契约）');
  }
  // ② BLOCK-B：`pages[].urlPattern.queryKeys[]`——**真实形态是 `string[]`**（`page-classify.ts`
  //    的 `normalizeUrlPattern` 产出 `[...url.searchParams.keys()]`）；第五轮复审指出此前只覆盖
  //    `[{key}]` 自造形态属**空修**（真空锁）。本用例改用真实形态。
  {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { pages: [{ urlPattern: { queryKeys: ['data[sessionMap][' + S4 + ']', PH4, 'page'] } }] };
    eng.redactDoc(doc, 'pages.json');
    const out = JSON.stringify(doc);
    assert.ok(!out.includes(S4) && !out.includes(PH4), 'queryKeys[]（真实 string[] 形态）零明文：' + out.slice(0, 180));
    assert.ok(out.includes(fpk('data[sessionMap][' + S4 + ']')), 'queryKeys[] 整键 → 指纹代理');
    assert.ok(out.includes('"page"'), '安全 queryKey 逐字保留');
  }
  // ③ BLOCK-C：URL fragment 名字位（此前 `(#.*)?` 显式丢弃）
  for (const url of ['https://f.local/p#a=1&' + S4 + '=2', 'https://f.local/p#' + PH4, 'https://f.local/p#q=' + PH4]) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ url }] };
    eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true });
    const out = String((doc.rows as Array<{ url: string }>)[0].url);
    assert.ok(!out.includes(S4) && !out.includes(PH4), 'fragment 名字位零明文：' + out);
    assert.ok(out.includes('#'), 'fragment 界定符保留');
  }
  // ④ BLOCK-D：文本名字位语法族
  const families: Array<[string, string]> = [
    ['multipart 无引号 name=', 'Content-Disposition: form-data; name=data[sessionMap][' + S4 + ']'],
    ['filename*', "Content-Disposition: form-data; filename*=UTF-8''" + S4 + '.txt'],
    ['Content-ID 单尖括号', 'Content-ID: <' + S4 + '>'],
    ['TOML', S4 + ' = 1'],
    ['XML 元素名', '<' + S4 + '>x</' + S4 + '>'],
    ['JSON Pointer', '{"$ref":"#/' + S4 + '"}'],
    ['JSONPath', '$.data.' + S4],
    ['JS 解构', 'const {' + S4 + '} = obj'],
    ['JS 模板串', '`x${' + S4 + '}y`'],
    ['protobuf', 'string ' + S4 + ' = 1;'],
  ];
  for (const [label, text] of families) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(S4), `文本名字位语法族零明文（${label}）`);
  }
  // ⑤ 误伤守卫：语法族的保守判据不得改写派生路径串与普通文本
  const safeTexts = [
    'data.sessionMap.sha256:84a7f0bb',           // digest.keys[] 派生路径串（第四轮修复时暴露的误伤）
    '<config><timeout>30</timeout></config>',
    'title = "demo"\nport = 8080',
    'string username = 1;\nint32 age = 2;',
    'const {a, b} = obj;',
    '$.data.items[0].name',
    ':root{--main-color:red}',
    'Content-Type: text/plain; charset=utf-8',
  ];
  for (const t of safeTexts) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: t } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.equal((doc.rows as Array<{ payload: { text: string } }>)[0].payload.text, t, '保守判据不得误伤：' + t);
  }
});

test('复核锁㉗：第五轮复审 BLOCK-A–F 全覆盖（七清单名字位 / queryKeys 真形态 / 嵌套 URL / 单字符段 / 相邻语法族 / 长键）', () => {
  const S5 = 'Rk11Zq7xT2mVp';
  const PH5 = '13911112222';

  // ① BLOCK-A：**七清单承载的控件/操作名**（与证据包 `target.name` 同源）——同一属性不得
  //    在证据包被改名、在七清单却明文（第五轮复审指出的自相矛盾）。名字白名单 + action 通道补充。
  {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = {
      discovery: [{ name: S5, path: 'body>button' }],
      reportView: { buttons: { clicked: [{ names: [S5, '登录'] }] } },
      correlation: { forward: [{ actionName: S5 }] },
      endpoints: [{ triggeredBy: [{ action: S5 }, { action: '呼叫 ' + PH5 }] }],
    };
    eng.redactDoc(doc, 'coverage.json');
    const out = JSON.stringify(doc);
    assert.ok(!out.includes(S5), '七清单名字位零明文（修复前明文）：' + out.slice(0, 220));
    assert.ok(out.includes(fpk(S5)), '不透明名 → 指纹代理');
    assert.ok(out.includes('呼叫 139****2222'), 'action 通道内的手机号仍按值形态 mask（既有契约）');
    assert.ok(out.includes('"登录"'), '安全名逐字保留');
    assert.ok((eng.stats().byMedium.action ?? 0) > 0, 'action 通道记账不被名字白名单劫持');
  }

  // ② BLOCK-B：真实 `string[]` 形态（已在上方㉖ ② 用真实形态锁定）

  // ③ BLOCK-C：嵌套 URL 的内层参数名（`/redir?u=<encoded inner url>`）
  {
    const inner = 'https://f.local/api?data[sessionMap][' + S5 + ']=1';
    for (const url of ['https://f.local/redir?u=' + encodeURIComponent(inner), 'https://f.local/redir?u=' + inner]) {
      const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
      const doc: Node = { rows: [{ url }] };
      eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true });
      const out = String((doc.rows as Array<{ url: string }>)[0].url);
      assert.ok(!out.includes(S5), '嵌套 URL 内层参数名零明文：' + out);
      assert.ok(out.includes('u='), '外层参数名保留');
    }
  }

  // ④ BLOCK-D：**单字符前缀段**（`配.<S>` / `配[<S>]` / `配 <S>`）——此前 `segs.length<2` 守卫漏网；
  //    对象路径与名字值位两条路径都要覆盖。
  {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: JSON.stringify({ map: { ['配.' + S5]: { a: 1 } } }) } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(S5), '对象路径的单字符前缀段零明文');
  }
  for (const k of ['配.' + S5, '配[' + S5 + ']', '配 ' + S5]) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { endpoints: [{ triggeredBy: [{ action: k }] }] };
    eng.redactDoc(doc, 'endpoints.json');
    assert.ok(!JSON.stringify(doc).includes(S5), '名字值位的单字符前缀段零明文：' + k);
  }

  // ⑤ BLOCK-E：语法族**相邻形态**（XML 带属性/PI、CSS 条件规则、JS 名位实参、裸 form 项）
  const adjacent: Array<[string, string]> = [
    ['XML 带属性', '<' + S5 + ' id="1">x</' + S5 + '>'],
    ['XML PI', '<?' + S5 + ' data?>'],
    ['CSS @media', '@media (' + S5 + ') { }'],
    ['JS Reflect.set', "Reflect.set(obj, '" + S5 + "', 1)"],
    ['JS defineProperty', "Object.defineProperty(obj, '" + S5 + "', {})"],
    ['裸 form 项', 'a=1&' + S5],
  ];
  for (const [label, text] of adjacent) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(S5), `相邻语法族零明文（${label}）`);
  }

  // ⑥ 误伤守卫（相邻形态不得改写安全同名结构）：XML 声明、CSS 条件、JS 名位实参、安全 form 项
  const safeTexts = [
    '<?xml version="1.0"?>',
    '<config id="1"><timeout>30</timeout></config>',
    '@media (min-width: 600px) { }',
    "Reflect.set(o, 'name', 1); Object.defineProperty(o, 'id', {})",
    'a=1&page=2&q=hello',
  ];
  for (const t of safeTexts) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: t } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.equal((doc.rows as Array<{ payload: { text: string } }>)[0].payload.text, t, '相邻形态误伤守卫：' + t);
  }
});

test('复核锁㉘：第六轮复审 BLOCK-A–D 全覆盖（开放集路径/指针形态的**结构性收敛**）', () => {
  const S6 = 'Rk11Zq7xT2mVp';

  // 背景：前五轮沿「逐语法族补规则」推进，每轮都在**同族相邻形态**再发现穿透。第六轮复审的
  // A–D 四组（CJK 前缀段的内联形态 / JSON Pointer 多段 / CSS `>`·`#` 路径段 / INI section 名与
  // 带引号键）同属这一开放集，故本轮改用**结构性收敛**：路径/指针类字段与 netBody 内容副本上的
  // 「独立不透明 token」一律代理（判据 `isPathSecretToken`，比 `isOpaqueKey` 更严以防误伤描述性 id）。
  const cases: Array<[string, Node, { userDataKeys?: boolean; fallbackMedium?: string }, string]> = [
    ['A 内联 CJK 前缀段', { rows: [{ payload: { text: 'data.配.' + S6 } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, S6],
    ['B JSON Pointer 多段', { rows: [{ payload: { text: '{"$ref":"#/defs/' + S6 + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, S6],
    ['B2 指针首段', { rows: [{ payload: { text: '#/' + S6 + '/x' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, S6],
    ['C CSS 路径段（七清单）', { discovery: [{ name: 'n', path: 'body>button#' + S6 }] }, {}, S6],
    ['C2 struct 路径段', { tree: { kids: [{ tag: 'button', path: 'body>button#' + S6, name: 'ok' }] } }, { userDataKeys: true, fallbackMedium: 'struct' }, S6],
    ['D INI section 名', { rows: [{ payload: { text: '[' + S6 + ']\nkey=1' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, S6],
    ['D2 带引号键（等号形态）', { rows: [{ payload: { text: '"' + S6 + '" = 1' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, S6],
  ];
  for (const [label, doc, opts, needle] of cases) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    eng.redactDoc(doc, 'pages.json', opts);
    assert.ok(!JSON.stringify(doc).includes(needle), `开放集形态零明文（${label}）：` + JSON.stringify(doc).slice(0, 150));
  }

  // 误伤守卫（结构性收敛必须以「不破坏既有标识/契约」为界）：
  const safe: Array<[string, Node, string]> = [
    // 描述性命名的长 id（全小写 + 下划线）：路径类字段中不得被代理（否则破坏跨字段一致性与对齐链）
    ['描述性 id（路径字段）', { pages: [{ urlPattern: { path: '/item_1_title_link' } }] }, '/item_1_title_link'],
    // 百分号编码串：不得在路径字段被破坏（由 canonical 分支解码后处理）
    ['编码串（路径字段）', { pages: [{ normPath: encodeURIComponent('/a b/c') }] }, encodeURIComponent('/a b/c')],
    // 普通散文 / 业务文本（非路径类、非内容副本）：字节形态保持
    ['普通散文', { pages: [{ title: '这是一段普通说明文字 internationalization 2026' }] }, '这是一段普通说明文字 internationalization 2026'],
  ];
  for (const [label, doc, needle] of safe) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    eng.redactDoc(doc, 'pages.json');
    assert.ok(JSON.stringify(doc).includes(needle), `误伤守卫（${label}）不得被改写`);
  }
});

test('复核锁㉙：第七轮复审 BLOCK-A–C 全覆盖（按 token 让路 / 分词与判据同源 / 作用面改判据）', () => {
  const S7 = 'Rk11Zq7xT2mVp';
  const UUID7 = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

  // ① BLOCK-A：**同串内的转义序列不再淘汰整串**（此前的整串守卫 `%XX → return` 使同串其余内容
  //    全部失去保护）——改为「转义序列原样保留 + 其余 token 照常处理」。
  const escapeCases: Array<[string, string]> = [
    ['同串混入转义', 'a%20b ' + S7],
    ['INI section 名前转义', '[%20' + S7 + ']'],
    ['样本头 + 转义', 'x%2F ' + S7],
  ];
  for (const [label, text] of escapeCases) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const out = (doc.rows as Array<{ payload: { text: string } }>)[0].payload.text;
    assert.ok(!out.includes(S7), `含转义的同串零明文（${label}）：${out}`);
    assert.ok(out.includes('%'), '转义序列原样保留（不得破坏编码形态）');
    assert.ok(!/%sha256:/.test(out) && !/%[0-9A-Fa-f]{0,1}sha256:/.test(out), '不得产出坏形态（转义与代理粘连）：' + out);
  }

  // ② BLOCK-B：**分词与判据同源**——UUID 与连字符令牌在路径类字段整串判定、整体代理
  //    （此前 `[A-Za-z0-9_]{12,}` 看不见 `-`，导致「UUID 被截断成前缀 + 代理」的部分改写）。
  for (const val of ['/' + UUID7, '/' + S7 + '-suffix']) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { pages: [{ urlPattern: { path: val } }] };
    eng.redactDoc(doc, 'pages.json');
    const out = (doc.pages as Array<{ urlPattern: { path: string } }>)[0].urlPattern.path;
    assert.ok(!out.includes(UUID7) && !out.includes(S7), '路径类字段零明文：' + out);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-.*sha256:/.test(out), '不得出现部分改写（UUID 前缀残留）：' + out);
  }

  // ③ BLOCK-C：**作用面改判据**——`pagePath`/`cssPath`/`xpath`/`filePath`/`targetPath` 等
  //    未知变体（此前枚举 6 个键名，其余漏网）。
  for (const k of ['pagePath', 'cssPath', 'xpath', 'filePath', 'targetPath']) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { discovery: [{ [k]: 'body>#' + S7 }] };
    eng.redactDoc(doc, 'coverage.json');
    assert.ok(!JSON.stringify(doc).includes(S7), '路径类字段判据覆盖未知变体：' + k);
  }

  // ④ BLOCK-C2：裸 hex 在不透明位置照常代理（此前整叶 hex 守卫会使会话 id 形态漏网）；
  //    而**摘要字段**（按键名判定）仍原样保留（归档自校验值，非用户文本）。
  {
    const HEX = 'a1b2c3d4e5f60718293a4b5c';
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ payload: { text: HEX } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    assert.ok(!JSON.stringify(doc).includes(HEX), '不透明位置的裸 hex 须代理（会话 id 形态）');
  }
  {
    const HEX = 'a1b2c3d4e5f60718293a4b5c';
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ sha256: HEX }] };
    eng.redactDoc(doc, 'pages.json');
    assert.ok(JSON.stringify(doc).includes(HEX), '摘要字段（按键名判定）原样保留：' + JSON.stringify(doc));
  }

  // ⑤ 误伤守卫（第七轮收紧判据的实测依据）：机器生成的非秘密 token 不得被代理
  const machines = ['snap-00001-v.png', 'blobs/shot/snap-00002-v.png', 'item_1_title_link', 'user_profile_avatar'];
  for (const m of machines) {
    const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
    const doc: Node = { rows: [{ packPath: m }] };
    eng.redactDoc(doc, 'pages.json');
    assert.ok(JSON.stringify(doc).includes(m), '机器生成 token 不得被代理：' + m);
  }
});

test('碰撞安全：同对象内不同原键同代理（含与既有兄弟键名碰撞）→ fail closed，不静默覆盖', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  // 构造：植入「已有键恰好等于 S1 的代理名」+ S1 本身 → 重命名将撞击既有键 → 必须抛错
  const planted = { sessionMap: { [S1]: { sid: 1 }, [fpk(S1)]: { sid: 2 } } };
  assert.throws(() => eng.redactUserDataKeys(planted, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }),
    (err: Error) => {
      assert.ok(!String(err.message).includes(S1), '碰撞错误信息不得包含原键');
      return true;
    }, 'redacted-key collision 必须 fail closed');
  // 计划-应用两段式：抛错时对象必须逐字节不变（无「后写覆盖前写」的半完成状态）
  assert.deepEqual(Object.keys(planted.sessionMap).sort(), [S1, fpk(S1)].sort(), '碰撞抛错后对象结构不变');
});

test('编码变体与裸 key 头（同轮收口）：单引号 / 无引号键 / canonical 百分号编码 / headers.key 零明文', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc: Node = {
    rows: [
      { payload: { text: "{'token':'" + K1 + "'}" } },
      { payload: { text: '{token:"' + K2 + '"}' } },
      { payload: { text: encodeURIComponent('{"token":"' + K3 + '"}') } },
      // 编码体里的**值形态**秘密（手机号）：URL 编码不转义数字，故编码串正视图中可直读——
      // 值形态兜底必须在**解码后**的文本上跑（前导 `%22` 破坏 `(?<!\d)` 边界，编码串上匹配会漏网）
      { payload: { text: encodeURIComponent('{"mobile":"13800000000"}') } },
      { headers: { key: HQ } },
    ],
  };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  for (const s of [K1, K2, K3, HQ, '13800000000']) assert.ok(!out.includes(s), '编码变体/裸 key 头零明文：' + s);
  const rows = doc.rows as Array<{ payload?: { text: string }; headers?: Record<string, string> }>;
  assert.ok(rows[0].payload!.text.includes(fp(K1)), '单引号对：键锚定 → 值指纹');
  assert.ok(rows[1].payload!.text.includes(fp(K2)), '无引号键：键锚定 → 值指纹');
  assert.ok(decodeURIComponent(rows[2].payload!.text).includes(fp(K3)), '百分号编码：解码后管线命中 → 重编码保留编码形态');
  assert.ok(decodeURIComponent(rows[3].payload!.text).includes('138****0000'), '百分号编码内的值形态秘密：解码后值规则兜底 → 重编码（修复前按编码串匹配漏网）');
  assert.equal(rows[4].headers!.key, fp(HQ), '裸 key 头：KR03 补 ^key$ → hash');
});
