/* R2 landing-point probe — secrets in many raw-derived fields, full production E2E */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE = 1788416000000;
// 不透明秘密（无值形态可命中；字母+数字、>=12、无空白/CJK）
const SEC = {
  structName:    'Zq7xK2mVpR4t',   // struct 控件可访问名
  structValue:   'Hm3pLd9wXc2Q',   // struct 控件值
  structText:    'Bn6vRt4yUi8O',   // struct 文本块 {t}
  structId:      'Wq5zNc7mLk3J',   // 元素 id → path 段 tag#id / CSS selector
  structLandmk:  'Pv2xSf8nQa6D',   // landmarks[].name
  structTitle:   'Tb4rYe9uIo1P',   // struct.title = page.title()
  structHref:    'Vc3kNq7zWs5L',   // 节点 href（非 URL 形态？做成 secret 段）
  pageTitle:     'Jd8mFs2vQx7Z',   // timeline page.title
  urlQName:      'Kf9nGt4wRy2M',   // URL query 参数名
  urlPathSeg:    'Lg2pBv6xNz8Q',   // URL 路径段（既非 query 名也非 query 值）
  urlQValue:     'Mh4rCw9yPk3T',   // URL query 值（不透明串，无值形态）
  hdrName:       'Nj6tDx8zQl5V',   // HTTP 头名
  hdrValue:      'Pk8vFy3bRm7W',   // HTTP 头值
  actName:       'Ql4wGz9cSn2X',   // action.target.name
  actKey:        'Rm6xHa5dTp4Y',   // action.key（按键）
  actCtx:        'Sn8yJb7eVq6Z',   // action.ctxText
  actNote:       'Tp2zKc9fWr8A',   // action.note
  bodyKey:       'Uq4aLe6gXs2B',   // net.body JSON 映射键（凭证容器内）
  bodyVal:       'Vr6bMf8hYt4C',   // net.body 顶层普通键值（不透明串）
  wsPayloadKey:  'Ws8cNg2iZu6D',   // WS 帧 JSON 键
  dlFilename:    'Xt2dOh4jAv8E',   // 下载文件名
  dlText:        'Yu6ePi4kBh2F',   // 下载 textHeadSample
  shotFile:      'Zv8fQj6lCi4G',   // 截图文件名（落 review-checklist.md / evidence 副本名）
  vidPath:       'Aw2gRk8mDj6H',   // 视频路径
  structFrame:   'Bx4hSl2nEk8J',   // frames[].url 段
  legendKey:     'Cy6iTm4oFl2K',   // 用户数据中的 legend 式键
};
const ALL = Object.values(SEC);

function fp(v) { return 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8); }

const url = 'https://fixture.local/console';
const pageTitle = SEC.pageTitle;
const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE, url,
  title: SEC.structTitle,
  viewport: null, guardrails: {}, legend: {},
  tree: {
    tag: 'body', path: 'body',
    kids: [
      { t: '普通文本 ' + SEC.structText },
      { tag: 'input', path: 'body>input#' + SEC.structId, ref: 'e1', name: SEC.structName, value: SEC.structValue, bbox: [0,0,1,1] },
      { tag: 'a', path: 'body>a', ref: 'e2', name: SEC.structHref, href: 'https://fixture.local/p/' + SEC.structHref, bbox: [0,0,1,1] },
    ],
  },
  landmarks: [{ role: 'navigation', name: SEC.structLandmk, path: 'body>nav' }],
  dialogOpen: 0,
  frames: [{ ref: 'f1', url: 'https://other.local/' + SEC.structFrame, parentUrl: url, crossOrigin: 1, tree: null, meta: {} }],
  meta: { visited: 3, nodes: 3, textChars: 30, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
const structText = JSON.stringify(structDoc);

const body = JSON.stringify({
  page: { url: 'https://ignored.example/x' },
  data: {
    sessionMap: { [SEC.bodyKey]: { sid: 1 } },
    plain: SEC.bodyVal,
  },
});
const bodySha = crypto.createHash('sha256').update(body).digest('hex');

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: pageTitle }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: pageTitle } },
  {
    v: 1, seq: 3, kind: 'snap.mark', ts: BASE + 20, recv: BASE + 21, page: { url, title: pageTitle },
    snapshotId: 'snap-00001', why: 'nav', important: 1,
    shot: { ref: { file: 'blobs/shot/snap-00001-' + SEC.shotFile + '.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: structText.length } },
  },
  {
    v: 1, seq: 4, kind: 'action.click', ts: BASE + 30, recv: BASE + 31, page: { url, title: pageTitle },
    target: { tag: 'button', name: SEC.actName, path: 'body < div#' + SEC.structId, href: 'https://fixture.local/q/' + SEC.structHref },
  },
  { v: 1, seq: 5, kind: 'action.key', ts: BASE + 35, recv: BASE + 36, page: { url, title: pageTitle }, key: SEC.actKey, ctxText: SEC.actCtx, target: { tag: 'input', name: 'normal' } },
  { v: 1, seq: 6, kind: 'action.note', ts: BASE + 40, recv: BASE + 41, page: { url, title: pageTitle }, note: SEC.actNote },
  {
    v: 1, seq: 7, kind: 'action.submit', ts: BASE + 45, recv: BASE + 46, page: { url, title: pageTitle },
    target: { tag: 'form', name: 'login' },
    fields: [{ name: SEC.urlQName, type: 'text', value: 'ordinary' }, { name: 'username', type: 'text', value: 'u1' }],
  },
  {
    v: 1, seq: 8, kind: 'net.request', ts: BASE + 100, recv: BASE + 101, page: { url, title: pageTitle },
    requestId: 'r1', method: 'GET', resourceType: 'xhr',
    url: 'https://fixture.local/api/' + SEC.urlPathSeg + '?q=' + SEC.urlQValue + '&' + SEC.urlQName + '=1',
    headers: { [SEC.hdrName]: SEC.hdrValue, 'user-agent': 'demo' },
  },
  {
    v: 1, seq: 9, kind: 'net.body', ts: BASE + 110, recv: BASE + 111, page: { url, title: pageTitle },
    url: 'https://fixture.local/api/list', for: 'r1', forSeq: 8, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
    ref: { file: 'blobs/body.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
  },
  { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE + 120, recv: BASE + 121, page: { url, title: pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: JSON.stringify({ plain: { [SEC.wsPayloadKey]: 1 } }) } },
  {
    v: 1, seq: 11, kind: 'download.record', ts: BASE + 130, recv: BASE + 131, page: { url, title: pageTitle },
    downloadId: 'd1', url: 'https://fixture.local/dl/' + SEC.urlPathSeg + '.zip', suggestedFilename: SEC.dlFilename + '.zip',
    state: 'completed', sourceType: 'response', textHeadSample: '{"note":"' + SEC.dlText + '"}',
  },
  { v: 1, seq: 12, kind: 'video.seg', ts: BASE + 200, recv: BASE + 201, page: { url, title: pageTitle }, seg: 1, path: 'blobs/video/' + SEC.vidPath + '.webm', startMs: 0, endMs: 30000, size: 100 },
  { v: 1, seq: 13, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 13 },
];

const runDir = L.makeRun('lp', {
  rows,
  blobs: {
    'blobs/struct/snap-00001.json': structText,
    'blobs/body.json': body,
    ['blobs/shot/snap-00001-' + SEC.shotFile + '.png']: 'png',
    ['blobs/video/' + SEC.vidPath + '.webm']: 'video',
  },
});

console.log('runDir =', runDir);
const t0 = Date.now();
let res;
try { res = L.organize(runDir); } catch (e) { console.log('ORGANIZE THREW:', e.message); process.exit(1); }
console.log('organize ok in', Date.now() - t0, 'ms; counts=', JSON.stringify(res && res.counts));

const hits = L.scan(path.join(runDir, 'analysis'), ALL);
console.log('\n=== landing-point leak scan (analysis/) ===');
if (!hits.length) console.log('  (no leak)');
for (const h of hits) console.log('  LEAK ' + h.secret + '  in  ' + h.file);

// where each secret is expected to be protected
const logJson = L.readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
const logText = JSON.stringify(logJson);
console.log('\nlog entries =', logJson.entries.length);
console.log('log leaks any secret? ', ALL.filter((s) => logText.includes(s)));

// also scan bundle if present
const bundleDir = path.join(runDir, 'bundle');
if (fs.existsSync(bundleDir)) {
  const bh = L.scan(bundleDir, ALL);
  console.log('\n=== bundle leak scan ===');
  for (const h of bh) console.log('  LEAK ' + h.secret + ' in ' + h.file);
}

fs.writeFileSync(path.join(__dirname, 'lp-rundir.txt'), runDir);
