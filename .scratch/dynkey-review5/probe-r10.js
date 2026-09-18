/**
 * probe-r10.js — 自写生产 E2E（R10）：
 *  A 组 = 补丁声称已覆盖的向量（含四轮 17 类去向）；
 *  B 组 = 第五轮发现（七清单名字位 / queryKeys 派生视图 / 嵌套 URL 名位 / 语法族相邻形态）。
 * 逐项核验：B 类零明文 / 日志零原键 / where 全解析 / assertEvidenceReachable / bundle / 代理在位 / raw 只读 + 两轮字节一致。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { load, SBX, mkRun, runAllText, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);

function e2e(label, spec, secrets, proxied) {
  const runDir = mkRun(HEAD, spec);
  const rawBefore = (() => { const m = {}; const w = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) { const rp = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) w(path.join(d, e.name), rp); else m[rp] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'); } }; w(path.join(runDir, 'raw'), ''); return m; })();
  let threw = null;
  try { HEAD.runOrganize(runDir); } catch (e) { threw = String(e.message); }
  let bundleErr = null;
  try { HEAD.exportBundle(runDir); } catch (e) { bundleErr = String(e.message); }
  const analysis = runAllText(path.join(runDir, 'analysis'));
  const bundle = fs.existsSync(path.join(runDir, 'bundle')) ? runAllText(path.join(runDir, 'bundle')).map((f) => ({ rel: 'bundle/' + f.rel, text: f.text })) : [];
  const all = JSON.stringify(analysis);
  const zeroPlaintext = secrets.every((s) => !all.includes(s));
  const bundleZero = secrets.every((s) => !bundle.some((f) => f.text.includes(s)));
  const log = readLog(runDir);
  const logNoRaw = !secrets.some((s) => JSON.stringify(log).includes(s));
  let resolvable = 0;
  for (const e of log) if (HEAD.resolveRedactionWhere(path.join(runDir, 'analysis'), e.where) !== undefined) resolvable++;
  let reach = null;
  try { reach = HEAD.assertEvidenceReachable(path.join(runDir, 'analysis')); } catch (e) { reach = { error: String(e.message) }; }
  const proxyPresent = !proxied || proxied.every((s) => analysis.some((f) => f.text.includes(fp8(s))) || bundle.some((f) => f.text.includes(fp8(s))));
  const rawAfter = (() => { const m = {}; const w = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) { const rp = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) w(path.join(d, e.name), rp); else m[rp] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'); } }; w(path.join(runDir, 'raw'), ''); return m; })();
  const rawReadonly = JSON.stringify(rawBefore) === JSON.stringify(rawAfter);
  console.log('\n===== ' + label + (threw ? ' [threw ' + threw + ']' : ''));
  console.log('  B 类零明文 = ' + zeroPlaintext + ' ; 日志零原键 = ' + logNoRaw + ' ; where 解析 = ' + resolvable + '/' + log.length +
    ' ; assertEvidenceReachable = ' + (reach && reach.pass !== undefined ? reach.pass : JSON.stringify(reach).slice(0, 120)) +
    ' ; bundle 零明文 = ' + bundleZero + ' ; 代理在位 = ' + proxyPresent + ' ; raw 只读 = ' + rawReadonly);
  if (!zeroPlaintext) {
    for (const s of secrets) for (const f of analysis) if (f.text.includes(s)) { console.log('    LEAK ' + s + ' @ ' + f.rel); break; }
  }
  return { zeroPlaintext, bundleZero, reach };
}

// ---------------- A 组：声称已覆盖（逐类代表）
const A = [];
{
  const s = 'R10aZq7xT2mVp';
  A.push(['A1 map 键（对象/文本/编码）+ fragment + 语法族 + name 位（struct/actions 面）',
    {
      structs: { 'snap-00001.json': { format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/c', title: 't', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'body>b', name: 'R10bZq7xT2mVp' }] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } } },
      bodyRows: [{ seq: 21, file: 'blobs/b1.json', text: JSON.stringify({ sessionMap: { [s]: {} } }) }],
      rows: [
        { seq: 22, kind: 'net.request', url: 'https://fixture.local/api?' + s + '=1#a=1&' + s + '=2', method: 'GET', resourceType: 'xhr', requestId: 'r22', headers: { [s]: 'v' } },
        { seq: 23, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{"sessionMap":{"' + s + '":{}}}' } },
        { seq: 24, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "Content-Disposition: form-data; name=\"data[sessionMap][" + s + ']"' } },
        { seq: 25, kind: 'action.click', target: { tag: 'button', name: 'R10bZq7xT2mVp', path: 'body>b' } },
      ],
    }, [s, 'R10bZq7xT2mVp'], [s, 'R10bZq7xT2mVp']]);
}
for (const [l, sp, sec, pr] of A) e2e(l, sp, sec, pr);

// ---------------- B 组：第五轮发现
e2e('B1 七清单名字位（coverage/correlation/endpoints）', {
  structs: { 'snap-00001.json': { format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/c', title: 't', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'body>b', name: 'R10cZq7xT2mVp' }] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } } },
  rows: [
    { seq: 31, kind: 'action.click', target: { tag: 'button', name: 'R10cZq7xT2mVp', path: 'body>b' } },
    { seq: 32, kind: 'net.request', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', requestId: 'r32', headers: {} },
  ],
}, ['R10cZq7xT2mVp'], null);

e2e('B2 pages[].urlPattern.queryKeys[]（string[]）', {
  page: { url: 'https://fixture.local/page?R10dZq7xT2mVp=1', title: '' },
  bodyRows: [{ seq: 41, file: 'blobs/b2.json', text: JSON.stringify({ sessionMap: { R10eZq7xT2mVp: {} } }) }],
}, ['R10dZq7xT2mVp', 'R10eZq7xT2mVp'], ['R10eZq7xT2mVp']);

e2e('B3 嵌套 URL 名位（outer query value 内嵌 inner URL）', {
  rows: [{ seq: 51, kind: 'net.request', url: 'https://fixture.local/redir?u=' + encodeURIComponent('https://inner.local/api?data[sessionMap][R10fZq7xT2mVp]=1'), method: 'GET', resourceType: 'document', requestId: 'r51', headers: {} }],
}, ['R10fZq7xT2mVp'], null);

e2e('B4 文本名字位语法族相邻形态（XML open-tag 带属性 / PI / CSS at-rule）', {
  rows: [
    { seq: 61, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '<R10gZq7xT2mVp attr="1">x</R10gZq7xT2mVp>' } },
    { seq: 62, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '<?R10hZq7xT2mVp version="1"?>' } },
    { seq: 63, kind: 'net.ws.frame', wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '@media (R10iZq7xT2mVp: 100px) { }' } },
  ],
}, ['R10gZq7xT2mVp', 'R10hZq7xT2mVp', 'R10iZq7xT2mVp'], null);
