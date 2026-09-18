/**
 * probe-r2a.js — R2 第五轮绕过尝试 A 组：**七清单（schema 结构文档）里的名字位**
 * 七清单以 `redactDoc(doc, file)` 无 opts 调用 → userDataKeys=false → 名字位分支不可达。
 * 独立构造典型业务流量（点击/输入/发现控件名 = 秘密），逐文件取证。
 */
const fs = require('fs');
const path = require('path');
const { load, SBX, mkRun, runAllText, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);

const S = (n) => 'R5w' + n + 'Zq7xT2mVp';
const PH = (n) => '1392222' + String(1000 + n).slice(-4);

function show(label, secrets, spec, opts) {
  const runDir = mkRun(HEAD, spec);
  let threw = null;
  try { HEAD.runOrganize(runDir, opts); } catch (e) { threw = String(e.message); }
  const files = runAllText(path.join(runDir, 'analysis'));
  console.log('\n=== ' + label + (threw ? '  [threw: ' + threw + ']' : ''));
  for (const s of secrets) {
    const hits = files.filter((f) => f.text.includes(s));
    const proxy = files.filter((f) => f.text.includes(fp8(s)));
    console.log(`  ${s}  → 明文落点: ${hits.length ? hits.map((h) => h.rel).join(', ') : '(无)'}`);
    for (const h of hits) {
      const i = h.text.indexOf(s);
      console.log(`      ${h.rel} :: ${h.text.slice(Math.max(0, i - 100), i + s.length + 40).replace(/\n/g, ' ')}`);
    }
    console.log(`      代理 ${fp8(s)} 落点: ${proxy.length ? proxy.map((h) => h.rel).join(', ') : '(无)'}`);
  }
  const log = readLog(runDir);
  console.log('  日志 ' + log.length + ' 条；where 含原值 = ' + log.filter((e) => secrets.some((s) => e.where.includes(s))).length);
  return runDir;
}

// 场景：struct 里一个 button（name=秘密）被点击 + 一次 API 请求 + input 输入
const struct = {
  'snap-00001.json': {
    format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/console', title: '控制台', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'a', path: 'body>a#l1', name: S(1), href: 'https://fixture.local/x' },
      { tag: 'button', path: 'body>button#b', name: S(2) },
      { tag: 'input', path: 'body>input#t', name: 'jsessionid', value: S(3) },
      { tag: 'div', path: 'body>div#m', role: 'menuitem', name: S(4) },
      { tag: 'input', path: 'body>input#p', name: 'phone', value: PH(1) },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 5, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  },
};
const rows = [
  { seq: 11, kind: 'action.click', target: { tag: 'button', name: S(2), path: 'body>button#b' } },
  { seq: 12, kind: 'net.request', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr', requestId: 'r12', headers: {}, byActionSeq: 11 },
  { seq: 13, kind: 'net.response', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr', requestId: 'r12', status: 200, byActionSeq: 11 },
  { seq: 14, kind: 'action.click', target: { tag: 'a', name: S(1), path: 'body>a#l1', href: 'https://fixture.local/x' } },
  { seq: 15, kind: 'action.input', target: { tag: 'input', name: 'jsessionid', value: S(3), ctrlType: 'text', path: 'body>input#t' } },
  { seq: 16, kind: 'action.input', target: { tag: 'input', name: 'phone', value: PH(1), ctrlType: 'tel', path: 'body>input#p' } },
];

show('七清单名字位总览（struct 控件名 = 秘密）', [S(1), S(2), S(3), S(4), PH(1)], { structs: struct, rows }, { evidence: { shots: 'all', structs: 'all' } });

// 逐文件确证：把各清单文件单独打印相关片段
const runDir = mkRun(HEAD, { structs: struct, rows });
HEAD.runOrganize(runDir, { evidence: { shots: 'all', structs: 'all' } });
for (const rel of ['pages.json', 'snapshots.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json', 'index.json', 'evidence/index.json', 'evidence/actions.ndjson']) {
  const p = path.join(runDir, 'analysis', rel);
  if (!fs.existsSync(p)) { console.log('\n-- ' + rel + ' : (缺)'); continue; }
  const t = fs.readFileSync(p, 'utf8');
  const marks = [S(1), S(2), S(3), S(4), PH(1)].filter((s) => t.includes(s));
  console.log('\n-- ' + rel + ' : 明文 = ' + JSON.stringify(marks) + (marks.length ? '\n   ' + t.slice(Math.max(0, t.indexOf(marks[0]) - 120), t.indexOf(marks[0]) + 80).replace(/\n/g, ' ') : ''));
}
