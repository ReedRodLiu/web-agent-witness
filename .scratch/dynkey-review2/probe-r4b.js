/**
 * probe-r4b.js — R4 精确量化：对典型业务响应逐对象比对键集合，「消失的键」与其代理一一映射，
 * 统计改名比例并列出每个被改名的键（含其形态判定依据）。
 */
const L = require('./probe-lib.js');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const { fp } = L;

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
    regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    't-1001': { a: 1 }, 'order-2026-0917-001': { b: 2 },
    'DD20260917001234': { c: 3 },
    '8f3a1b2c': { d: 4 },
    'abcDEF123456': { e: 5 },
    'sectoken1234': { f: 6 },
  },
  timestamp: 1788416000123, traceId: 'a1b2c3d4e5f60718', requestId: uuid(3), rows_2026_09_17: [],
};

const before = JSON.parse(JSON.stringify(biz));
const doc = { rows: [{ payload: { text: JSON.stringify(biz) } }] };
eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
const after = JSON.parse(doc.rows[0].payload.text);

// 逐对象比对：找消失的键 + 新增的代理键
const renamed = [], added = [], valuesChanged = [];
function diff(a, b, p) {
  if (a === null || typeof a !== 'object' || b === null || typeof b !== 'object') return;
  if (Array.isArray(a)) { a.forEach((x, i) => diff(x, (b || [])[i], p + '[' + i + ']')); return; }
  const ka = Object.keys(a), kb = Object.keys(b);
  const gone = ka.filter((k) => !(k in b));
  const newK = kb.filter((k) => !(k in a));
  const proxies = newK.filter((n) => /^sha256:[0-9a-f]{8}$/.test(n));
  gone.forEach((g, i) => {
    const proxy = proxies[i] || proxies.find((x) => x === fp(g));
    renamed.push({ path: p + '/' + g, key: g, proxy: proxy || '(none)', expected: fp(g) });
    if (proxy) diff(a[g], b[proxy], p + '/' + g);
  });
  // 保留键一律递归下钻（修正：改名与非改名可共存于同一对象）
  for (const k of ka) if (k in b) diff(a[k], b[k], p + '/' + k);
}
diff(before, after, '');

const countKeys = (o) => { let n = 0; if (o && typeof o === 'object') for (const k of Object.keys(o)) { n++; n += countKeys(o[k]); } return n; };
const total = countKeys(before);
console.log(`总键数 = ${total}`);
console.log(`被改名的键 = ${renamed.length} → ${(renamed.length / total * 100).toFixed(1)}%`);
for (const r of renamed) {
  const k = r.key;
  const opaque = k.length >= 12 && /[A-Za-z]/.test(k) && /\d/.test(k) && !/[\s\u4e00-\u9fff]/.test(k);
  console.log(`  ${r.path}  key=${JSON.stringify(k)} len=${k.length} 不透明判据=${opaque} proxyMatches=${r.proxy === r.expected}`);
}
console.log('\n未被改名的键（安全性/可读性保留）：');
const kept = [];
const coll = (o, p) => { if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) { kept.push(p + '/' + k); coll(o[k], p + '/' + k); } };
coll(after, '');
for (const k of kept.filter((x) => !/sha256:[0-9a-f]{8}/.test(x))) console.log('  ' + k);
console.log(`\n安全键保留=${kept.filter((x) => !/sha256:[0-9a-f]{8}/.test(x)).length} / 总 ${total}`);
