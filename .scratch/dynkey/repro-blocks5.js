/** 主会话亲手复现第五轮复审 BLOCK-A–F。 */
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');
const S = 'Rk11Zq7xT2mVp';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 170)}`);
};

console.log('===== BLOCK-A：七清单名字位（值位派生自控件名）=====');
run('A1 discovery[].name', { discovery: [{ name: S, path: 'body>button' }] }, {}, [S]);
run('A2 correlation.actionName', { forward: [{ actionName: S }] }, {}, [S]);
run('A3 endpoints.triggeredBy[].action', { endpoints: [{ triggeredBy: [{ action: S }] }] }, {}, [S]);

console.log('===== BLOCK-B：queryKeys 真实形态（string[]）=====');
run('B1 string[] 不透明键', { pages: [{ urlPattern: { queryKeys: [S, 'page'] } }] }, {}, [S]);
run('B2 string[] 手机号键', { pages: [{ urlPattern: { queryKeys: ['13911112222'] } }] }, {}, ['13911112222']);

console.log('===== BLOCK-C：嵌套 URL 的 map 参数名 =====');
run('C1 redirect u=<inner url>', { rows: [{ url: 'https://f.local/redir?u=' + encodeURIComponent('https://f.local/api?data[sessionMap][' + S + ']=1') }] }, { userDataKeys: true }, [S]);

console.log('===== BLOCK-D：单字符前缀段 =====');
for (const k of ['配.' + S, '配[' + S + ']', '配 ' + S]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { endpoints: [{ endpoint: '/x?', triggeredBy: [{ action: k }] }] };
  eng.redactDoc(doc, 'probe.json', {});
  console.log(`  [${k}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'}`);
}
{
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: JSON.stringify({ map: { ['配.' + S]: { a: 1 } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  [对象路径 配.<S>]', JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean');
}

console.log('===== BLOCK-E：语法族相邻形态 =====');
for (const [label, text] of [
  ['XML 带属性', '<' + S + ' id="1">x</' + S + '>'],
  ['XML PI', '<?' + S + ' data?>'],
  ['CSS @media', '@media (' + S + ') { }'],
  ['JS Reflect.set', "Reflect.set(obj, '" + S + "', 1)"],
  ['JS defineProperty', "Object.defineProperty(obj, '" + S + "', {})"],
  ['裸 form 项', 'a=1&' + S],
]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log(`  [${label}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'} :: ${doc.rows[0].payload.text.slice(0, 90)}`);
}

console.log('===== BLOCK-F：121+ 字符键 =====');
{
  const long = 'K'.repeat(60) + S;   // >120
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: '"' + long + '":"v"' } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  [121+ 键文本面]', JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean');
}

console.log('===== 生产路径抽查（A/B 面）=====');
{
  const TS = 1788416000000;
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dyn5-')), generateRunId());
  const rawDir = path.join(runDir, 'raw'); fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  createManifest(runDir, { mode: 'demo', startedAt: TS, targetUrl: 'https://f.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
  const url = 'https://f.local/api?data[sessionMap][' + S + ']=1';
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: TS, url, title: 'T', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'body>button#b', name: S }] },
    landmarks: [{ tag: 'nav', name: S }], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 10, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: TS, recv: TS, page: { url, title: '' }, runId: path.basename(runDir), targetUrl: 'https://f.local/', startedAt: TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: TS + 10, recv: TS + 11, page: { url, title: '' } },
    { v: 1, seq: 3, kind: 'snap.mark', ts: TS + 20, recv: TS + 21, page: { url, title: '' }, snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 4, kind: 'action.click', ts: TS + 30, recv: TS + 31, page: { url, title: '' }, target: { tag: 'button', name: S, path: 'body>button#b' } },
    { v: 1, seq: 5, kind: 'meta.seal', ts: TS + 1000, recv: TS + 1001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  runOrganize(runDir);
  const all = (function walk(d, acc) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else acc.push([path.relative(path.join(runDir, 'analysis'), p), fs.readFileSync(p, 'utf8')]); } return acc; })(path.join(runDir, 'analysis'), []);
  const hits = all.filter(([, t]) => t.includes(S)).map(([f]) => f);
  console.log('  生产 analysis/ 含原值文件:', hits.length ? JSON.stringify(hits) : '（无）');
}
