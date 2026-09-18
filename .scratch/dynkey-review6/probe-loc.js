/* R2 precise locator: which JSON pointer holds the plaintext secret */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const runDir = fs.readFileSync(path.join(__dirname, 'lp-rundir.txt'), 'utf8').trim();
const SEC = {
  structName: 'Zq7xK2mVpR4t', structValue: 'Hm3pLd9wXc2Q', structText: 'Bn6vRt4yUi8O',
  structId: 'Wq5zNc7mLk3J', structLandmk: 'Pv2xSf8nQa6D', structTitle: 'Tb4rYe9uIo1P',
  structHref: 'Vc3kNq7zWs5L', pageTitle: 'Jd8mFs2vQx7Z', urlQName: 'Kf9nGt4wRy2M',
  urlPathSeg: 'Lg2pBv6xNz8Q', urlQValue: 'Mh4rCw9yPk3T', hdrName: 'Nj6tDx8zQl5V',
  hdrValue: 'Pk8vFy3bRm7W', actName: 'Ql4wGz9cSn2X', actKey: 'Rm6xHa5dTp4Y',
  actCtx: 'Sn8yJb7eVq6Z', actNote: 'Tp2zKc9fWr8A', bodyKey: 'Uq4aLe6gXs2B',
  bodyVal: 'Vr6bMf8hYt4C', wsPayloadKey: 'Ws8cNg2iZu6D', dlFilename: 'Xt2dOh4jAv8E',
  dlText: 'Yu6ePi4kBh2F', shotFile: 'Zv8fQj6lCi4G', vidPath: 'Aw2gRk8mDj6H',
  structFrame: 'Bx4hSl2nEk8J',
};
const ALL = Object.values(SEC);

function findPath(node, secret, ptr, out) {
  if (typeof node === 'string') {
    if (node.includes(secret)) out.push(ptr);
    return;
  }
  if (Array.isArray(node)) { node.forEach((x, i) => findPath(x, secret, ptr + '/' + i, out)); return; }
  if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) {
      if (k.includes(secret)) out.push(ptr + '/' + k + '  <— OBJECT KEY');
      findPath(node[k], secret, ptr + '/' + k, out);
    }
  }
}

const analysisDir = path.join(runDir, 'analysis');
console.log('analysis =', analysisDir);
for (const [rel, text] of L.allText(analysisDir)) {
  if (rel.endsWith('.md')) {
    for (const s of ALL) if (text.includes(s)) {
      const lines = text.split('\n').filter((l) => l.includes(s));
      console.log(`\n${rel}  [MARKDOWN, secret ${s}]`);
      lines.forEach((l) => console.log('   ' + l.trim().slice(0, 200)));
    }
    continue;
  }
  let doc;
  try { doc = rel.endsWith('.ndjson') ? text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) : JSON.parse(text); }
  catch { continue; }
  for (const [name, s] of Object.entries(SEC)) {
    const out = [];
    findPath(doc, s, '', out);
    if (out.length) console.log(`${rel}  ${name}=${s}\n     ` + out.join('\n     '));
  }
}
