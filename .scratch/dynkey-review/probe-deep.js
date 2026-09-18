/**
 * 深挖探针（reviewer 自写）：对可疑泄漏用例打印完整输出、代理、日志。
 */
const path = require('path');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));
const S = L.SEC, fp = L.fp;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
const J = JSON.stringify;

function show(name, doc, opts, secret) {
  const e = eng();
  let err = null;
  try { e.redactDoc(doc, 'evidence/net-ws.ndjson', opts ?? OPTS); } catch (ex) { err = String(ex.message); }
  const out = J(doc);
  console.log('\n### ' + name + (err ? '  [ERR: ' + err + ']' : ''));
  console.log('  leak=' + out.includes(secret) + '  out=' + out.slice(0, 320));
  const log = e.log();
  if (log.length) console.log('  log=' + log.map((x) => x.rule + '@' + x.where).join(' | ').slice(0, 300));
}

show('08 sessionMap.data.<secret>', { rows: [{ payload: { text: J({ sessionMap: { data: { [S.K_MAP_A]: {} } } }) } }] }, OPTS, S.K_MAP_A);
show('09 sessionMap.sessionMap.<secret>', { rows: [{ payload: { text: J({ sessionMap: { sessionMap: { [S.K_MAP_A]: {} } } }) } }] }, OPTS, S.K_MAP_A);
show('08b sessionMap.<outerOpaque>.data.<secret>', { rows: [{ payload: { text: J({ sessionMap: { [S.K_MAP_B]: { data: { [S.K_MAP_A]: {} } } } }) } }] }, OPTS, S.K_MAP_A);
show('08c sessionMap.legitUser.<secret>', { rows: [{ payload: { text: J({ sessionMap: { 'user-1001': { [S.K_MAP_A]: {} } } }) } }] }, OPTS, S.K_MAP_A);
show('07 70-deep', { rows: [{ payload: { text: J((() => { let o = { sessionMap: { [S.K_MAP_A]: {} } }; for (let i = 0; i < 70; i++) o = { n: o }; return o; })()) } }] }, OPTS, S.K_MAP_A);
show('65-deep (just past cap)', { rows: [{ payload: { text: J((() => { let o = { sessionMap: { [S.K_MAP_A]: {} } }; for (let i = 0; i < 66; i++) o = { n: o }; return o; })()) } }] }, OPTS, S.K_MAP_A);
show('60-deep (under cap)', { rows: [{ payload: { text: J((() => { let o = { sessionMap: { [S.K_MAP_A]: {} } }; for (let i = 0; i < 60; i++) o = { n: o }; return o; })()) } }] }, OPTS, S.K_MAP_A);
show('21 socket.io prefix', { rows: [{ payload: { text: '42' + J({ sessionMap: { [S.K_MAP_A]: { sid: 1 } } }) } }] }, OPTS, S.K_MAP_A);
show('22 prose prefix', { rows: [{ payload: { text: 'note ' + J({ sessionMap: { [S.K_MAP_A]: { sid: 1 } } }) } }] }, OPTS, S.K_MAP_A);
show('23 trailing garbage', { rows: [{ payload: { text: J({ sessionMap: { [S.K_MAP_A]: { sid: 1 } } }) + '<END>' } }] }, OPTS, S.K_MAP_A);
show('24 root-level opaque key (json string)', { rows: [{ payload: { text: J({ [S.K_MAP_A]: { sid: 1 } }) } }] }, OPTS, S.K_MAP_A);
show('24b root-level opaque key + nested sessionMap', { rows: [{ payload: { text: J({ [S.K_MAP_A]: { sid: 1 }, sessionMap: { [S.K_MAP_B]: {} } }) } }] }, OPTS, S.K_MAP_A);
show('28 single-quote pseudo json dynamic key', { rows: [{ payload: { text: "{'sessionMap':{'" + S.K_MAP_A + "':{'sid':1}}}" } }] }, OPTS, S.K_MAP_A);
show('29 unquoted dynamic key', { rows: [{ payload: { text: '{sessionMap:{' + S.K_MAP_A + ':1}}' } }] }, OPTS, S.K_MAP_A);
show('29b unquoted quoted dynamic key', { rows: [{ payload: { text: '{sessionMap:{"' + S.K_MAP_A + '":{}}}' } }] }, OPTS, S.K_MAP_A);
show('30 percent-encoded json with dynamic key', { rows: [{ payload: { text: encodeURIComponent(J({ sessionMap: { [S.K_MAP_A]: {} } })) } }] }, OPTS, S.K_MAP_A);
show('34 regionMap.session (over-redaction?)', { rows: [{ payload: { text: J({ regionMap: { session: { a: 1 } } }) } }] }, OPTS, 'session');
show('34b regionMap.session.value', { rows: [{ payload: { text: J({ regionMap: { session: { a: 1 } } }) } }] }, OPTS, 'a');
show('36 two different keys', { rows: [{ payload: { text: J({ sessionMap: { [S.K_MAP_A]: {}, [S.K_MAP_B]: {} } }) } }] }, OPTS, S.K_MAP_A);
show('35 same key two containers', { rows: [{ payload: { text: J({ sessionMap: { [S.K_MAP_A]: {} }, other: { tokenMap: { [S.K_MAP_A]: {} } } }) } }] }, OPTS, S.K_MAP_A);
