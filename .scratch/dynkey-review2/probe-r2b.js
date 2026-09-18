/**
 * probe-r2b.js — R2 生产级取证：键位（map key / param name / field name / header name）泄漏的
 * 逐落点最小反例 + 日志审计痕迹核对。
 * 用法：node probe-r2b.js <HEAD沙箱>
 */
const L = require('./probe-lib.js');
const fs = require('fs');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';

// 全部为 DEMO 假值（高熵不透明；无值形态规则可命中）
const K = {
  urlNested: 'Tq7xK2mVpR4t',   // URL query 嵌套键名（data[sessionMap][<K>]）
  urlWhole:  'Tq7xK2mVpR4u',   // URL query 整键名（?<K>=1）
  hdrName:   'Uq7xK2mVpR4t',   // 头名
  fieldName: 'Vq7xK2mVpR4t',   // submit field 名（裸）
  fieldBr:   'Vq7xK2mVpR4u',   // submit field 名（bracket 形态）
  formNested:'Qq7xK2mVpR4t',   // form-urlencoded 嵌套键名
  multiName: 'Rq7xK2mVpR4t',   // multipart 字段名
};
const ALL = Object.values(K);

function base({ seqStart = 1, page }) {
  return [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
  ];
}

// ============ V1: URL query 嵌套键名（bracket）============
{
  const page = { url: 'https://f/', title: '' };
  const url = 'https://f/api/list?data%5BsessionMap%5D%5B' + K.urlNested + '%5D=1&page=2';
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page, requestId: 'rq', url, method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'd' }, byActionSeq: 2 },
      { v: 1, seq: 5, kind: 'net.response', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, requestId: 'rq', url, resourceType: 'xhr', status: 200, mimeType: 'application/json', byActionSeq: 2 },
      { v: 1, seq: 6, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('=========== V1 URL query 嵌套键名（bracket）===========');
  console.log('raw url = ' + url);
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.urlNested])));
  const ep = L.readJson(path.join(analysis, 'endpoints.json'));
  console.log('endpoints.paramKeys = ' + JSON.stringify(ep.endpoints?.[0]?.paramKeys));
  const net = L.ndjson(runDir, 'evidence/network.ndjson');
  console.log('network.ndjson url = ' + JSON.stringify(net.map((r) => r.url)));
  const log = L.readJson(path.join(analysis, 'redaction/log.json'));
  console.log('log 中与该键有关的条目 = ' + JSON.stringify(log.entries.filter((e) => JSON.stringify(e).includes('paramKeys') || JSON.stringify(e).includes('sessionMap'))));
  console.log('log 全部条目 = ' + JSON.stringify(log.entries));
  // 可恢复性：秘密在 B 类中逐字可读
  const epText = fs.readFileSync(path.join(analysis, 'endpoints.json'), 'utf8');
  const m = new RegExp('"[^"]*' + K.urlNested + '[^"]*"').exec(epText);
  console.log('B 类中逐字可见 = ' + (m ? m[0] : '(none)'));
}

// ============ V2: URL query 整键名 = 秘密 ============
{
  const page = { url: 'https://f/', title: '' };
  const url = 'https://f/api/x?' + K.urlWhole + '=1';
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page, requestId: 'rq', url, method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'd' }, byActionSeq: 2 },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('\n=========== V2 URL query 整键名 = 秘密 ===========');
  console.log('raw url = ' + url);
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.urlWhole])));
  const ep = L.readJson(path.join(analysis, 'endpoints.json'));
  console.log('endpoints.paramKeys = ' + JSON.stringify(ep.endpoints?.[0]?.paramKeys));
}

// ============ V3: 头名 = 秘密 ============
{
  const page = { url: 'https://f/', title: '' };
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page, requestId: 'rq', url: 'https://f/api', method: 'GET', resourceType: 'xhr', headers: { [K.hdrName]: 'v', 'user-agent': 'd' }, byActionSeq: 2 },
      { v: 1, seq: 5, kind: 'net.response', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, requestId: 'rq', url: 'https://f/api', resourceType: 'xhr', status: 200, mimeType: 'application/json', headers: { [K.hdrName]: 'v2' }, byActionSeq: 2 },
      { v: 1, seq: 6, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('\n=========== V3 头名 = 秘密 ===========');
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.hdrName])));
  const net = L.ndjson(runDir, 'evidence/network.ndjson');
  console.log('network headers keys = ' + JSON.stringify(net.map((r) => Object.keys(r.headers || {}))));
  const log = L.readJson(path.join(analysis, 'redaction/log.json'));
  console.log('log 键位条目 = ' + JSON.stringify(log.entries.filter((e) => JSON.stringify(e).includes('headers'))));
}

// ============ V4: submit field 名 = 秘密（裸 / bracket）============
{
  const page = { url: 'https://f/', title: '' };
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      {
        v: 1, seq: 4, kind: 'action.submit', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page,
        url: 'https://f/api', target: { tag: 'FORM', name: 'f', path: 'form#a', action: 'https://f/api' },
        fields: [
          { name: K.fieldName, type: 'text', value: 'v1' },
          { name: 'data[sessionMap][' + K.fieldBr + ']', type: 'text', value: 'v2' },
          { name: 'sessionid', type: 'text', value: 'v3' },
        ],
      },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('\n=========== V4 submit field 名 = 秘密 ===========');
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.fieldName, K.fieldBr])));
  const acts = L.ndjson(runDir, 'evidence/actions.ndjson');
  console.log('actions.fields = ' + JSON.stringify(acts.map((r) => r.fields).filter(Boolean)));
}

// ============ V5: form-urlencoded body 嵌套键名 ============
{
  const page = { url: 'https://f/', title: '' };
  const text = 'user=alice&data%5BsessionMap%5D%5B' + K.formNested + '%5D=1';
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page,
        url: 'https://f/api/login', for: 'r1', forSeq: 2, dir: 'request', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, mimeType: 'application/x-www-form-urlencoded',
        ref: { file: 'blobs/b-form.txt', sha256: L.sha8(text), size: text.length }, sha256: L.sha8(text),
      },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/b-form.txt': text, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('\n=========== V5 form-urlencoded body 嵌套键名 ===========');
  console.log('raw body = ' + text);
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.formNested])));
  const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson');
  console.log('digest = ' + JSON.stringify(bd[0]?.digest));
}

// ============ V6: multipart 字段名（可达性核对：MIME 策略）============
{
  const page = { url: 'https://f/', title: '' };
  const text = '--B\r\nContent-Disposition: form-data; name="data[sessionMap][' + K.multiName + ']"\r\n\r\n1\r\n--B--';
  const runDir = L.mkRun(HEAD, {
    rows: [...base({ page }),
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page,
        url: 'https://f/upload', for: 'r1', forSeq: 2, dir: 'request', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, mimeType: 'multipart/form-data; boundary=B',
        ref: { file: 'blobs/b-mp.txt', sha256: L.sha8(text), size: text.length }, sha256: L.sha8(text),
      },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/b-mp.txt': text, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('\n=========== V6 multipart 字段名（注入 blob；可达性另判）===========');
  console.log('落点 = ' + JSON.stringify(L.scanSecrets(analysis, [K.multiName])));
  const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson');
  console.log('digest.sampleText = ' + JSON.stringify(bd[0]?.digest?.sampleText || '').slice(0, 220));
}
