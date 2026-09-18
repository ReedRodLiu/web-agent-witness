/**
 * probe-y1.js — 判定 y1 变异（分段分隔符收窄为仅括号）是否是「承载安全的代码路径」：
 * 施加 y1 后，`.seg` / `_seg` 形态的 **CJK 前缀名位**（整键不满足不透明判据，仅分段支可命中）
 * 是否明文穿透？并核验当前 HEAD 是否 clean。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const RED = 'D:/development/dynkey-review3/dist/src/organize/redaction.js';
const A = 'Zk9wNb3mQx7V';
const CASES = [
  ['URL 参数名（CJK 前缀 + 点分 + 秘密）', { url: 'https://f.local/x?' + encodeURIComponent('配置.map.' + A) + '=1' }, 'pages.json', {}],
  ['URL 参数名（CJK 前缀 + 下划线 + 秘密）', { url: 'https://f.local/x?' + encodeURIComponent('配置_缓存_' + A) + '=1' }, 'pages.json', {}],
  ['URL 参数名（CJK + 连字符 + 秘密）', { url: 'https://f.local/x?' + encodeURIComponent('配置-缓冲-' + A) + '=1' }, 'pages.json', {}],
  ['文本名位（form-urlencoded，CJK 点分）', { rows: [{ payload: { text: encodeURIComponent('配置.map.' + A) + '=1' } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['声明式入口（CJK 点分键）', { ['配置.map.' + A]: { sid: 1 } }, 'evidence/body-digests.ndjson', null],
];

function runAll(tag) {
  console.log('--- ' + tag + ' ---');
  for (const [name, doc, file, opts] of CASES) {
    const { eng } = L.newEngine(L.HEAD);
    if (opts === null) eng.redactUserDataKeys(doc, { file, pointer: '/rows/0/digest/sample', medium: 'netBody' });
    else eng.redactDoc(doc, file, opts);
    const out = JSON.stringify(doc);
    console.log('  ' + (out.includes(A) ? '[LEAK] ' : '[clean] ') + name.padEnd(46) + ' ' + out.slice(0, 130));
  }
}

runAll('HEAD（未变异）');
const orig = fs.readFileSync(RED, 'utf8');
const next = orig.replace('const segs = k.split(/[\\[\\]\\._]+/).filter((s) => s.length >= 2);', 'const segs = k.split(/[[\\]]+/).filter((s) => s.length >= 2);');
if (next === orig) { console.log('anchor not found'); process.exit(3); }
fs.writeFileSync(RED, next);
try { runAll('y1 变异：分段只按括号切分'); } finally {
  fs.writeFileSync(RED, orig);
  console.log('restore ok = ' + (fs.readFileSync(RED, 'utf8') === orig));
}
