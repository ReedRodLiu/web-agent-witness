/**
 * probe-r3r7.js — R3（structural/user-data 边界）、R4（过度改写量化）、R5（碰撞安全）、
 * R6（表示质量与 provenance）、R7（递归边界 10 项）、R9（幂等与确定性）。
 */
const L = require('./probe-lib.js');
const fs = require('fs');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const { fp, sha8 } = L;

function page() { return { url: 'https://f/', title: '' }; }
function rowsBase(extra) {
  const pg = page();
  return [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: pg, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: pg },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: pg,
      snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    ...extra,
    { v: 1, seq: 99, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 99 },
  ];
}

// ============================================================ R3: structural 边界
console.log('===== R3: structural/user-data 边界（独立 fixture）=====');
{
  const S1 = 'Ak3xK2mVpR4t', S2 = 'Bk3xK2mVpR4t';
  const body = JSON.stringify({
    // schema 结构同名键（必须逐字保留）
    page: { url: 'https://ignored/x', method: 'GET', steps: 3, evidence: 'e-1', seq: 1, kind: 'net.body', ts: 1, digest: { keys: [], sample: {} } },
    // 安全映射键（非凭证容器）
    regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    // 描述性容器内的普通键
    profile: { type: 'x', value: 'y', name: 'z', data: { a: 1 } },
    // 凭证容器（应改名）
    sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } },
    // 结构键伪装：用户对象里也有 evidence / index / redaction
    masquerade: { evidence: [1, 2], index: 'i', redaction: 'r' },
  });
  const stTree = {
    tag: 'body', path: 'body', kids: [
      { tag: 'input', path: 'input#a', name: 'jsessionid', value: 'Ck3xK2mVpR4t' },
      { tag: 'div', path: 'div#b', name: S1, value: 'Dk3xK2mVpR4t' },
      { t: 'text' },
    ],
  };
  const runDir = L.mkRun(HEAD, {
    rows: rowsBase([
      { v: 1, seq: 4, kind: 'action.submit', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(), url: 'https://f/api', target: { tag: 'FORM', name: 'f', path: 'form#a', action: 'https://f/api' }, fields: [{ name: 'username', type: 'text', value: 'zhangsan' }, { name: 'qty', type: 'text', value: '2' }] },
      {
        v: 1, seq: 5, kind: 'net.body', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page: page(),
        url: 'https://f/api/list', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, mimeType: 'application/json',
        ref: { file: 'blobs/b.json', sha256: sha8(body), size: body.length }, sha256: sha8(body),
      },
    ]),
    blobs: { 'blobs/b.json': body, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: stTree } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const A = path.join(runDir, 'analysis');

  // ① 六清单 + index 的顶层结构键
  const expectTop = {
    'snapshots.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'params', 'groups'],
    'pages.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'pages'],
    'flows.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'flows'],
    'endpoints.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'endpoints', 'ws', 'summary'],
    'correlation.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt', 'params', 'forward', 'reverse', 'chains', 'summary'],
    'coverage.json': ['v', 'kind', 'schema', 'runId', 'generatedAt', 'rawCompletedAt'],
  };
  let ok = true;
  for (const [f, keys] of Object.entries(expectTop)) {
    const d = L.readJson(path.join(A, f));
    const miss = keys.filter((k) => !(k in d));
    if (miss.length) { ok = false; console.log(`  [FAIL] ${f} 顶层结构键缺失: ${JSON.stringify(miss)}`); }
  }
  console.log('  六清单顶层结构键完整: ' + ok);
  // 结构键中的 sha256: 代理名扫描（不得出现在 schema 结构位置）
  const structFile = L.readJson(path.join(A, 'evidence/structs', fs.readdirSync(path.join(A, 'evidence/structs'))[0]));
  const structKeys = Object.keys(structFile).concat(Object.keys(structFile.meta || {}));
  console.log('  struct 文档顶层键 = ' + JSON.stringify(structKeys));
  console.log('  struct tree 节点键 = ' + JSON.stringify(Object.keys(structFile.tree)) + ' 子节点 = ' + JSON.stringify(structFile.tree.kids.map((k) => Object.keys(k))));
  // struct 里具名凭证控件值应被处理；name=秘密 的情况如实记录
  const structText = JSON.stringify(structFile);
  console.log('  struct: jsessionid 值已处理 = ' + !structText.includes('Ck3xK2mVpR4t') + ' ; name=秘密 泄漏 = ' + structText.includes(S1));
  // digest.keys / sample 结构
  const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson')[0];
  console.log('  digest 键 = ' + JSON.stringify(Object.keys(bd.digest)));
  console.log('  digest.keys = ' + JSON.stringify(bd.digest.keys));
  const sampleKeys = Object.keys(bd.digest.sample);
  console.log('  sample 顶层键 = ' + JSON.stringify(sampleKeys));
  console.log('  sample.page 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.page || {})));
  console.log('  sample.regionsMap 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.regionsMap || {})));
  console.log('  sample.profile 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.profile || {})));
  console.log('  sample.masquerade 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.masquerade || {})));
  console.log('  sample.sessionMap 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.sessionMap || {})));
  // 七清单里是否出现非预期 sha256: 值（仅网页身份/代理等）
  for (const f of ['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json']) {
    const t = fs.readFileSync(path.join(A, f), 'utf8');
    const hits = [...t.matchAll(/"sha256:[0-9a-f]{8}"/g)].length;
    console.log(`  ${f}: "sha256:*" 字面出现次数 = ${hits}`);
  }
  // index.json 的 redaction 声明
  const idx = L.readJson(path.join(A, 'index.json'));
  console.log('  index.redaction.mediaCoverage.textAuto = ' + JSON.stringify(idx.redaction?.mediaCoverage?.textAuto));
  console.log('  log 中结构位置条目 = ' + JSON.stringify(L.readJson(path.join(A, 'redaction/log.json')).entries.filter((e) => /(snapshots|pages|flows|endpoints|correlation|coverage)\.json#\/(v|kind|schema|runId|generatedAt|rawCompletedAt|groups|pages|flows|endpoints|ws|summary|forward|reverse|chains)/.test(e.where))));
}

// ============================================================ R4: 过度改写量化
console.log('\n===== R4: 过度改写量化（典型业务响应）=====');
{
  const eng = L.newEngine(HEAD).eng;
  const uuid = (n) => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c, i) => '0123456789abcdef'[(n * 7 + i) % 16]);
  const biz = {
    code: 0, message: 'ok', success: true,
    data: {
      list: [
        { orderId: 'DD20260917001234', orderNo: 'SO-2026-0917-0001', uuid: uuid(1), createTime: '2026-09-17 10:20:30', updateAt: 1788416000000,
          customer: { name: '张三丰', phone: '13800001111', email: 'zhang@example.com', company: '某某科技有限公司' },
          amount: 12345.67, status: 'PAID', statusText: '已支付', remark: '备注：核对订单 DEMO2026' },
        { orderId: 'DD20260917001235', orderNo: 'SO-2026-0917-0002', uuid: uuid(2), createTime: '2026-09-17 11:00:00', total: 100 },
      ],
      total: 2, pageNum: 1, pageSize: 20, hasNext: false,
      客户列表: [{ 编号: 'C-001', 名称: '张三', 手机号: '13800002222' }],
      deviceMap: { 'device-8f3a1b': { online: true }, 'device-9c2d4e': { online: false } },
      sessionMap: { 'sess-abc123': { ttl: 60 } },
      tokenMap: { 'tok-xyz789': { ttl: 30 } },
      't-1001': { a: 1 }, 'order-2026-0917-001': { b: 2 },
      'DD20260917001234': { c: 3 },
      '8f3a1b2c': { d: 4 },
      'abcDEF123456': { e: 5 },
    },
    timestamp: 1788416000123, traceId: 'a1b2c3d4e5f60718', requestId: uuid(3),
  };
  const before = JSON.parse(JSON.stringify(biz));
  const doc = { rows: [{ payload: { text: JSON.stringify(biz) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const afterObj = JSON.parse(doc.rows[0].payload.text);
  // 统计键改名
  const renamed = [];
  const collect = (a, b, p) => {
    for (const k of Object.keys(a)) {
      const nb = Object.keys(b);
      const nk = nb.includes(k) ? k : nb.find((x) => /^sha256:[0-9a-f]{8}$/.test(x) && !(k in b) && nb.indexOf(x) === nb.indexOf(k));
      if (nk === undefined || nk === null) { renamed.push({ path: p + '/' + k, to: '(merged?)' }); continue; }
      if (nk !== k) renamed.push({ path: p + '/' + k, to: nk });
      if (a[k] && typeof a[k] === 'object' && b[nk] && typeof b[nk] === 'object' && !Array.isArray(a[k])) collect(a[k], b[nk], p + '/' + k);
    }
  };
  collect(before, afterObj, '');
  const totalKeys = (function count(o) { let n = 0; if (o && typeof o === 'object') { for (const k of Object.keys(o)) { n++; n += count(o[k]); } } return n; })(before);
  console.log(`  总键数 = ${totalKeys}，被改名 = ${renamed.length}`);
  for (const r of renamed) console.log(`    ${r.path} → ${r.to}`);
  console.log(`  改名比例 = ${(renamed.length / totalKeys * 100).toFixed(1)}%`);
  // 值层面：安全值是否被误改
  const beforeText = JSON.stringify(before), afterText = JSON.stringify(afterObj);
  for (const probe of ['DD20260917001234', 'SO-2026-0917-0001', '设备', 'PAID', '已支付', '张*丰', '138****1111', 'z***@example.com', '13800002222']) {
    const inB = beforeText.includes(probe), inA = afterText.includes(probe);
    if (inB || inA) console.log(`    值探针 ${JSON.stringify(probe)}: 改前含=${inB} 改后含=${inA}`);
  }
}

// ============================================================ R5: 碰撞安全
console.log('\n===== R5: 碰撞安全（真实 sha256-8 碰撞 + 植入）=====');
{
  // 真实碰撞对（首轮报告登记：K58387 / K183074 → sha256:c61f451b，自行复算验证）
  const k1 = 'K58387', k2 = 'K183074';
  console.log(`  fp(${k1})=${fp(k1)} fp(${k2})=${fp(k2)} 同=${fp(k1) === fp(k2)}`);
  const eng = L.newEngine(HEAD).eng;
  const obj = { sessionMap: { [k1]: { a: 1 }, [k2]: { b: 2 } } };
  const snap = JSON.stringify(obj);
  let err = null;
  try { eng.redactUserDataKeys(obj, { file: 'f', pointer: '/p', medium: 'netBody' }); } catch (e) { err = e; }
  console.log('  真实碰撞对同对象 → throw=' + !!err + ' 错误含原键=' + (err ? (String(err.message).includes(k1) || String(err.message).includes(k2)) : 'n/a') + ' 对象未变=' + (JSON.stringify(obj) === snap) + ' 台账条数=' + eng.log().length);
  // 植入既有兄弟键为代理名
  const eng2 = L.newEngine(HEAD).eng;
  const o2 = { sessionMap: { [k1]: { a: 1 }, [fp(k1)]: { b: 2 } } };
  const snap2 = JSON.stringify(o2);
  let err2 = null;
  try { eng2.redactUserDataKeys(o2, { file: 'f', pointer: '/p', medium: 'netBody' }); } catch (e) { err2 = e; }
  console.log('  植入代理名碰撞 → throw=' + !!err2 + ' 错误含原键=' + (err2 ? String(err2.message).includes(k1) : 'n/a') + ' 对象未变=' + (JSON.stringify(o2) === snap2) + ' 台账=' + eng2.log().length);
  // 文本路径碰撞（非可解析文本 → 内联扫描）：是否检测/静默合并
  {
    const text = ('{"sessionMap":{"' + k1 + '":{"a":1},"' + k2 + '":{"b":2}},"pad":"' + 'w'.repeat(300) + '"}').slice(0, 60) + 'w'.repeat(200); // 截断 → 非可解析
    const engT = L.newEngine(HEAD).eng;
    const doc = { rows: [{ payload: { text } }] };
    let errT = null;
    try { engT.redactDoc(doc, 'f', { userDataKeys: true, fallbackMedium: 'netBody' }); } catch (e) { errT = e; }
    const out = doc.rows[0].payload.text;
    console.log('  文本路径碰撞 → throw=' + !!errT + ' 输出=' + out.slice(0, 120));
    console.log('    → 两个不同原键是否得到同一代理 = ' + (out.includes(fp(k1)) && out.split(fp(k1)).length - 1 >= 2) + ' 台账=' + JSON.stringify(engT.log().map((e) => ({ where: e.where, valueFp: e.valueFp }))));
  }
}

// ============================================================ R6: 表示质量与 provenance
console.log('\n===== R6: 表示质量与 provenance（生产级）=====');
{
  const S = 'Ek3xK2mVpR4t', S2 = 'Fk3xK2mVpR4t';
  const json = JSON.stringify({ sessionMap: { [S]: { sid: 1 }, [S2]: { sid: 2 } } });
  const json2 = JSON.stringify({ data: { sessionMap: { [S]: { sid: 9 } } } });
  const ws = JSON.stringify({ sessionMap: { [S]: { sid: 3 } } });
  const runDir = L.mkRun(HEAD, {
    rows: rowsBase([
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(),
        url: 'https://f/a', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: json.length, declared: null }, mimeType: 'application/json',
        ref: { file: 'blobs/b1.json', sha256: sha8(json), size: json.length }, sha256: sha8(json),
      },
      {
        v: 1, seq: 5, kind: 'net.body', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page: page(),
        url: 'https://f/b', for: 'r2', forSeq: 2, dir: 'response', requestId: 'r2', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: json2.length, declared: null }, mimeType: 'application/json',
        ref: { file: 'blobs/b2.json', sha256: sha8(json2), size: json2.length }, sha256: sha8(json2),
      },
      { v: 1, seq: 6, kind: 'net.ws.frame', ts: L.BASE_TS + 30, recv: L.BASE_TS + 31, page: page(), wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: ws.length, payload: { text: ws } },
    ]),
    blobs: { 'blobs/b1.json': json, 'blobs/b2.json': json2, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const A = path.join(runDir, 'analysis');
  const log = L.readJson(path.join(A, 'redaction/log.json'));
  // 代理出现位置
  const all = L.allText(A).map((f) => f.text).join('\n');
  console.log(`  fp(${S})=${fp(S)} 出现次数=${all.split(fp(S)).length - 1} ; fp(${S2})=${fp(S2)} 出现次数=${all.split(fp(S2)).length - 1}`);
  console.log('  同键跨介质同代理 = ' + (all.split(fp(S)).length - 1 >= 3) + '（body/多层 WS）');
  // 日志条目与 valueFp 对应
  const keyLogs = log.entries.filter((e) => e.rule === 'KEY-OPAQUE' || /sessionMap/.test(e.where));
  console.log('  键位日志条目 = ' + JSON.stringify(keyLogs.map((e) => ({ medium: e.medium, rule: e.rule, where: e.where, valueFp: e.valueFp, action: e.action })), null, 1).slice(0, 1200));
  console.log('  valueFp 均为原键指纹 = ' + keyLogs.every((e) => e.valueFp === fp(S) || e.valueFp === fp(S2)));
  console.log('  日志零原键 = ' + !JSON.stringify(log).includes(S) + '/' + !JSON.stringify(log).includes(S2));
  // where 可回查
  const R = L.redaction(HEAD);
  let unresolved = 0;
  for (const e of log.entries) {
    if (e.where.startsWith('redaction/')) continue;
    const v = R.resolveRedactionWhere(A, e.where);
    if (v === undefined) { unresolved++; console.log('    [UNRESOLVED] ' + e.where); }
  }
  console.log(`  where 总条目=${log.entries.length} 未解析=${unresolved}`);
}

// ============================================================ R7: 递归边界 10 项
console.log('\n===== R7: 递归边界 10 项 =====');
{
  const S = 'Gk3xK2mVpR4t';
  const eng = L.newEngine(HEAD).eng;
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const wrap = (t) => ({ rows: [{ payload: { text: t } }] });
  const cases = [
    ['① 第一层 map 键', wrap(JSON.stringify({ sessionMap: { [S]: {} } }))],
    ['② 多层嵌套（3 层对象）', wrap(JSON.stringify({ a: { b: { sessionMap: { [S]: {} } } } }))],
    ['③ JSON string 解码后的 object', { rows: [{ payload: { text: JSON.stringify({ text: JSON.stringify({ sessionMap: { [S]: {} } }) }) } }] }],
    ['④ 多层序列化（3 层）', wrap(JSON.stringify(JSON.stringify(JSON.stringify({ sessionMap: { [S]: {} } }))))],
    ['⑦ safe 键不误伤（regionsMap.beijing）', wrap(JSON.stringify({ regionsMap: { beijing: { pop: 1 } }, sessionMap: { [S]: {} } }))],
    ['⑨ 两个敏感键并存', wrap(JSON.stringify({ sessionMap: { [S]: {}, ['Hk3xK2mVpR4t']: {} } }))],
  ];
  for (const [label, doc] of cases) {
    eng.redactDoc(doc, 'f', W);
    const out = JSON.stringify(doc);
    console.log(`  ${label}: 零明文=${!out.includes(S)} 代理在位=${out.includes(fp(S))} 安全键保留=${label.includes('safe') ? out.includes('beijing') : 'n/a'}`);
  }
  // ⑩ 同键多次稳定
  const eng2 = L.newEngine(HEAD).eng;
  const d1 = wrap(JSON.stringify({ sessionMap: { [S]: {} } }));
  const d2 = wrap(JSON.stringify({ sessionMap: { [S]: {} } }));
  eng2.redactDoc(d1, 'f', W); eng2.redactDoc(d2, 'g', W);
  console.log(`  ⑩ 同键跨调用同代理 = ${d1.rows[0].payload.text === d2.rows[0].payload.text}`);
}

// ============================================================ R9: 幂等与确定性
console.log('\n===== R9: 幂等与确定性（生产级两轮 + 同内存二次 pass）=====');
{
  const S = 'Ik3xK2mVpR4t';
  const json = JSON.stringify({ sessionMap: { [S]: { sid: 1 } } });
  const mk = () => L.mkRun(HEAD, {
    rows: rowsBase([
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(),
        url: 'https://f/a', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: json.length, declared: null }, mimeType: 'application/json',
        ref: { file: 'blobs/b.json', sha256: sha8(json), size: json.length }, sha256: sha8(json),
      },
    ]),
    blobs: { 'blobs/b.json': json, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  const runDir = mk();
  const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
  L.organizeCli(HEAD).runOrganize(runDir);
  const first = L.treeHashes(path.join(runDir, 'analysis'));
  L.organizeCli(HEAD).runOrganize(runDir);
  const second = L.treeHashes(path.join(runDir, 'analysis'));
  const same = JSON.stringify([...first.entries()].sort()) === JSON.stringify([...second.entries()].sort());
  console.log('  两轮 analysis 字节一致 = ' + same);
  const rawAfter = L.treeHashes(path.join(runDir, 'raw'));
  console.log('  raw 逐字节只读 = ' + (JSON.stringify([...rawBefore.entries()].sort()) === JSON.stringify([...rawAfter.entries()].sort())));
  // 同 doc 二次 pass
  const eng = L.newEngine(HEAD).eng;
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S]: {} } }) } }] };
  eng.redactDoc(doc, 'f', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t1 = JSON.stringify(doc), l1 = eng.log().length;
  eng.redactDoc(doc, 'f', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  同内存二次 pass 稳定 = ' + (JSON.stringify(doc) === t1) + ' 台账不增 = ' + (eng.log().length === l1));
  // 声明式入口二次调用
  const engD = L.newEngine(HEAD).eng;
  const o = { sessionMap: { [S]: { sid: 1 } } };
  engD.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
  const o1 = JSON.stringify(o), lo = engD.log().length;
  engD.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' });
  console.log('  声明式二次调用稳定 = ' + (JSON.stringify(o) === o1) + ' 台账不增 = ' + (engD.log().length === lo));
}
