/**
 * 最小探针 2（只读核验用）：三项 S0 声明式复跑
 *   S0-a value separator 开放空间（空格 / NBSP 分隔）
 *   S0-b 无容器信号 key（根级纯键，无任何容器名）
 *   S0-c 非兜底结构上下文字段（七清单结构位置的 URL/文本字段）
 * 手法 = 直接驱动生产入口 redactDoc / runOrganize，读真实产物。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadRedactionRules, createRedactionEngine } = require('../dist/src/organize/redaction');
const { runOrganize } = require('../dist/src/organize/organize-cli');
const { generateRunId } = require('../dist/src/run-id');

const eng = () => createRedactionEngine(loadRedactionRules({ env: {} }));

// ---------------------------------------------------------------- S0-a：值位分隔符开放空间
console.log('=== S0-a value separator 开放空间 ===');
{
  const SP = 'abcdefghijklmnopqrstuvwx';                  // 长纯字母（AWS 形家族）
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const cases = [
    ['空格分隔 k=v', 'token ' + SP],
    ['空格分隔 k: v', 'token: ' + SP],
    ['NBSP 分隔', 'token\u00a0' + SP],
    ['制表符分隔', 'token\t' + SP],
  ];
  for (const [label, text] of cases) {
    const e = eng();
    const doc = { rows: [{ payload: { text } }] };
    e.redactDoc(doc, 'evidence/net-ws.ndjson', W);
    const out = doc.rows[0].payload.text;
    console.log(label.padEnd(16), out.includes(SP) ? 'LEAK  -> ' + JSON.stringify(out) : 'clean -> ' + JSON.stringify(out));
  }
}

// ---------------------------------------------------------------- S0-b：无容器信号 key
console.log('\n=== S0-b 无容器信号 key（根级） ===');
{
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const cases = [
    ['根级纯字母>=12', JSON.stringify({ abcdefghijklmnop: { a: 1 } })],
    ['根级 16hex', JSON.stringify({ 'a1b2c3d4e5f60718': { a: 1 } })],
    ['根级空格分隔', JSON.stringify({ ['cfg ' + 'abcdefghijklmnop']: { a: 1 } })],
    ['根级 CJK 紧邻', JSON.stringify({ '配置abcdefghijklmnop': { a: 1 } })],
  ];
  for (const [label, text] of cases) {
    const e = eng();
    const doc = { rows: [{ payload: { text } }] };
    e.redactDoc(doc, 'evidence/net-ws.ndjson', W);
    const out = doc.rows[0].payload.text;
    const leaked = /abcdefghijklmnop|a1b2c3d4e5f60718/.test(out);
    console.log(label.padEnd(18), leaked ? 'LEAK  -> ' + out : 'clean -> ' + out);
  }
}

// ---------------------------------------------------------------- S0-c：非兜底结构上下文字段
console.log('\n=== S0-c 非兜底结构上下文字段（redactDoc 无 userDataKeys 门） ===');
{
  const SEC = 'abcdefghijklmnopqrstuvwx';
  const docs = [
    ['pages[].title', { pages: [{ title: 'note jsessionid=' + SEC }] }, 'pages.json'],
    ['correlation.actionName', { correlation: { forward: [{ actionName: SEC }] } }, 'correlation.json'],
    ['endpoints.action', { endpoints: [{ triggeredBy: [{ action: SEC }] }] }, 'endpoints.json'],
    ['index overview', { overview: { note: SEC } }, 'index.json'],
  ];
  for (const [label, doc, file] of docs) {
    const e = eng();
    e.redactDoc(doc, file);
    const out = JSON.stringify(doc);
    console.log(label.padEnd(26), out.includes(SEC) ? 'LEAK  -> ' + out.slice(0, 140) : 'clean -> ' + out.slice(0, 140));
  }
}
