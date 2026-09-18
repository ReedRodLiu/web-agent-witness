/**
 * probe-r1.js — R1：四轮共 17 类 BLOCK 向量，旧构建（39c9332，T15 修复前）vs HEAD（9952e76）
 * 全部走生产入口 runOrganize（另加 exportBundle 核对 bundle 面）。
 */
const fs = require('fs');
const path = require('path');
const { load, SBX, SBX_OLD, mkRun, runAllText, findLeaks, readLog, fp8 } = require('./lib');

const HEAD = load(SBX);
const OLD = load(SBX_OLD);

const S = (n) => 'R5v' + n + 'Zq7xT2mVp';   // 不透明串（≥12、字母+数字、无空白）
const PH = (n) => '1391111' + String(1000 + n).slice(-4);  // 手机号形态

/** 把一个 vector spec 在给定构建上跑一遍，返回 {leaks, logLeak, sameProxy} */
function exec(lib, spec, secrets, proxied) {
  const runDir = mkRun(lib, spec);
  let threw = null;
  try { lib.runOrganize(runDir, spec.opts); } catch (e) { threw = String(e && e.message); }
  let bundleErr = null;
  try { lib.exportBundle(runDir); } catch (e) { bundleErr = String(e && e.message); }
  const leaks = findLeaks(lib, runDir, secrets, { bundle: true });
  const log = readLog(runDir);
  const logText = JSON.stringify(log);
  const logLeak = secrets.filter((s) => logText.includes(s));
  const allText = JSON.stringify(runAllText(path.join(runDir, 'analysis')));
  const missingProxy = (proxied || []).filter((s) => !allText.includes(fp8(s)));
  return { leaks, logLeak, missingProxy, threw, bundleErr, runDir };
}

const V = [];
// ---------------------------------------------------------------- 第一轮（4）
V.push({
  id: 'R1-1 嵌套容器链 sessionMap.user-1001.<S>（对象键位）',
  spec: { bodyRows: [{ seq: 11, file: 'blobs/body-nest.json', text: JSON.stringify({ data: { sessionMap: { 'user-1001': { [S(1)]: { sid: 1 } } } } }) }] },
  secrets: [S(1)], proxied: [S(1)],
});
V.push({
  id: 'R1-2 根级 map 键 {<S>:{}}（无容器信号）',
  spec: { bodyRows: [{ seq: 12, file: 'blobs/body-root.json', text: JSON.stringify({ [S(2)]: { a: 1 }, keep: 'ok' }) }] },
  secrets: [S(2)], proxied: [S(2)],
});
V.push({
  id: 'R1-3 文本键位：截断副本 + socket.io 前缀帧',
  spec: {
    bodyRows: [{ seq: 13, file: 'blobs/body-trunc.json', text: JSON.stringify({ sessionMap: { [S(3)]: { sid: 1 }, filler: 'x'.repeat(400) } }).slice(0, 200) }],
    rows: [{ seq: 14, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '42' + JSON.stringify([{ sessionMap: { [S(4)]: {} } }]) } }],
  },
  secrets: [S(3), S(4)], proxied: [S(3), S(4)],
});
V.push({
  id: 'R1-4 编码变体键位：单引号伪 JSON / 无引号键 / canonical 百分号编码',
  spec: {
    rows: [
      { seq: 15, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'sessionMap':{'" + S(5) + "':{}}}" } },
      { seq: 16, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{sessionMap:{' + S(6) + ':{}}}' } },
      { seq: 17, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S(7)]: {} } })) } },
    ],
  },
  secrets: [S(5), S(6), S(7)], proxied: [S(5), S(6), S(7)],
});
// ---------------------------------------------------------------- 第二轮（4 名字位）
V.push({
  id: 'R2-1 URL 参数名（整键 / 内嵌 map / 编码两态）',
  spec: {
    rows: [
      { seq: 21, kind: 'net.request', url: 'https://fixture.local/api?' + S(11) + '=1', method: 'GET', resourceType: 'xhr', requestId: 'r21', headers: {} },
      { seq: 22, kind: 'net.request', url: 'https://fixture.local/api?data[sessionMap][' + S(12) + ']=1', method: 'GET', resourceType: 'xhr', requestId: 'r22', headers: {} },
      { seq: 23, kind: 'net.request', url: 'https://fixture.local/api?data%5BsessionMap%5D%5B' + S(13) + '%5D=1', method: 'GET', resourceType: 'xhr', requestId: 'r23', headers: {} },
      { seq: 24, kind: 'net.request', url: 'https://fixture.local/api?' + PH(1) + '=1', method: 'GET', resourceType: 'xhr', requestId: 'r24', headers: {} },
    ],
  },
  secrets: [S(11), S(12), S(13), PH(1)], proxied: [S(11), S(12), S(13), PH(1)],
});
V.push({
  id: 'R2-2 query 整键（无 = 的整项）',
  spec: { rows: [{ seq: 25, kind: 'net.request', url: 'https://fixture.local/list?' + S(14), method: 'GET', resourceType: 'xhr', requestId: 'r25', headers: {} }] },
  secrets: [S(14)], proxied: [S(14)],
});
V.push({
  id: 'R2-3 HTTP 头名 = 秘密（不透明串 + 手机号形态）',
  spec: { rows: [{ seq: 26, kind: 'net.request', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', requestId: 'r26', headers: { [S(15)]: 'v', [PH(2)]: 'v2', 'user-agent': 'demo' } }] },
  secrets: [S(15), PH(2)], proxied: [S(15), PH(2)],
});
V.push({
  id: 'R2-4 字段名（submit.fields）+ 文本名字位（form/multipart/HTML）',
  spec: {
    rows: [
      { seq: 27, kind: 'action.submit', target: { tag: 'form', name: 'f' }, fields: [{ name: S(16), type: 'text', value: 'ordinary' }], value: '' },
      { seq: 28, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'a=1&data%5BsessionMap%5D%5B' + S(17) + '%5D=2' } },
      { seq: 29, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + S(18) + ']"' } },
      { seq: 30, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '<div ' + S(19) + '="v">x</div>' } },
    ],
  },
  secrets: [S(16), S(17), S(18), S(19)], proxied: [S(16), S(17), S(18), S(19)],
});
// ---------------------------------------------------------------- 第三轮（BLOCK A–E）
V.push({
  id: 'R3-A 头名 provenance（日志 where 不得含原头名）',
  spec: { rows: [{ seq: 31, kind: 'net.request', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', requestId: 'r31', headers: { [S(21)]: 'v' } }] },
  secrets: [S(21)], proxied: [S(21)],
});
V.push({
  id: 'R3-B URL query 分隔符 ; | ~ %20',
  spec: {
    rows: [';', '|', '~', '%20'].map((sep, i) => ({ seq: 32 + i, kind: 'net.request', url: 'https://fixture.local/api?a=1' + sep + S(22 + i) + '=2', method: 'GET', resourceType: 'xhr', requestId: 'r' + (32 + i), headers: {} })),
  },
  secrets: [S(22), S(23), S(24), S(25)], proxied: [S(22), S(23), S(24), S(25)],
});
V.push({
  id: 'R3-C 对象路径分段（CJK / 空格 / 连字符前缀）',
  spec: {
    bodyRows: [{ seq: 40, file: 'blobs/body-seg.json', text: JSON.stringify({ c: { ['配置[' + S(26) + ']']: { a: 1 }, ['user map[' + S(27) + ']']: { b: 2 }, ['x-' + S(28)]: { c: 3 } } }) }],
  },
  secrets: [S(26), S(27), S(28)], proxied: [S(26), S(27), S(28)],
});
V.push({
  id: 'R3-D 内联名字位语法面（数字起始键/括号键/dataset/计算属性/GraphQL/Content-ID）',
  spec: {
    rows: [
      { seq: 41, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{sessionMap:{9' + S(29) + ':{}}}' } },
      { seq: 42, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{' + S(30) + '[a]:{}}' } },
      { seq: 43, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "el.dataset['" + S(31) + "']=1" } },
      { seq: 44, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{['" + S(32) + "']:1}" } },
      { seq: 45, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'query($' + S(33) + ':String){x}' } },
      { seq: 46, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'Content-ID: <<' + S(34) + '>>' } },
    ],
  },
  secrets: [S(29), S(30), S(31), S(32), S(33), S(34)], proxied: [S(29), S(30), S(31), S(32), S(33), S(34)],
});
// ---------------------------------------------------------------- 第四轮（BLOCK A–D）
V.push({
  id: 'R4-A name 位无 value 兄弟（struct button/summary + landmarks + action.focus）',
  spec: {
    structs: {
      'snap-00001.json': {
        format: 'struct-v0.1', v: 1, capturedAt: 1788416000000, url: 'https://fixture.local/console', title: '控制台', viewport: null, guardrails: {}, legend: {},
        tree: { tag: 'body', path: 'body', kids: [
          { tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) },
          { tag: 'button', path: 'body>button#b', name: S(41) },
          { tag: 'summary', path: 'body>summary#s', name: PH(3) },
        ] },
        landmarks: [{ role: 'region', name: S(41), path: 'body > section#s1' }], dialogOpen: false, frames: [],
        meta: { visited: 1, nodes: 3, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
      },
    },
    rows: [
      { seq: 51, kind: 'action.focus', target: { tag: 'button', name: S(41), path: 'body>button#b' } },
      { seq: 52, kind: 'action.click', target: { tag: 'summary', name: PH(3), path: 'body>summary#s' } },
    ],
  },
  secrets: [S(41), PH(3)], proxied: [S(41)],
});
V.push({
  id: 'R4-B pages[].urlPattern.queryKeys[] 派生视图',
  spec: {
    rows: [{ seq: 61, kind: 'net.request', url: 'https://fixture.local/api', method: 'GET', resourceType: 'document', requestId: 'r61', headers: {} }],
    structSeqs: {},
    page: { url: 'https://fixture.local/page?' + S(42) + '=1', title: '' },
  },
  secrets: [S(42)], proxied: [S(42)],
});
V.push({
  id: 'R4-C URL fragment 名字位',
  spec: {
    rows: [
      { seq: 62, kind: 'net.request', url: 'https://fixture.local/p#a=1&' + S(43) + '=2', method: 'GET', resourceType: 'xhr', requestId: 'r62', headers: {} },
      { seq: 63, kind: 'net.request', url: 'https://fixture.local/p#' + S(44), method: 'GET', resourceType: 'xhr', requestId: 'r63', headers: {} },
      { seq: 64, kind: 'net.request', url: 'https://fixture.local/p#q=' + PH(4), method: 'GET', resourceType: 'xhr', requestId: 'r64', headers: {} },
    ],
  },
  secrets: [S(43), S(44), PH(4)], proxied: [S(43), S(44)],
});
V.push({
  id: 'R4-D 文本名字位语法族（multipart 无引号/filename*/Content-ID 单尖括号/YAML/TOML/XML/Pointer/JSONPath/JS 解构/模板串/protobuf）',
  spec: {
    rows: [
      { seq: 71, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'Content-Disposition: form-data; name=data[sessionMap][' + S(45) + ']' } },
      { seq: 72, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "Content-Disposition: form-data; filename*=UTF-8''" + S(46) + '.txt' } },
      { seq: 73, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'Content-ID: <' + S(47) + '>' } },
      { seq: 74, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: S(48) + ' = 1' } },
      { seq: 75, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '<' + S(49) + '>x</' + S(49) + '>' } },
      { seq: 76, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{"$ref":"#/' + S(50) + '"}' } },
      { seq: 77, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '$.data.' + S(51) } },
      { seq: 78, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'const {' + S(52) + '} = obj' } },
      { seq: 79, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '`x${' + S(53) + '}y`' } },
      { seq: 80, kind: 'net.ws.frame', wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'string ' + S(54) + ' = 1;' } },
    ],
  },
  secrets: [S(45), S(46), S(47), S(48), S(49), S(50), S(51), S(52), S(53), S(54)], proxied: [S(45), S(46), S(47), S(48), S(49), S(50), S(51), S(52), S(53), S(54)],
});

// ---------------------------------------------------------------- 执行
console.log('== R1：17 类 BLOCK 向量 旧(39c9332) vs HEAD(9952e76)，生产入口 ==');
let oldLeakCount = 0, headClean = 0;
const rows = [];
for (const v of V) {
  let oldR, headR, err = null;
  try { oldR = exec(OLD, v.spec, v.secrets, []); } catch (e) { err = 'OLD-ERR ' + e.message; }
  try { headR = exec(HEAD, v.spec, v.secrets, v.proxied); } catch (e) { err = 'HEAD-ERR ' + e.message; }
  const oldLeaked = oldR && (oldR.leaks.length > 0 || oldR.logLeak.length > 0);
  const headOk = headR && headR.leaks.length === 0 && headR.logLeak.length === 0 && headR.missingProxy.length === 0 && !headR.threw;
  if (oldLeaked) oldLeakCount++;
  if (headOk) headClean++;
  rows.push({ id: v.id, oldLeaked, oldFiles: oldR ? [...new Set(oldR.leaks.map((h) => h.file))].slice(0, 4) : null, oldLog: oldR ? oldR.logLeak : null, headOk, headMiss: headR ? headR.missingProxy : null, headLeak: headR ? headR.leaks.map((h) => h.secret + '@' + h.file) : null, headThrew: headR ? headR.threw : null, err });
  console.log('\n' + v.id);
  console.log('  OLD : ' + (oldLeaked ? 'LEAK ' + JSON.stringify(rows[rows.length - 1].oldFiles) + ' logLeak=' + JSON.stringify(rows[rows.length - 1].oldLog) : 'clean(!!)'));
  console.log('  HEAD: ' + (headOk ? 'clean + 代理在位' : 'FAIL leak=' + JSON.stringify(rows[rows.length - 1].headLeak) + ' missProxy=' + JSON.stringify(rows[rows.length - 1].headMiss) + ' threw=' + rows[rows.length - 1].headThrew));
  if (err) console.log('  ' + err);
}
console.log(`\n== 汇总：旧构建泄漏 ${oldLeakCount}/${V.length}；HEAD 全清+代理在位 ${headClean}/${V.length}`);

// ---------------------------------------------------------------- R3-E 头名碰撞（特殊：期望 HEAD 抛错 fail closed）
console.log('\n== R3-E 头名代理碰撞 fail closed（真实 sha256-8 碰撞对，独立暴力搜索） ==');
const seen = new Map();
let pair = null;
for (let i = 0; i < 4000000 && !pair; i++) {
  const cand = 'K' + i;
  const h = fp8(cand);
  if (seen.has(h) && seen.get(h) !== cand) pair = [seen.get(h), cand, h];
  else seen.set(h, cand);
}
console.log('  碰撞对 =', pair[0], '/', pair[1], '→', pair[2]);
const colSpec = { rows: [{ seq: 90, kind: 'net.request', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', requestId: 'r90', headers: { [pair[0]]: 'vA', [pair[1]]: 'vB' } }] };
{
  const runDirO = mkRun(OLD, colSpec);
  let threwO = null; try { OLD.runOrganize(runDirO); } catch (e) { threwO = e.message; }
  const netO = fs.existsSync(path.join(runDirO, 'analysis/evidence/network.ndjson'))
    ? JSON.parse(fs.readFileSync(path.join(runDirO, 'analysis/evidence/network.ndjson'), 'utf8').split('\n')[0]).headers : null;
  console.log('  OLD : threw=' + threwO + ' headers=' + JSON.stringify(netO) + (netO && Object.keys(netO).length === 1 ? '  ← 静默合并（丢值）' : ''));
  const runDirH = mkRun(HEAD, colSpec);
  let threwH = null; try { HEAD.runOrganize(runDirH); } catch (e) { threwH = e.message; }
  console.log('  HEAD: threw=' + JSON.stringify(threwH) + '  错误信息含原键=' + (threwH ? (threwH.includes(pair[0]) || threwH.includes(pair[1])) : 'n/a'));
}
