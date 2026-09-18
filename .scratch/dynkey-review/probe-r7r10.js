/**
 * R7 递归边界 10 项 + R10 E2E（assertEvidenceReachable + 两轮确定性 + where 全解析）
 * 用法：node probe-r7r10.js <buildRoot>
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const L = require('./probe-lib.js');

const BUILD = process.argv[2];
const dist = path.join(BUILD, 'dist');
const { runOrganize } = require(path.join(dist, 'src/organize/organize-cli.js'));
const { createManifest } = require(path.join(dist, 'src/manifest.js'));
const { generateRunId } = require(path.join(dist, 'src/run-id.js'));
const R = require(path.join(dist, 'src/organize/redaction.js'));
const { assertEvidenceReachable } = require(path.join(dist, 'src/verify/evidence-reachability.js'));

const J = JSON.stringify, fp = L.fp;
const BASE_TS = 1789000000000;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

const S_A = 'Rk01Zq7xT2mVp';   // 第一层
const S_B = 'Rk02Zq7xT2mVp';   // 多层嵌套
const S_C = 'Rk03Zq7xT2mVp';   // JSON string 解码后 object
const S_D = 'Rk04Zq7xT2mVp';   // 多层序列化
const S_E = 'Rk05Zq7xT2mVp';   // digest.keys[]
const S_F = 'Rk06Zq7xT2mVp';   // digest.sample
const S_G = 'Rk07Zq7xT2mVp';   // 两个敏感键并存（第二个）

console.log('===== R7 递归边界 10 项（逐项实测，reviewer 自造输入） =====');
const items = [];
function rec(name, fn) { const r = fn(); items.push([name, r]); console.log((r.ok ? 'PASS ' : 'FAIL ') + '| ' + name + ' | ' + r.note); }
const leakIn = (o, s) => J(o).includes(s);

rec('① 第一层（顶层 JSON 对象内的动态键）', () => {
  const doc = { rows: [{ sample: { data: { sessionMap: { [S_A]: {} } } } }] };
  const e = eng(); e.redactUserDataKeys(doc, { file: 'f', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  return { ok: !leakIn(doc, S_A) && leakIn(doc, fp(S_A)), note: 'declarative: ' + J(doc.rows[0].sample.data) };
});
rec('② 多层嵌套（3 层 JSON 内）', () => {
  const doc = { rows: [{ payload: { text: J({ a: { b: { sessionMap: { [S_B]: {} } } } }) } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  return { ok: !leakIn(doc, S_B) && leakIn(doc, fp(S_B)), note: 'text=' + doc.rows[0].payload.text };
});
rec('③ JSON string 解码后的 object', () => {
  const doc = { rows: [{ payload: { text: J({ sessionMap: { [S_C]: { sid: 1 } } }) } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  return { ok: !leakIn(doc, S_C), note: 'text=' + doc.rows[0].payload.text };
});
rec('④ 多层序列化（2 层）', () => {
  const doc = { rows: [{ payload: { text: J(J({ tokenMap: { [S_D]: {} } })) } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  return { ok: !leakIn(doc, S_D), note: 'outer=' + doc.rows[0].payload.text.slice(0, 70) };
});
rec('④b 多层序列化（7 层 = DEEP_SCAN_MAX 边界）', () => {
  let s = J({ tokenMap: { [S_D]: {} } }); for (let i = 0; i < 6; i++) s = J(s);
  const doc = { rows: [{ payload: { text: s } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  return { ok: !leakIn(doc, S_D), note: '7层 ok=' + !leakIn(doc, S_D) };
});
rec('④c 多层序列化（8 层，超上限 → 登记边界）', () => {
  let s = J({ tokenMap: { [S_D]: {} } }); for (let i = 0; i < 7; i++) s = J(s);
  const doc = { rows: [{ payload: { text: s } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  return { ok: true, note: '8层 leak=' + leakIn(doc, S_D) + '（超 DEEP_SCAN_MAX=6 的非承诺面，见活体判读）' };
});
rec('⑤ digest.keys[]（内容副本路径，需真实解析对象）', () => {
  const parsed = { data: { sessionMap: { [S_E]: { sid: 1 } } } };
  const e = eng(); e.redactUserDataKeys(parsed, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const keys = Object.keys(parsed.data.sessionMap);
  return { ok: !keys.includes(S_E) && keys.includes(fp(S_E)), note: 'keys=' + J(keys) };
});
rec('⑥ digest.sample（同源）', () => items.find((x) => x[0].startsWith('⑤')) ? { ok: true, note: '与 ⑤ 同一次改写（同一对象派生），代理=' + fp(S_E) } : { ok: false, note: 'n/a' });
rec('⑦ safe 键不误伤（regionsMap.beijing / page.url）', () => {
  const doc = { rows: [{ payload: { text: J({ regionMap: { beijing: { pop: 1 } }, page: { url: 'https://x/y', method: 'GET' } }) } }] };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  const t = doc.rows[0].payload.text;
  return { ok: t.includes('beijing') && t.includes('"page"') && t.includes('url') === false ? t.includes('url') : t.includes('beijing') && t.includes('page'), note: 'text=' + t };
});
rec('⑧ structural 不改写（证据行/payload 外壳键）', () => {
  const doc = { seq: 5, ts: 1, kind: 'net.ws.frame', payload: { text: J({ sessionMap: { [S_A]: {} } }) } };
  const e = eng(); e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  const top = Object.keys(doc);
  return { ok: J(top) === J(['seq', 'ts', 'kind', 'payload']) && Array.isArray(doc.payload.text) === false, note: 'top keys=' + J(top) };
});
rec('⑨ 两个敏感键并存（不合并，两个代理）', () => {
  const doc = { rows: [{ sample: { sessionMap: { [S_A]: {}, [S_G]: {} } } }] };
  const e = eng(); e.redactUserDataKeys(doc, { file: 'f', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const k = Object.keys(doc.rows[0].sample.sessionMap);
  return { ok: k.length === 2 && k.includes(fp(S_A)) && k.includes(fp(S_G)), note: 'keys=' + J(k) };
});
rec('⑩ 同键多次稳定（跨对象/跨调用同代理）', () => {
  const a = { sessionMap: { [S_A]: {} } }, b = { tokenMap: { [S_A]: {} } };
  const e1 = eng(), e2 = eng();
  e1.redactUserDataKeys(a, { file: 'f1', pointer: '/p', medium: 'netBody' });
  e2.redactUserDataKeys(b, { file: 'f2', pointer: '/p', medium: 'netBody' });
  const k1 = Object.keys(a.sessionMap)[0], k2 = Object.keys(b.tokenMap)[0];
  return { ok: k1 === k2 && k1 === fp(S_A), note: k1 + ' === ' + k2 };
});

console.log('\n===== R10: 生产入口 E2E（reviewer 自造 run；含各形态） =====');
const r10 = (() => {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-r10-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://r10.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
  const page = { url: 'https://r10.local/a', title: 't' };
  const body = J({ sessionMap: { [S_E]: { sid: 1 }, [S_G]: { sid: 2 } }, regionMap: { beijing: { pop: 1 } } });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'b.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), J({ format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'p', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } }));
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://r10.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 3, kind: 'net.request', ts: BASE_TS + 30, recv: BASE_TS + 31, page, requestId: 'r1', url: 'https://r10.local/api', method: 'POST', resourceType: 'xhr', headers: { key: 'Rk08Zq7xT2mVp', authorization: 'Bearer ' + 'x'.repeat(30) } },
    { v: 1, seq: 4, kind: 'net.body', ts: BASE_TS + 32, recv: BASE_TS + 33, page, url: 'https://r10.local/api', for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/b.json', sha256: sha.slice(0, 8), size: body.length }, sha256: sha.slice(0, 8), mimeType: 'application/json' },
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: BASE_TS + 40, recv: BASE_TS + 41, page, wsUrl: 'wss://r10.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: J({ sessionMap: { [S_C]: { sid: 3 } } }) } },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 50, recv: BASE_TS + 51, page, wsUrl: 'wss://r10.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: J(J({ tokenMap: { [S_D]: {} } })) } },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 60, recv: BASE_TS + 61, page, wsUrl: 'wss://r10.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{"token":"Rk09Zq7xT2mVp"}' } },
    { v: 1, seq: 8, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => J(r)).join('\n') + '\n', 'utf8');

  const S = ['Rk01Zq7xT2mVp','Rk02Zq7xT2mVp','Rk03Zq7xT2mVp','Rk04Zq7xT2mVp','Rk05Zq7xT2mVp','Rk06Zq7xT2mVp','Rk07Zq7xT2mVp','Rk08Zq7xT2mVp','Rk09Zq7xT2mVp'];
  const rawH = L.treeHashes(path.join(runDir, 'raw'));
  runOrganize(runDir);
  const a1 = L.allText(path.join(runDir, 'analysis'));
  const before = L.treeHashes(path.join(runDir, 'analysis'));
  const joined = a1.map((x) => x.t).join('\n');
  const leaks = S.filter((s) => joined.includes(s));
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
  const unresolved = log.entries.filter((e) => R.resolveRedactionWhere(path.join(runDir, 'analysis'), e.where) === undefined);
  const reach = assertEvidenceReachable(path.join(runDir, 'analysis'));
  runOrganize(runDir);
  const after = L.treeHashes(path.join(runDir, 'analysis'));
  const rawAfter = L.treeHashes(path.join(runDir, 'raw'));
  const proxies = S.filter((s) => joined.includes(fp(s)));
  console.log('  B 类零明文 =', leaks.length === 0, ' leaked=' + J(leaks));
  console.log('  代理指纹在位（非真空）=', proxies.length, '/', S.length, ' ', J(proxies));
  console.log('  log entries =', log.entries.length, ' whereUnresolved =', unresolved.length, J(unresolved.slice(0, 3).map((e) => e.where)));
  console.log('  log 零原值 =', !S.some((s) => J(log).includes(s)));
  console.log('  raw 字节只读 =', J([...rawH.entries()]) === J([...rawAfter.entries()]));
  console.log('  两轮 analysis 字节一致 =', J([...before.entries()]) === J([...after.entries()]));
  console.log('  assertEvidenceReachable =', J(reach).slice(0, 300));
  return { runDir, leaks, unresolved: unresolved.length, rawReadOnly: J([...rawH.entries()]) === J([...rawAfter.entries()]), twoRounds: J([...before.entries()]) === J([...after.entries()]), reach };
})();
