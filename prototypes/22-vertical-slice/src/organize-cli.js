/**
 * organize-cli.js — 工单21 独立整理入口：`npm run organize -- <runId>`
 *
 * 职责（工单 Q2/Q3/Q4）：
 *  1. 以 runId（或 run 目录路径）为输入，require 09 的 runPipeline + writeDocs（只读复用，不复制），
 *     B 类产物写入 run 根下 analysis/（schema §1 布局；09 默认写自己 samples/，此处用 --out 指向 run 目录）；
 *  2. 整理前跑 seal 检查：未封口 → 走 21 兜底（seal-repair 补写，见 seal-repair.js 选型说明），
 *     并把「降级 B 类」标注经 buildArchive 的 note 参数写进 index.json（不假装链路完整）；
 *  3. manifest.json 回写 organize 状态：成功 = status/durationMs/outputs；失败 = status=failed +
 *     error + 可执行补救命令（A 类 raw 已封口可读不受影响 —— organize 只读 raw）。
 *
 * 用法：node src/organize-cli.js <runId|runDir> [--no-repair] [--inject-torn-line]
 *   --inject-torn-line：仅实验用（Q3 注错实验）：向 timeline 副本注入坏数据前先校验……
 *   实际注错实验在 experiments 里对 fixture run 执行，本 CLI 不提供破坏 raw 的开关。
 */
'use strict';
const fs = require('fs');
const path = require('path');
// 【22 改】原型均位于 .scratch/v1-roadmap/prototypes/，改用绝对路径
const PROTOS = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes';
// 【A7 接线】工单23 定案的 09 M3 resultUnobserved 证据反证（additive）：把 09 extract-flows
// 换成 23 的扩展版（仅 resultUnobserved 1→0 + resultEvidence，IDENT_TH/分组/切片等冻结语义不动）。
// 用 require 缓存替换的方式接线，不复制、不修改 09 原文件。P22_DISABLE_M3_EV=1 可关（复现接线前行为）。
if (process.env.P22_DISABLE_M3_EV !== '1') {
  try {
    const extFlowsPath = path.join(PROTOS, '09-organize-pipeline', 'src', 'extract-flows.js');
    const { extractFlows: m3Extract } = require(path.join(PROTOS, '23-resultunobserved-09-linkage', 'src', 'extract-flows-m3ev.js'));
    require(extFlowsPath).extractFlows = m3Extract;   // 必须在 require organize.js 之前打补丁
  } catch (e) { console.warn('[organize] 23 M3 反证接线失败（退回 09 冻结判据）: ' + ((e && e.message) || e)); }
}
const { runPipeline, writeDocs } = require(path.join(PROTOS, '09-organize-pipeline', 'src', 'organize.js'));
const { inspectSeal, scanAndRepairSeals, repairTornTail } = require('./seal-repair.js');
const { readManifest, updateManifest } = require('./manifest.js');
const { deriveRawClock, resolveRawClock, timeBasisWarning, normalizeArchiveIndex, hashArchive } = require('./determinism.js');
const { extractCoverage } = require('./coverage-extract.js');

const ROOT_OUT = 'D:/development/网页采集/out';
const BASE_NOTE = '未脱敏、仅验证用（脱敏归工单 10）；工单22 Vertical Slice 接线原型产出。';
// 【21 修复·B-1】隔离去向一律用中文表述，不写 `raw/...` 实指路径：
// manifest.json 会被 export-bundle 复制进外发包，写路径等于把内网档案位置告诉收包人。
const TORN_TAIL_QUARANTINE = '已隔离为独立字节文件（A 类，内网留存，不随本包外发）';

function resolveRunDir(arg) {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(ROOT_OUT, arg);
  if (fs.existsSync(p)) return p;
  return null;
}

function main() {
  const t0 = Date.now();
  const args = process.argv.slice(2);
  const runArg = args[0];
  const noRepair = args.includes('--no-repair');
  const runDir = resolveRunDir(runArg);
  if (!runDir) {
    console.error('[organize] 找不到 run：' + runArg);
    console.error('用法: npm run organize -- <runId>   （runId 形如 run-2026-09-07Txx-xx-xx-abcd，run 目录位于 out/）');
    process.exit(2);
  }
  const runId = path.basename(runDir);
  const failAndExit = (msg, dur) => {
    // ---- 失败兜底（Q3）：A 类 raw 不受影响（organize 只读）；manifest 记 failed + 补救命令 ----
    try {
      updateManifest(runDir, {
        organize: {
          status: 'failed',
          durationMs: dur,
          error: msg,
          remedy: 'npm run organize -- ' + runId + '   （在 prototypes/21-finalize-organize-wiring/ 下执行；raw 未被改动，可直接重跑）',
        },
      });
    } catch (e) { console.error('[organize] manifest 回写失败: ' + e.message); }
    console.error('[organize] 失败: ' + msg);
    console.error('[organize] A 类原始档案完好（organize 只读 raw，未做任何改动）。');
    console.error('[organize] 补救命令: npm run organize -- ' + runId);
    process.exit(1);
  };

  // ---- 1) raw 预处理与兜底 ----
  // 1a) 坏尾行隔离（kill -9 打断写入的场景；见 seal-repair.js repairTornTail 说明）
  let tornFix = { repaired: false };
  if (!noRepair) {
    try { tornFix = repairTornTail(runDir); } catch (e) { tornFix = { repaired: false, reason: 'error:' + e.message }; }
    if (tornFix.repaired) {
      // 注：这行只打到终端（内网运维可见），不写进任何产物，故保留完整路径便于定位；
      // 会进包的说明文字一律用中文表述（见 TORN_TAIL_QUARANTINE 与下方 note）。
      console.log('[organize] 已隔离时间线的半截尾行（' + tornFix.tornBytes + ' 字节 → raw/timeline.torn-tail.bin），原始字节未丢弃');
    }
  }
  // 1b) seal 检查与补写
  let sealBefore, repaired = false;
  try {
    sealBefore = inspectSeal(runDir);
  } catch (err) {
    return failAndExit('读取 timeline 失败: ' + String(err && err.message || err), Date.now() - t0);
  }
  if (!sealBefore.sealed && !noRepair) {
    const r = scanAndRepairSeals(path.dirname(runDir));
    const mine = r.runs.find((x) => x.runId === runId);
    repaired = !!(mine && mine.repaired);
  }
  const sealAfter = inspectSeal(runDir);

  // ---- 降级判定（【21 修复·E4 实验发现】）----
  // 原写法只看「进入整理时有没有 seal」。但补 seal 可能发生在**上一次启动扫描**里（另一个进程、
  // 更早的时刻），等 organize 跑起来时看到的已经是一个"正常" seal —— 于是崩溃过的 run 被标成
  // 「未降级」，B 类里也就没有任何提示。实测见 experiments/e4c-degraded-organize.json（修复前
  // degraded=false）。改为看 seal 行的 reason：补写的 seal 永远带 reason=seal-repaired-crash，
  // 这个标记写在 raw 里、会一直留着，谁什么时候整理都判得出来。
  const crashSeal = sealAfter.reason === 'seal-repaired-crash';
  const degraded = crashSeal || !sealAfter.sealed || tornFix.repaired;

  let note = BASE_NOTE;
  if (crashSeal || !sealAfter.sealed) {
    note += '｜【21 降级标注】本次采集不是正常结束的（采集进程异常退出，没有写下正常的收尾标记' +
      (crashSeal ? '；现有收尾标记是接线层补写的，reason=seal-repaired-crash' : '') +
      '）。因此本份 B 类档案是降级产物：只反映崩溃前已经落盘的那部分记录，覆盖率与统计不代表用户完整的操作过程。';
  }
  if (tornFix.repaired) {
    // 【21 修复·B-1】原写法在这里写了 `raw/timeline.torn-tail.bin`；这段说明会进 index.json，
    // 于是崩溃 run 一出撕裂尾行，包内核验必 FAIL。改为不含路径字面量的中文表述，业务含义不丢：
    // 坏字节没丢 / 原样留存 / 该条不计入统计。
    note += '｜【21 完整性标注】时间线最后一行是半截记录（写入被强制中断），' +
      '坏掉的字节一个都没丢，已原样隔离为独立字节文件（A 类，内网留存，不随本包外发），' +
      '并在原始时间线内留有完整性说明（meta.integrity）；该条事件不计入本次统计。';
  }

  console.log('[organize] run=' + runId);
  console.log('[organize] seal 进入时: sealed=' + sealBefore.sealed + (repaired ? '（本次补写 seal-repaired-crash）' : '') +
    '｜收尾标记来源=' + (sealAfter.reason || '(无)') + '｜降级=' + degraded);

  try {
    const { docs } = runPipeline(runDir, { note });

    // ---- 2) 确定性归一化（Q2 幂等）：把 09 的墙上时钟 generatedAt 换成由 raw 推导的确定值 ----
    // 见 determinism.js 顶部说明；真实整理时刻改记在 manifest.organize.finishedAt。
    // 环境变量 P21_DISABLE_DETERMINISM=1 可关掉归一化，用来复现「修复前」的不幂等现象，
    // 证明幂等性判定脚本真的抓得住这个缺陷（不是一条永远为真的空断言）。
    const clock = resolveRawClock(runDir);
    const basisWarn = timeBasisWarning(clock, 'organize');
    if (basisWarn) console.warn(basisWarn);
    const skipNorm = process.env.P21_DISABLE_DETERMINISM === '1';
    const norm = skipNorm
      ? { field: 'generatedAt', before: docs.index.generatedAt, after: docs.index.generatedAt, skipped: true }
      : normalizeArchiveIndex(docs.index, clock);
    if (skipNorm) console.log('[organize] 【实验开关】P21_DISABLE_DETERMINISM=1：跳过确定性归一化（复现修复前状态）');

    const outDir = path.join(runDir, 'analysis');
    const files = writeDocs(docs, outDir);

    // ---- 2b) 【R5/F2】coverage 扩展接线：discovery[] / reportView 七类 / runs[] ----
    // 抽自工单 11（src/coverage-extract.js，只读复用、不改 11 原文件），在 09 写盘后 additive 合并，
    // 不动 09 冻结的 stats/gaps/knownBlindSpots。P22_DISABLE_COVERAGE_EXT=1 可关（复现接线前状态）。
    let coverageExt = { applied: false };
    if (process.env.P22_DISABLE_COVERAGE_EXT !== '1') {
      try {
        const ext = extractCoverage(runDir, outDir);
        const covPath = path.join(outDir, 'coverage.json');
        const cov = JSON.parse(fs.readFileSync(covPath, 'utf8'));
        cov.discovery = ext.discovery;                 // additive：09 无此键
        cov.reportView = ext.reportView;               // additive：七类视图
        cov.runs = [{ runId, role: 'base' }];          // additive：本次单 run
        cov.discoveryStats = ext.stats;                // additive：扩展自身统计（不与 09 stats 冲突）
        cov.unmatchedInteractions = ext.unmatched;     // additive：未对齐交互（如实登记）
        fs.writeFileSync(covPath, JSON.stringify(cov, null, 1), 'utf8');
        coverageExt = { applied: true, discovered: ext.discovery.length, reportViewKeys: Object.keys(ext.reportView).length, unmatched: ext.unmatched.length };
        console.log('[organize] coverage 扩展（R5/11 接线）: discovery=' + ext.discovery.length +
          '，reportView 七类键=' + Object.keys(ext.reportView).length + '，unmatched=' + ext.unmatched.length);
      } catch (e) {
        coverageExt = { applied: false, error: String((e && e.message) || e) };
        console.warn('[organize] coverage 扩展接线失败（保留 09 骨架）: ' + coverageExt.error);
      }
    } else {
      console.log('[organize] 【实验开关】P22_DISABLE_COVERAGE_EXT=1：跳过 coverage 扩展（复现接线前状态）');
    }

    const dur = Date.now() - t0;

    // ---- 3) 结论指纹：让「整理两次结论是否相同」可以不重跑就核验 ----
    const hashes = hashArchive(outDir);

    // ---- 4) manifest 回写（additive 字段）----
    updateManifest(runDir, {
      organize: {
        status: 'ok',
        startedAt: t0,
        finishedAt: Date.now(),      // 墙上时钟只出现在这里（过程记录），不进 B 类产物
        durationMs: dur,
        outDir: 'analysis/',
        files,
        degraded,
        degradedReason: degraded
          ? [crashSeal || !sealAfter.sealed ? '采集进程异常退出（无正常收尾标记）' : null,
             tornFix.repaired ? '时间线尾行被写入中断，已隔离' : null].filter(Boolean).join('；')
          : null,
        seal: { sealedAtEntry: sealBefore.sealed, reason: sealAfter.reason, repaired, crashSeal },
        coverageExtension: coverageExt,
        integrity: tornFix.repaired
          ? { tornTail: true, tornBytes: tornFix.tornBytes, quarantine: TORN_TAIL_QUARANTINE }
          : { tornTail: false },
        determinism: {
          rawCompletedAt: clock.rawCompletedAt,
          timeBasisFallback: clock.fallbackUsed || null,   // 顺带修：记录兜底口径（manifest.startedAt / missing / null）
          generatedAtNormalizedFrom: norm.before,
          timelineRows: clock.rows,
          badRows: clock.badRows,
          contentFingerprint: hashes.fingerprint,
          fileHashes: hashes.perFile,
          note: '同一份 raw 反复整理，contentFingerprint 恒定；不等即说明结论变了，需查因。哈希 = sha256 前 16 位。',
        },
      },
    });
    console.log('[organize] 完成: status=ok, 耗时=' + dur + 'ms, 产物=' + outDir);
    console.log('[organize] 文件: ' + files.join(', '));
    console.log('[organize] 确定性: generatedAt ' + norm.before + ' → ' + norm.after +
      '（由 raw 推导）｜结论指纹=' + hashes.fingerprint);
    if (degraded) console.log('[organize] 本次为降级产物，已在 index.json 与 manifest 中如实标注');
  } catch (err) {
    failAndExit(String(err && err.message || err), Date.now() - t0);
  }
}

main();
