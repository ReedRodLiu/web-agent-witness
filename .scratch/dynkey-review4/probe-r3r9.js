/**
 * probe-r3r9.js — R3（structural/user-data 边界）/ R4（过度改写）/ R5（碰撞）/ R6（表示与 provenance）/
 * R7（递归边界 10 项）/ R9（幂等与确定性）。
 * 用法：node probe-r3r9.js
 */
const { HEAD, fp, newEngine, mkRun, organize, allText, allFiles, whereLeaks, readJson, readText, treeHashes, sameTree, sha8, checker, printCheck } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';

// ============================================================ R5 碰撞安全
console.log('================ R5 碰撞安全 ================');
{
  // 独立生日攻击：寻找真实 sha256-8 碰撞对（reviewer 自算；键长 ≥12 以触发不透明键判据）
  function brute(prefix, n) {
    const m = new Map();
    for (let i = 0; i < n; i++) {
      const k = prefix + String(i).padStart(12, '0');
      const h = sha8(k);
      if (m.has(h) && m.get(h) !== k) return [m.get(h), k, h];
      m.set(h, k);
    }
    return null;
  }
  const coll = brute('K', 400000);
  console.log('自算 sha256-8 碰撞对: ' + (coll ? `${coll[0]} / ${coll[1]} → ${coll[2]}` : '未找到'));
  const [a, b, h] = coll;
  // 对象路径
  {
    const { eng } = newEngine(HEAD);
    const doc = { sessionMap: { [a]: { x: 1 }, [b]: { x: 2 } } };
    let threw = null, msg = '';
    try { eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (e) { threw = e; msg = e.message; }
    console.log('对象路径：throw=' + !!threw + ' 错误含原键=' + (msg.includes(a) || msg.includes(b)) + ' 对象键=' + JSON.stringify(Object.keys(doc.sessionMap)));
    console.log('  台账条目=' + eng.log().length);
  }
  // 植入既有兄弟代理名
  {
    const { eng } = newEngine(HEAD);
    const doc = { sessionMap: { [a]: { x: 1 }, [fp(a)]: { x: 2 } } };
    let threw = false, msg = '';
    try { eng.redactUserDataKeys(doc, { file: 'f#/x', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (e) { threw = true; msg = e.message; }
    console.log('对象路径/植入既有代理名：throw=' + threw + ' 错误含原键=' + msg.includes(a) + ' 键=' + JSON.stringify(Object.keys(doc.sessionMap)));
  }
  // 头名路径
  {
    const { eng } = newEngine(HEAD);
    const doc = { rows: [{ headers: { [a]: 'vA', [b]: 'vB' } }] };
    let threw = null, msg = '';
    try { eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }); } catch (e) { threw = e; msg = e.message; }
    console.log('头名路径：throw=' + !!threw + ' 错误含原键=' + (msg.includes(a) || msg.includes(b)) + ' headers=' + JSON.stringify(doc.rows[0].headers));
    console.log('  台账条目=' + eng.log().length);
  }
  // 文本路径碰撞（同对象外）
  {
    const { eng } = newEngine(HEAD);
    const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [a]: { x: 1 }, [b]: { x: 2 } } }) } }] };
    let threw = null, msg = '';
    try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); } catch (e) { threw = e; msg = e.message; }
    console.log('串内对象路径碰撞：throw=' + !!threw + ' msg=' + msg.slice(0, 80));
  }
}

// ============================================================ R6 表示与 provenance
console.log('\n================ R6 表示与 provenance ================');
{
  const { eng } = newEngine(HEAD);
  const doc = {
    rows: [
      { url: 'https://f.local/a?' + S + '=1' },
      { headers: { [S]: 'v' } },
      { fields: [{ name: S, value: 'ordinary' }] },
      { payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 1 } } }) } },
      { payload: { text: "{'token':'" + S + "'}" } },
      { payload: { text: 'a=1&' + encodeURIComponent('data[sessionMap][' + S + ']') + '=2' } },
      { payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + S + ']"' } },
      { payload: { text: '<div ' + S + '="v">x</div>' } },
    ],
  };
  eng.redactDoc(doc, 'evidence/probe.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  const log = eng.log();
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ac-r6-'));
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'evidence', 'probe.ndjson'), doc.rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const { resolveRedactionWhere } = require(path.join(HEAD, 'dist/src/organize/redaction.js'));
  let ok = 0, undef = 0;
  for (const e of log) {
    const v = resolveRedactionWhere(dir, e.where);
    const res = v !== undefined;
    if (res) ok++; else undef++;
    console.log(`  ${res ? 'resolvable  ' : 'UNRESOLVABLE'} ${e.where}  rule=${e.rule} action=${e.action} valueFp=${e.valueFp} fpOk=${e.valueFp === fp(S) || e.action !== 'hash'}`);
  }
  console.log(`where 可解析 ${ok}/${log.length}（不可解析 ${undef}）`);
  console.log('日志含原键=' + JSON.stringify(log).includes(S));
  console.log('全文档含原键=' + JSON.stringify(doc).includes(S));
}

// ============================================================ R7 递归边界 10 项
console.log('\n================ R7 递归边界 10 项 ================');
{
  const R = require(path.join(HEAD, 'dist/src/organize/redaction.js'));
  const cases = [
    ['① 第一层 map 键（串内 JSON）', { sessionMap: { [S]: {} } }],
    ['② 三层对象嵌套', { a: { b: { sessionMap: { [S]: {} } } } }],
    ['⑤ digest.keys（对象键位）', { [S]: { sid: 1 } }],
    ['⑦ safe 键不误伤', { regionsMap: { beijing: { pop: 1 } } }],
    ['⑨ 两敏感键并存不合并', { sessionMap: { [S]: { a: 1 }, ['Hm3pLd9wXc2Q']: { b: 2 } } }],
    ['⑩ 同键多次稳定', { s1: { sessionMap: { [S]: { a: 1 } } }, s2: { sessionMap: { [S]: { a: 1 } } } }],
  ];
  for (const [label, obj] of cases) {
    const { eng } = newEngine(HEAD);
    const doc = { rows: [{ payload: { text: JSON.stringify(obj) } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const t = doc.rows[0].payload.text;
    console.log(`  ${label}: 零明文=${!t.includes(S)} 代理在位=${t.includes(fp(S))}`);
    if (label.includes('⑨')) console.log('     ' + t);
  }
  // ④ 多层序列化 1..8 层
  {
    let s = JSON.stringify({ sessionMap: { [S]: {} } });
    for (let layer = 1; layer <= 8; layer++) {
      const { eng } = newEngine(HEAD);
      const doc = { rows: [{ payload: { text: s } }] };
      eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
      const t = doc.rows[0].payload.text;
      console.log(`  ④ ${layer} 层序列化: 零明文=${!t.includes(S)} 代理在位=${t.includes(fp(S))}`);
      s = JSON.stringify(s);
    }
  }
  // ③ 声明式入口 + ⑥ digest.sample
  {
    const { eng } = newEngine(HEAD);
    const doc = { data: { sessionMap: { [S]: { sid: 9 } } } };
    eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    const t = JSON.stringify(doc);
    console.log(`  ③⑥ 声明式入口: 零明文=${!t.includes(S)} 代理在位=${t.includes(fp(S))} where=${JSON.stringify(eng.log().map((e) => e.where))}`);
  }
  // ⑧ structural 不改写（见 R3）
}

// ============================================================ R3 structural / user-data 边界
console.log('\n================ R3 structural / user-data 边界 ================');
{
  const runDir = mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: { url: 'https://fixture.local/', title: '' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: { url: 'https://fixture.local/', title: '' } },
      { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: 'https://fixture.local/', title: '控制台' }, snapshotId: 'snap-00001', why: 'nav', important: 1, shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
      { v: 1, seq: 4, kind: 'net.request', ts: T + 100, recv: T + 101, page: { url: 'https://fixture.local/', title: '' }, requestId: 'r1', url: 'https://fixture.local/api?id=1&page=2&q=x&sort=asc&user%5Bname%5D=a&filter%5Bstatus%5D=ok', method: 'GET', resourceType: 'xhr', headers: { 'content-type': 'application/json', 'accept-language': 'zh-CN', 'user-agent': 'demo', 'x-request-id': 'abc', 'traceparent': '00-1-2-01', etag: 'W/"1"', referer: 'https://fixture.local/', origin: 'https://fixture.local' } },
      { v: 1, seq: 5, kind: 'action.click', ts: T + 120, recv: T + 121, page: { url: 'https://fixture.local/', title: '' }, target: { tag: 'button', name: '提交订单', path: 'body > button.submit' } },
      { v: 1, seq: 6, kind: 'action.submit', ts: T + 130, recv: T + 131, page: { url: 'https://fixture.local/', title: '' }, target: { tag: 'form', name: 'f', path: 'body > form' }, fields: [{ name: 'username', value: 'u' }, { name: 'orderId', value: 'ORD-1' }, { name: 'qty', value: '2' }] },
      { v: 1, seq: 7, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
    ],
    blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: T, url: 'https://fixture.local/', title: '控制台', viewport: null, guardrails: {}, legend: { a: 'A 释义' }, tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body > input', name: 'jsessionid', value: 'x'.repeat(20), kids: [] }, { tag: 'div', path: 'body > div.region', kids: [] }] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 2, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } }) },
  });
  organize(HEAD, runDir, { evidence: { structs: 'all', shots: 'all' } });
  const A = (f) => path.join(runDir, 'analysis', f);
  const pages = readJson(A('pages.json')) || { pages: [] };
  console.log('analysis 文件: ' + fs.readdirSync(A('')).join(','));
  const st = readJson(A('evidence/structs/' + fs.readdirSync(A('evidence/structs'))[0]));
  const net = readText(A('evidence/network.ndjson'));
  const idx = readJson(A('index.json'));
  const cov = readJson(A('coverage.json'));
  console.log('pages[0] 键: ' + (pages.pages[0] ? JSON.stringify(Object.keys(pages.pages[0])) : '(无 pages)'));
  console.log('urlPattern: ' + JSON.stringify(pages.pages[0].urlPattern));
  console.log('index 顶层键存在: ' + ['v', 'kind', 'entries', 'vocabulary', 'summary', 'redaction'].map((k) => `${k}=${k in idx}`).join(' '));
  console.log('struct 顶层键: ' + JSON.stringify(Object.keys(st)));
  console.log('struct tree.kids[1]: ' + JSON.stringify(st.tree.kids[1]));
  console.log('struct legend: ' + JSON.stringify(st.legend));
  console.log('coverage 顶层键: ' + JSON.stringify(Object.keys(cov)));
  console.log('network 行: ' + net.trim().slice(0, 400));
  console.log('安全头名保留: ' + ['content-type', 'user-agent', 'x-request-id', 'traceparent', 'etag', 'referer', 'origin', 'accept-language'].map((h) => `${h}=${net.includes('"' + h + '"')}`).join(' '));
  // 代理名注入七清单 JSON 结构键？
  const seven = ['pages.json', 'snapshots.json', 'flows.json', 'endpoints.json', 'correlation.json', 'coverage.json', 'index.json'];
  for (const f of seven) {
    const j = readJson(A(f));
    const raw = fs.readFileSync(A(f), 'utf8');
    const cnt = (raw.match(/"sha256:[0-9a-f]{8}":/g) || []).length;
    if (cnt) console.log(`  ${f} 内出现 ${cnt} 处「代理名作对象键」`);
  }
}

// ============================================================ R4 过度改写量化
console.log('\n================ R4 过度改写量化 ================');
{
  const mkBiz = () => ({
    code: 0, message: 'ok', traceId: 'trace-2026-09-17-001',
    data: {
      userId: '8f3a1b2c', orderId: 'ORD-20260917-0001', uuid: '5f8d3c1e-2b4a-4c6d-9e8f-1a2b3c4d5e6f',
      createdAt: '2026-09-17T10:00:00Z', updatedAt: 1788416000000, rows_2026_09_17: [1],
      deviceMap: { 'device-8f3a1b': { os: 'x' }, 'device-9c2d4e': { os: 'y' } },
      regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
      tokenMap: { 'tok-xyz789': 'v' }, sessionMap: { 'sess-abc123': 'v' },
      profile: { type: 'bearer', value: 'abcDEF123456', alg: 'HS256' },
      phone: '13911112222', email: 'zhangsan@example.com', name: '张三丰',
      items: [{ skuId: 'SKU-1', qty: 2, price: 9.9 }], status: 'active', mobile: '13800000000',
      sectoken1234: 'v', abcDEF123456: 'v', pageNum: 3, pageSize: 20, total: 1,
    },
  });
  const keyNames = [];
  const collect = (n, prefix) => {
    if (n == null || typeof n !== 'object' || Array.isArray(n)) return;
    for (const [k, v] of Object.entries(n)) { keyNames.push(prefix + k); collect(v, prefix + k + '.'); }
  };
  // (a) 结构作用域（六清单文档树）——不该有任何改名
  {
    const { eng } = newEngine(HEAD);
    const biz = mkBiz();
    eng.redactDoc(biz, 'probe.json', { userDataKeys: true, fallbackMedium: 'netBody' });
    keyNames.length = 0; collect(biz, '');
    const renamed = keyNames.filter((k) => /sha256:[0-9a-f]{8}/.test(k));
    console.log(`(a) 结构作用域：总键名=${keyNames.length} 被改名=${renamed.length} (${(renamed.length / keyNames.length * 100).toFixed(1)}%)  ${JSON.stringify(renamed)}`);
  }
  // (b) user-data 作用域（内容副本：字符串内解析的 JSON）——量化误伤
  {
    const { eng } = newEngine(HEAD);
    const biz = mkBiz();
    const doc = { rows: [{ payload: { text: JSON.stringify(biz) } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const parsed = JSON.parse(doc.rows[0].payload.text);
    keyNames.length = 0; collect(parsed, '');
    const renamed = keyNames.filter((k) => /sha256:[0-9a-f]{8}/.test(k));
    console.log(`(b) user-data 作用域（串内 JSON）：总键名=${keyNames.length} 被改名=${renamed.length} (${(renamed.length / keyNames.length * 100).toFixed(1)}%)`);
    console.log('    被改名: ' + JSON.stringify(renamed));
    console.log('    值位: phone=' + parsed.data.phone + ' email=' + parsed.data.email + ' name=' + parsed.data.name + ' mobile=' + parsed.data.mobile);
  }
}

// ============================================================ R9 幂等与确定性
console.log('\n================ R9 幂等与确定性 ================');
{
  const runDir = mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: { url: 'https://fixture.local/', title: '' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: { url: 'https://fixture.local/', title: '' } },
      { v: 1, seq: 3, kind: 'net.ws.frame', ts: T + 20, recv: T + 21, page: { url: 'https://fixture.local/', title: '' }, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 1 } } }) } },
      { v: 1, seq: 4, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
    ],
    blobs: {},
  });
  const rawBefore = treeHashes(path.join(runDir, 'raw'));
  organize(HEAD, runDir);
  const first = treeHashes(path.join(runDir, 'analysis'));
  organize(HEAD, runDir);
  const second = treeHashes(path.join(runDir, 'analysis'));
  console.log('两轮 organize 字节一致=' + sameTree(first, second));
  console.log('raw 只读=' + sameTree(rawBefore, treeHashes(path.join(runDir, 'raw'))));
  // 二次 pass（同内存 doc）
  const { eng } = newEngine(HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 1 } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t1 = JSON.stringify(doc); const n1 = eng.log().length;
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t2 = JSON.stringify(doc); const n2 = eng.log().length;
  console.log(`同内存二次 pass 稳定=${t1 === t2} 台账 ${n1}→${n2}`);
  // 声明式入口二次
  const d2 = { sessionMap: { [S]: { sid: 3 } } };
  const e2 = newEngine(HEAD).eng;
  e2.redactUserDataKeys(d2, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const o1 = JSON.stringify(d2); const c1 = e2.log().length;
  e2.redactUserDataKeys(d2, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  console.log(`声明式二次稳定=${JSON.stringify(d2) === o1} 台账 ${c1}→${e2.log().length}`);
}
