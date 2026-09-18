/**
 * probe-e2e.js — R10：自写生产 E2E（runOrganize + exportBundle + assertEvidenceReachable）。
 * 两组 run：
 *   A 组 = 补丁声称已覆盖的向量（应全 PASS，非真空：代理在位）
 *   B 组 = 第三轮新发现向量（同一 E2E 判据应 FAIL —— 证明断言非真空且缺陷真实到达生产面）
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { fp } = L;

const FIX = {
  obj: 'Zq7xK2mVpR4t', q1: 'Rk11Zq7xT2mVp', q2: 'Uq7xK2mVpR4t',
  h1: 'Yy3mNb8wQz6P', f1: 'Vv9bNc4xLm2K', f2: 'Mm5nBv2cXz8Q', f3: 'Kk7dFn3wRt9L', f4: 'Jj4hGp6sVb1N',
};
const NEW = { hdr: 'Yy3mNb8wQz6P', semi: 'Zk9wNb3mQx7V', unq: 'Kk7dFn3wRt9L' };

function buildRun(secrets, tag) {
  const url = 'https://fixture.local/console';
  const page = { url, title: '' };
  const body = secrets.obj ? JSON.stringify({ data: { sessionMap: { [secrets.obj]: { sid: 1 } } } }) : JSON.stringify({ ok: 1 });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    { v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 5, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body.json', sha256: 'c'.repeat(8), size: body.length }, sha256: 'c'.repeat(8), mimeType: 'application/json' },
    { v: 1, seq: 5, kind: 'net.request', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page, requestId: 'r1',
      url: 'https://fixture.local/api/list?' + (secrets.q2 ? secrets.q2 + '=1&' : '') + 'data%5BsessionMap%5D%5B' + (secrets.q1 || 'x') + '%5D=2' + (secrets.semi ? ';' + secrets.semi + '=3' : ''),
      method: 'GET', resourceType: 'xhr',
      headers: Object.assign({ 'user-agent': 'demo' }, secrets.h1 ? { [secrets.h1]: 'hv' } : {}, secrets.hdr ? { [secrets.hdr]: 'hv' } : {}) },
    { v: 1, seq: 6, kind: 'action.submit', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, url: 'https://fixture.local/list',
      target: { tag: 'FORM', name: '提交', path: 'form#f' }, fields: [{ name: secrets.f1 || 'qty', type: 'text', value: '2' }] },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 300, recv: L.BASE_TS + 301, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
      payload: { text: 'user=alice&data%5BsessionMap%5D%5B' + (secrets.f2 || 'x') + '%5D=1' } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 310, recv: L.BASE_TS + 311, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
      payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + (secrets.f3 || 'x') + ']"' + (secrets.unq ? '\r\nContent-Disposition: form-data; name=' + secrets.unq : '') } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 320, recv: L.BASE_TS + 321, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
      payload: { text: '<div ' + (secrets.f4 || 'data-x') + '="v">x</div>' } },
    { v: 1, seq: 10, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 10 },
  ];
  const struct = JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: L.BASE_TS, url, title: '控制台', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) }] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  });
  return L.mkRun(L.HEAD, { rows, blobs: { 'blobs/body.json': body, 'blobs/struct/snap-00001.json': struct, 'blobs/shot/snap-00001-v.png': 'png' } });
}

function e2e(runDir, tag, secrets) {
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  const secs = Object.values(secrets).filter(Boolean);
  const hits = L.scan(analysis, secs);
  const zeroPlain = Object.keys(hits).length === 0;

  const R = L.redaction(L.HEAD);
  const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
  let unres = [];
  for (const e of log.entries) if (R.resolveRedactionWhere(analysis, e.where) === undefined) unres.push(e.where);

  const reach = L.mod(L.HEAD, 'verify/evidence-reachability.js').assertEvidenceReachable(analysis, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });

  const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const ana2 = L.treeHashes(analysis);
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const ana3 = L.treeHashes(analysis);
  const deterministic = [...ana3.entries()].sort().every(([k, v], i) => { const f = [...ana2.entries()].sort()[i]; return f && f[0] === k && f[1] === v; }) && ana2.size === ana3.size;
  const rawReadonly = [...L.treeHashes(path.join(runDir, 'raw')).entries()].sort().every(([k, v], i) => { const f = [...rawBefore.entries()].sort()[i]; return f && f[0] === k && f[1] === v; });

  const exp = L.mod(L.HEAD, 'export/export-bundle.js').exportBundle(runDir);
  const bundleAnalysis = path.join(exp.bundleDir, 'analysis');
  const bundleHits = L.scan(bundleAnalysis, secs);
  const bundlePlain = Object.keys(bundleHits).length === 0;

  const rulesTxt = fs.readFileSync(path.join(analysis, 'redaction', 'rules.json'), 'utf8');
  const logTxt = JSON.stringify(log);
  const rulesClean = secs.every((s) => !rulesTxt.includes(s));

  const proxyInPlace = secs.every((s) => L.allText(analysis).some((f) => f.text.includes(fp(s))));

  console.log('\n[' + tag + ']');
  console.log('  ① B 类零明文 = ' + zeroPlain + (zeroPlain ? '' : '  LEAK=' + JSON.stringify(hits)));
  console.log('  ② 非真空（代理在位）= ' + proxyInPlace);
  console.log('  ③ raw 逐字节只读 = ' + rawReadonly);
  console.log('  ④ 两轮 analysis 字节一致 = ' + deterministic);
  console.log('  ⑤ 日志零原值 = ' + secs.every((s) => !logTxt.includes(s)));
  console.log('  ⑥ where 全解析 = ' + (unres.length === 0) + '（不可解析 ' + unres.length + '/' + log.entries.length + '）' + (unres.length ? ' 例=' + unres[0] : ''));
  console.log('  ⑦ assertEvidenceReachable = ' + (reach.pass ? 'PASS' : 'FAIL') + (reach.pass ? '' : '  失败项=' + JSON.stringify(reach.checks.filter((c) => c.pass === false).map((c) => c.name + ':' + c.detail))));
  console.log('  ⑧ bundle/analysis 零明文 = ' + bundlePlain + (bundlePlain ? '' : '  LEAK=' + JSON.stringify(bundleHits)));
  console.log('  ⑨ rules.json 零原值 = ' + rulesClean);
  return { zeroPlain, proxyInPlace, rawReadonly, deterministic, unres: unres.length, reach: reach.pass, bundlePlain };
}

const a = e2e(buildRun(FIX, 'FIX'), 'A 组：补丁声称已覆盖的向量', FIX);
const b = e2e(buildRun({ hdr: NEW.hdr, semi: NEW.semi, unq: NEW.unq }, 'NEW'), 'B 组：第三轮新发现向量', NEW);
console.log('\n=== 断言非真空性核验 ===');
console.log('A 组零明文=' + a.zeroPlain + '  B 组零明文=' + b.zeroPlain + '  => 同一判据在 B 组 FAIL ⇒ 断言可判别（非恒真）');
