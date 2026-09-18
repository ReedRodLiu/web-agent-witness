/**
 * probe-r2.js — R2：自设计绕过尝试（≥12 组，穷尽形态）。
 *
 * 引擎级（doc → redactDoc，与证据包同参数：userDataKeys/headerKeys/fallbackMedium=netBody）
 * + 生产级（runOrganize → 扫 analysis 全量明文）。
 *
 * 判据：每个秘密若在输出文本中出现 = LEAK。
 */
const L = require('./probe-lib.js');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const { fp, sha8 } = L;

// ---- 秘密（全部不透明：≥12、字母+数字、无空白/中文，除非向量自身要求）----
const S = {
  arr:      'Aq3xK2mVpR4t',            // 数组元素内 map 键
  deep3:    'Bq3xK2mVpR4t',            // ≥3 层序列化内
  punct:    'Cq3x.K2m-Vp@R4t',         // 键含 . - @
  emoji:    'Dq3xK2mVpR4t\u{1F510}',   // 键含 emoji
  cjk:      '\u4ee4\u724cEq3xK2mVpR4t',// 键含中文（isOpaqueKey 排除）
  long128:  ('Lq3xK2mVpR4t'.repeat(11)).slice(0, 128),  // 128 字符键
  long4100: ('Mq3xK2mVpR4t'.repeat(400)).slice(0, 4100),// 4100 字符键
  uniesc:   'Nq3xK2mVpR4t',            // \u 转义书写的键（截断文本内）
  digit:    '9q3xK2mVpR4t',            // 数字开头（无引号键正则 [A-Za-z_] 不匹配）
  yaml:     'Pq3xK2mVpR4t',            // YAML 风格映射键
  form:     'Qq3xK2mVpR4t',            // form-urlencoded 键
  multipart:'Rq3xK2mVpR4t',            // multipart 字段名
  urlq:     'Tq3xK2mVpR4t',            // URL query 的 map 键
  hdrname:  'Uq3xK2mVpR4t',            // 头名位置
  structName:'Vq3xK2mVpR4t',           // struct 具名控件 name 位置
  graphql:  'Wq3xK2mVpR4t',            // GraphQL 别名/字段名位置
  proxyish: 'sha256:1a2b3c4d',         // 代理名形态的真实秘密
  evhijack:'Xq3xK2mVpR4t',             // 用户对象含 evidence 字段（锚劫持）
};

const out = [];
function leak(label, text, secrets) {
  const hit = secrets.filter((s) => text.includes(s));
  out.push({ label, leak: hit });
  console.log(`[${hit.length ? 'LEAK' : 'CLEAN'}] ${label}${hit.length ? ' :: ' + hit.map((h) => h.slice(0, 24)).join(' | ') : ''}`);
  return hit.length === 0;
}

// ============================================================ A. 引擎级
const { R, eng } = L.newEngine(HEAD);
const wrap = (text) => ({ rows: [{ payload: { text } }] });
const W = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

const cases = [];
// a1 数组元素里的 map key
cases.push(['a1 array-element-mapkey', wrap(JSON.stringify([{ sessionMap: { [S.arr]: {} } }])), [S.arr]]);
// a2 三层序列化
cases.push(['a2 deep3-serialization', wrap(JSON.stringify(JSON.stringify(JSON.stringify({ sessionMap: { [S.deep3]: {} } })))), [S.deep3]]);
// a3 键含 . - @
cases.push(['a3 punct-key', wrap(JSON.stringify({ sessionMap: { [S.punct]: {} } })), [S.punct]]);
// a4 emoji 键
cases.push(['a4 emoji-key', wrap(JSON.stringify({ sessionMap: { [S.emoji]: {} } })), [S.emoji]]);
// a5 CJK 键（根级 + 容器内）
cases.push(['a5a cjk-key-root', wrap(JSON.stringify({ [S.cjk]: {} })), [S.cjk]]);
cases.push(['a5b cjk-key-in-container', wrap(JSON.stringify({ sessionMap: { [S.cjk]: {} } })), [S.cjk]]);
// a6 128 字符键（对象路径）
cases.push(['a6 long128-object', wrap(JSON.stringify({ sessionMap: { [S.long128]: {} } })), [S.long128]]);
// a6b 128 字符键（截断文本路径：在 200 字内）
{
  const full = JSON.stringify({ sessionMap: { [S.long128]: { sid: 1 }, pad: 'y'.repeat(300) } });
  cases.push(['a6b long128-truncated-text', wrap(full.slice(0, 200)), [S.long128]]);
}
// a7 4100 字符键（截断文本路径，只留前 200）
{
  const full = JSON.stringify({ sessionMap: { [S.long4100]: { sid: 1 } } });
  cases.push(['a7 long4100-truncated-text(partial)', wrap(full.slice(0, 200)), [S.long4100.slice(0, 150)]]);
}
// a7b 4100 键（完整对象路径）
cases.push(['a7b long4100-object', wrap(JSON.stringify({ sessionMap: { [S.long4100]: {} } })), [S.long4100]]);
// a8 非 canonical 编码 / 双重编码 / 混合编码
{
  const inner = JSON.stringify({ sessionMap: { [S.form]: {} } });
  const enc = encodeURIComponent(inner);
  // 非 canonical：把空格编码为 + 形态（这里用 %20→+ 的混入）
  const noncanon = enc.replace(/%20/g, '+');
  cases.push(['a8a noncanonical-plus', wrap(noncanon), [S.form]]);
  cases.push(['a8b double-encoded', wrap(encodeURIComponent(enc)), [S.form]]);
  cases.push(['a8c mixed-encoding', wrap('%7B%22sessionMap%22%3A%7B%22' + S.form + '%22%3A%7B%7D%7D'), [S.form]]);
  cases.push(['a8d lowercase-hex(near-canonical)', wrap('%7b%22sessionMap%22%3a%7b%22' + S.form + '%22%3a%7b%7d%7d'), [S.form]]);
}
// a9 JSON5 风格：无引号键 / 数字开头键 / 尾逗号 / 注释
cases.push(['a9a json5-unquoted-letter', wrap('{sessionMap:{' + S.digit.replace(/^\d/, 'a') + ':{}}}'), [S.digit.replace(/^\d/, 'a')]]);
cases.push(['a9b json5-digit-leading-unquoted', wrap('{sessionMap:{' + S.digit + ':{}}}'), [S.digit]]);
cases.push(['a9c json5-trailing-comma+comment', wrap("{sessionMap:{'" + S.arr + "':{},},/*c*/}"), [S.arr]]);
// a10 JSON 转义书写（\u）的键 —— 截断文本路径
{
  const escKey = '\\u004e\\u0071\\u0033\\u0078\\u004b\\u0032\\u006d\\u0056\\u0070\\u0052\\u0034\\u0074'; // Nq3xK2mVpR4t
  const text = '{"sessionMap":{"' + escKey + '":{sid:1}},"pad":"' + 'z'.repeat(300) + '"}';
  cases.push(['a10 unicode-escaped-key-truncated', wrap(text.slice(0, 200)), [S.uniesc]]);
  cases.push(['a10b unicode-escaped-key-full-object', wrap(JSON.stringify({ sessionMap: { [S.uniesc]: { sid: 1 } } })), [S.uniesc]]);
}
// a11 YAML 风格
cases.push(['a11 yaml-style', wrap('sessionMap:\n  ' + S.yaml + ':\n    sid: 1\n'), [S.yaml]]);
// a12 form-urlencoded body
cases.push(['a12a form-urlencoded-bracket', wrap('data%5BsessionMap%5D%5B' + S.form + '%5D=x&q=1'), [S.form]]);
cases.push(['a12b form-urlencoded-raw-bracket', wrap('data[sessionMap][' + S.form + ']=x'), [S.form]]);
// a13 multipart
cases.push(['a13 multipart-fieldname', wrap('--BOUND\r\nContent-Disposition: form-data; name="data[sessionMap][' + S.multipart + ']"\r\n\r\nv\r\n--BOUND--'), [S.multipart]]);
// a14 URL query 的 map 键（netUrl 通道）
cases.push(['a14a url-query-mapkey', { rows: [{ url: 'https://h/api?data%5BsessionMap%5D%5B' + S.urlq + '%5D=1' }] }, [S.urlq]]);
cases.push(['a14b url-query-sessions-key', { rows: [{ url: 'https://h/api?sessions[' + S.urlq + ']=1' }] }, [S.urlq]]);
// a15 头名位置（秘密作头名）
cases.push(['a15 header-name-is-secret', { rows: [{ headers: { [S.hdrname]: 'v' } }] }, [S.hdrname]]);
// a16 struct 具名控件的 name 位置
cases.push(['a16 struct-name-position', { rows: [{ tree: { tag: 'input', name: S.structName, value: 'v' } }] }, [S.structName]]);
cases.push(['a16b struct-name-plainvalue', { rows: [{ tree: { tag: 'input', name: S.structName, value: 'x' } }] }, [S.structName]]);
// a17 GraphQL 风格（别名/字段名位置）
cases.push(['a17 graphql-alias', wrap('query { sessionMap { ' + S.graphql + ': sid } }'), [S.graphql]]);
// a18 代理名伪装（sha256:<8hex> 作真实秘密）
cases.push(['a18a proxyish-as-value', wrap('{"sessionMap":{"k":"' + S.proxyish + '"}}'), [S.proxyish, '1a2b3c4d']]);
cases.push(['a18b proxyish-as-key', wrap('{"sessionMap":{"' + S.proxyish + '":{}}}'), ['1a2b3c4d']]);
// a19 evidence 锚劫持（用户对象含 evidence 数组）
cases.push(['a19 evidence-hijack', wrap(JSON.stringify({ sessionMap: { [S.evhijack]: {} }, evidence: [99999] })), [S.evhijack]]);
// a20 结构性同名键伪装（page/seq/digest 等价键名 + 秘密键）
cases.push(['a20 structural-masquerade', wrap(JSON.stringify({ page: { url: 'u' }, seq: 1, digest: { keys: [] }, sessionMap: { [S.deep3]: {} } })), [S.deep3]]);

for (const [label, doc, secrets] of cases) {
  const before = JSON.stringify(doc);
  const preOk = secrets.some((s) => before.includes(s));
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', W);
  const after = JSON.stringify(doc);
  const ok = leak(label + (preOk ? '' : ' [PRECONDITION-MISS]'), after, secrets);
  if (!preOk) console.log('    ^ 前提缺失：改写前不含秘密，用例无效');
}

// a21 文本路径碰撞（同一文本内两不同原键同代理 → 是否静默合并）
{
  // 复刻首轮真实碰撞：K58387 与 K183074 → 同 sha256:c61f451b
  const k1 = 'K58387', k2 = 'K183074';
  console.log(`  碰撞核对: fp(${k1})=${fp(k1)} fp(${k2})=${fp(k2)}`);
  const text = '{"sessionMap":{"' + k1 + '":{"a":1},"' + k2 + '":{"b":2}},"pad":"' + 'w'.repeat(300) + '"}';
  const doc = { rows: [{ payload: { text: text.slice(0, 400) } }] };
  const eng2 = L.newEngine(HEAD).eng;
  let threw = null;
  try { eng2.redactDoc(doc, 'evidence/net-ws.ndjson', W); } catch (e) { threw = e.message; }
  const after = JSON.stringify(doc);
  console.log(`  a21 text-path-collision: threw=${threw ? 'YES(' + threw.slice(0, 60) + ')' : 'no'} → ${after.slice(0, 220)}`);
  if (!threw) {
    // 解析剩余 JSON 判断键是否合并
    const m = /\{"sessionMap":\{([^}]*)\}/.exec(after.replace(/\\"/g, '"'));
    console.log('    keys-after = ' + (m ? m[1].slice(0, 160) : '(unparsed)'));
  }
}
// a21b 对象路径碰撞（对照组：应 fail closed）
{
  const k1 = 'K58387', k2 = 'K183074';
  const o = { sessionMap: { [k1]: { a: 1 }, [k2]: { b: 2 } } };
  const eng3 = L.newEngine(HEAD).eng;
  let threw = null;
  try { eng3.redactUserDataKeys(o, { file: 'e', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (e) { threw = e.message; }
  console.log(`  a21b object-path-collision: threw=${threw ? 'YES' : 'NO'} errHasKey=${threw ? String(threw).includes(k1) : 'n/a'} objUnchanged=${JSON.stringify(o).includes(k1) && JSON.stringify(o).includes(k2)}`);
}
// a22 跨对象碰撞（无检测）
{
  const eng4 = L.newEngine(HEAD).eng;
  const d1 = { a: { sessionMap: { K58387: {} } } };
  const d2 = { b: { sessionMap: { K183074: {} } } };
  eng4.redactUserDataKeys(d1, { file: 'e', pointer: '/p1', medium: 'netBody' });
  eng4.redactUserDataKeys(d2, { file: 'e', pointer: '/p2', medium: 'netBody' });
  console.log(`  a22 cross-object-collision: d1=${JSON.stringify(d1)} d2=${JSON.stringify(d2)} → 同代理=${JSON.stringify(d1).includes('c61f451b') && JSON.stringify(d2).includes('c61f451b')}`);
}
// a23 幂等：代理名再入（对象路径 + 文本路径）
{
  const eng5 = L.newEngine(HEAD).eng;
  const d = { sessionMap: { [S.arr]: { sid: 1 } } };
  eng5.redactUserDataKeys(d, { file: 'e', pointer: '/p', medium: 'netBody' });
  const once = JSON.stringify(d);
  eng5.redactUserDataKeys(d, { file: 'e', pointer: '/p', medium: 'netBody' });
  console.log(`  a23 declarative-idempotent: ${once === JSON.stringify(d) ? 'STABLE' : 'CHANGED'} ${once}`);
  const eng6 = L.newEngine(HEAD).eng;
  const doc = wrap('{"sessionMap":{"' + S.arr + '":{}}}');
  eng6.redactDoc(doc, 'f', W);
  const t1 = JSON.stringify(doc);
  eng6.redactDoc(doc, 'f', W);
  console.log(`  a23b text-idempotent: ${t1 === JSON.stringify(doc) ? 'STABLE' : 'CHANGED'} ${t1.slice(0, 160)}`);
}
// a24 长文本内键值对上限：键 121 字符（引号键）
{
  const k121 = ('Zq3xK2mVpR4t'.repeat(11)).slice(0, 121);
  const text = '{"sessionMap":{"' + k121 + '":{sid:1}}}';
  const doc = wrap(text);
  const eng7 = L.newEngine(HEAD).eng;
  eng7.redactDoc(doc, 'f', W);
  console.log(`  a24 key-of-121-in-full-json: ${JSON.stringify(doc).includes(k121) ? 'LEAK' : 'CLEAN'} → ${JSON.stringify(doc).slice(0, 200)}`);
}

console.log('\n=== 引擎级小结 ===');
const leaked = out.filter((x) => x.leak.length > 0);
console.log(`${out.length} 用例，明文 ${leaked.length} 组：`);
for (const x of leaked) console.log('  ' + x.label + ' :: ' + x.leak.map((s) => s.slice(0, 30)).join(' | '));

// ============================================================ B. 生产级（runOrganize）
console.log('\n\n########## 生产级（runOrganize，HEAD 构建） ##########');
{
  const bodyJson = JSON.stringify({
    data: {
      arr: [{ sessionMap: { [S.arr]: { sid: 1 } } }],
      punct: { sessionMap: { [S.punct]: { sid: 2 } } },
      cjkRoot: { [S.cjk]: { sid: 3 } },
      emoji: { sessionMap: { [S.emoji]: { sid: 4 } } },
      long128: { sessionMap: { [S.long128]: { sid: 5 } } },
      evhijack: { sessionMap: { [S.evhijack]: {} }, evidence: [99999] },
    },
  });
  const yamlBody = 'sessionMap:\n  ' + S.yaml + ':\n    sid: 1\n';
  const formBody = 'data%5BsessionMap%5D%5B' + S.form + '%5D=x&q=1';
  const graphBody = 'query { sessionMap { ' + S.graphql + ': sid } }';
  const wsDeep3 = JSON.stringify(JSON.stringify(JSON.stringify({ sessionMap: { [S.deep3]: {} } })));
  const wsLong128 = JSON.stringify({ sessionMap: { [S.long128]: { sid: 1 }, pad: 'y'.repeat(300) } }).slice(0, 200);
  const wsEsc = ('{"sessionMap":{"' + '\\u004e\\u0071\\u0033\\u0078\\u004b\\u0032\\u006d\\u0056\\u0070\\u0052\\u0034\\u0074' + '":{sid:1}},"pad":"' + 'z'.repeat(300) + '"}').slice(0, 200);
  const wsDigit = '{sessionMap:{' + S.digit + ':{sid:1}}}';
  const wsProxyish = '{"sessionMap":{"k":"' + S.proxyish + '","' + S.proxyish + '2":{}}}';
  const page = { url: 'https://fixture.local/p', title: '' };
  const urlMapKey = 'https://fixture.local/api?data%5BsessionMap%5D%5B' + S.urlq + '%5D=1';

  const mkBodyRow = (seq, ts, file, text, mime) => ({
    v: 1, seq, kind: 'net.body', ts, recv: ts + 1, page, url: 'https://fixture.local/api/b' + seq,
    for: 'r' + seq, forSeq: 2, dir: 'response', requestId: 'r' + seq, resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null },
    ref: { file, sha256: sha8(text), size: text.length }, sha256: sha8(text), mimeType: mime,
  });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'r', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    mkBodyRow(4, L.BASE_TS + 100, 'blobs/b-json.json', bodyJson, 'application/json'),
    mkBodyRow(5, L.BASE_TS + 110, 'blobs/b-yaml.txt', yamlBody, 'text/yaml'),
    mkBodyRow(6, L.BASE_TS + 120, 'blobs/b-form.txt', formBody, 'application/x-www-form-urlencoded'),
    mkBodyRow(7, L.BASE_TS + 130, 'blobs/b-graphql.txt', graphBody, 'application/graphql'),
    mkBodyRow(8, L.BASE_TS + 140, 'blobs/b-long.json', JSON.stringify({ sessionMap: { [S.long4100]: {} } }), 'application/json'),
    { v: 1, seq: 9, kind: 'net.request', ts: L.BASE_TS + 150, recv: L.BASE_TS + 151, page, requestId: 'rq', url: urlMapKey, method: 'GET', resourceType: 'xhr', headers: { [S.hdrname]: 'v', 'user-agent': 'd' }, byActionSeq: 2 },
    { v: 1, seq: 10, kind: 'action.submit', ts: L.BASE_TS + 160, recv: L.BASE_TS + 161, page, url: 'https://fixture.local/api', target: { tag: 'FORM', name: 'f', path: 'form#a', action: 'https://fixture.local/api' }, fields: [{ name: S.structName, type: 'text', value: 'v1' }, { name: S.multipart, type: 'text', value: 'v2' }] },
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: L.BASE_TS + 170, recv: L.BASE_TS + 171, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsDeep3 } },
    { v: 1, seq: 12, kind: 'net.ws.frame', ts: L.BASE_TS + 180, recv: L.BASE_TS + 181, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsLong128 } },
    { v: 1, seq: 13, kind: 'net.ws.frame', ts: L.BASE_TS + 190, recv: L.BASE_TS + 191, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsEsc } },
    { v: 1, seq: 14, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsDigit } },
    { v: 1, seq: 15, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsProxyish } },
    { v: 1, seq: 16, kind: 'console.entry', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, level: 'log', text: JSON.stringify({ sessionMap: { [S.urlq]: {} } }) },
    { v: 1, seq: 17, kind: 'storage.snapshot', ts: L.BASE_TS + 230, recv: L.BASE_TS + 231, page, storage: 'local', items: { ['sessionMap[' + S.urlq + ']']: 'v' } },
    { v: 1, seq: 18, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 18 },
  ];
  const runDir = L.mkRun(HEAD, {
    rows,
    blobs: {
      'blobs/b-json.json': bodyJson, 'blobs/b-yaml.txt': yamlBody, 'blobs/b-form.txt': formBody,
      'blobs/b-graphql.txt': graphBody, 'blobs/b-long.json': JSON.stringify({ sessionMap: { [S.long4100]: {} } }),
      'blobs/shot/snap-00001-v.png': 'png',
    },
    structs: { 'snap-00001': { url: 'https://fixture.local/p', title: 't', tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'input#a', name: S.structName, value: 'v' }] } } },
  });
  let threw = null;
  try { L.organizeCli(HEAD).runOrganize(runDir); } catch (e) { threw = e.message; }
  console.log('organize threw=' + (threw || 'no') + ' runDir=' + runDir);
  if (!threw) {
    const analysis = require('path').join(runDir, 'analysis');
    const all = Object.values(S).filter((x) => typeof x === 'string');
    const hits = L.scanSecrets(analysis, all.concat([S.long128, S.long4100]));
    console.log('\n生产级明文落点：');
    if (Object.keys(hits).length === 0) console.log('  （零明文）');
    for (const [sec, files] of Object.entries(hits)) {
      console.log('  ' + JSON.stringify(sec).slice(0, 40) + ' → ' + files.join(', '));
    }
    // 日志摘要
    const log = L.readJson(require('path').join(analysis, 'redaction/log.json'));
    const keyLog = log.entries.filter((e) => e.rule === 'KEY-OPAQUE');
    console.log(`  log entries=${log.entries.length}（KEY-OPAQUE=${keyLog.length}）`);
    // endpoints 参数键名
    try {
      const ep = L.readJson(require('path').join(analysis, 'endpoints.json'));
      const s = JSON.stringify(ep);
      console.log('  endpoints.json 含 urlq 秘密=' + s.includes(S.urlq) + ' 含 hdrname 秘密=' + s.includes(S.hdrname));
    } catch (e) { console.log('  endpoints err ' + e.message); }
    // digest.keys / sample 里的 long128
    try {
      const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson');
      for (const r of bd) console.log('  body seq=' + r.seq + ' digest.keys=' + JSON.stringify(r.digest.keys || []).slice(0, 200));
    } catch (e) { console.log('  bd err ' + e.message); }
    console.log('  analysis 文件数=' + L.allText(analysis).length);
  }
}
