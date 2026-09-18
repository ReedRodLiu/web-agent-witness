/**
 * probe-r1b.js — 对 R1 中「疑似未清」的向量做取证（落点/字段/日志/对照）。
 */
const fs = require('fs');
const path = require('path');
const { load, SBX, mkRun, runAllText, findLeaks, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);

function forensic(label, spec, secrets) {
  console.log('\n==== ' + label);
  const runDir = mkRun(HEAD, spec);
  let threw = null;
  try { HEAD.runOrganize(runDir); } catch (e) { threw = e.message; }
  console.log('  threw=' + JSON.stringify(threw));
  const files = runAllText(path.join(runDir, 'analysis'));
  for (const s of secrets) {
    const hits = files.filter((f) => f.text.includes(s));
    console.log('  原值 ' + s + ' → ' + (hits.length ? hits.map((h) => h.rel).join(', ') : '全清'));
    for (const h of hits) {
      const i = h.text.indexOf(s);
      console.log('     ' + h.rel + ' :: ' + h.text.slice(Math.max(0, i - 120), i + s.length + 60).replace(/\n/g, ' '));
    }
    const p = fp8(s);
    const phits = files.filter((f) => f.text.includes(p));
    console.log('  代理 ' + p + ' → ' + (phits.length ? phits.map((h) => h.rel).join(', ') : '零命中(真空!)'));
  }
  const log = readLog(runDir);
  console.log('  日志条目 = ' + log.length + '；含原值 = ' + secrets.filter((s) => JSON.stringify(log).includes(s)).length);
  return runDir;
}

const S = (n) => 'R5v' + n + 'Zq7xT2mVp';
const PH = (n) => '1391111' + String(1000 + n).slice(-4);

// A 组：name 位（coverage.json 泄漏？
forensic('R4-A name 位（struct button/summary/landmarks + action.focus/click）', {
  structs: {
    'snap-00001.json': {
      format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/console', title: '控制台', viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [
        { tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) },
        { tag: 'button', path: 'body>button#b', name: S(41) },
        { tag: 'summary', path: 'body>summary#s', name: PH(3) },
      ] },
      landmarks: [{ role: 'region', name: S(41), path: 'body > section#s1' }], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 3, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    },
  },
  rows: [
    { seq: 51, kind: 'action.focus', target: { tag: 'button', name: S(41), path: 'body>button#b' } },
    { seq: 52, kind: 'action.click', target: { tag: 'summary', name: PH(3), path: 'body>summary#s' } },
  ],
}, [S(41), PH(3)]);

// B 组：queryKeys 派生视图
forensic('R4-B pages[].urlPattern.queryKeys[]（页面 repUrl 带秘密 query 名）', {
  page: { url: 'https://fixture.local/page?' + S(42) + '=1', title: '' },
}, [S(42)]);

// 对照 B'：同 run 里 URL 也出现在 net.request 行
forensic("R4-B' 同一秘密：repUrl 与 net.request 行并存", {
  page: { url: 'https://fixture.local/page?' + S(43) + '=1', title: '' },
  rows: [{ seq: 60, kind: 'net.request', url: 'https://fixture.local/page?' + S(43) + '=1', method: 'GET', resourceType: 'document', requestId: 'r60', headers: {} }],
}, [S(43)]);

// C 组：R2-1 embed map（代理为整键指纹？）
forensic('R2-1 URL 参数名内嵌 map（核对代理落点）', {
  rows: [
    { seq: 21, kind: 'net.request', url: 'https://fixture.local/api?data[sessionMap][' + S(12) + ']=1', method: 'GET', resourceType: 'xhr', requestId: 'r22', headers: {} },
    { seq: 22, kind: 'net.request', url: 'https://fixture.local/api?data%5BsessionMap%5D%5B' + S(13) + '%5D=1', method: 'GET', resourceType: 'xhr', requestId: 'r23', headers: {} },
  ],
}, [S(12), S(13)]);
console.log('  整键指纹 = ' + fp8('data[sessionMap][' + S(12) + ']') + ' / 编码整键解码后 = ' + fp8('data[sessionMap][' + S(13) + ']'));

// D 组：R3-C 分段
forensic('R3-C 对象路径分段（CJK/空格/连字符）', {
  bodyRows: [{ seq: 40, file: 'blobs/body-seg.json', text: JSON.stringify({ c: { ['配置[' + S(26) + ']']: { a: 1 }, ['user map[' + S(27) + ']']: { b: 2 }, ['x-' + S(28)]: { c: 3 } } }) }],
}, [S(26), S(27), S(28)]);
console.log('  整键指纹 = ' + [fp8('配置[' + S(26) + ']'), fp8('user map[' + S(27) + ']'), fp8('x-' + S(28))].join(' / '));

// E 组：R3-D 内联
forensic('R3-D 内联名字位（数字起始/括号键/GraphQL 变量）', {
  rows: [
    { seq: 41, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{sessionMap:{9' + S(29) + ':{}}}' } },
    { seq: 42, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{' + S(30) + '[a]:{}}' } },
    { seq: 45, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'query($' + S(33) + ':String){x}' } },
  ],
}, [S(29), S(30), S(33)]);

// F 组：R4-D 语法族（无引号 name=/filename*）
forensic('R4-D multipart 无引号 name / filename*  （核对是否被 QP 改写为其它中间形态）', {
  rows: [
    { seq: 71, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'Content-Disposition: form-data; name=data[sessionMap][' + S(45) + ']' } },
    { seq: 72, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "Content-Disposition: form-data; filename*=UTF-8''" + S(46) + '.txt' } },
  ],
}, [S(45), S(46)]);
console.log('  整键指纹(无引号 name 值) = ' + fp8('data[sessionMap][' + S(45) + ']') + ' ; filename 尾段 = ' + fp8(S(46) + '.txt') + ' 或 ' + fp8(S(46)));
