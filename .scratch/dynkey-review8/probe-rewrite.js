/* R3 补充：过度改写量化（真实业务响应形态，两个构建对照）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const body = JSON.stringify({
  traceId: H32, orderNo: 'SO20260901000123', sku: 'SKU-2026-000123', createdAt: '2026-09-17T19:00:00.000Z',
  amount: 12.5, currency: 'CNY', items: [{ id: 1, name: '示例商品', qty: 2 }], userId: 1001,
  sessionToken: 'Rq41xK2mVpR4t', etagValue: 'b2c3d4e5f60718293a4b5c6d7e8f9012', urlPath: '/api/v1/orders/2026', sha256sum: H32,
});
const d = { rows: [{ payload: { text: body } }] };
const eng = mkEngine();
eng.redactDoc(d, 'evidence/net-ws.ndjson', W);
const out = d.rows[0].payload.text;
const P = JSON.parse(body), Q = JSON.parse(out);
const changed = [];
for (const k of Object.keys(P)) if (JSON.stringify(P[k]) !== JSON.stringify(Q[k])) changed.push(k);
console.log('键数 =', Object.keys(P).length, '| 改写字段 =', changed.length, JSON.stringify(changed));
console.log('改写后 =', out.slice(0, 200));
console.log('log =', JSON.stringify(eng.log().map((e) => [e.rule, e.where.slice(-30)])));
