/* 第八轮复审自写工具库（未复用历史轮次脚本）——加载指定沙箱构建的引擎并做文本/文档级探测。 */
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const SB = process.env.REV8_SB || 'D:/development/dynkey-review8';

function mod(rel) {
  return require(path.join(SB, 'dist', rel));
}
const redaction = mod('src/organize/redaction.js');

function fp(v) {
  return 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);
}
function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function mkEngine() {
  return redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));
}

/** 对单个字符串做「内容副本」上下文（userDataKeys 全文本）脱敏，返回结果。 */
function scrubString(text, key = 'text', file = 'evidence/net-ws.ndjson', opts = { userDataKeys: true, fallbackMedium: 'netBody' }) {
  const eng = mkEngine();
  const doc = { rows: [{ [key]: text }] };
  eng.redactDoc(doc, file, opts);
  return { out: doc.rows[0][key], log: eng.log() };
}

/** 对文档做脱敏，返回 {json, log}。 */
function redactDocOf(doc, file, opts) {
  const eng = mkEngine();
  eng.redactDoc(doc, file, opts);
  return { json: JSON.stringify(doc), log: eng.log(), doc };
}

/** 找明文命中（按注入的秘密列表）。 */
function leaksIn(text, secrets) {
  return secrets.filter((s) => text.includes(s));
}

function tree(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r);
      else out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
}

function allText(dir) {
  return tree(dir).map((r) => fs.readFileSync(path.join(dir, r), 'utf8')).join('\n');
}

module.exports = { SB, mod, redaction, fp, sha256, mkEngine, scrubString, redactDocOf, leaksIn, tree, allText };
