/**
 * 分诊探针（T15 dynamic-key 轮，2026-09-17）：
 *  §9 裸 `key` header / §10 三类编码变体 / §11 VR04 —— 用真实引擎与生产入口测量，
 *  为 S0/S1/S2 分类提供证据。全部 DEMO 假值。
 */
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');

const OPAQUE = 'Zq7xK2mVpR4t';                                  // 无值形态规则可命中的不透明串
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f';
const PHONE = '13800000000';

const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
const run = (label, doc, opts) => {
  const inst = createRedactionEngine(loadRedactionRules({ env: {} }));
  inst.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leak = (s) => out.includes(s);
  console.log(`[${label}]`);
  console.log('   out =', out.slice(0, 260));
  console.log('   leak: opaque=' + leak(OPAQUE) + ' jwt=' + leak(JWT) + ' phone=' + leak(PHONE));
  const log = inst.log();
  if (log.length) console.log('   log:', log.map((e) => `${e.rule}/${e.action}/${e.where}`).join(' | ').slice(0, 220));
};

console.log('===== §10 三类编码变体（以「键锚定不透明值」与「值形态秘密」两类各测）=====');
// 标准 JSON（对照基线）：键锚定 → 应被处理
run('baseline JSON {"token":"<opaque>"}', { rows: [{ payload: { text: '{"token":"' + OPAQUE + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
// ㈠ 单引号伪 JSON
run('single-quote opaque', { rows: [{ payload: { text: "{'token':'" + OPAQUE + "'}" } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('single-quote jwt', { rows: [{ payload: { text: "{'token':'" + JWT + "'}" } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('single-quote phone', { rows: [{ payload: { text: "{'mobile':'" + PHONE + "'}" } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
// ㈡ 无引号键
run('unquoted-key opaque', { rows: [{ payload: { text: '{token:"' + OPAQUE + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('unquoted-key jwt', { rows: [{ payload: { text: '{token:"' + JWT + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('unquoted-key phone', { rows: [{ payload: { text: '{mobile:"' + PHONE + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
// ㈢ URL 编码
run('urlencoded opaque', { rows: [{ payload: { text: encodeURIComponent('{"token":"' + OPAQUE + '"}') } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('urlencoded jwt', { rows: [{ payload: { text: encodeURIComponent('{"token":"' + JWT + '"}') } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('urlencoded phone', { rows: [{ payload: { text: encodeURIComponent('{"mobile":"' + PHONE + '"}') } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });

console.log('===== §9 裸 key header（value = 高熵不透明随机串）=====');
run('headers {key: opaque}', { rows: [{ headers: { key: OPAQUE } }] }, { userDataKeys: true, headerKeys: true });
run('headers {key: opaque} 对照 authorization', { rows: [{ headers: { authorization: OPAQUE } }] }, { userDataKeys: true, headerKeys: true });

console.log('===== §11 VR04 10/8 分支 =====');
run('ip 10.20.30.40', { note: 'host 10.20.30.40 end' }, {});
run('ip 192.168.10.20（对照）', { note: 'host 192.168.10.20 end' }, {});

console.log('===== dynamic-key 现状（修复前，对照基线与预期 FAIL 点）=====');
run('map key opaque under sessionMap', { rows: [{ digest: { sample: { data: { sessionMap: { [OPAQUE]: { sid: 1 } } } } } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
