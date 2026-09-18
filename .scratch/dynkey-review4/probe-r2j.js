/**
 * probe-r2j.js — 精确核验 BLOCK-A 的两个补充形态：
 *  (1) struct `landmarks[].name`（无 value 兄弟）
 *  (2) 非输入控件（button/summary）的可访问名 name（aria-label 承载秘密，labelFor→aria-label）
 *  (3) 对照：同一 struct 内 input 节点（有 value 键）→ name 是否被改名
 * 用法：node probe-r2j.js
 */
const { HEAD, fp, mkRun, organize, whereLeaks, readJson, readText } = require('./lib');
const path = require('path');
const fs = require('fs');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';
const WRAPPED = 'data[sessionMap][' + S + ']';
const U = 'https://fixture.local/console';
const page = { url: U, title: '' };

const struct = JSON.stringify({
  format: 'struct-v0.1', v: 1, capturedAt: T, url: U, title: 'T', viewport: null, guardrails: {}, legend: {},
  tree: {
    tag: 'body', path: 'body', kids: [
      // ① 非输入控件：aria-label 承载动态键秘密（无 value 兄弟）
      { tag: 'button', path: 'body > button.x', role: 'button', name: WRAPPED, kids: [] },
      { tag: 'summary', path: 'body > details > summary', name: WRAPPED, kids: [] },
      // ③ 对照：input 节点（value 键恒在，哪怕空串）
      { tag: 'input', path: 'body > input', name: WRAPPED, value: '', ctrlType: 'text', kids: [] },
    ],
  },
  // ② landmark 名位
  landmarks: [{ role: 'region', name: WRAPPED, path: 'body > section#s1' }],
  dialogOpen: false, frames: [],
  meta: { visited: 3, nodes: 4, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
});

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
  { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U, title: 'T' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
  // action.focus：button 无 value → target.name 明文
  { v: 1, seq: 4, kind: 'action.focus', ts: T + 30, recv: T + 31, page, target: { tag: 'button', role: 'button', path: 'body > button.x', name: WRAPPED } },
  { v: 1, seq: 5, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
];

const runDir = mkRun(HEAD, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': struct } });
organize(HEAD, runDir, { evidence: { structs: 'all', shots: 'all' } });
const A = (f) => path.join(runDir, 'analysis', f);
console.log('泄漏落点: ' + JSON.stringify(whereLeaks(path.join(runDir, 'analysis'), [S])));
const st = readJson(A('evidence/structs/' + fs.readdirSync(A('evidence/structs'))[0]));
console.log('struct.tree.kids: ' + JSON.stringify(st.tree.kids.map((k) => ({ tag: k.tag, name: k.name, hasValue: 'value' in k }))));
console.log('struct.landmarks: ' + JSON.stringify(st.landmarks));
console.log('evidence/actions.ndjson: ' + readText(A('evidence/actions.ndjson')).trim());
const log = readJson(A('redaction', 'log.json')) || { entries: [] };
console.log('台账: ' + JSON.stringify(log.entries.map((e) => ({ where: e.where, rule: e.rule }))));
console.log('readdir redaction: ' + fs.readdirSync(A('redaction')).join(','));
console.log('代理在位=' + readText(A('evidence/actions.ndjson')).includes(fp(WRAPPED)));
