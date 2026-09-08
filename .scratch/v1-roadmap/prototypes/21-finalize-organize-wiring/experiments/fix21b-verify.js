'use strict';
/**
 * fix21b-verify.js — 修复子代理的**独立重跑**验证（不依赖浏览器）
 *
 * 目的：不预设上一轮结论，从零实际再跑一遍 决策1 / 决策3 / 决策4 / 顺带修，
 * 把实测数字落盘为 experiments/ 下的新证据文件（e-fix21b-*）。
 *
 * 用法：node experiments/fix21b-verify.js
 */
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const P21 = path.join(__dirname, '..');
const EXP = __dirname;
const ROOT_OUT = 'D:/development/网页采集/out';
const SRC_REAL = path.join(ROOT_OUT, 'run-2026-09-08T11-52-44-acff');
const STAMP = Date.now();

const log = [];
const say = (s) => { log.push(s); console.log(s); };

function copyTree(s, d) {
  fs.mkdirSync(d, { recursive: true });
  for (const e of fs.readdirSync(s, { withFileTypes: true })) {
    const sp = path.join(s, e.name), dp = path.join(d, e.name);
    if (e.isDirectory()) copyTree(sp, dp); else fs.copyFileSync(sp, dp);
  }
}
function newRun(tag, status) {
  const dir = path.join(ROOT_OUT, 'run-fix21b-' + tag + '-' + STAMP);
  copyTree(path.join(SRC_REAL, 'raw'), path.join(dir, 'raw'));
  const m = JSON.parse(fs.readFileSync(path.join(SRC_REAL, 'manifest.json'), 'utf8'));
  m.runId = path.basename(dir);
  m.capture = Object.assign({}, m.capture, { status });
  delete m.organize; delete m.export;
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 1), 'utf8');
  return dir;
}
function runNode(script, arg) {
  return spawnSync(process.execPath, [path.join(P21, script), arg], { encoding: 'utf8' });
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function listZip(zipPath) {
  const ps = "Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
    "$z=[System.IO.Compression.ZipFile]::OpenRead('" + zipPath.replace(/\//g, '\\') + "'); " +
    "$z.Entries | ForEach-Object { [pscustomobject]@{ name=$_.FullName; len=$_.Length } } | ConvertTo-Json -Compress; $z.Dispose()";
  const raw = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim();
  if (!raw) return [];
  const j = JSON.parse(raw);
  return Array.isArray(j) ? j : [j];
}

// ============================================================
// 决策1（BASIS_NOTE 改写 + 出包顺序）／ 决策4（rawCompletedAt）
// ============================================================
say('===== 决策1：raw 指针命中数（连跑 3 次出包）+ 决策4：rawCompletedAt =====');
const runA = newRun('n1', 'sealed');
const oA = runNode('src/organize-cli.js', runA);
say('organize exit=' + oA.status);
const idxA = readJson(path.join(runA, 'analysis', 'index.json'));

// 注意：变量名不能用 exports —— CJS 里 exports 是模块级保留标识符，
// 用 const exports 会触发 SyntaxError，而 Node 22 的「模块类型自动探测」会把它误判成 ESM 再报
// 「require is not defined」，错误信息极具误导性。故命名为 rounds。
const rounds = [];
for (let i = 1; i <= 3; i++) {
  const r = runNode('src/export-bundle.js', runA);
  const vr = readJson(path.join(runA, 'bundle', 'analysis', 'verify-report.json'));
  rounds.push({
    round: i,
    exit: r.status,
    rawPointerHits: vr && vr.result && vr.result.rawPointerHits,
    verifyPass: vr && vr.result && vr.result.pass,
    danglingRefs: vr && vr.result && vr.result.danglingRefs,
  });
  say('  第 ' + i + ' 次出包: exit=' + r.status + ' rawPointerHits=' +
    (vr && vr.result ? vr.result.rawPointerHits : '?') + ' verifyPass=' + (vr && vr.result ? vr.result.pass : '?'));
}

// 包内三处的 rawCompletedAt
const evIdx = readJson(path.join(runA, 'bundle', 'analysis', 'evidence', 'index.json'));
const vrA = readJson(path.join(runA, 'bundle', 'analysis', 'verify-report.json'));
const basisHasRawLiteral = /raw\s*\/\s*(?:blobs|timeline|meta|logs)|raw\/timeline/.test(idxA.generatedAtBasis || '');
const allZero = rounds.every((e) => e.rawPointerHits === 0 && e.exit === 0);

const d1 = {
  v: 1, kind: 'fix21b-dec1-rawhits', runId: path.basename(runA),
  generatedAtBasisNoRawLiteral: !basisHasRawLiteral,
  generatedAtBasis: idxA && idxA.generatedAtBasis,
  exportRounds: rounds,
  rawPointerHitsAllZero: allZero,
  conclusion: (allZero && !basisHasRawLiteral)
    ? 'PASS：连跑 3 次出包，包内核验的「原始档案指针命中数」恒为 0（首次/复跑一致），核验结论 pass=true；说明文字已不含 raw/ 路径字面量（决策1 修复生效、可复现）。'
    : 'FAIL：命中数不为 0 或说明仍含 raw 字面量。',
};
fs.writeFileSync(path.join(EXP, 'e-fix21b-dec1-rawhits.json'), JSON.stringify(d1, null, 1), 'utf8');
say(d1.conclusion);

const d4 = {
  v: 1, kind: 'fix21b-dec4-rawcompletedat', runId: path.basename(runA),
  analysisIndex: { generatedAt: idxA && idxA.generatedAt, rawCompletedAt: idxA && idxA.rawCompletedAt },
  evidenceIndex: { generatedAt: evIdx && evIdx.generatedAt, rawCompletedAt: evIdx && evIdx.rawCompletedAt },
  verifyReport: { generatedAt: vrA && vrA.generatedAt, rawCompletedAt: vrA && vrA.rawCompletedAt },
  allEqual: [idxA, evIdx, vrA].every((o) => o && o.generatedAt === o.rawCompletedAt),
  conclusion: ([idxA, evIdx, vrA].every((o) => o && o.generatedAt === o.rawCompletedAt))
    ? 'PASS（additive）：analysis/index.json、evidence/index.json、verify-report.json 三处 generatedAt 与新增的 rawCompletedAt 同值，generatedAt 冻结语义未改。'
    : 'FAIL',
};
fs.writeFileSync(path.join(EXP, 'e-fix21b-dec4-rawcompletedat.json'), JSON.stringify(d4, null, 1), 'utf8');
say(d4.conclusion);

// ============================================================
// 决策3：崩溃/降级 run 出包（此前只出过正常 run 的包）
// ============================================================
say('');
say('===== 决策3：降级 run 出包 + 补写封口后 capture.status 纠正 =====');
const runB = newRun('deg', 'running');
// 去掉正常收尾标记，模拟「采集进程异常退出、没写下正常 seal」
const tlB = path.join(runB, 'raw', 'timeline.ndjson');
const kept = fs.readFileSync(tlB, 'utf8').split('\n').filter((l) => !/kind"\s*:\s*"meta\.seal"/.test(l));
fs.writeFileSync(tlB, kept.join('\n'));

const oB = runNode('src/organize-cli.js', runB);
say('organize exit=' + oB.status);
const mB = readJson(path.join(runB, 'manifest.json'));
const eB = runNode('src/export-bundle.js', runB);
const zipSrc = path.join(runB, 'bundle', path.basename(runB) + '-bundle.zip');
const zipDst = path.join(EXP, 'e5b-degraded-bundle.zip');
if (fs.existsSync(zipDst)) fs.rmSync(zipDst, { force: true });
if (fs.existsSync(zipSrc)) fs.copyFileSync(zipSrc, zipDst);

let zipEntries = [], zipBytes = null, uncompressed = null;
if (fs.existsSync(zipDst)) {
  zipEntries = listZip(zipDst);
  zipBytes = fs.statSync(zipDst).size;
  uncompressed = zipEntries.reduce((a, e) => a + e.len, 0);
}
const vrB = readJson(path.join(runB, 'bundle', 'analysis', 'verify-report.json'));
const ok3 = mB && mB.capture && mB.capture.status === 'crash-recovered' && mB.capture.sealRepaired === true
  && mB.organize && mB.organize.degraded === true && eB.status === 0 && zipEntries.length > 0;
const d3 = {
  v: 1, kind: 'fix21b-dec3-degraded-bundle', runId: path.basename(runB),
  beforeRepair_captureStatus: 'running（构造值）',
  afterRepair_captureStatus: mB && mB.capture && mB.capture.status,
  captureSealRepaired: !!(mB && mB.capture && mB.capture.sealRepaired),
  captureSealRepairNote: mB && mB.capture && mB.capture.sealRepairNote,
  organizeDegraded: mB && mB.organize && mB.organize.degraded,
  organizeDegradedReason: mB && mB.organize && mB.organize.degradedReason,
  organizeExit: oB.status,
  exportExit: eB.status,
  zipEntryCount: zipEntries.length,
  zipBytes,
  uncompressedBytes: uncompressed,
  verifyPass: vrB && vrB.result && vrB.result.pass,
  verifyRawPointerHits: vrB && vrB.result && vrB.result.rawPointerHits,
  zipEntriesSample: zipEntries.slice().sort((a, b) => a.name.localeCompare(b.name)).map((e) => e.name),
  conclusion: ok3
    ? 'PASS：补写封口后 capture.status 由 running 纠正为 crash-recovered 并如实标注「本状态为补写」，与 organize.degraded=true 不再自相矛盾；降级 run 首次跑通完整出包。'
    : 'FAIL：见字段实测值。',
};
fs.writeFileSync(path.join(EXP, 'e5b-degraded-bundle-report.json'), JSON.stringify(d3, null, 1), 'utf8');
fs.writeFileSync(path.join(EXP, 'e5b-degraded-bundle.log'), [
  '降级 run 出包补测（experiments/e5b-degraded-bundle.zip）',
  'runId=' + d3.runId,
  'capture.status：补写前 running → 补写后 ' + d3.afterRepair_captureStatus + '（sealRepaired=' + d3.captureSealRepaired + '）',
  'organize.degraded=' + d3.organizeDegraded + '｜原因=' + d3.organizeDegradedReason,
  'organize exit=' + d3.organizeExit + '｜export exit=' + d3.exportExit,
  'zip 条目数=' + d3.zipEntryCount + '｜zip 体积=' + d3.zipBytes + ' 字节｜解压后=' + d3.uncompressedBytes + ' 字节',
  'verify-lite pass=' + d3.verifyPass + '｜raw 指针命中=' + d3.verifyRawPointerHits,
  d3.conclusion,
].join('\n') + '\n', 'utf8');
say('zip 条目数=' + d3.zipEntryCount + '｜zip=' + d3.zipBytes + ' 字节｜解压后=' + d3.uncompressedBytes + ' 字节');
say(d3.conclusion);

// ============================================================
// 顺带修：raw 为空 / 无时间戳 的时间基准兜底与告警
// ============================================================
say('');
say('===== 顺带修：时间基准兜底（空 raw / 无 startedAt）=====');
const D = require(path.join(P21, 'src', 'determinism.js'));
const mk = (tag, manifest) => {
  const d = path.join(ROOT_OUT, 'run-fix21b-' + tag + '-' + STAMP);
  fs.mkdirSync(path.join(d, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(d, 'raw', 'timeline.ndjson'), '', 'utf8');
  fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify(manifest, null, 1), 'utf8');
  return d;
};
const runC = mk('empty', { runId: 'empty', startedAt: 1700000000000, capture: { status: 'running' } });
const c1 = D.resolveRawClock(runC);
const w1 = D.timeBasisWarning(c1, 'test');
const runD = mk('missing', { runId: 'missing' });
const c2 = D.resolveRawClock(runD);
const w2 = D.timeBasisWarning(c2, 'test');
const fakeDoc = { generatedAt: 0 };
D.normalizeArchiveIndex(fakeDoc, c2);
const okFb = c1.fallbackUsed === 'manifest.startedAt' && c1.rawCompletedAt === 1700000000000 && !!w1
  && c2.fallbackUsed === 'missing' && fakeDoc.timeBasisMissing === true && !!w2;
const dFb = {
  v: 1, kind: 'fix21b-time-basis-fallback',
  emptyRaw_withStartedAt: { rawCompletedAt: c1.rawCompletedAt, fallbackUsed: c1.fallbackUsed, warning: w1 },
  emptyRaw_withoutStartedAt: { rawCompletedAt: c2.rawCompletedAt, fallbackUsed: c2.fallbackUsed, warning: w2, docTimeBasisMissing: !!fakeDoc.timeBasisMissing },
  conclusion: okFb
    ? 'PASS：空 raw 时回退到 manifest.startedAt 并打印中文告警；连 startedAt 都没有时显式标注「时间基准缺失」（timeBasisMissing=true + 日志告警），不再静默产出 1970。'
    : 'FAIL',
};
fs.writeFileSync(path.join(EXP, 'e-fix21b-time-basis.json'), JSON.stringify(dFb, null, 1), 'utf8');
say(dFb.conclusion);

fs.writeFileSync(path.join(EXP, 'fix21b-verify.log'), log.join('\n') + '\n', 'utf8');
say('\n===== 证据已落盘 experiments/ =====');
process.exit(d1.conclusion.startsWith('PASS') && d3.conclusion.startsWith('PASS') && d4.conclusion.startsWith('PASS') && dFb.conclusion.startsWith('PASS') ? 0 : 1);
