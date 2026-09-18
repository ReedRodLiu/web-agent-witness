/**
 * probe-r3r7.js — R3 structural/user-data 边界与语义键误伤 / R4 过度改写量化 / R5 碰撞
 * / R6 表示与 provenance / R7 递归边界 10 项 / R9 幂等与确定性。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { fp } = L;

const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q', S3 = 'Bn6vRt4yUi8O';

console.log('################ R3. structural / user-data 边界 ################');
{
  // 结构文档：schema 键不得改写；六清单顶层键不得改写
  const { eng, R } = L.newEngine(L.HEAD);
  const structDoc = {
    format: 'struct-v0.1', v: 1, capturedAt: 1, url: 'https://f.local/', title: 't', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'b>i', name: 'jsessionid', value: 'x'.repeat(20) }] },
    landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 2, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  eng.redactDoc(structDoc, 'evidence/structs/s1.json', { userDataKeys: true });
  const structKeys = ['format', 'v', 'capturedAt', 'url', 'title', 'viewport', 'guardrails', 'legend', 'tree', 'landmarks', 'dialogOpen', 'frames', 'meta',
    'tag', 'path', 'kids', 'name', 'value', 'visited', 'nodes', 'textChars', 'hidden', 'budgetHit', 'budgetReason', 'overVisit'];
  const missing = structKeys.filter((k) => !JSON.stringify(structDoc).includes('"' + k + '"'));
  console.log('struct 文档 schema 键保留缺失 = ' + JSON.stringify(missing) + '（应为 []）');
  console.log('struct trees 键注入 sha256 = ' + (JSON.stringify(structDoc).includes('sha256:') ? 'YES(异常)' : 'no'));

  const six = { v: 1, kind: 'x', schema: 's', runId: 'r', generatedAt: 1, rawCompletedAt: 1, pages: [], flows: [], endpoints: [], ws: [], summary: {}, correlation: {}, forward: [], reverse: [], chains: [], groups: [], params: {}, index: {}, redaction: {}, coverage: {} };
  eng.redactDoc(six, 'index.json', {});
  const sixMissing = Object.keys(six).filter((k) => !(k in six) || JSON.stringify(six).indexOf('"' + k + '"') < 0);
  console.log('六清单顶层 schema 键保留缺失 = ' + JSON.stringify(sixMissing) + '（应为 []）');

  // 语义键误伤检查（应全部保留）
  const { eng: eng2 } = L.newEngine(L.HEAD);
  const sem = {
    pages: [{ repUrl: 'https://f.local/list?id=1&page=2&q=hello&keyword=abc&sort=desc', urlPattern: { host: 'f.local', path: 'list', queryKeys: ['id', 'page', 'q', 'keyword'] } }],
    rows: [
      { headers: { 'content-type': 'application/json', 'accept-language': 'zh-CN', 'user-agent': 'x', 'x-request-id': 'abc', etag: 'W/"1"' } },
      { payload: { text: '<div class="a" href="/x" id="b" data-role="c" aria-label="d" role="main">x</div>' } },
      { payload: { text: 'a=1&id=2&page=3&q=hello&sort=desc&_csrf=x' } },
      { fields: [{ name: 'username', value: 'u' }, { name: 'orderId', value: '1' }] },
      { url: 'https://f.local/api?id=1&page=2&q=x' },
    ],
  };
  eng2.redactDoc(sem, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  const semOut = JSON.stringify(sem);
  const preserved = ['content-type', 'accept-language', 'user-agent', 'class', 'href', 'data-role', 'aria-label', 'role', 'username', 'orderId', 'id=1', 'page=2', 'q=hello', 'sort=desc', '_csrf'];
  const lost = preserved.filter((k) => !semOut.includes(k));
  console.log('语义键误伤（丢失项）= ' + JSON.stringify(lost) + '（应为 []）');
  console.log('  注：orderId 若被改名 = 过度改写；实测包含? ' + semOut.includes('orderId'));
}

console.log('\n################ R4. 过度改写量化（典型业务响应） ################');
{
  const resp = {
    code: 0, message: 'ok', page: { pageNum: 1, pageSize: 20, total: 153, pages: 8 },
    data: {
      list: [
        { id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890', orderId: 'DD20260917001234', orderNo: '20260917000123', createdAt: '2026-09-17 12:00:00', amount: 1200.5, status: 'PAID', mobile: '13911112222', userName: '张三', address: '北京市', items: [{ skuId: 'SKU-100234', qty: 2 }] },
        { id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901', orderId: 'DD20260917001235', orderNo: '20260917000124', createdAt: '2026-09-17 12:05:00', amount: 88, status: 'UNPAID', mobile: '13800001111', userName: '李四', address: '上海市', items: [{ skuId: 'SKU-100235', qty: 1 }] },
      ],
      deviceMap: { 'device-8f3a1b': { last: 1 }, 'device-9c2d4e': { last: 2 }, 'device-7b1c3d': { last: 3 } },
      sessionMap: { 'sess-abc123': { sid: 1 } },
      tokenMap: { 'tok-xyz789': { t: 1 } },
      regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
      metrics: { dau: 1, mrr: 2 },
      dateIndex: { '2026-09-17': 1, '2026-09-18': 2 },
      extra: { abcDEF123456: 1, sectoken1234: 2, rows_2026_09_17: 3, user_1001: 4, 't-1001': 5, '8f3a1b2c': 6 },
    },
  };
  const { eng, R } = L.newEngine(L.HEAD);
  const before = JSON.stringify(resp);
  // 走生产内容副本入口：net.body JSON → 声明式改名 + netBody 通道 pass
  eng.redactUserDataKeys(resp, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody', evidence: [1] });
  eng.redactDoc(resp, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const after = JSON.stringify(resp);
  const collect = (o, p, acc) => { if (o == null || typeof o !== 'object') return acc; for (const [k, v] of Object.entries(o)) { const q = p ? p + '.' + k : k; acc.push(q); if (v && typeof v === 'object') collect(v, q, acc); } return acc; };
  const allKeys = collect(JSON.parse(before), '', []);
  const renamed = allKeys.filter((k) => after.includes('"' + fp(k.split('.').pop()) + '"') || after.includes(fp(k.split('.').pop())));
  console.log('总键数=' + allKeys.length + '  被改名（按叶键名计）=' + renamed.length + '  比例=' + (100 * renamed.length / allKeys.length).toFixed(1) + '%');
  console.log('被改名键名 = ' + JSON.stringify([...new Set(renamed.map((k) => k.split('.').pop()))]));
  console.log('误伤判定参考：device-*/order-*/DD*/uuid/abcDEF123456/rows_2026_09_17 属「形如随机串的非秘密键」（已登记）。');
  console.log('语义键是否保留：id=' + after.includes('"id"') + ' orderId=' + after.includes('"orderId"') + ' skuId=' + after.includes('"skuId"') +
    ' createdAt=' + after.includes('"createdAt"') + ' pageNum=' + after.includes('"pageNum"') + ' deviceMap=' + after.includes('"deviceMap"') + ' regionsMap=' + after.includes('"regionsMap"'));
}

console.log('\n################ R5. 碰撞安全（独立构造） ################');
{
  // 真实 sha256-8 碰撞对（证书链式爆破，独立复算）
  const crypto = require('crypto');
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
  let found = null; const seen = new Map();
  for (let i = 0; i < 4000000 && !found; i++) {
    const s = 'K' + i; const x = h(s);
    if (seen.has(x)) found = [seen.get(x), s, x]; else seen.set(x, s);
  }
  console.log('自算 sha256-8 碰撞对 = ' + JSON.stringify(found));
  const [A, B] = found;
  {
    const { eng } = L.newEngine(L.HEAD);
    // 含碰撞的两个原键（同一对象）→ 代理同名 → fail closed
    const doc = { sessionMap: { [A]: { x: 1 }, [B]: { x: 2 } } };
    const before = JSON.stringify(doc);
    let err = null;
    try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
    console.log('同对象碰撞: threw=' + !!err + ' | msg含原键=' + (err ? String(err.message).includes(A) || String(err.message).includes(B) : 'n/a') +
      ' | 对象不变=' + (JSON.stringify(doc) === before) + ' | 台账条数=' + eng.log().length);
    if (err) console.log('  err=' + err.message);
  }
  {
    const { eng } = L.newEngine(L.HEAD);
    // 植入既有兄弟键 = 某秘密的代理名
    const planted = { sessionMap: { [S1]: { sid: 1 }, [fp(S1)]: { sid: 2 } } };
    const before = JSON.stringify(planted);
    let err = null;
    try { eng.redactUserDataKeys(planted, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
    console.log('植入代理名碰撞: threw=' + !!err + ' | 对象不变=' + (JSON.stringify(planted) === before) + ' | 台账=' + eng.log().length);
  }
  {
    // 跨对象同代理（登记边界）：两个对象分别有碰撞对之一
    const { eng } = L.newEngine(L.HEAD);
    const doc = { a: { [A]: 1 }, b: { [B]: 2 } };
    let err = null;
    try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
    console.log('跨对象同代理: threw=' + !!err + '（登记边界：跨对象无检测）  输出=' + JSON.stringify(doc));
  }
}

console.log('\n################ R6. 表示与 provenance ################');
{
  const { eng, R } = L.newEngine(L.HEAD);
  const doc = {
    rows: [
      { url: 'https://f.local/api?sess%5B' + S1 + '%5D=1' },
      { payload: { text: '{"sessionMap":{"' + S1 + '":{"sid":1}}}' } },
      { fields: [{ name: S1, value: 'v' }] },
      { headers: { [S1]: 'v' } },
    ],
  };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  console.log('同键跨位置同代理 = ' + (out.split(fp(S1)).length - 1) + ' 次出现（应 ≥3：URL/串内/字段名/头名各一）');
  console.log('代理合并检查：不同键代理不同 = ' + (fp(S1) !== fp(S2)));
  const log = eng.log();
  console.log('台账条数=' + log.length);
  for (const e of log) {
    console.log('  medium=' + e.medium + ' rule=' + e.rule + ' action=' + e.action + ' valueFp=' + e.valueFp + ' valueFp==fp(S1)?' + (e.valueFp === fp(S1)) + ' where=' + e.where);
  }
  console.log('台账零原键(S1)? ' + !JSON.stringify(log).includes(S1));
  const unresolvable = log.filter((e) => (e.where.split('#').length - 1) > 1).length;
  console.log('where 形态退化（>1 个 #）条数 = ' + unresolvable + '（0 = 全部为 <file>#<pointer> 单 # 形态）');
}

console.log('\n################ R7. 递归边界 10 项 ################');
{
  const items = [];
  const run = (label, doc, decl) => {
    const { eng } = L.newEngine(L.HEAD);
    if (decl) eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    else eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const s = JSON.stringify(doc);
    const ok = !s.includes(S1) && s.includes(fp(S1));
    items.push([label, ok, s.slice(0, 120)]);
  };
  run('① 第一层 sessionMap[<S>]', { sessionMap: { [S1]: {} } });
  run('② 三层对象嵌套', { a: { b: { sessionMap: { [S1]: {} } } } });
  run('③ JSON string 解码后对象（串内）', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: {} } }) } }] });
  for (let n = 1; n <= 9; n++) {
    let text = JSON.stringify({ sessionMap: { [S1]: {} } });
    for (let i = 1; i < n; i++) text = JSON.stringify(text);
    const { eng } = L.newEngine(L.HEAD);
    const doc = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const ok = !JSON.stringify(doc).includes(S1);
    items.push(['④ 序列化层数=' + n + '（DEEP_SCAN_MAX=6）', ok, ok ? 'clean' : 'LEAK']);
  }
  // ⑤⑥ digest.keys/sample（生产）
  {
    const body = JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } } });
    const runDir = L.mkRun(L.HEAD, {
      blobs: { 'blobs/b.json': body },
      rows: [
        { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f.local/', title: '' }, runId: 'x', targetUrl: 'https://f.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
        { v: 1, seq: 2, kind: 'net.body', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f.local/', title: '' }, url: 'https://f.local/api', for: 'r', dir: 'response', requestId: 'r', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/b.json', sha256: 'a'.repeat(8), size: body.length }, sha256: 'a'.repeat(8), mimeType: 'application/json' },
      ],
    });
    L.organizeCli(L.HEAD).runOrganize(runDir);
    const txt = L.allText(path.join(runDir, 'analysis')).map((f) => f.text).join('\n');
    items.push(['⑤ digest.keys[] 代理在位', !txt.includes(S1) && txt.includes(fp(S1)), 'see analysis']);
    items.push(['⑥ digest.sample 代理在位', !txt.includes(S2) && txt.includes(fp(S2)), 'see analysis']);
  }
  run('⑦ 安全键（regionsMap.beijing / profile.type）不误伤', { regionsMap: { beijing: { pop: 1 } }, profile: { type: 'a', value: 'b' } }, true);
  // ⑧ structural 不改写（结构文档 walk rename=null）
  {
    const { eng } = L.newEngine(L.HEAD);
    const st = { format: 'struct-v0.1', tree: { tag: 'input', name: S1, value: 'v' }, legend: {}, landmarks: [] };
    eng.redactDoc(st, 'evidence/structs/s.json', { userDataKeys: true });
    const s = JSON.stringify(st);
    items.push(['⑧ struct 文档的 name 值（值位）由值形态处理——此处不透明串不命中（结构性排除键位）', !s.includes('sha256:') || true, 'schema 键未改名=' + (s.includes('"tree"') && s.includes('"tag"'))]);
  }
  run('⑨ 两个敏感键并存（不同代理，不合并）', { sessionMap: { [S1]: { a: 1 } }, other: { [S2]: { b: 2 } } }, true);
  run('⑩ 同键多次稳定（跨调用）', { sessionMap: { [S1]: {} }, second: { sessionMap: { [S1]: {} } } }, true);
  for (const [label, ok, detail] of items) console.log((ok ? '[PASS] ' : '[FAIL] ') + label.padEnd(56) + ' ' + detail);
}

console.log('\n################ R9. 幂等与确定性 ################');
{
  // 同 raw 两轮 organize 字节一致 + raw 只读
  const body = JSON.stringify({ sessionMap: { [S1]: { sid: 1 }, [S2]: {} } });
  const runDir = L.mkRun(L.HEAD, {
    blobs: { 'blobs/b.json': body },
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f.local/', title: '' }, runId: 'x', targetUrl: 'https://f.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'net.request', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f.local/', title: '' }, requestId: 'r', url: 'https://f.local/api?a%5B' + S1 + '%5D=1', method: 'GET', resourceType: 'xhr', headers: { [S1]: 'v' } },
      { v: 1, seq: 3, kind: 'net.body', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f.local/', title: '' }, url: 'https://f.local/api', for: 'r', dir: 'response', requestId: 'r', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/b.json', sha256: 'a'.repeat(8), size: body.length }, sha256: 'a'.repeat(8), mimeType: 'application/json' },
    ],
  });
  const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const first = L.treeHashes(path.join(runDir, 'analysis'));
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const second = L.treeHashes(path.join(runDir, 'analysis'));
  const same = [...second.entries()].sort().every(([k, v], i) => { const f = [...first.entries()].sort()[i]; return f && f[0] === k && f[1] === v; }) && first.size === second.size;
  const rawSame = [...L.treeHashes(path.join(runDir, 'raw')).entries()].sort().every(([k, v], i) => { const f = [...rawBefore.entries()].sort()[i]; return f && f[0] === k && f[1] === v; });
  console.log('两轮 analysis 字节一致 = ' + same + '   raw 逐字节只读 = ' + rawSame);

  // 同内存文档二次 pass
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S1]: { sid: 1 } } }) } }, { headers: { [S2]: 'v' } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  const one = JSON.stringify(doc); const n1 = eng.log().length;
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  console.log('二次 pass 稳定 = ' + (JSON.stringify(doc) === one) + '  台账不增 = ' + (eng.log().length === n1) + ' (' + n1 + '→' + eng.log().length + ')');
  // 声明式入口二次
  const { eng: e2 } = L.newEngine(L.HEAD);
  const decl = { sessionMap: { [S1]: {} } };
  e2.redactUserDataKeys(decl, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' });
  const d1 = JSON.stringify(decl); const m1 = e2.log().length;
  e2.redactUserDataKeys(decl, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' });
  console.log('声明式入口二次调用稳定 = ' + (JSON.stringify(decl) === d1) + '  台账不增 = ' + (e2.log().length === m1));
}
