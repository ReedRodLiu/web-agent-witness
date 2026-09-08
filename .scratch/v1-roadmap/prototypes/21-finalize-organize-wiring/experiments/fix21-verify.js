'use strict';
/**
 * fix21-verify.js — 决策1/3/4 + 顺带修 的实际重跑验证（不依赖浏览器）
 *
 * 用一份真实采集 run 的 raw 做底，复制出若干 fixture run，分别走 organize-cli + export-bundle，
 * 把实测数字落盘为 experiments/ 下的证据文件。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const P21 = path.join(__dirname, '..');   // 原型根目录（experiments 的上一级）
const ROOT_OUT = 'D:/development/网页采集/out';
const SRC_REAL = path.join(ROOT_OUT, 'run-2026-09-08T11-52-44-acff');

const log = [];
const say = (s) => { log.push(s); console.log(s); };

function cpRaw(srcRun, dstRun) {
  const copyTree = (s, d) => {
    fs.mkdirSync(d, { recursive: true });
    for (const e of fs.readdirSync(s, { withFileTypes: true })) {
      const sp = path.join(s, e.name), dp = path.join(d, e.name);
      if (e.isDirectory()) copyTree(sp, dp); else fs.copyFileSync(sp, dp);
    }
  };
  copyTree(path.join(srcRun, 'raw'), path.join(dstRun, 'raw'));
}
function writeFreshManifest(runDir, status) {
  const m = JSON.parse(fs.readFileSync(path.join(SRC_REAL, 'manifest.json'), 'utf8'));
  m.runId = path.basename(runDir);
  m.capture = Object.assign({}, m.capture, { status });
  delete m.organize; delete m.export;
  fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(m, null, 1), 'utf8');
  return m;
}
function runNode(script, arg) {
  return spawnSync(process.execPath, [path.join(P21, script), arg], { encoding: 'utf8' });
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }

// ============================================================
// 决策1（BASIS_NOTE 重写 + 出包顺序）+ 决策4（rawCompletedAt）
// ============================================================
say('===== 决策1 + 决策4：正常 run 出包（首次 / 复跑）=====');
const runA = path.join(ROOT_OUT, 'run-fix21-n1-' + Date.now());
cpRaw(SRC_REAL, runA);
writeFreshManifest(runA, 'sealed');

const oA = runNode('src/organize-cli.js', runA);
say('organize exit=' + oA.status);
const idxA = readJson(path.join(runA, 'analysis', 'index.json'));

const eA1 = runNode('src/export-bundle.js', runA);
const vrA1 = readJson(path.join(runA, 'bundle', 'analysis', 'verify-report.json'));
const eA2 = runNode('src/export-bundle.js', runA);   // 复跑（会带上一次残留的 verify-report.json）
const vrA2 = readJson(path.join(runA, 'bundle', 'analysis', 'verify-report.json'));

const basisHasRawLiteral = /raw\/(?:blobs|timeline|meta|logs)/.test(idxA.generatedAtBasis || '');
const d1 = {
  runId: path.basename(runA),
  organizedIndex: {
    generatedAt: idxA && idxA.generatedAt,
    rawCompletedAt: idxA && idxA.rawCompletedAt,
    hasRawCompletedAt: !!(idxA && typeof idxA.rawCompletedAt === 'number'),
    generatedAtBasisNoRawLiteral: !basisHasRawLiteral,
    generatedAtBasis: idxA && idxA.generatedAtBasis,
  },
  export1: {
    exit: eA1.status,
    rawPointerHits: vrA1 && vrA1.result && vrA1.result.rawPointerHits,
    verifyPass: vrA1 && vrA1.result && vrA1.result.pass,
    reportRawCompletedAt: vrA1 && vrA1.rawCompletedAt,
    timeBasisMissing: !!(vrA1 && vrA1.result && vrA1.result.timeBasisMissing),
  },
  export2_rerun: {
    exit: eA2.status,
    rawPointerHits: vrA2 && vrA2.result && vrA2.result.rawPointerHits,
    verifyPass: vrA2 && vrA2.result && vrA2.result.pass,
  },
  conclusion: (vrA1 && vrA2 && vrA1.result.rawPointerHits === 0 && vrA2.result.rawPointerHits === 0 && !basisHasRawLiteral)
    ? 'PASS：首次与复跑 raw 指针命中均为 0，且 BASIS_NOTE 已不含 raw/ 路径字面量（决策1 修复生效）；index.json 已并列新增 rawCompletedAt（决策4 additive）。'
    : 'FAIL',
};
say(JSON.stringify(d1, null, 1));
fs.writeFileSync(path.join(P21, 'experiments', 'e-fix21-dec1-rawhits.json'), JSON.stringify(d1, null, 1), 'utf8');
fs.writeFileSync(path.join(P21, 'experiments', 'e-fix21-dec4-rawcompletedat.json'), JSON.stringify({
  generatedAt: idxA && idxA.generatedAt,
  rawCompletedAt: idxA && idxA.rawCompletedAt,
  equal: (idxA && idxA.generatedAt === idxA.rawCompletedAt),
  verifyReportRawCompletedAt: vrA1 && vrA1.rawCompletedAt,
}, null, 1), 'utf8');

// ============================================================
// 决策3：降级 run 出包 + seal 补写后 capture.status 纠正
// ============================================================
say('');
say('===== 决策3：崩溃/降级 run 出包 + 补写封口纠正 capture.status =====');
const runB = path.join(ROOT_OUT, 'run-fix21-deg-' + Date.now());
cpRaw(SRC_REAL, runB);
// 去掉正常收尾标记，模拟「采集进程异常退出、未正常 seal」
const tlB = path.join(runB, 'raw', 'timeline.ndjson');
const kept = fs.readFileSync(tlB, 'utf8').split('\n').filter((l) => !/kind"\s*:\s*"meta\.seal"/.test(l));
fs.writeFileSync(tlB, kept.join('\n'));
writeFreshManifest(runB, 'running');   // 模拟崩溃未收尾：capture.status 仍停在 running

const oB = runNode('src/organize-cli.js', runB);
say('organize exit=' + oB.status);
const mB = readJson(path.join(runB, 'manifest.json'));
const eB = runNode('src/export-bundle.js', runB);
say('export exit=' + eB.status);

// 把降级 run 的产物与日志留到 experiments/
const zipSrc = path.join(runB, 'bundle', path.basename(runB) + '-bundle.zip');
const zipDst = path.join(P21, 'experiments', 'e5b-degraded-bundle.zip');
if (fs.existsSync(zipSrc)) fs.copyFileSync(zipSrc, zipDst);
const vrB = readJson(path.join(runB, 'bundle', 'analysis', 'verify-report.json'));
const d3 = {
  runId: path.basename(runB),
  beforeRepair_captureStatus: 'running',
  afterRepair_captureStatus: mB && mB.capture && mB.capture.status,
  captureSealRepaired: !!(mB && mB.capture && mB.capture.sealRepaired),
  captureSealRepairNote: mB && mB.capture && mB.capture.sealRepairNote,
  organizeDegraded: mB && mB.organize && mB.organize.degraded,
  organizeDegradedReason: mB && mB.organize && mB.organize.degradedReason,
  exportExit: eB.status,
  bundleZipBytes: fs.existsSync(zipDst) ? fs.statSync(zipDst).size : null,
  verifyPass: vrB && vrB.result && vrB.result.pass,
  conclusion: (mB && mB.capture && mB.capture.status === 'crash-recovered' && mB.capture.sealRepaired === true
    && mB.organize && mB.organize.degraded === true)
    ? 'PASS：补写封口后 capture.status 已由 running 纠正为 crash-recovered 并标注补写；organize 标 degraded=true，不再自相矛盾；已出降级包。'
    : 'FAIL',
};
fs.writeFileSync(path.join(P21, 'experiments', 'e5b-degraded-bundle-report.json'), JSON.stringify(d3, null, 1), 'utf8');
// 降级包的条目数 / 体积
const d3log = ['降级 run 出包产物（experiments/e5b-degraded-bundle.zip）',
  'runId=' + d3.runId,
  'capture.status（补写前 running → 补写后 ' + d3.afterRepair_captureStatus + '）',
  'sealRepaired=' + d3.captureSealRepaired,
  'organize.degraded=' + d3.organizeDegraded,
  'export exit=' + d3.exportExit + '，zip=' + d3.bundleZipBytes + ' 字节',
  'verify-lite pass=' + d3.verifyPass];
fs.writeFileSync(path.join(P21, 'experiments', 'e5b-degraded-bundle.log'), d3log.join('\n') + '\n', 'utf8');
say(JSON.stringify(d3, null, 1));

// ============================================================
// 顺带修：raw 为空/无时间戳的兜底与告警
// ============================================================
say('');
say('===== 顺带修：raw 为空 → 兜底到 manifest.startedAt / 缺失标注 =====');
const D = require(path.join(P21, 'src', 'determinism.js'));

// 场景1：空 raw，但 manifest 有 startedAt
const runC = path.join(ROOT_OUT, 'run-fix21-empty-' + Date.now());
fs.mkdirSync(path.join(runC, 'raw'), { recursive: true });
fs.writeFileSync(path.join(runC, 'raw', 'timeline.ndjson'), '', 'utf8');
fs.writeFileSync(path.join(runC, 'manifest.json'),
  JSON.stringify({ runId: path.basename(runC), startedAt: 1700000000000, capture: { status: 'running' } }, null, 1), 'utf8');
const c1 = D.resolveRawClock(runC);
const w1 = D.timeBasisWarning(c1, 'test');

// 场景2：空 raw，且 manifest 无 startedAt（最严重）
const runD = path.join(ROOT_OUT, 'run-fix21-missing-' + Date.now());
fs.mkdirSync(path.join(runD, 'raw'), { recursive: true });
fs.writeFileSync(path.join(runD, 'raw', 'timeline.ndjson'), '', 'utf8');
fs.writeFileSync(path.join(runD, 'manifest.json'),
  JSON.stringify({ runId: path.basename(runD) }, null, 1), 'utf8');
const c2 = D.resolveRawClock(runD);
const w2 = D.timeBasisWarning(c2, 'test');
// normalize 也应在产物里显式标注 timeBasisMissing
const fakeDoc = { generatedAt: 0 };
D.normalizeArchiveIndex(fakeDoc, c2);

const dFb = {
  emptyRaw_withStartedAt: { rawCompletedAt: c1.rawCompletedAt, fallbackUsed: c1.fallbackUsed, warning: w1 },
  emptyRaw_withoutStartedAt: { rawCompletedAt: c2.rawCompletedAt, fallbackUsed: c2.fallbackUsed, warning: w2, docTimeBasisMissing: fakeDoc.timeBasisMissing },
  conclusion: (c1.fallbackUsed === 'manifest.startedAt' && c1.rawCompletedAt === 1700000000000
    && c2.fallbackUsed === 'missing' && fakeDoc.timeBasisMissing === true)
    ? 'PASS：空 raw 兜底到 startedAt 并打印告警；连 startedAt 都没有时显式标注 timeBasisMissing，不再静默产出 1970。'
    : 'FAIL',
};
fs.writeFileSync(path.join(P21, 'experiments', 'e-fix21-fallback.json'), JSON.stringify(dFb, null, 1), 'utf8');
say(JSON.stringify(dFb, null, 1));

fs.writeFileSync(path.join(P21, 'experiments', 'fix21-verify.log'), log.join('\n') + '\n', 'utf8');
say('\n===== 证据已落盘 experiments/ =====');
