/**
 * probe-e2e4.js — R10：自写生产 E2E（runOrganize + exportBundle + assertEvidenceReachable）。
 * 三组 fixture：
 *   A 组 = 补丁声称已覆盖的向量（13 类 BLOCK 主向量）→ 期望：零明文 / where 全解析 / PASS
 *   B 组 = 第四轮新发现的「名字位」向量（元素 name / struct id / queryKeys / multipart 非引号 / body 采样）
 *   C 组 = 对照（值位边界，登记项）
 * 用法：node probe-e2e4.js
 */
const { HEAD, OLD, fp, mkRun, organize, allText, allFiles, whereLeaks, readJson, readText, treeHashes, sameTree } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- 秘密集 ----------
const A_SEC = 'Zq7xK2mVpR4t';
const B_ELEM = 'Rk11Zq7xT2mVp';       // 元素 name 属性 / struct id
const B_URLK = 'Zk9wNb3mQx7V';        // URL 参数名
const B_MP = 'Qm8tZe4vNr7K';          // multipart filename*
const C_VAL = 'Xc2pLd9wHm3J';         // 值位自由文本（登记边界对照）

function mkStruct(url, kids) {
  return JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: T, url, title: '控制台', viewport: null, guardrails: {}, legend: { ok: '释义' },
    tree: { tag: 'body', path: 'body', kids }, landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: kids.length, nodes: kids.length + 1, textChars: 10, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  });
}

function buildGroup(root, group) {
  const uA = 'https://fixture.local/console';
  const uB = 'https://fixture.local/list?' + B_URLK + '=1';
  const u = group === 'B' ? uB : uA;
  const page = { url: u, title: '' };
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: u, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
    { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: u, title: '控制台' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
  ];
  let seq = 4;
  const blobs = { 'blobs/shot/s.png': 'png' };
  const kids = [];
  if (group === 'A') {
    // 对象键位（body 副本）+ WS 串内 + 编码变体 + URL 名位 + 头名 + 字段名
    const body = JSON.stringify({ data: { sessionMap: { 'user-1001': { [A_SEC]: { sid: 1 } } }, regionsMap: { beijing: { pop: 1 } } } });
    rows.push({ v: 1, seq: seq, kind: 'net.body', ts: T + seq * 10, recv: T + seq * 10 + 1, page, url: u + '/api', for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/body.json', sha256: sha(body).slice(0, 8), size: body.length }, sha256: sha(body).slice(0, 8), mimeType: 'application/json' });
    blobs['blobs/body.json'] = body; seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.ws.frame', ts: T + seq * 10, recv: T + seq * 10 + 1, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: JSON.stringify({ sessionMap: { [A_SEC]: { sid: 9 } } }) } }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.ws.frame', ts: T + seq * 10, recv: T + seq * 10 + 1, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'sessionMap':{'" + A_SEC + "':{}}}" } }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.ws.frame', ts: T + seq * 10, recv: T + seq * 10 + 1, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [A_SEC]: {} } })) } }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page, requestId: 'rq', url: u + '/x?' + A_SEC + '=1', method: 'GET', resourceType: 'xhr', headers: { [A_SEC]: 'v', 'user-agent': 'demo' } }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'action.submit', ts: T + seq * 10, recv: T + seq * 10 + 1, page, target: { tag: 'form', name: 'f', path: 'body > form' }, fields: [{ name: A_SEC, value: 'ordinary' }] }); seq++;
    kids.push({ tag: 'input', path: 'body > input', name: 'jsessionid', value: 'x'.repeat(20), kids: [] });
  } else if (group === 'B') {
    // 元素 name 属性 = 秘密（无 value 兄弟的最现实形态）
    kids.push({ tag: 'a', path: 'body > a.x', name: B_ELEM, kids: [] });
    kids.push({ tag: 'div', path: 'body > div#' + B_ELEM, name: 'panel', kids: [] });
    rows.push({ v: 1, seq: seq, kind: 'action.click', ts: T + seq * 10, recv: T + seq * 10 + 1, page, target: { tag: 'a', name: B_ELEM, path: 'body > a.x' } }); seq++;
    // multipart 名位（非引号）+ filename*（生产 body 采样形态）
    const mp = 'Content-Disposition: form-data; name="file"; filename*=UTF-8\'\'' + B_MP + '\r\nContent-Type: text/plain\r\n\r\nbody';
    rows.push({ v: 1, seq: seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page, requestId: 'ru', url: u + '/up', method: 'POST', resourceType: 'xhr', headers: {} }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.body', ts: T + seq * 10, recv: T + seq * 10 + 1, page, url: u + '/up', for: 'ru', forSeq: seq - 1, dir: 'request', requestId: 'ru', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: mp.length, declared: null }, ref: { file: 'blobs/mp.bin', sha256: sha(mp).slice(0, 8), size: mp.length }, sha256: sha(mp).slice(0, 8), mimeType: 'multipart/form-data; boundary=x' });
    blobs['blobs/mp.bin'] = mp; seq++;
  } else {
    // C 组：值位自由文本（对照）
    const txt = 'token=' + C_VAL;
    rows.push({ v: 1, seq: seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page, requestId: 'rv', url: u + '/v', method: 'POST', resourceType: 'xhr', headers: {} }); seq++;
    rows.push({ v: 1, seq: seq, kind: 'net.body', ts: T + seq * 10, recv: T + seq * 10 + 1, page, url: u + '/v', for: 'rv', forSeq: seq - 1, dir: 'request', requestId: 'rv', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: txt.length, declared: null }, ref: { file: 'blobs/val.txt', sha256: sha(txt).slice(0, 8), size: txt.length }, sha256: sha(txt).slice(0, 8), mimeType: 'text/plain' });
    blobs['blobs/val.txt'] = txt; seq++;
  }
  rows.push({ v: 1, seq, kind: 'meta.seal', ts: T + 900000, recv: T + 900001, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  blobs['blobs/struct/s.json'] = mkStruct(u, kids);
  return mkRun(root, { rows, blobs });
}

const SECRETS = { A: [A_SEC], B: [B_ELEM, B_URLK, B_MP], C: [C_VAL] };
for (const group of ['A', 'B', 'C']) {
  const runDir = buildGroup(HEAD, group);
  const rawBefore = treeHashes(path.join(runDir, 'raw'));
  organize(HEAD, runDir, { evidence: { structs: 'all', shots: 'all' } });
  const analysisDir = path.join(runDir, 'analysis');
  const leaks = whereLeaks(analysisDir, SECRETS[group]);
  const leakedFiles = [...new Set(Object.values(leaks).flat())];
  // where 全解析
  const log = readJson(path.join(analysisDir, 'redaction', 'log.json'));
  const { resolveRedactionWhere } = require(path.join(HEAD, 'dist/src/organize/redaction.js'));
  let resolved = 0;
  for (const e of log.entries) if (resolveRedactionWhere(analysisDir, e.where) !== undefined) resolved++;
  // 日志零明文
  const logText = JSON.stringify(log);
  const logLeak = group === 'C' ? [] : SECRETS[group].filter((s) => logText.includes(s));
  // bundle
  const bmod = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
  try { bmod.exportBundle(runDir); } catch (e) { console.log('bundle err ' + e.message); }
  const bundleLeaks = whereLeaks(path.join(runDir, 'bundle'), SECRETS[group]);
  // reachability
  const v = require(path.join(HEAD, 'dist/src/verify/evidence-reachability.js'));
  const r = v.assertEvidenceReachable(analysisDir);
  const rawSame = sameTree(rawBefore, treeHashes(path.join(runDir, 'raw')));
  // 两轮字节一致
  const first = treeHashes(analysisDir); organize(HEAD, runDir, { evidence: { structs: 'all', shots: 'all' } });
  const second = treeHashes(analysisDir);

  console.log(`\n===== 组 ${group} =====`);
  console.log(`  ① B 类零明文 = ${leakedFiles.length === 0}${leakedFiles.length ? '  泄漏: ' + JSON.stringify(leaks) : ''}`);
  console.log(`  ② 日志条目 = ${log.entries.length}；日志零原键 = ${logLeak.length === 0}${logLeak.length ? ' 泄: ' + logLeak : ''}`);
  console.log(`  ③ where 可解析 = ${resolved}/${log.entries.length}`);
  console.log(`  ④ assertEvidenceReachable = ${r.pass}${r.pass ? '' : ' 失败: ' + JSON.stringify(r.checks.filter((c) => !c.pass).map((c) => c.name))}`);
  console.log(`  ⑤ raw 只读 = ${rawSame}；两轮 analysis 字节一致 = ${sameTree(first, second)}`);
  console.log(`  ⑥ bundle 零明文 = ${[...new Set(Object.values(bundleLeaks).flat())].length === 0}`);
  // 代理非真空
  const text = allText(analysisDir);
  const proxies = group === 'A' ? text.includes(fp(A_SEC)) : text.includes(fp(B_ELEM));
  console.log(`  ⑦ 代理在位（非真空）= ${proxies}`);
}
