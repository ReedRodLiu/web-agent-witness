/**
 * probe-r7b.js — R7 递归边界 10 项（修正版：① ② 按生产可达形态——串内 JSON / 声明式入口）。
 */
const path = require('path');
const L = require('./lib.js');
const { fp } = L;
const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';

const items = [];
function push(label, ok, detail) { items.push([label, ok, detail]); }

// ① 第一层（串内 JSON：生产 = WS/body 文本内 JSON）
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: {} } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  push('① 第一层 map 键（串内 JSON）', !JSON.stringify(doc).includes(S1) && JSON.stringify(doc).includes(fp(S1)), (doc.rows[0].payload.text));
}
// ② 多层对象嵌套（3 层）
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ a: { b: { sessionMap: { [S1]: {} } } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  push('② 三层对象嵌套', !JSON.stringify(doc).includes(S1) && JSON.stringify(doc).includes(fp(S1)), doc.rows[0].payload.text);
}
// ③ JSON string 解码后的 object（声明式入口 + 串内双路径）
{
  const { eng } = L.newEngine(L.HEAD);
  const decl = { sessionMap: { [S1]: { sid: 1 } } };
  eng.redactUserDataKeys(decl, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  push('③ 声明式入口（digest.sample）', !JSON.stringify(decl).includes(S1) && JSON.stringify(decl).includes(fp(S1)), JSON.stringify(decl));
}
// ④ 多层序列化 1..8（生产 = 串内）
for (let n = 1; n <= 8; n++) {
  let text = JSON.stringify({ sessionMap: { [S1]: {} } });
  for (let i = 1; i < n; i++) text = JSON.stringify(text);
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const ok = !JSON.stringify(doc).includes(S1);
  push('④ 序列化层数=' + n, ok, ok ? 'clean（代理=' + JSON.stringify(doc).includes(fp(S1)) + '）' : 'LEAK（登记边界 DEEP_SCAN_MAX=6）');
}
// ⑤⑥ digest.keys[] / digest.sample（生产 run）
{
  const body = JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } } });
  const runDir = L.mkRun(L.HEAD, {
    blobs: { 'blobs/b.json': body },
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f.local/', title: '' }, runId: 'x', targetUrl: 'https://f.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'net.body', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f.local/', title: '' }, url: 'https://f.local/api', for: 'r', dir: 'response', requestId: 'r', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/b.json', sha256: 'a'.repeat(8), size: body.length }, sha256: 'a'.repeat(8), mimeType: 'application/json' },
    ],
  });
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const txt = L.allText(path.join(runDir, 'analysis')).map((f) => f.text).join('\n');
  push('⑤ digest.keys[] 零明文 + 代理在位', !txt.includes(S1) && txt.includes(fp(S1)), 'keys 代理出现=' + txt.includes(fp(S1)));
  push('⑥ digest.sample 零明文 + 代理在位', !txt.includes(S2) && txt.includes(fp(S2)), 'sample 代理出现=' + txt.includes(fp(S2)));
}
// ⑦ 安全键不误伤（对照）
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ regionsMap: { beijing: { pop: 1 } }, profile: { type: 'a' }, sessionMap: { [S1]: {} } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  push('⑦ 安全键不误伤（beijing/type 保留）', t.includes('beijing') && t.includes('"type"') && !t.includes(S1), t);
}
// ⑧ structural 不改写
{
  const { eng } = L.newEngine(L.HEAD);
  const st = { format: 'struct-v0.1', v: 1, tree: { tag: 'input', path: 'b>i', name: 'jsessionid', value: 'x'.repeat(20) }, landmarks: [], legend: {} };
  eng.redactDoc(st, 'evidence/structs/s.json', { userDataKeys: true });
  const keys = ['format', 'v', 'tree', 'tag', 'path', 'name', 'value', 'landmarks', 'legend'].filter((k) => !JSON.stringify(st).includes('"' + k + '"'));
  push('⑧ struct 文档 schema 键不改写（jsessionid 值按 KR12 处理为预期）', keys.length === 0, '缺失键=' + JSON.stringify(keys) + ' 值已脱敏=' + JSON.stringify(st).includes('sha256:'));
}
// ⑨ 两个敏感键并存
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { a: 1 }, [S2]: { b: 2 } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  push('⑨ 两敏感键并存 → 两代理不合并', t.includes(fp(S1)) && t.includes(fp(S2)) && !t.includes(S1) && !t.includes(S2), t);
}
// ⑩ 同键多次稳定
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: {} }, second: { sessionMap: { [S1]: {} } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  push('⑩ 同键多次稳定（同一代理两次出现）', (t.split(fp(S1)).length - 1) === 2, t);
}

for (const [label, ok, detail] of items) console.log((ok ? '[PASS] ' : '[FAIL] ') + label.padEnd(52) + ' ' + String(detail).slice(0, 120));
