/**
 * probe-r4b.js — R4 过度改写：典型业务 URL / 头名 / 表单名的误伤矩阵（安全名位是否被误改）。
 */
const L = require('./lib.js');

const urls = [
  'https://f.local/list?id=1&page=2&pageSize=20&q=hello&keyword=abc&sort=desc&order=asc',
  'https://f.local/api/data?user%5Bname%5D=x&filter%5Bstatus%5D=active&page=1',
  'https://f.local/api/v2?requestId=abc123def456&traceId=4f2a1b9c8d7e&timestamp=1726560000000',
  'https://f.local/api?utm_source=web&_ga=GA1.2.123&_csrfToken=abcd1234&locale=zh-CN',
  'https://f.local/api?userName=%E5%BC%A0%E4%B8%89&orderId=DD20260917001234&date=2026-09-17',
  'https://f.local/api?date=2026-09-17&range=2026-09-01,2026-09-17&status=PAID&type=1',
];
console.log('=== URL 参数名误伤矩阵（输出中被代理的参数名） ===');
for (const url of urls) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url };
  eng.redactDoc(doc, 'pages.json', {});
  const after = doc.url;
  const qs = after.split('?')[1] || '';
  const names = qs.split('&').map((kv) => kv.split('=')[0]);
  const proxied = names.filter((n) => /^(?:sha256%3A|sha256:)/.test(n));
  console.log('  in : ' + url.split('?')[1]);
  console.log('  out: ' + qs);
  console.log('  被改名的参数名 = ' + (proxied.length ? JSON.stringify(proxied) : '（无）') + '\n');
}

console.log('=== 头名误伤矩阵 ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const headers = {
    'content-type': 'application/json', 'content-length': '12', 'accept-encoding': 'gzip',
    'user-agent': 'Mozilla/5.0', 'x-request-id': 'abc123def456', 'x-trace-id': '4f2a1b9c8d7e',
    'etag': 'W/"abc"', 'if-none-match': '*', 'referer': 'https://f.local/', 'origin': 'https://f.local',
    'cache-control': 'no-cache', 'x-powered-by': 'Express', 'traceparent': '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
  };
  const doc = { headers };
  eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true });
  const renamed = Object.keys(doc.headers).filter((k) => /^sha256:/.test(k));
  console.log('  头名总数 = ' + Object.keys(headers).length + '  被改名 = ' + renamed.length + ' ' + JSON.stringify(renamed));
  for (const [k, v] of Object.entries(doc.headers)) if (/^sha256:/.test(k)) console.log('    ' + k + ' ← ' + Object.entries(headers).find(([, vv]) => vv === v)?.[0]);
}

console.log('=== 表单字段名（pair name 位）误伤矩阵 ===');
{
  const fields = ['username', 'orderId', 'userName', 'email', 'phone', 'qty', 'submitBtn', 'csrfmiddlewaretoken', '_token', 'x-request-id', 'fileUpload', 'birthDate'].map((n) => ({ name: n, type: 'text', value: 'v' }));
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ fields }] };
  eng.redactDoc(doc, 'evidence/actions.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].fields.map((f) => f.name);
  console.log('  字段名总数 = ' + fields.length);
  console.log('  被改名 = ' + JSON.stringify(out.filter((n) => /^sha256:/.test(n))));
  console.log('  保留 = ' + JSON.stringify(out.filter((n) => !/^sha256:/.test(n))));
}

console.log('=== 文本名位（form-urlencoded）误伤 ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const text = 'username=alice&orderId=OD123456789012&submit=%E6%8F%90%E4%BA%A4&csrfmiddlewaretoken=abcd1234&page=1';
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  in : ' + text);
  console.log('  out: ' + doc.rows[0].payload.text);
}
