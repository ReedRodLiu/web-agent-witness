/**
 * probe-r2c.js — R2 生产级确认（第五轮 BLOCK 候选）：
 *  F1 七清单名字位（coverage/correlation/endpoints）
 *  F2 pages[].urlPattern.queryKeys[]（真实形态 string[]）
 *  F3 URL 值内嵌 URL/JSON 的名字位
 * 每个场景走生产入口 runOrganize + exportBundle + assertEvidenceReachable + 日志核验。
 */
const fs = require('fs');
const path = require('path');
const { load, SBX, mkRun, runAllText, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);
const S = (n) => 'R7f' + String(n).padStart(2, '0') + 'Zq7xT2mVp';

function prod(label, spec, secrets, opts) {
  const runDir = mkRun(HEAD, spec);
  let threw = null;
  try { HEAD.runOrganize(runDir, opts); } catch (e) { threw = String(e.message); }
  let bundleErr = null;
  try { HEAD.exportBundle(runDir); } catch (e) { bundleErr = String(e.message); }
  const files = runAllText(path.join(runDir, 'analysis'));
  const bundleFiles = fs.existsSync(path.join(runDir, 'bundle')) ? runAllText(path.join(runDir, 'bundle')).map((f) => ({ rel: 'bundle/' + f.rel, text: f.text })) : [];
  let reach = null;
  try { reach = HEAD.assertEvidenceReachable(path.join(runDir, 'analysis')); } catch (e) { reach = { error: String(e.message) }; }
  const log = readLog(runDir);
  console.log('\n===== ' + label + (threw ? '  [runOrganize threw: ' + threw + ']' : ''));
  for (const s of secrets) {
    const hits = files.filter((f) => f.text.includes(s)).map((f) => f.rel);
    const bHits = bundleFiles.filter((f) => f.text.includes(s)).map((f) => f.rel);
    const prox = [...files, ...bundleFiles].filter((f) => f.text.includes(fp8(s))).map((f) => f.rel).filter((v, i, a) => a.indexOf(v) === i);
    console.log(`  ${s}\n     B 类明文: ${hits.length ? hits.join(', ') : '(无)'}\n     bundle 明文: ${bHits.length ? bHits.join(', ') : '(无)'}\n     代理落点: ${prox.length ? prox.join(', ') : '(无)'}`);
    for (const h of files.filter((f) => f.text.includes(s))) {
      const i = h.text.indexOf(s);
      console.log('       ' + h.rel + ' :: ' + h.text.slice(Math.max(0, i - 90), i + s.length + 30).replace(/\n/g, ' '));
    }
  }
  console.log('  日志 ' + log.length + ' 条；日志含原值 = ' + secrets.filter((s) => JSON.stringify(log).includes(s)).length +
    '；where 含原值 = ' + log.filter((e) => secrets.some((s) => e.where.includes(s))).length);
  console.log('  assertEvidenceReachable = ' + (reach && reach.pass !== undefined ? 'pass=' + reach.pass : JSON.stringify(reach && reach.error ? reach.error : reach)).toString().slice(0, 160));
  return runDir;
}

// ---------- F1：七清单名字位（同一属性在 evidence 面已代理、在七清单面明文）
const s1 = S(1), s2 = S(2), s3 = S(3);
const struct = {
  'snap-00001.json': {
    format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/console', title: '控制台', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'a', path: 'body>a#l1', name: s1, href: 'https://fixture.local/x' },
      { tag: 'button', path: 'body>button#b', name: s2 },
      { tag: 'div', path: 'body>div#m', role: 'menuitem', name: s3 },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 3, textChars: 12, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  },
};
const rows = [
  { seq: 11, kind: 'action.click', target: { tag: 'button', name: s2, path: 'body>button#b' } },
  { seq: 12, kind: 'net.request', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr', requestId: 'r12', headers: {} },
  { seq: 13, kind: 'net.response', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr', requestId: 'r12', status: 200 },
  { seq: 14, kind: 'action.click', target: { tag: 'a', name: s1, path: 'body>a#l1', href: 'https://fixture.local/x' } },
];
prod('F1 七清单名字位：同一控件名（秘密）在 evidence 面 vs 七清单面', { structs: struct, rows }, [s1, s2, s3], { evidence: { shots: 'all', structs: 'all' } });

// ---------- F2：pages[].urlPattern.queryKeys[] 真实形态（string[]）
const s4 = S(4);
prod('F2 pages[].urlPattern.queryKeys[]（真实形态 string[]）', {
  page: { url: 'https://fixture.local/page?' + s4 + '=1', title: '' },
  rows: [{ seq: 21, kind: 'net.request', url: 'https://fixture.local/api?data[sessionMap][' + S(5) + ']=1', method: 'GET', resourceType: 'xhr', requestId: 'r21', headers: {} }],
}, [s4, S(5)], {});

// ---------- F3：URL 值内嵌 URL / JSON 的名字位
const s6 = S(6), s7 = S(7);
prod('F3a net.request URL 的 query 值内嵌内层 URL（名位=秘密）', {
  rows: [{ seq: 31, kind: 'net.request', url: 'https://fixture.local/redir?u=' + encodeURIComponent('https://inner.local/api?data[sessionMap][' + s6 + ']=1'), method: 'GET', resourceType: 'document', requestId: 'r31', headers: {} }],
}, [s6], {});
prod('F3b WS 帧 payload 内 URL 内嵌内层 URL 名位', {
  rows: [{ seq: 32, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80, payload: { text: 'https://inner.local/api?data[sessionMap][' + s7 + ']=1' } }],
}, [s7], {});
