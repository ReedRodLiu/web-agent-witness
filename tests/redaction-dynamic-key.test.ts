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
 * 本轮同时收口的相邻 S0（同轮分诊，见 PROGRESS §1.7 分类表）：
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
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { loadRedactionRules, createRedactionEngine, resolveRedactionWhere } from '../src/organize/redaction';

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

interface Node { [k: string]: unknown }

/** 合成 raw：身份 + net.body（动态键主例）+ WS 帧（串内/多层/单引号/无引号/编码）+ headers。 */
function makeDynRun(): string {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-dynk-')), generateRunId());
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
  assert.ok(keysText.includes(fp(S1)), 'digest.keys[] 含 S1 的确定性代理（修复前为明文）');
  assert.ok(keysText.includes(fp(S2)), 'digest.keys[] 含 S2 的确定性代理');
  assert.ok(!keysText.includes(S1) && !keysText.includes(S2), 'digest.keys[] 零明文');
  const sample = digests.digest.sample as { data: { sessionMap: Node; second: { sessionMap: Node } } };
  const smKeys = Object.keys(sample.data.sessionMap);
  assert.deepEqual(smKeys.sort(), [fp(S1), fp(S2)].sort(), 'digest.sample 的 sessionMap 键 = 两个代理（不同原键不得合并）');
  assert.deepEqual(Object.keys(sample.data.second.sessionMap), [fp(S1)], '同键二次出现 → 同一代理（稳定性）');

  // ③ 日志：命中确有条目、where 可回查、日志零明文、valueFp 为原键指纹
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8')) as {
    entries: Array<{ medium: string; where: string; rule: string; action: string; valueFp: string }>;
  };
  const keyHit = log.entries.find((e) => e.where.includes('/digest/sample/') && e.where.includes(fp(S1)));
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
  assert.deepEqual(Object.keys(parsed1.data.tokenMap), [fp(S1)], '凭证容器（tokenMap）→ 映射键代理');
  assert.deepEqual(Object.keys(parsed1.data.regionsMap), ['beijing'], '安全容器（regionsMap）→ 键逐字保留');
  const t2 = (doc.rows as Node[])[1].payload as { text: string };
  const parsed2 = JSON.parse(t2.text) as { deep: { nested: { sessionMap: Node } } };
  assert.deepEqual(Object.keys(parsed2.deep.nested.sessionMap), [fp(S2)], '多层嵌套中的凭证容器映射键同样代理');

  // 同键同代理：与另一处出现的 S1 代理一致
  const eng2 = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc2 = { rows: [{ sample: { sessionMap: { [S1]: {} } } }] };
  eng2.redactUserDataKeys(doc2, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  assert.ok(JSON.stringify(doc2).includes(fp(S1)), '声明式入口（digest.sample）使用同一确定性代理');
});

test('碰撞安全：同对象内不同原键同代理（含与既有兄弟键名碰撞）→ fail closed，不静默覆盖', () => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  // 构造：植入「已有键恰好等于 S1 的代理名」+ S1 本身 → 重命名将撞击既有键 → 必须抛错
  const planted = { sessionMap: { [S1]: { sid: 1 }, [fp(S1)]: { sid: 2 } } };
  assert.throws(() => eng.redactUserDataKeys(planted, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }),
    (err: Error) => {
      assert.ok(!String(err.message).includes(S1), '碰撞错误信息不得包含原键');
      return true;
    }, 'redacted-key collision 必须 fail closed');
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
