const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');

const BASE = 1788416000000;
const PHONE = '13800000000';
const PHONE2 = '13911122223';
const IDCARD = '110101199001010011';
const EMAIL = 'zhangsanfeng@demo.example.com';
const IP = '192.168.10.20';
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f';
const KV = 'api_key=DEMOKEY12345678';
const PK = '-----BEGIN PRIVATE KEY-----DEMOPRIVBLOCK-----END PRIVATE KEY-----';
const DL = '客户账单-13800000000.csv';
const URL_LIST = 'https://demo-biz.example.com/list?mobile=' + PHONE + '&idcard=' + IDCARD + '&mail=' + EMAIL;
const URL_EXPORT = 'http://' + IP + ':8080/export?jwt=' + JWT;

function writeStruct(rawDir, sid, url, title) {
  const dir = path.join(rawDir, 'blobs', 'struct');
  fs.mkdirSync(dir, { recursive: true });
  const kids = [{ tag: 'div', path: 'body>div:nth-of-type(1)' }, { t: 'x'.repeat(30) }];
  const doc = { format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title, viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 3, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } };
  fs.writeFileSync(path.join(dir, sid + '.json'), JSON.stringify(doc), 'utf8');
}

function makeRun() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev15-det-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, { mode: 'demo', startedAt: BASE, targetUrl: 'https://demo-biz.example.com/console', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
  const snaps = [
    { seq: 3, ts: BASE + 100, url: 'https://demo-biz.example.com/login', title: '登录页', sid: 'snap-00001', shot: 'blobs/shot/snap-00001-v.png' },
    { seq: 6, ts: BASE + 300, url: URL_LIST, title: '客户列表（联系 ' + PHONE2 + '） ' + KV + ' 工号 DEMO-EMP-1234', sid: 'snap-00002', shot: 'blobs/shot/snap-00002-v.png' },
    { seq: 10, ts: BASE + 500, url: URL_EXPORT, title: '导出配置 ' + KV + ' ' + PK, sid: 'snap-00003', shot: 'blobs/shot/snap-00003-v.png' },
  ];
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url: 'https://demo-biz.example.com/console', title: '' }, runId: path.basename(runDir), targetUrl: 'https://demo-biz.example.com/console', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 50, recv: BASE + 51, page: { url: 'https://demo-biz.example.com/login', title: '' } },
  ];
  for (const s of snaps) {
    writeStruct(rawDir, s.sid, s.url, s.title);
    rows.push({ v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1, page: { url: s.url, title: '' }, snapshotId: s.sid, why: 'dom-change', important: 0, shot: { ref: { file: s.shot, sha256: 'a'.repeat(8), size: 10 } }, struct: { ref: { file: 'blobs/struct/' + s.sid + '.json', sha256: 'b'.repeat(8), size: 10 } } });
  }
  rows.push(
    { v: 1, seq: 4, kind: 'action.nav', ts: BASE + 200, recv: BASE + 201, page: { url: URL_LIST, title: '客户列表' } },
    { v: 1, seq: 7, kind: 'action.click', ts: BASE + 400, recv: BASE + 402, page: { url: URL_LIST, title: '客户列表' }, target: { tag: 'button', name: '呼叫 ' + PHONE, path: 'div>button' } },
    { v: 1, seq: 8, kind: 'net.request', ts: BASE + 410, recv: BASE + 411, page: { url: URL_LIST, title: '客户列表' }, requestId: 'r1', url: 'http://' + IP + '/api/call?from=' + PHONE, method: 'POST', resourceType: 'xhr' },
    { v: 1, seq: 9, kind: 'net.response', ts: BASE + 420, recv: BASE + 421, page: { url: URL_LIST, title: '客户列表' }, requestId: 'r1', url: 'http://' + IP + '/api/call?from=' + PHONE, resourceType: 'xhr', status: 200, statusText: 'OK', timing: { start: BASE + 405, requestStart: BASE + 406, responseStart: BASE + 418, responseEnd: BASE + 420 } },
    { v: 1, seq: 11, kind: 'video.seg', ts: BASE + 600, recv: BASE + 601, page: { url: URL_EXPORT, title: '' }, seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE, endMs: BASE + 9000, size: 1000 },
    { v: 1, seq: 12, kind: 'download.record', ts: BASE + 610, recv: BASE + 611, page: { url: URL_EXPORT, title: '' }, downloadId: 'd1', url: URL_EXPORT, suggestedFilename: DL, suggestedFilenameRedacted: DL, sourceType: 'content-disposition', state: 'finished', triggerSeq: 7, requestSeq: 8, size: 100, sha256: 'c'.repeat(8), magicBytes: '504b0304', textHeadSample: '', savedPath: null, error: null, stage: 'browser' },
    { v: 1, seq: 13, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 13 },
  );
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  for (const s of snaps) fs.writeFileSync(path.join(rawDir, s.shot), 'png');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'webm');
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function tree(dir) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const rp = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rp);
      else out[rp] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex');
    }
  };
  if (fs.existsSync(dir)) walk(dir, '');
  return out;
}

const runDir = makeRun();
runOrganize(runDir);
const a = tree(path.join(runDir, 'analysis'));
runOrganize(runDir);
const b = tree(path.join(runDir, 'analysis'));
let same = true;
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) { same = false; console.log('DIFF', k, a[k], b[k]); }
console.log('DETERMINISTIC_ANALYSIS:', same, 'files=', Object.keys(b).length);
const idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
console.log('textAuto=', JSON.stringify(idx.redaction.mediaCoverage.textAuto));
const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
console.log('stats=', JSON.stringify(log.stats));
// leak scan of all analysis text
const { loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const rs = loadRedactionRules({ env: {} }).ruleset;
const all = [];
for (const [k] of Object.entries(b)) all.push(fs.readFileSync(path.join(runDir, 'analysis', k), 'utf8'));
const text = all.join('\n');
const leaks = [];
for (const r of rs.valueRules) { const re = new RegExp(r.pattern, 'g'); let m; while ((m = re.exec(text))) leaks.push(r.id + ':' + m[0]); }
console.log('valueRuleLeaks=', leaks.length, leaks.slice(0, 5));
for (const v of [PHONE, PHONE2, IDCARD, EMAIL, IP, JWT, KV, PK, DL]) if (text.includes(v)) console.log('ORIGINAL-LEAK:', v);
console.log('runDir=', runDir);
