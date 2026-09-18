// verify-nested-maps.js — 嵌套映射键（map-in-map）：HEAD 行为 + where 可回查 + x6 变异在该形态下的差异。
const L = require('./probe-lib.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const HEAD = 'D:/development/dynkey-review2';
const RED = path.join(HEAD, 'dist/src/organize/redaction.js');
const resolved = require.resolve(RED);
const orig = fs.readFileSync(RED, 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const before = sha(orig);

const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';
const body = JSON.stringify({ data: { sessionMap: { [S1]: { [S2]: { sid: 1 } } } } });

function productionRun(label) {
  const bodySha = L.sha8(body);
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f/', title: '' }, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f/', title: '' } },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f/', title: '' },
        snapshotId: 'snap-00001', why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: { url: 'https://f/', title: '' },
        url: 'https://f/api', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, mimeType: 'application/json',
        ref: { file: 'blobs/b.json', sha256: bodySha, size: body.length }, sha256: bodySha,
      },
      { v: 1, seq: 9, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 9 },
    ],
    blobs: { 'blobs/b.json': body, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  // 强制重载模块
  delete require.cache[resolved];
  delete require.cache[require.resolve(path.join(HEAD, 'dist/src/organize/organize-cli.js'))];
  delete require.cache[require.resolve(path.join(HEAD, 'dist/src/organize/evidence.js'))];
  // 清空父模块缓存（organize-cli 引用 redaction）
  for (const k of Object.keys(require.cache)) {
    if (/dynkey-review2[\\/]dist[\\/]src[\\/]organize/.test(k)) delete require.cache[k];
  }
  const cli = require(path.join(HEAD, 'dist/src/organize/organize-cli.js'));
  cli.runOrganize(runDir);
  const A = path.join(runDir, 'analysis');
  const leaks = L.scanSecrets(A, [S1, S2]);
  const log = L.readJson(path.join(A, 'redaction/log.json'));
  const logHasOrig = JSON.stringify(log).includes(S1) || JSON.stringify(log).includes(S2);
  const R = require(path.join(HEAD, 'dist/src/organize/redaction.js'));
  let unresolved = 0;
  for (const e of log.entries) if (R.resolveRedactionWhere(A, e.where) === undefined) { unresolved++; }
  console.log(`[${label}] 明文落点=${JSON.stringify(leaks)} ; 日志含原键=${logHasOrig} ; where 未解析=${unresolved}/${log.entries.length}`);
  console.log(`[${label}] sample=${JSON.stringify(L.ndjson(runDir, 'evidence/body-digests.ndjson')[0]?.digest?.sample)}`);
  const whereList = log.entries.map((e) => e.where);
  console.log(`[${label}] where=${JSON.stringify(whereList)}`);
}

try {
  productionRun('ORIG');
  fs.writeFileSync(RED, orig.replace(
    "pointer + '/' + k.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);",
    "pointer + '/' + origKey.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);"));
  productionRun('MUTATED-x6');
} finally {
  fs.writeFileSync(RED, orig);
  console.log('restored=' + (sha(fs.readFileSync(RED, 'utf8')) === before));
}
