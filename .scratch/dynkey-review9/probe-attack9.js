/**
 * probe-attack9.js — 第九轮 T2b：代表性绕过尝试（≥10 组，本轮独立设计）。
 * 每组 = 一条「机制假设」→ 定向向量 → 判定（LEAK / clean / 误伤）。
 * 用法：REV9_SB=<沙箱> node probe-attack9.js <TAG>
 */
'use strict';
const L = require('./lib9.js');
const TAG = process.argv[2] || 'X';

const A = 'Zq7xK2mVpR4t';                 // 12 混合（正对照）
const res = [];
const rec = (g, hyp, verdict, detail) => res.push({ g, hyp, verdict, detail });

function engPass(doc, file, opts) {
  const e = L.mkEngine();
  e.redactDoc(doc, file, opts);
  return { json: JSON.stringify(doc), doc, log: e.log() };
}
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const txt = (t) => ({ rows: [{ payload: { text: t } }] });

// G1: token 让路机制——`%` 相邻边界能否让秘密逃逸
{
  const cases = [
    ['pct-prefix', '%ZZ' + A],
    ['pct-inside', A.slice(0, 6) + '%25' + A.slice(6)],
    ['pct-suffix', A + '%25'],
    ['pct-halfescape', 'x%2 ' + A],
    ['pct-double', 'a%2520b ' + A],
    ['pct-lower', 'a%2f ' + A],
  ];
  for (const [n, t] of cases) {
    const r = engPass(txt(t), 'evidence/net-ws.ndjson', W);
    const leak = r.json.includes(A);
    rec('G1-pct-let-through', n, leak ? 'LEAK' : 'clean', r.json.slice(0, 130));
  }
}
// G2: 分词字符类边界——各分隔符组合
{
  const cases = {
    'space-only': 'Ak9Xm2 Pq7Zt4',
    'space-many': 'Ak9Xm2 Pq7Zt4 Rw3Nv8 Tz5Qc1',
    'underscore-mix': 'aB3dE5fG7hI9jK1lM3nO5pQ7',
    'hyphen-lower': 'abcdef-ghijkl-mnopqr',
    'mixed-delta': 'Zq7xK2mVpR4t-Pq7Zt4Rw3Nv8',
    'cjk-adjacent': A + '密码',
    'emoji-adjacent': A + '\u{1F600}',
    'crlf-adjacent': A + '\r\n' + A,
  };
  for (const [n, t] of Object.entries(cases)) {
    const r = engPass(txt('v: ' + t), 'evidence/net-ws.ndjson', W);
    const leak = r.json.includes(t);
    rec('G2-delimiter', n, leak ? 'LEAK' : 'clean', r.json.slice(0, 130));
  }
}
// G3: 随机性信号边界（全小写/纯字母/短）
{
  const cases = {
    'lower-hex-24': 'a1b2c3d4e5f60718293a4b5c',
    'lower-hex-16': 'a1b2c3d4e5f60718',
    'lower-b36-20': 'k9q2m7x4v1n8z3p6w5',
    'lower-b36-25': 'k9q2m7x4v1n8z3p6w5r2t4y8',
    'pure-alpha-mixed-24': 'ZqXmKpRtVnHbLdWgJfYsQc',
    'pure-alpha-mixed-36': 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTrKdHpWzAe',
    'pure-alpha-lower-30': 'zqxmkprtvnhbldwgjfysqcmnbvtr',
    'with-underscore-24': 'sess_aB3dE5fG7hI9jK1lM3nO5p',
    'uuid-lower': '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
    'uuid-upper': '3F2504E0-4F89-11D3-9A0C-0305E82C3301',
  };
  for (const [n, t] of Object.entries(cases)) {
    const r = engPass(txt('v: ' + t), 'evidence/net-ws.ndjson', W);
    const leak = r.json.includes(t);
    const frag = t.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6).filter((f) => r.json.includes(f));
    rec('G3-signal', n, leak ? 'LEAK' : frag.length ? 'clean+FRAG' : 'clean', 'frag=' + frag.join('|'));
  }
}
// G4: 键位判据（isOpaqueKey 边界）—— 无数字/含空白/CJK/短
{
  const keys = {
    'no-digit-alpha24': 'ZqXmKpRtVnHbLdWgJfYsQc',
    'no-digit-alpha36': 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTrKdHpWzAe',
    'with-space-2seg': 'Ak9Xm2 Pq7Zt4',
    'with-space-3seg': 'Ak9Xm2 Pq7Zt4 Rw3Nv8',
    'nbsp-2seg': 'Ak9Xm2\u00A0Pq7Zt4',
    'lower-16hex': 'a1b2c3d4e5f60718',
    'under-low': 'sess_9f3ka2mx7q1zb4',
    'cjk-prefix': '配置Zq7xK2mV',
    'len11': 'Zq7xK2mVpR',
    'len12-ctrl': 'Zq7xK2mVpR4t',
  };
  for (const [n, k] of Object.entries(keys)) {
    // 对象路径（串内 JSON → 内联扫描）
    const r = engPass(txt(JSON.stringify({ wrapper: { [k]: { sid: 1 } } })), 'evidence/net-ws.ndjson', W);
    const leakObj = r.json.includes(k);
    // 根级（无容器信号）
    const r2 = engPass(txt(JSON.stringify({ [k]: { sid: 1 } })), 'evidence/net-ws.ndjson', W);
    const leakRoot = r2.json.includes(k);
    rec('G4-keyspace', n, (leakObj || leakRoot) ? 'LEAK' : 'clean', 'nested=' + (leakObj ? 'LEAK' : 'ok') + ' root=' + (leakRoot ? 'LEAK' : 'ok'));
  }
}
// G5: 摘要字段排除面
{
  const fields = ['sha256', 'SHA256', 'sha1', 'sha512', 'md5', 'etag', 'hash', 'hashPath', 'digestPath', 'fileHash'];
  const vals = { 'hex32': 'deadbeefdeadbeefdeadbeefdeadbeef', 'hex24': 'a1b2c3d4e5f60718293a4b5c', 'mixed12': A, 'hex48': '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928' };
  for (const f of fields) {
    for (const [vn, v] of Object.entries(vals)) {
      const r = engPass(txt(JSON.stringify({ [f]: v })), 'evidence/net-ws.ndjson', W);
      const leak = r.json.includes(v);
      rec('G5-digest-field', f + '/' + vn, leak ? 'LEAK' : 'clean', '');
    }
  }
}
// G6: 结构上下文非兜底面字段
{
  const fields = ['title', 'text', 'note', 'snippet', 'message', 'comment', 'summary', 'content', 'label', 'caption'];
  for (const f of fields) {
    const r = engPass({ rows: [{ [f]: 'prefix ' + A + ' suffix' }] }, 'pages.json', {});
    rec('G6-struct-field', f, r.json.includes(A) ? 'LEAK' : 'clean', '');
  }
}
// G7: URL 通道路径段
{
  const vecs = {
    'repUrl-seg': { pages: [{ repUrl: 'https://f.local/a/' + A + '/b' }] },
    'repUrl-uuid': { pages: [{ repUrl: 'https://f.local/a/3f2504e0-4f89-11d3-9a0c-0305e82c3301' }] },
    'repUrl-hex24': { pages: [{ repUrl: 'https://f.local/a/a1b2c3d4e5f60718293a4b5c' }] },
    'href-seg': { rows: [{ target: { href: 'https://f.local/x/' + A } }] },
    'wsUrl-seg': { rows: [{ wsUrl: 'wss://f.local/ws/' + A }] },
    'endpoint-seg': { endpoints: [{ endpoint: '/api/' + A }] },
  };
  for (const [n, doc] of Object.entries(vecs)) {
    const r = engPass(doc, 'pages.json', W);
    rec('G7-urlpath', n, r.json.includes(A) || r.json.includes('3f2504e0-4f89-11d3-9a0c-0305e82c3301') || r.json.includes('a1b2c3d4e5f60718293a4b5c') ? 'LEAK' : 'clean', '');
  }
}
// G8: 机器 token 形态的真实秘密（正向代价）
{
  const cases = {
    'dop_v1_64hex': 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4),
    'item_random20': 'item_9f3ka2mx7q1zb4c8d5e6',
    'snap-rand14': 'snap-9f3ka2mx7q1z',
    'ghp_rand28': 'ghp_aB3dE5fG7hI9jK1lM3nO5pQ7rS9t',
    'sk_live_rand': 'sk_live_aB3dE5fG7hI9jK1lM3nO',
    'xoxb_rand': 'xoxb-aB3dE5fG7hI9-DEADBEEF',
  };
  for (const [n, t] of Object.entries(cases)) {
    const r = engPass(txt('v: ' + t), 'evidence/net-ws.ndjson', W);
    rec('G8-machine-secret', n, r.json.includes(t) ? 'LEAK' : 'clean', '');
  }
}
// G9: 误伤（保全）面——既有契约是否被破坏
{
  const safe = {
    'snap-00001-v.png': { rows: [{ packPath: 'snap-00001-v.png' }] },
    'item_1_title_link': { rows: [{ packPath: '/item_1_title_link' }] },
    'derived-path': { rows: [{ packPath: 'data.sessionMap.sha256:84a7f0bb' }] },
    'ordinary-prose': { pages: [{ title: '这是一段普通说明文字 internationalization 2026' }] },
    'encoded-path': { pages: [{ normPath: encodeURIComponent('/a b/c') }] },
    'schema-keys': { pages: [{ url: 'https://f.local/x', method: 'GET', title: 'demo' }] },
    'region-map': { rows: [{ regionsMap: { beijing: { pop: 1 } } }] },
    'record-fields': { rows: [{ token: { type: 'bearer', alg: 'HS256' } }] },
  };
  for (const [n, doc] of Object.entries(safe)) {
    const before = JSON.stringify(doc);
    const r = engPass(doc, 'pages.json', W);
    rec('G9-harmlessness', n, r.json === before ? 'ok(verbatim)' : 'rewritten', 'out=' + r.json.slice(0, 100));
  }
}
// G10: 多层序列化 / 截断 / 前缀帧（递归面）
{
  const deep = JSON.stringify(JSON.stringify(JSON.stringify({ sessionMap: { [A]: {} } })));
  const cases = {
    'depth3': deep,
    'trunc-200': JSON.stringify({ sessionMap: { [A]: { sid: 1 }, f: 'x'.repeat(400) } }).slice(0, 200),
    'sockio-prefix': '42' + JSON.stringify([{ sessionMap: { [A]: {} } }]),
    'escaped-in-str': JSON.stringify({ note: JSON.stringify({ sessionMap: { [A]: {} } }) }),
    'ini-section': '[' + A + ']\nk=1',
  };
  for (const [n, t] of Object.entries(cases)) {
    const r = engPass(txt(t), 'evidence/net-ws.ndjson', W);
    rec('G10-recursion', n, r.json.includes(A) ? 'LEAK' : 'clean', '');
  }
}
// G11: 头名/名字位（headerKey / name 位）边界
{
  const hdr = { rows: [{ headers: { ['ZqXmKpRtVnHbLdWgJfYsQc']: 'v', ['Ak9Xm2 Pq7Zt4']: 'v2', [A]: 'v3' } }] };
  const r = engPass(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  rec('G11-headername', 'alpha24/space/mixed', (r.json.includes('ZqXmKpRtVnHbLdWgJfYsQc') || r.json.includes('Ak9Xm2 Pq7Zt4') || r.json.includes(A)) ? 'LEAK' : 'clean', r.json.slice(0, 120));
  // name 值位（七清单白名单）
  for (const k of ['配.' + A, '配[' + A + ']', A + ' suffix']) {
    const r2 = engPass({ endpoints: [{ triggeredBy: [{ action: k }] }] }, 'endpoints.json', {});
    rec('G11-namevalue', k.slice(0, 16), r2.json.includes(A) ? 'LEAK' : 'clean', '');
  }
}
// G12: 幂等 & 代理形态二次 pass
{
  const e = L.mkEngine();
  const doc = txt(JSON.stringify({ sessionMap: { [A]: { sid: 1 } } }));
  e.redactDoc(doc, 'evidence/net-ws.ndjson', W);
  const once = JSON.stringify(doc);
  e.redactDoc(doc, 'evidence/net-ws.ndjson', W);
  const twice = JSON.stringify(doc);
  rec('G12-idempotent', 'engine second pass', once === twice ? 'ok(stable)' : 'CHANGED', 'log=' + e.log().length);
}

console.log('==== REV9 T2b attack matrix [' + TAG + '] SB=' + L.SB + ' ====');
const byGroup = {};
for (const r of res) byGroup[r.g] = byGroup[r.g] || [];
for (const r of res) byGroup[r.g].push(r);
let leaks = 0;
for (const [g, rs] of Object.entries(byGroup)) {
  const l = rs.filter((x) => x.verdict === 'LEAK').length;
  leaks += l;
  console.log('\n## ' + g + '  (' + rs.length + ' vecs, LEAK ' + l + ')');
  for (const r of rs) if (r.verdict !== 'clean' && r.verdict !== 'ok(verbatim)') console.log('  ' + r.verdict.padEnd(12) + ' ' + r.hyp.padEnd(28) + ' ' + (r.detail || '').slice(0, 120));
  if (l === 0) console.log('  (all clean)');
}
console.log('\n-- TOTAL vectors=' + res.length + ' LEAK=' + leaks);
