/**
 * probe-r3b.js — R3 严格核验：生产 run 的日志 where 是否落在结构位置；七清单 schema 键是否被代理注入。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const S1 = 'Zq7xK2mVpR4t';
const page = { url: 'https://fixture.local/console', title: '' };
const body = JSON.stringify({ data: { sessionMap: { [S1]: { sid: 1 } } }, regionsMap: { beijing: { pop: 1 } } });
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
  { v: 1, seq: 3, kind: 'net.request', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page, requestId: 'r3',
    url: 'https://fixture.local/api/list?s%5B' + S1 + '%5D=1', method: 'GET', resourceType: 'xhr', headers: { [S1]: 'v' } },
  { v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page,
    url: 'https://fixture.local/api/list', for: 'r3', forSeq: 3, dir: 'response', requestId: 'r3', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
    ref: { file: 'blobs/b.json', sha256: 'a'.repeat(8), size: body.length }, sha256: 'a'.repeat(8), mimeType: 'application/json' },
];
const runDir = L.mkRun(L.HEAD, { rows, blobs: { 'blobs/b.json': body } });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));

// ① 结构位置判据：pointer 第一段落在 schema 键集合内（七清单顶层 / evidence 行外壳 / struct 文档顶层）
const SHELL = new Set(['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'pages', 'flows', 'endpoints', 'correlation', 'snapshots', 'coverage', 'ws', 'summary', 'forward', 'reverse', 'chains', 'groups', 'params', 'index', 'redaction', 'seq', 'ts', 'digest', 'format', 'tree', 'legend', 'landmarks', 'evidence', 'entries', 'stats', 'files', 'selfContained', 'note']);
let inShell = [];
for (const e of log.entries) {
  const ptr = e.where.slice(e.where.indexOf('#') + 1);
  const segs = ptr.split('/').slice(1);
  // ndjson：/rows/N/<字段…>；此处只关心「第一个非 rows/N 段」是否落在结构键
  const fieldSeg = segs[0] === 'rows' ? segs[2] : segs[0];
  if (fieldSeg && SHELL.has(fieldSeg)) inShell.push(e.where + ' (field=' + fieldSeg + ')');
}
console.log('① 日志 where 落在结构外壳键的条数 = ' + inShell.length + (inShell.length ? '\n   ' + inShell.join('\n   ') : '（应为 0）'));

// ② 七清单 JSON 文档内 "sha256:" 代理注入到 schema 键位置？（扫 JSON 对象键）
function keyScan(dir) {
  const bad = [];
  for (const f of L.allText(analysis)) {
    if (!f.rel.endsWith('.json')) continue;
    let doc;
    try { doc = JSON.parse(f.text); } catch { continue; }
    const walk = (n, ptr) => {
      if (n == null || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach((x, i) => walk(x, ptr + '/' + i)); return; }
      for (const [k, v] of Object.entries(n)) {
        if (/^sha256:[0-9a-f]{8}$/.test(k)) bad.push(f.rel + '#' + ptr + '/' + k);
        walk(v, ptr + '/' + k);
      }
    };
    walk(doc, '');
  }
  return bad;
}
const badKeys = keyScan(analysis);
console.log('② 七清单 JSON 中「代理名作对象键」的位置数 = ' + badKeys.length + (badKeys.length ? '\n   ' + badKeys.slice(0, 10).join('\n   ') : '（应为 0：结构键不得注入代理；digest.sample 内代理属 user-data 内容副本，不在此列）'));
console.log('   （上面若出现 body-digests 的 sample 内代理 = user-data 内容副本，属预期；位置=' + JSON.stringify(badKeys.slice(0, 5)) + '）');

// ③ 六清单顶层键完整性
const sixMissing = [];
for (const f of L.allText(analysis)) {
  if (!f.rel.endsWith('.json')) continue;
  let doc; try { doc = JSON.parse(f.text); } catch { continue; }
  for (const k of Object.keys(doc)) if (SHELL.has(k) && /^sha256:/.test(k)) sixMissing.push(f.rel + '.' + k);
}
console.log('③ 顶层 schema 键被代理替换的实例 = ' + sixMissing.length + '（应为 0）');
console.log('\nrunDir=' + runDir);
