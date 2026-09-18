/*
 * 对象键位（map key）作用面攻击——第八轮：验证轮7「作用面改判据」是否同样关闭了键位面，
 * 以及键位面本身是否存在形态盲区。
 * 对象以「内容副本对象」形态喂入：userDataKeys 门 + renameMedium 仅对**串内解析**建立；
 * 声明式入口 redactUserDataKeys 给出 renameMedium=null（作用域判据仍走 jsonKey 容器）。
 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const FORMS = {
  MIX: 'Rq41xK2mVpR4t',
  HYPH: 'Rq41xK2m-VpR4tYw8',
  UUID: '550e8400-e29b-41d4-a716-446655440000',
  DOT: 'Rq41xK2m.VpR4tYw8',
  COLON: 'Rq41xK2m:VpR4tYw8',
  AWS: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  B64: 'Rq41xK2m+VpR4tYw8/abc9Z=',
  SP: 'Rq41xK2m VpR4tYw8',
  L16: 'a1b2c3d4e5f60718',
  U24: 'sess_9f8e7d6c5b4a3f21',
  ITEM: 'item_9f3ka2mx7q1zb4c8d5e6',
};
const ret = [];
for (const [name, S] of Object.entries(FORMS)) {
  // ① 作为**字符串内 JSON** 的键（walk 的 parse 分支 → renameMedium 建立 → dynamicKeyRule）
  {
    const eng = mkEngine();
    const doc = { rows: [{ payload: { text: JSON.stringify({ data: { [S]: { v: 1 } } }) } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const j = JSON.stringify(doc);
    ret.push({ name, pos: 'strJSON键', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
  // ② 作为**对象文档**的键（walk 的 object 分支；renameMedium 仅当该对象解析自字符串）
  {
    const eng = mkEngine();
    const doc = { data: { [S]: { v: 1 } } };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const j = JSON.stringify(doc);
    ret.push({ name, pos: 'objDoc键', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
  // ③ 声明式入口（digest.sample 形态；renameMedium 传入 medium）
  {
    const eng = mkEngine();
    const doc = { wrapper: { [S]: { v: 1 } } };
    eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    const j = JSON.stringify(doc);
    ret.push({ name, pos: '声明式键', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
}
const pad = Math.max(...ret.map((r) => r.name.length));
let cur = '';
for (const r of ret) {
  if (r.name !== cur) { console.log(''); cur = r.name; }
  console.log(r.name.padEnd(pad), '|', r.pos.padEnd(10), '|', r.leak ? 'LEAK ' : 'clean', '| proxy=' + (r.proxy ? 'y' : 'n'));
}
