/**
 * e5c-torn-tail-bundle.js — B-1 复测 BLOCK 的闭环证据（二轮修复收尾）
 *
 * 回答一个问题：**崩溃 + 撕裂尾行的 run，整链「补写封口 → 整理 → 出包 → 包内核验」能不能过？**
 * （一轮复测实测 FAIL：organize 把 `raw/timeline.torn-tail.bin` 写进 index.json 说明文字，
 *   出包核验 rawPointerHits=1。修复 = 说明文字去路径字面量 + 出包前归一化/清洗双保险。）
 *
 * 另附一条保险实测：拿一份「确定性归一化上线前」生成的旧 analysis 直接出包，
 * 验证 export-bundle 的归一化保险能兜住（sanitize 归一化函数顺带清除残留路径字面量）。
 *
 * 用法: node scripts/e5c-torn-tail-bundle.js
 * 证据: experiments/e5c-torn-tail-bundle.json / .log / e5c-stale-artifact.json
 */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PROTO = path.join(__dirname, '..');
const OUT = 'D:/development/网页采集/out';
const EXP = path.join(PROTO, 'experiments');
const NODE = process.execPath;
const RAW_PTR_RE = /raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g;

const lines = [];
function say(s) { lines.push(String(s)); console.log(s); }
function runCli(rel, args) {
  return execFileSync(NODE, [path.join(PROTO, rel), ...args], { encoding: 'utf8' });
}
function scanTree(dir) {
  const hits = [];
  let filesScanned = 0;
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      if (name.endsWith('.zip')) continue; // 容器本体不是内容
      if (!/\.(json|ndjson|md|txt|log)$/.test(name)) continue;
      filesScanned++;
      const text = fs.readFileSync(p, 'utf8');
      const m = text.match(RAW_PTR_RE);
      if (m) hits.push({ file: path.relative(dir, p), hits: m });
    }
  };
  walk(dir);
  return { hits, filesScanned };
}

// ============================================================
// 第 1 部分：撕裂尾行 run 整链出包
// ============================================================
function buildTornRun() {
  const runId = 'run-e5c-torn-' + Date.now();
  const runDir = path.join(OUT, runId);
  const { createManifest } = require(path.join(PROTO, 'src', 'manifest.js'));
  const t0 = 1788876000000;
  createManifest(runDir, {
    startedAt: t0,
    targetUrl: 'http://127.0.0.1:1/simulated-crash',
    tool: { capture: 'e5c synthetic torn-tail run（脚本合成，非真实采集）' },
    capture: { status: 'running', stopMode: 'manual', demoActions: false },
  });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: t0, page: { url: 'http://127.0.0.1:1/list', title: '业务查询' } },
    { v: 1, seq: 2, kind: 'page-open', ts: t0 + 100, page: { url: 'http://127.0.0.1:1/list', title: '业务查询' } },
    { v: 1, seq: 3, kind: 'nav', ts: t0 + 200, page: { url: 'http://127.0.0.1:1/list', title: '业务查询' } },
    { v: 1, seq: 4, kind: 'click', ts: t0 + 300, page: { url: 'http://127.0.0.1:1/list', title: '业务查询' }, target: { tag: 'button', name: '查询' } },
    { v: 1, seq: 5, kind: 'click', ts: t0 + 400, page: { url: 'http://127.0.0.1:1/list', title: '业务查询' }, target: { tag: 'button', name: '导出' } },
  ];
  const torn = '{"v":1,"kind":"click","ts":' + (t0 + 500) + ',"page":{"url":"http://127.0.0.1:1/li';
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n' + torn, 'utf8');
  return { runId, runDir, expectRows: rows.length };
}

function part1() {
  say('==== E5c：撕裂尾行 run 整链出包（补写封口 → 整理 → 出包 → 包内核验）====');
  const { runId, runDir, expectRows } = buildTornRun();
  say('合成崩溃 run: ' + runId + '（完整行 ' + expectRows + ' 行 + 半截尾行）');

  say('\n-- 步骤 1：整理（organize-cli 内部含坏尾行隔离 + seal 补写）--');
  const orgOut = runCli('src/organize-cli.js', [runDir]);
  say(orgOut.trim());

  const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  const sealState = {
    captureStatus: manifest.capture && manifest.capture.status,
    sealReason: manifest.capture && manifest.capture.sealReason,
    sealRepaired: manifest.capture && manifest.capture.sealRepaired,
    organizeStatus: manifest.organize && manifest.organize.status,
    organizeDegraded: manifest.organize && manifest.organize.degraded,
  };
  say('\nmanifest 状态核对: ' + JSON.stringify(sealState, null, 1));

  say('\n-- 步骤 2：出包（export-bundle，含归一化/清洗双保险）--');
  const expOut = runCli('src/export-bundle.js', [runDir]);
  say(expOut.trim());

  const vrep = JSON.parse(fs.readFileSync(path.join(runDir, 'bundle', 'analysis', 'verify-report.json'), 'utf8'));
  const bundleDir = path.join(runDir, 'bundle');
  const zipBytes = fs.statSync(path.join(bundleDir, runId + '-bundle.zip')).size;
  const scan1 = scanTree(bundleDir);

  const m2 = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
  const result = {
    step: 'e5c-torn-tail-full-chain',
    runId,
    sealState,
    bundleManifestCaptureStatus: m2.capture && m2.capture.status,
    zip: { bytes: zipBytes, kb: +(zipBytes / 1024).toFixed(1) },
    verify: {
      pass: vrep.result && vrep.result.pass,
      rawPointerHits: vrep.result && vrep.result.rawPointerHits,
      danglingRefs: vrep.result && vrep.result.danglingRefs,
    },
    independentLiteralScan: { filesScannedNonZip: scan1.filesScanned, hits: scan1.hits },
    verdict: null,
  };
  const ok = result.verify.pass === true && result.verify.rawPointerHits === 0
    && scan1.hits.length === 0
    && sealState.captureStatus === 'crash-recovered'
    && sealState.sealReason === 'seal-repaired-crash'
    && sealState.organizeDegraded === true;
  result.verdict = ok
    ? 'PASS：撕裂尾行崩溃 run 整链出包通过——包内核验 pass、原始档案指针命中 0、独立文本扫描 0 命中；manifest 状态与封口原因均已如实纠正，且与 organize.degraded=true 一致。'
    : 'FAIL：见上方各字段（verify / literalScan / sealState）。';
  say('\n== E5c 判定: ' + (ok ? '通过 ✅' : '未通过 ❌') + ' ==');
  return result;
}

// ============================================================
// 第 2 部分：真·旧产物直接出包 —— 归一化保险实测
//
// 做法：把第 1 部分刚整理好的 analysis/index.json **现场改回旧版形态**
//（generatedAt=墙上时钟、删除 rawCompletedAt、说明文字塞回含 raw/timeline 路径字面量的旧文案），
// 再直接出包。归一化保险应把它洗净：命中归零、核验通过、generatedAt 重新由 raw 推导。
// （不依赖磁盘上恰好存在「未归一化旧产物」——那个前提已被此前修复跑掉，不成立就不硬凑。）
// ============================================================
function part2(runDir) {
  say('\n==== E5c-b：真·旧产物直接出包（归一化保险兜底实测）====');
  const idxPath = path.join(runDir, 'analysis', 'index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  // 现场构造「归一化上线前」的旧形态：
  idx.generatedAt = Date.now();                       // 旧版 = 整理程序运行时刻（墙上时钟）
  delete idx.rawCompletedAt;                          // 旧版没有并列新键
  delete idx.timeBasisMissing;
  idx.generatedAtBasis = '本字段取整理程序运行时刻（旧版口径）。原始记录见 raw/timeline.ndjson（旧版说明文字，含 A 类实指路径）。';
  idx.summary = idx.summary || {};
  idx.note = (idx.note || '') + '｜坏掉的字节已原样保存在 raw/timeline.torn-tail.bin（旧版说明文字残留）。';
  fs.writeFileSync(idxPath, JSON.stringify(idx, null, 1), 'utf8');
  const beforeText = fs.readFileSync(idxPath, 'utf8');
  const beforeHits = beforeText.match(RAW_PTR_RE) || [];
  say('人为注入旧形态后，index.json 中 A 类原始档案路径字面量命中: ' + beforeHits.length + ' 处'
    + (beforeHits.length ? '（如 ' + beforeHits[0] + '）' : ''));

  const expOut = runCli('src/export-bundle.js', [runDir]);
  say(expOut.trim());

  const vrep = JSON.parse(fs.readFileSync(path.join(runDir, 'bundle', 'analysis', 'verify-report.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  const det = manifest.export && manifest.export.determinism || {};
  const afterIdx = JSON.parse(fs.readFileSync(path.join(runDir, 'bundle', 'analysis', 'index.json'), 'utf8'));
  const scan2 = scanTree(path.join(runDir, 'bundle'));

  const result = {
    step: 'e5c-stale-artifact-insurance',
    runId: path.basename(runDir),
    injectedBeforeHits: beforeHits.length,
    afterVerify: {
      pass: vrep.result && vrep.result.pass,
      rawPointerHits: vrep.result && vrep.result.rawPointerHits,
    },
    insuranceApplied: {
      indexSanitized: det.indexNormalized && det.indexNormalized.sanitized,
      generatedAtRebuilt: { beforeInjected: idx.generatedAt, after: afterIdx.generatedAt, changed: afterIdx.generatedAt !== idx.generatedAt },
      rawCompletedAtRestored: afterIdx.rawCompletedAt != null,
      manifestSanitized: det.manifestSanitized,
    },
    independentLiteralScanHits: scan2.hits.length,
    verdict: null,
  };
  const ok = result.afterVerify.pass === true && result.afterVerify.rawPointerHits === 0
    && scan2.hits.length === 0
    && result.insuranceApplied.generatedAtRebuilt.changed === true
    && result.insuranceApplied.rawCompletedAtRestored === true;
  result.verdict = ok
    ? 'PASS：归一化保险有效——旧形态产物（墙上时钟 + 残留路径字面量）在出包前被洗净：generatedAt 重新由原始记录推导、rawCompletedAt 恢复、'
      + '命中字面量清除（index sanitize=' + result.insuranceApplied.indexSanitized
      + '，manifest sanitize=' + result.insuranceApplied.manifestSanitized + '），包内核验通过、命中 0。'
    : 'FAIL：见上方字段。';
  say('\n== E5c-b 判定: ' + (ok ? '通过 ✅' : '未通过 ❌') + ' ==');
  return result;
}

// ============================================================
function main() {
  const r1 = part1();
  const r2 = part2(path.join(OUT, r1.runId));
  const report = { v: 1, kind: 'e5c-torn-tail-bundle', generatedAt: Date.now(), tornTailChain: r1, staleArtifact: r2 };
  fs.writeFileSync(path.join(EXP, 'e5c-torn-tail-bundle.json'), JSON.stringify(report, null, 1), 'utf8');
  fs.writeFileSync(path.join(EXP, 'e5c-torn-tail-bundle.log'), lines.join('\n') + '\n', 'utf8');
  if (r2 && r2.step) fs.writeFileSync(path.join(EXP, 'e5c-stale-artifact.json'), JSON.stringify(r2, null, 1), 'utf8');
  const allOk = r1.verdict && r1.verdict.startsWith('PASS') && (!r2 || r2.skipped || (r2.verdict && r2.verdict.startsWith('PASS')));
  console.log('\n== 总判定: ' + (allOk ? '通过（B-1 闭环成立）' : '未通过，见 experiments/e5c-torn-tail-bundle.json') + ' ==');
  process.exit(allOk ? 0 : 1);
}
main();
