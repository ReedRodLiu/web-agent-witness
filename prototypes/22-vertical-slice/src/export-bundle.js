/**
 * export-bundle.js — 工单21 外发包生成：organize 成功后 → 14 证据包 → verify-lite → 打包（zip）
 *
 * 复用（只读 require，不复制）：
 *  - 14 的 buildEvidenceBundle（证据包生成器，输入 = run 目录 + analysis 目录）；
 *  - 14 的 assertEvidenceReachable（verify-lite 核验 = 14 自包含断言 A–G，非 12 verify:v1 全套；
 *    是否内置核验报告的建议见演示报告 Q5）。
 *
 * 打包定案素材（Q5）：zip（Windows 业务人员双击即可打开；tar.gz 在 Windows 无原生 GUI 支持）。
 * 用 PowerShell Compress-Archive（Windows 10+ 内置，无外部依赖）。
 *
 * 用法：node src/export-bundle.js <runId|runDir>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
// 【22 改】原型均位于 .scratch/v1-roadmap/prototypes/，改用绝对路径
const PROTOS = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes';
const { buildEvidenceBundle } = require(path.join(PROTOS, '14-evidence-bundle', 'build-evidence.js'));
const { readManifest, updateManifest } = require('./manifest.js');
const { deriveRawClock, resolveRawClock, timeBasisWarning, normalizeArchiveIndexFile,
  normalizeGeneratedAtInFile, sanitizeRawPointers, countHostPathHits, hashArchive, listFiles } = require('./determinism.js');

const ROOT_OUT = 'D:/development/网页采集/out';

function resolveRunDir(arg) {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(ROOT_OUT, arg);
  return fs.existsSync(p) ? p : null;
}

function dirSize(dir) {
  let total = 0;
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p); else total += st.size;
    }
  };
  walk(dir);
  return total;
}

function main() {
  const t0 = Date.now();
  const runDir = resolveRunDir(process.argv[2]);
  if (!runDir) { console.error('[export] 找不到 run'); process.exit(2); }
  const runId = path.basename(runDir);
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(path.join(analysisDir, 'index.json'))) {
    console.error('[export] analysis/ 不存在（organize 未成功？）—— 先执行: npm run organize -- ' + runId);
    process.exit(2);
  }

  const bundleDir = path.join(runDir, 'bundle');
  const bundleAnalysis = path.join(bundleDir, 'analysis');
  fs.mkdirSync(bundleAnalysis, { recursive: true });

  // 【21 修复·决策1】清掉上一次出包可能残留的 verify-report.json：它会被随后的 verify-lite
  // 当成「包内文件」扫描，命中 raw 指针（旧版甚至导致首次 2 命中、复跑 3 命中）。无论跑几次、
  // 顺序如何，清掉残留后断言扫描到的都是本次新生成的、不含 raw 路径字面量的内容，命中数恒为 0。
  fs.rmSync(path.join(bundleAnalysis, 'verify-report.json'), { force: true });

  try {
    const clock = resolveRawClock(runDir);
    const basisWarn = timeBasisWarning(clock, 'export');
    if (basisWarn) console.warn(basisWarn);

    // ---- 【21 修复·B-1 保险】出包前对 analysis/index.json 做一遍确定性归一化 ----
    // 兜的是「旧版整理产物」：确定性归一化上线前生成的 index.json 里，generatedAt 是墙上时钟、
    // 说明文字可能残留指向 A 类原始档案的实指路径（撕裂尾行那条就是典型）。若不清，
    // 拿一份旧产物直接出包就会被包内核验判 FAIL —— 而问题并不在本次出包逻辑。
    // 归一化幂等：已经归一化的产物再跑一遍字节不变。
    // 环境变量 P21_DISABLE_DETERMINISM=1 可关掉这一步，用来复现「没有保险时」的失败（证明保险非真空）。
    const skipNorm = process.env.P21_DISABLE_DETERMINISM === '1';
    const idxNorm = skipNorm
      ? { file: path.join(analysisDir, 'index.json'), skipped: true, sanitized: 0 }
      : normalizeArchiveIndexFile(path.join(analysisDir, 'index.json'), clock);
    if (skipNorm) console.log('[export] 【实验开关】P21_DISABLE_DETERMINISM=1：跳过出包前归一化（复现无保险状态）');
    else if (idxNorm.sanitized > 0) {
      console.log('[export] 【B-1 保险】analysis/index.json 检出并清除了 ' + idxNorm.sanitized +
        ' 处指向 A 类原始档案的实指路径（旧整理产物残留）');
    }

    // ---- 1) 14 证据包（只读复用）----
    console.log('[export] 生成证据包（复用 14 buildEvidenceBundle，裁剪档 rep-important）…');
    const ev = buildEvidenceBundle(runDir, analysisDir, bundleAnalysis, {
      shots: 'rep-important', structs: 'all', wsFrames: 'trunc',
    });
    // 归一化 14 证据包索引里的墙上时钟 generatedAt（14 已定案，不改其文件；见 determinism.js）
    const evNorm = normalizeGeneratedAtInFile(path.join(bundleAnalysis, 'evidence', 'index.json'), clock);

    // ---- 2) verify-lite：14 自包含断言（A–G）结果内置进包 ----
    console.log('[export] 运行 verify-lite（14 assertEvidenceReachable A–G）…');
    let verify = { available: true, pass: false, note: 'verify-lite = 14 自包含断言，非 12 verify:v1 全套' };
    try {
      const { assertEvidenceReachable } = require(path.join(PROTOS, '14-evidence-bundle', 'assert-evidence-reachable.js'));
      // 【D3】提供 A 类时间线路径，启用 14 新增的 H 项（raw→包 kind 覆盖）：
      // 「raw 里存在的契约必发 kind（含 download.record）⇒ 包内必须存在且 seq 可解析」。
      const r = assertEvidenceReachable(bundleAnalysis, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
      verify = Object.assign(verify, {
        pass: !!r.pass,
        danglingRefs: (r.danglingRefs || []).length,
        seqRefDangling: (r.seqRefDangling || []).length,
        actionKindMismatches: (r.actionKindMismatches || []).length,
        rawKindMissing: (r.rawKindMissing || []).length,
        rawKindMissingSeqs: (r.rawKindMissingSeqs || []).length,
        rawPointerHits: (r.rawPointerHits || []).length,
        hostPathHits: (r.hostPathHits || []).length,
        checks: r.checks,
      });
    } catch (e) {
      verify = { available: false, error: String(e && e.message || e) };
    }
    // 【22 修复·R3/S7】verify 报告本人是外发包成员，写入前必须清洗掉宿主绝对路径
    // （check detail / error 里可能带 `D:\...`），与「凡进包文字不含路径字面量」一致。
    const verifyHostHits = countHostPathHits(verify);
    const verifySanitized = sanitizeRawPointers(verify);
    if (verifySanitized > 0) {
      console.log('[export] 【R3 出包清洗】verify-report 清除了 ' + verifySanitized + ' 处路径字面量（其中宿主绝对路径 ' + verifyHostHits + ' 处）');
    }
    fs.writeFileSync(path.join(bundleAnalysis, 'verify-report.json'), JSON.stringify({
      v: 1, kind: 'bundle-verify-lite', runId, generatedAt: clock.rawCompletedAt,
      rawCompletedAt: clock.rawCompletedAt,                       // 决策4 additive（与 generatedAt 同值，键名更直白）
      generatedAtBasis: require('./determinism.js').BASIS_NOTE,
      tool: '14 assertEvidenceReachable（verify-lite，非 12 verify:v1 全套）',
      result: verify,
    }, null, 1), 'utf8');
    if (clock.fallbackUsed === 'missing') {
      console.warn('[export] ❌ 时间基准缺失：原始时间轴为空且无 manifest.startedAt，verify-report.generatedAt=0（1970）。已显式标注 timeBasisMissing。');
    }
    console.log('[export] verify-lite: pass=' + verify.pass);

    // ---- 3) manifest 副本入包（打包前快照，诚实标注）----
    const m = readManifest(runDir);
    let manifestSanitized = 0;
    let manifestHostHits = 0;
    if (m) {
      m.note = (m.note || '') + '｜本 manifest 副本为打包前快照（zip 体积等 export 收尾字段仅在外层 manifest）。';
      // 【21 修复·B-1】manifest 副本也在包里，同样不得出现 A 类实指路径（旧产物可能残留）。
      // 【22 修复·R3】清洗已扩展到宿主绝对路径（如 manifest.outRoot 的 `D:/.../out`）。
      manifestHostHits = countHostPathHits(m);
      manifestSanitized = sanitizeRawPointers(m);
      if (manifestSanitized > 0) {
        console.log('[export] 【B-1/R3 保险】manifest 副本清除了 ' + manifestSanitized +
          ' 处路径字面量（其中宿主绝对路径 ' + manifestHostHits + ' 处，含 outRoot）');
      }
      fs.writeFileSync(path.join(bundleDir, 'manifest.json'), JSON.stringify(m, null, 1), 'utf8');
    }

    // ---- 4) zip（Compress-Archive，Windows 内置）----
    const zipPath = path.join(bundleDir, runId + '-bundle.zip');
    // 【21 修复】打包源是 bundle\*，若上一次的 zip 还留在里面就会被套娃打进新包，
    // 重复出包会越打越大。先删掉旧包再压。（实测见 experiments/e5-rerun.log）
    fs.rmSync(zipPath, { force: true });
    console.log('[export] 打包 zip…');
    execFileSync('powershell', ['-NoProfile', '-Command',
      `$ErrorActionPreference='Stop'; Compress-Archive -Path '${bundleDir}\\*' -DestinationPath '${zipPath}' -Force`],
      { stdio: 'inherit' });
    const zipBytes = fs.statSync(zipPath).size;
    const bundleBytes = dirSize(bundleDir) - zipBytes;

    // 包内清单（Q5 证据：文件一览 / 体积 / 是否含 manifest.json / 是否含 verify 报告）
    const entries = listFiles(bundleDir).filter((f) => !f.rel.endsWith('.zip'));
    const bundleHashes = hashArchive(bundleAnalysis, ['index.json', 'verify-report.json']);

    const dur = Date.now() - t0;
    updateManifest(runDir, {
      export: {
        status: 'ok', durationMs: dur,
        zip: 'bundle/' + runId + '-bundle.zip', zipBytes,
        bundleBytes,
        verifyLite: { pass: verify.pass, available: verify.available },
        evidence: { structs: ev.structCopied, screenshots: ev.shotsCopied, redactionHits: ev.stats },
        contents: { fileCount: entries.length, files: entries },
        determinism: {
          evidenceIndexNormalizedFrom: evNorm.before,
          indexNormalized: { before: idxNorm.before, after: idxNorm.after, sanitized: idxNorm.sanitized, skipped: !!idxNorm.skipped },
          manifestSanitized,
          bundleAnalysisHashes: bundleHashes.perFile,
          scope: 'analysis/ 与 bundle/analysis/ 内的 JSON 字节可重现；bundle/manifest.json（过程记录，含墙上时钟）与 .zip 容器（内嵌文件修改时间）不主张字节可重现。',
        },
      },
    });
    console.log(`[export] 完成: ${zipPath} (${(zipBytes / 1024).toFixed(1)} KB)，耗时 ${dur}ms`);
  } catch (err) {
    const dur = Date.now() - t0;
    const msg = String(err && err.message || err);
    updateManifest(runDir, { export: { status: 'failed', durationMs: dur, error: msg } });
    console.error('[export] 失败: ' + msg);
    process.exit(1);
  }
}

main();
