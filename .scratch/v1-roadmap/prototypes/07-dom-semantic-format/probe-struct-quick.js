// 临时核验脚本：解析 struct.json 节点构成（只读）
'use strict';
const path = require('path');
const file = process.argv[2];
const s = require(path.resolve(file));
function walk(n, fn) {
  if (Array.isArray(n)) { n.forEach((x) => walk(x, fn)); return; }
  if (n && typeof n === 'object') fn(n);
  if (n && n.kids) n.kids.forEach((x) => walk(x, fn));
}
const nodes = [];
let texts = 0;
walk(s.tree, (n) => { if (n.tag) nodes.push(n); if (n.t) texts++; });
console.log('meta:', JSON.stringify(s.meta));
console.log('landmarks:', JSON.stringify(s.landmarks));
console.log('main kids top:', JSON.stringify((s.tree.kids || []).map((k) => k.tag || ('t:' + String(k.t).slice(0, 16)))));
console.log('buttons:', JSON.stringify(nodes.filter((n) => n.tag === 'button').map((n) => n.name)));
console.log('links:', JSON.stringify(nodes.filter((n) => n.tag === 'a').map((n) => n.name).slice(0, 12)));
console.log('textareas:', nodes.filter((n) => n.tag === 'textarea').length);
console.log('canvas:', JSON.stringify(nodes.filter((n) => n.tag === 'canvas').map((n) => [n.path, n.w, n.h])));
console.log('textBlocks:', texts);
console.log('frames:', (s.frames || []).map((f) => f.url + ' topKids=' + (f.tree && f.tree.kids ? f.tree.kids.length : 0)).join(' | '));
