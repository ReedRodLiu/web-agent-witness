/**
 * probe-r2d.js — 生产级确认（第五轮新发现）：
 *  N1 文本名字位语法族相邻形态（XML 元素名+属性 / PI / CSS @media·@supports / JS 反射·Map API 实参）
 *  N2 组合位置（同一秘密：URL 名 + 头名 + 字段名 + body 键）
 *  N3 对照：已修形态在同 run 内 clean（证明判据可判别）
 */
const fs = require('fs');
const path = require('path');
const { load, SBX, mkRun, runAllText, readLog, fp8 } = require('./lib');
const HEAD = load(SBX);
const S = (n) => 'Rc' + String(n).padStart(2, '0') + 'Qw8zNv3m';

function prod(label, spec, secrets) {
  const runDir = mkRun(HEAD, spec);
  let threw = null;
  try { HEAD.runOrganize(runDir); } catch (e) { threw = String(e.message); }
  const files = runAllText(path.join(runDir, 'analysis'));
  console.log('\n===== ' + label + (threw ? '  [threw: ' + threw + ']' : ''));
  for (const s of secrets) {
    const hits = files.filter((f) => f.text.includes(s)).map((f) => f.rel);
    console.log(`  ${s} → ${hits.length ? 'B 类明文: ' + hits.join(', ') : 'clean'}  ${files.some((f) => f.text.includes(fp8(s))) ? '(代理在位)' : ''}`);
    for (const h of files.filter((f) => f.text.includes(s))) {
      const i = h.text.indexOf(s);
      console.log('      ' + h.rel + ' :: ' + h.text.slice(Math.max(0, i - 80), i + s.length + 30).replace(/\n/g, ' '));
    }
  }
  return runDir;
}

// N1：每种语法形态单独 run（经 net-ws payload.text 与 body sampleText 两路径）
const shapes = [
  ['N1a XML 元素名带属性（`<name attr="1">`）', (s) => '<' + s + ' attr="1">x</' + s + '>', 'ws'],
  ['N1b XML 处理指令（`<?name …?>`）', (s) => '<?' + s + ' version="1.0"?>', 'ws'],
  ['N1c XML 注释内元素名', (s) => '<!-- <' + s + ' attr="1"> -->', 'ws'],
  ['N1d CSS @media 条件（`(name: v)`）', (s) => '@media (' + s + ': 100px) { }', 'ws'],
  ['N1e CSS @supports 条件', (s) => '@supports (' + s + ': grid) { }', 'ws'],
  ['N1f JS Reflect.set 实参', (s) => "Reflect.set(obj, '" + s + "', 1)", 'ws'],
  ['N1g JS Object.defineProperty 实参', (s) => "Object.defineProperty(o, '" + s + "', {value:1})", 'ws'],
  ['N1h Map.set 实参', (s) => "m.set('" + s + "', 1)", 'ws'],
  ['N1i 对照：已修 - dataset 名位（同族，应为 clean）', (s) => "el.dataset['" + s + "']=1", 'ws'],
  ['N1j 对照：已修 - YAML 键（应为 clean）', (s) => s + ': 1', 'ws'],
];
let i = 0;
for (const [label, make, ch] of shapes) {
  i++;
  const s = S(i);
  const text = make(s);
  const spec = ch === 'ws'
    ? { rows: [{ seq: 50 + i, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: text.length, payload: { text } }] }
    : { bodyRows: [{ seq: 50 + i, file: 'blobs/body-s' + i + '.txt', text, mime: 'text/plain', url: 'https://fixture.local/x' }] };
  prod(label, spec, [s]);
}
// body sampleText 路径（非 JSON body）
{
  const s = S(31);
  prod('N1k body sampleText 路径（非 JSON body 内的 XML 元素名带属性）', { bodyRows: [{ seq: 81, file: 'blobs/body-xmlish.txt', text: '<root><' + s + ' a="1">y</' + s + '></root>', mime: 'text/xml' }] }, [s]);
}

// N2：同一秘密多位置组合（URL 名 + 头名 + 字段名 + body 键 + 文本名位）
{
  const s = S(41);
  const spec = {
    bodyRows: [{ seq: 91, file: 'blobs/body-c.json', text: JSON.stringify({ sessionMap: { [s]: { sid: 1 } } }) }],
    rows: [
      { seq: 92, kind: 'net.request', url: 'https://fixture.local/api?' + s + '=1', method: 'GET', resourceType: 'xhr', requestId: 'r92', headers: { [s]: 'v' } },
      { seq: 93, kind: 'action.submit', target: { tag: 'form', name: 'f' }, fields: [{ name: s, type: 'text', value: 'ord' }] },
      { seq: 94, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'a=1&data[sessionMap][' + s + ']=2' } },
    ],
  };
  prod('N2 同一秘密 ×5 位置（URL 名/头名/字段名/body map 键/文本名位）', spec, [s]);
}
// N3：对照——同 run 内已修形态全 clean
{
  const s = S(42);
  const spec = {
    rows: [
      { seq: 95, kind: 'net.request', url: 'https://fixture.local/p#a=1&' + s + '=2', method: 'GET', resourceType: 'xhr', requestId: 'r95', headers: {} },
      { seq: 96, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "Content-Disposition: form-data; filename*=UTF-8''" + s + '.txt' } },
    ],
  };
  prod('N3 对照：fragment 名位 + filename* 名位（应 clean）', spec, [s]);
}
