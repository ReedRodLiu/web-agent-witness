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
const PROTOS = path.join(__dirname, '..', '..');
const { buildEvidenceBundle } = require(path.join(PROTOS, '14-evidence-bundle', 'build-evidence.js'));
const { readManifest, updateManifest } = require('./manifest.js');
const { deriveRawClock, normalizeGeneratedAtInFile, hashArchive, listFiles } = require('./determinism.js');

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

  try {
    const clock = deriveRawClock(runDir);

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
      const r = assertEvidenceReachable(bundleAnalysis);
      verify = Object.assign(verify, {
        pass: !!r.pass,
        danglingRefs: (r.danglingRefs || []).length,
        rawPointerHits: (r.rawPointerHits || []).length,
        checks: r.checks,
      });
    } catch (e) {
      verify = { available: false, error: String(e && e.message || e) };
    }
    fs.writeFileSync(path.join(bundleAnalysis, 'verify-report.json'), JSON.stringify({
      v: 1, kind: 'bundle-verify-lite', runId, generatedAt: clock.rawCompletedAt,
      generatedAtBasis: require('./determinism.js').BASIS_NOTE,
      tool: '14 assertEvidenceReachable（verify-lite，非 12 verify:v1 全套）',
      result: verify,
    }, null, 1), 'utf8');
    console.log('[export] verify-lite: pass=' + verify.pass);

    // ---- 3) manifest 副本入包（打包前快照，诚实标注）----
    const m = readManifest(runDir);
    if (m) {
      m.note = (m.note || '') + '｜本 manifest 副本为打包前快照（zip 体积等 export 收尾字段仅在外层 manifest）。';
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
