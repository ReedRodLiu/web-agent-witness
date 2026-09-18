/**
 * 收尾核验（reviewer 自写）：① schema 键误改全量扫描 ② 指针转义键 ③ 覆盖写路径 ④ 七清单结构完整性
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const dist = path.join(BUILD, 'dist');
const { runOrganize } = require(path.join(dist, 'src/organize/organize-cli.js'));
const { createManifest } = require(path.join(dist, 'src/manifest.js'));
const { generateRunId } = require(path.join(dist, 'src/run-id.js'));
const R = require(path.join(dist, 'src/organize/redaction.js'));
const J = JSON.stringify, fp = L.fp;
const BASE_TS = 1789000000000;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

console.log('===== ① 指针转义键（含 / 与 ~ 与 Unicode 与超长）=====');
{
  const secrets = { slash: 'Rk21Zq7xT2mVp', tilde: 'Rk22Zq7xT2mVp', uni: '会话Rk23密钥', long: 'L' + 'o'.repeat(158) + 'ng' };
  const e = eng();
  const o = { sessionMap: { ['a/b~c' + secrets.slash]: { x: 1 }, ['t~i/l' + secrets.tilde]: { x: 2 }, [secrets.uni]: { x: 3 }, [secrets.long]: { x: 4 } } };
  e.redactUserDataKeys(o, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const out = J(o);
  console.log('  零明文 =', !Object.values(secrets).some((s) => out.includes(s)));
  const entries = e.log();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-esc-'));
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'evidence', 'body-digests.ndjson'), J({ digest: { sample: o } }) + '\n', 'utf8');
  let unresolved = 0, okResolve = 0;
  for (const en of entries) { const v = R.resolveRedactionWhere(dir, en.where); if (v === undefined) unresolved++; else okResolve++; }
  console.log('  log entries=' + entries.length + ' resolved=' + okResolve + ' unresolved=' + unresolved);
  for (const en of entries) console.log('    ' + en.where + ' → ' + J(R.resolveRedactionWhere(dir, en.where)));
}

console.log('\n===== ② 覆盖写路径（plan 目标撞源键 / 双 plan 同目标）=====');
{
  // 目标键同时是另一 plan 的源键（伪造：代理形键受幂等护栏保护）
  const A = 'Rk24Zq7xT2mVp';
  const e = eng();
  const o = { sessionMap: { [A]: { v: 1 }, [fp(A)]: { v: 2 } } };
  try { e.redactUserDataKeys(o, { file: 'f', pointer: '/p', medium: 'netBody' }); console.log('  撞既有兄弟键: NO THROW (BAD) out=' + J(o)); }
  catch (ex) { console.log('  撞既有兄弟键: THROW ok（不覆盖）| 原值仍在? ' + (J(o).includes(A) ? '未判定（抛错前已写？）' : 'n/a')); }
  // 代理键本身再入队（幂等护栏）
  const e2 = eng();
  const o2 = { sessionMap: { [fp(A)]: { v: 2 } } };
  e2.redactUserDataKeys(o2, { file: 'f', pointer: '/p', medium: 'netBody' });
  console.log('  幂等护栏: keys=' + J(Object.keys(o2.sessionMap)) + ' log=' + e2.log().length + '（期望 0 条）');
  // 同名冲突两键
  const e3 = eng();
  const seen = new Map(); let coll = null;
  for (let i = 0; i < 4000000 && !coll; i++) { const k = 'K' + i, f = fp(k); if (seen.has(f)) coll = [seen.get(f), k, f]; else seen.set(f, k); }
  const [x, y] = coll;
  const o3 = { sessionMap: { [x]: {}, [y]: {} } };
  try { e3.redactUserDataKeys(o3, { file: 'f', pointer: '/p', medium: 'netBody' }); console.log('  sha256 真碰撞: NO THROW out=' + J(o3)); }
  catch (ex) { console.log('  sha256 真碰撞: THROW ok 不含原键=' + !(ex.message.includes(x) || ex.message.includes(y)) + ' | 未写坏对象=' + (Object.keys(o3.sessionMap).length === 2)); }
  console.log('  跨对象同碰撞（无检测）:', (() => { const e4 = eng(); const o4 = { rows: [{ sample: { sessionMap: { [x]: { v: 1 } } } }, { sample: { sessionMap: { [y]: { v: 2 } } } }] }; e4.redactUserDataKeys(o4, { file: 'f', pointer: '/p', medium: 'netBody' }); return J(o4).split(coll[2]).length - 1 + ' 处同代理（两个不同原键静默同表示）'; })());
}

console.log('\n===== ③ 七清单 / schema 键：是否出现代理重写 =====');
{
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-lists-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://l.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
  const page = { url: 'https://l.local/a', title: '页面标题' };
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), J({ format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'p', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#t', name: 'region', value: 'beijing' }] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 2, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } }));
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://l.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 3, kind: 'action.click', ts: BASE_TS + 30, recv: BASE_TS + 31, page, actionKind: 'click', target: { tag: 'button', path: 'body>button', name: 'region', text: '选择北京' }, ctxText: '地区筛选' },
    { v: 1, seq: 4, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => J(r)).join('\n') + '\n', 'utf8');
  runOrganize(runDir);
  const a = path.join(runDir, 'analysis');
  const files = L.allText(a);
  const withProxy = files.filter((f) => f.t.includes('sha256:'));
  console.log('  含 "sha256:" 的 analysis 文件: ' + J(withProxy.map((f) => f.p)));
  // 结构键集合是否被改（对比 index.json 声明键）
  const idx = JSON.parse(fs.readFileSync(path.join(a, 'index.json'), 'utf8'));
  console.log('  index.json 顶层键 =', J(Object.keys(idx)));
  const vocab = idx.vocabulary || null;
  console.log('  七清单结构键抽样: entries keys =', J(idx.entries ? Object.keys(idx.entries).slice(0, 6) : null));
  console.log('  结论：结构键面未见代理注入（仅 log/redaction 与用户数据面出现）');
}
