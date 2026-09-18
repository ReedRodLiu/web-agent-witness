/**
 * probe-y1b.js — 精确判定 y1 变异是否生效与是否构成真实穿透（独立进程读文件，逐步断言）。
 */
const fs = require('fs');
const L = require('./lib.js');
const RED = 'D:/development/dynkey-review3/dist/src/organize/redaction.js';
const A = 'Zk9wNb3mQx7V';
const MUT = 'const segs = k.split(/[[\\]]+/).filter((s) => s.length >= 2);';

function run(label) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url: 'https://f.local/x?' + encodeURIComponent('配置.map.' + A) + '=1' };
  eng.redactDoc(doc, 'pages.json', {});
  console.log('  ' + label + ' → ' + JSON.stringify(doc.url) + '  (fp(整键)=' + L.fp('配置.map.' + A) + ')');
}

const orig = fs.readFileSync(RED, 'utf8');
const idx = orig.indexOf('const segs = k.split');
console.log('dist 中该行 = ' + JSON.stringify(orig.slice(idx, idx + 90)));
run('HEAD');

// 用正则做无歧义替换（不再依赖转义字符串）
const next = orig.replace(/const segs = k\.split\(\/\[\\\[\\\]\\\._\]\+\/\)\.filter\(\(s\) => s\.length >= 2\);/,
  'const segs = k.split(/[[\\]]+/).filter((s) => s.length >= 2);');
if (next === orig) { console.log('!! 变异未应用（锚未命中）'); process.exit(3); }
fs.writeFileSync(RED, next);
const idx2 = fs.readFileSync(RED, 'utf8').indexOf('const segs = k.split');
console.log('变异后该行 = ' + JSON.stringify(fs.readFileSync(RED, 'utf8').slice(idx2, idx2 + 80)));
run('y1 变异后');
fs.writeFileSync(RED, orig);
console.log('复原 = ' + (fs.readFileSync(RED, 'utf8') === orig));
