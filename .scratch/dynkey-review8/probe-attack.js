/* R2 攻击矩阵（引擎级）：第八轮自写。判据 = 秘密零明文 + 代理在位 + 台账条目数。 */
'use strict';
const { scrubString, redactDocOf, fp, mkEngine } = require('./lib.js');

const rows = [];
function rec(group, label, text, secrets, opts) {
  const { out, log } = scrubString(text, 'text', 'evidence/net-ws.ndjson', opts ?? { userDataKeys: true, fallbackMedium: 'netBody' });
  const leaks = secrets.filter((s) => String(out).includes(s));
  const proxied = secrets.filter((s) => String(out).includes(fp(s)));
  rows.push({ group, label, leaks, proxied, logN: log.length, out: String(out).slice(0, 150) });
}
function recDoc(group, label, doc, file, opts, secrets) {
  const { json, log } = redactDocOf(doc, file, opts);
  const leaks = secrets.filter((s) => json.includes(s));
  const proxied = secrets.filter((s) => json.includes(fp(s)));
  rows.push({ group, label, leaks, proxied, logN: log.length, out: json.slice(0, 150) });
}

// ---------------------------------------------------------------- A 组：随机性信号空隙（全小写 / 下划线 / 短）
const A1 = 'a1b2c3d4e5f60718';                 // 16 位全小写 hex（会话 id 常见形态）
const A2 = '9f3ka2mx7q1zb4c8';                 // 16 位全小写 base36 随机
const A3 = 'sess_9f8e7d6c5b4a3f21';            // 全小写 + 下划线
const A4 = 'item_9f3ka2mx7q1zb4c8d5e6';        // 机器 token 形（item_<随机>）
const A5 = 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4); // 真实云厂商 token 形态（全小写+下划线+长）
const A6 = 'x'.repeat(12) + '9f3k';            // 16 位
rec('A-signals', 'A1 16hex 全小写/文本副本', 'err=%20' + A1, [A1]);
rec('A-signals', 'A1b 16hex 全小写/netBody 全文本', 'sid=' + A1, [A1]);
rec('A-signals', 'A2 16 位全小写 base36', 'v=' + A2, [A2]);
rec('A-signals', 'A3 全小写+下划线', 'token=' + A3, [A3]);
rec('A-signals', 'A4 item_<随机>', 'ref=' + A4, [A4]);
rec('A-signals', 'A5 dop_v1_<64hex>', 'auth=' + A5, [A5]);
rec('A-signals', 'A6 16 位全小写（路径字段）', null, [], null); // 占位（下面用 recDoc）
recDoc('A-signals', 'A6 16hex 全小写在 pagePath', { discovery: [{ pagePath: 'body>#' + A1 }] }, 'coverage.json', {}, [A1]);
recDoc('A-signals', 'A7 16hex 全小写在 urlPattern.path', { pages: [{ urlPattern: { path: '/x/' + A1 } }] }, 'pages.json', {}, [A1]);
recDoc('A-signals', 'A8 A3 下划线在 pagePath', { discovery: [{ pagePath: 'body>#' + A3 }] }, 'coverage.json', {}, [A3]);
recDoc('A-signals', 'A9 A5 云 token 在 pagePath', { discovery: [{ pagePath: 'body>#' + A5 }] }, 'coverage.json', {}, [A5]);
recDoc('A-signals', 'A10 A4 在 struct 节点 path', { tree: { kids: [{ tag: 'div', path: 'body>#' + A4, name: 'ok' }] } }, 'evidence/structs/s.json', { userDataKeys: true, fallbackMedium: 'struct' }, [A4]);

// ---------------------------------------------------------------- B 组：HEX_DIGEST_KEY_RE 字段名排除半径
const B1 = 'f3a7b1c9d2e40586a1b2c3d4';         // 24 位全小写 hex（ASP.NET 会话 id 形态）
const B2 = 'Rq41xK2mVpR4t';                    // 混合大小写不透明
for (const k of ['hash', 'etag', 'md5', 'checksum', 'digest', 'sha256', 'fileHash', 'hashtag', 'CacheDigest']) {
  recDoc('B-digestkey', `B 字段名=${k}（对象内容副本 digest.sample 形态）`, { digest: { sample: { [k]: B1 } } }, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [B1]);
}
recDoc('B-digestkey', 'B2 混合大小写在 digest.sample.hash', { digest: { sample: { hash: B2 } } }, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [B2]);
recDoc('B-digestkey', '对照 hash 字段名在 JSON 字符串内（串内 parse 分支）', { rows: [{ payload: { text: JSON.stringify({ hash: B1 }) } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [B1]);

// ---------------------------------------------------------------- C 组：作用面判据（PATH_LIKE_KEY_RE）后缀空隙
const C1 = 'Rq41xK2mVpR4t';
for (const k of ['paths', 'pathSegments', 'pathList', 'filePaths', 'selectorList', 'refs', 'refList', 'reference', 'sourceReference', 'repoRef', 'resourceRef', 'refId', 'route', 'locator', 'xpathExpr', 'targetUrl', 'originUrl', 'pageUrl', 'fetchUrl']) {
  recDoc('C-surface', `C 字段名=${k}`, { discovery: [{ [k]: 'body>#' + C1 }] }, 'coverage.json', {}, [C1]);
}
recDoc('C-surface', 'C2 paths 数组形态', { discovery: [{ paths: ['body>#' + C1, 'body>x'] }] }, 'coverage.json', {}, [C1]);
recDoc('C-surface', 'C3 pagePath 数组形态（对照组）', { discovery: [{ pagePath: ['body>#' + C1] }] }, 'coverage.json', {}, [C1]);
recDoc('C-surface', 'C4 深层嵌套 path（key 传递）', { a: { b: { path: 'body>#' + C1 } } }, 'coverage.json', {}, [C1]);
recDoc('C-surface', 'C5 ref 字段', { a: { b: { $ref: '#/' + C1 } } }, 'coverage.json', {}, [C1]);
recDoc('C-surface', 'C6 href 字段', { a: { b: { href: 'https://f.local/x/' + C1 } } }, 'coverage.json', {}, [C1]);

// ---------------------------------------------------------------- D 组：netUrl 通道（URL 路径段）
const D1 = '550e8400-e29b-41d4-a716-446655440000';
const D2 = 'Rq41xK2mVpR4t';
const D3 = 'f3a7b1c9d2e40586a1b2c3d4';
recDoc('D-neturl', 'D1 UUID 在 repUrl 路径段', { pages: [{ repUrl: 'https://f.local/reset/' + D1 }] }, 'pages.json', {}, [D1]);
recDoc('D-neturl', 'D2 混合不透明在 repUrl 路径段', { pages: [{ repUrl: 'https://f.local/reset/' + D2 }] }, 'pages.json', {}, [D2]);
recDoc('D-neturl', 'D3 24hex 在 href（内容副本行）', { rows: [{ page: { url: 'https://f.local/x' }, target: { href: 'https://f.local/p/' + D3 } }] }, 'evidence/actions.ndjson', { userDataKeys: true }, [D3]);
recDoc('D-neturl', 'D4 A1 在 net-ws wsUrl 路径', { rows: [{ wsUrl: 'wss://f.local/ws/' + D3 }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [D3]);
recDoc('D-neturl', 'D5 长下划线 token 在 repUrl 路径段', { pages: [{ repUrl: 'https://f.local/reset/sess_9f8e7d6c5b4a3f21' }] }, 'pages.json', {}, ['sess_9f8e7d6c5b4a3f21']);

// ---------------------------------------------------------------- E 组：按 token 让路边界（%XX）
const E1 = 'Rq41xK2mVpR4t';
const pctCases = {
  'E1 %XX 前置相邻（%20<secret>）': 'pad=%20' + E1,
  'E2 %XX 后置相邻（<secret>%20）': 'pad=' + E1 + '%20x',
  'E3 % 结尾（<secret>%）': 'pad=' + E1 + '%',
  'E4 双重编码（整串 double）': encodeURIComponent(encodeURIComponent(JSON.stringify({ token: 'v', s: E1 }))),
  'E5 %% 前置（%%<secret>）': 'pad=%%' + E1,
  'E6 孤立 % 中缀（<a>%<b>）': 'pad=Rq41%xK2mVpR4t',
  'E7 非法转义 %ZZ<secret>': 'pad=%ZZ' + E1,
  'E8 半截转义 %E0%A4<secret>': 'pad=%E0%A4' + E1,
  'E9 转义序列在 token 内（abc%2Fdefghijklm）': 'pad=abc%2Fdefghijklm1',
  'E10 连续转义 + secret': 'pad=%0A%0D' + E1,
  'E11 secret 内嵌 %2F（Rq41%2FxK2mVpR4t）': 'pad=Rq41%2FxK2mVpR4t',
  'E12 编码键 + 明文值（%7B%22token%22:VALUE）': '%7B%22token%22:' + E1 + '%7D',
};
for (const [label, text] of Object.entries(pctCases)) {
  const secrets = [E1];
  if (label.includes('Rq41%2F')) secrets.push('Rq41%2FxK2mVpR4t');
  rec('E-pct', label, text, secrets);
}
// E13 编码串 canonical（应 clean）
rec('E-pct', 'E13 canonical 编码 JSON 含键锚定秘密', encodeURIComponent('{"token":"' + E1 + '"}'), [E1]);

// ---------------------------------------------------------------- F 组：分词 / 分隔符
const F1 = 'Rq41xK2mVpR4t';
const sepCases = {
  'F1 连字符分隔混合大小写': 'a=' + 'Rq41-xK2m-VpR4t',
  'F2 前导连字符': 'a=-' + F1,
  'F3 尾随连字符': 'a=' + F1 + '-',
  'F4 连续连字符': 'a=Rq41xK2m--VpR4tYw8',
  'F5 下划线+连字符混合': 'a=Rq41_xK2m-VpR4t',
  'F6 超长 token（200 字符混合）': 'a=' + 'Rq41xK2mVpR4tYw8'.repeat(12),
  'F7 Unicode 空格分隔（U+00A0）': 'a=Rq41xK2m\u00a0VpR4tYw8',
  'F8 全角分隔': 'a=Rq41xK2m\u3000VpR4tYw8',
  'F9 点分隔': 'a=Rq41xK2m.VpR4tYw8',
  'F10 冒号分隔': 'a=Rq41xK2m:VpR4tYw8',
  'F11 斜杠分隔（AWS secret 形）': 'a=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};
for (const [label, text] of Object.entries(sepCases)) rec('F-split', label, text, [F1, 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'Rq41xK2m', 'VpR4tYw8', 'K7MDENG']);

// ---------------------------------------------------------------- G 组：机器 token 反向代价 / 误伤
recDoc('G-machine', 'G1 snap-00001-v 不被代理（对照）', { rows: [{ packPath: 'blobs/shot/snap-00001-v.png' }] }, 'pages.json', {}, ['snap-00001-v']);
recDoc('G-machine', 'G2 item_1_title_link 不被代理（对照）', { discovery: [{ path: '#item_1_title_link' }] }, 'coverage.json', {}, ['item_1_title_link']);
recDoc('G-machine', 'G3 描述性 id + 下划线 ≥20', { discovery: [{ path: '#user_profile_avatar_2' }] }, 'coverage.json', {}, ['user_profile_avatar_2']);
rec('G-machine', 'G4 机器 token 形秘密 snap-<20 位随机>（无下划线）', 'a=snap-9f3ka2mx7q1zb4c8d5e6', ['snap-9f3ka2mx7q1zb4c8d5e6']);
rec('G-machine', 'G5 机器 token 形秘密 snap-<12 位随机>', 'a=snap-9f3ka2mx7q1z', ['snap-9f3ka2mx7q1z']);
rec('G-machine', 'G6 机器 token 形秘密 item_<12 位随机>', 'a=item_9f3ka2mx7q1z', ['item_9f3ka2mx7q1z']);

// ---------------------------------------------------------------- H 组：动键（对象键位）回归——是否仍然全覆盖
const H1 = 'Rq41xK2mVpR4t';
recDoc('H-dynkey', 'H1 根级不透明键', { [H1]: { a: 1 } }, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [H1]);
recDoc('H-dynkey', 'H2 全小写 16hex 键', { [A1]: { a: 1 } }, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [A1]);
recDoc('H-dynkey', 'H3 下划线键', { [A3]: { a: 1 } }, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [A3]);
recDoc('H-dynkey', 'H4 字符串内 JSON 的键（parse 分支）', { rows: [{ payload: { text: JSON.stringify({ [H1]: { a: 1 } }) } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [H1]);
recDoc('H-dynkey', 'H5 字符串内截断 JSON 的键', { rows: [{ payload: { text: ('{"sessionMap":{"' + H1 + '":{"sid":1},"padding":"' + 'x'.repeat(400) + '"}}').slice(0, 200) } }] }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, [H1]);

// ---------------------------------------------------------------- 输出
const groups = [...new Set(rows.map((r) => r.group))];
for (const g of groups) {
  console.log('\n### ' + g);
  for (const r of rows.filter((x) => x.group === g)) {
    const verdict = r.leaks.length ? 'LEAK' : r.proxied.length ? 'proxy' : 'clean(no-proxy)';
    console.log(`  ${r.label} :: ${verdict} :: leaks=[${r.leaks.map((s) => s.slice(0, 28)).join(', ')}] proxy=[${r.proxied.length}] log=${r.logN}`);
    if (r.leaks.length) console.log(`      out=${JSON.stringify(r.out)}`);
  }
}
