/**
 * verify-report.ts — 验收报告聚合（票 19 票面 bullet ⑥ / 验收清单 §3 verify:report）
 *
 * 职责：汇总四条机器核验（archive / sensitive / evidence / sample）的事实，产出
 *   `<runId>/verification-report.md`（逐条勾选表 + 机器事实 + 结论栏留空）
 * 并**诚实兑现**票 18 在 `bundle/verify-report.json` 预留的占位槽位（status: not-produced）。
 *
 * 铁律（spec §9 / 验收清单 §3 约定 1）：脚本**只出事实、不代替人**做四项判断
 * （截图目视 / struct 盲读 / 关联链路抽验 / 覆盖抽验）。因此：
 *   - 十一条人工核验清单由人填写；机器重算仅更新第一节，不覆盖已填写的人工判断；
 *   - bundle/verify-report.json 的 `conclusion` 恒为 null，`humanJudgments.status='pending'`；
 *   - 绝不写「覆盖 OK」「视觉通过」「PASS」之类由人下结论的词。
 *
 * 与票 18 接缝：票 18 占位 `status:'not-produced'` 本票予以兑现——但只填机器事实，
 * 不伪造分数/结论（spec §10：FAIL 也如实进包，由本票承载）。
 *
 * 用法：node dist/src/verify/verify-report.js <runId|runDir>
 *   writeVerifyReport(runDir) 返回报告路径，供 verify:v1 复用。
 */
import fs from 'fs';
import os from 'node:os';
import path from 'path';
import { repoRoot } from '../paths';
import { verifyArchive, type VerifyResult } from './verify-archive';
import { verifySensitive, type SensitiveResult } from './verify-sensitive';
import { verifyEvidence, type EvidenceVerifyResult } from './verify-evidence';
import { buildSampleManifest, type SampleManifest } from './verify-sample';
import { cleanRawPathLiterals, scanBundleDir } from '../export/bundle-clean';
import { writeBundleZip } from '../export/bundle-zip';

export interface ReportInput {
  runDir: string;
  archive: VerifyResult;
  sensitive: SensitiveResult;
  evidence: EvidenceVerifyResult | { error: string };
  sample: SampleManifest;
}

const CHECKLIST_ITEMS: Array<{ id: string; title: string; entry: string }> = [
  { id: '①', title: '用户从哪个页面开始', entry: '§14-①' },
  { id: '②', title: '用户依次进入了哪些页面', entry: '§14-②' },
  { id: '③', title: '点击了哪些主要控件', entry: '§14-③' },
  { id: '④', title: '页面当时是什么样（截图）', entry: '§14-④' },
  { id: '⑤', title: '页面有哪些主要文字和组件（盲读）', entry: '§14-⑤' },
  { id: '⑥', title: '哪些重要弹窗或状态出现过', entry: '§14-⑥' },
  { id: '⑦', title: '操作过程中调用了哪些主要网络请求', entry: '§14-⑦' },
  { id: '⑧', title: '可以大致对应出操作、请求和页面结果', entry: '§14-⑧' },
  { id: '⑨', title: '原始操作过程存在视觉兜底记录（视频）', entry: '§14-⑨' },
  { id: '⑩', title: '敏感信息经过处理', entry: '§14-⑩' },
  { id: '⑪', title: '能够指出明显尚未探索的功能', entry: '§14-⑪' },
];

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

function safeArchive(runDir: string): VerifyResult {
  try {
    return verifyArchive(runDir);
  } catch (e) {
    return { runDir, runId: path.basename(runDir), pass: false, checks: [{ name: 'verify:archive', ok: false, detail: '异常：' + (e as Error).message }] };
  }
}
function safeSensitive(runDir: string): SensitiveResult {
  try {
    return verifySensitive(path.join(runDir, 'analysis'), path.join(runDir, 'raw'));
  } catch (e) {
    return { pass: false, bClass: { dir: '', filesScanned: 0, hits: -1, details: [] }, raw: { dir: '', filesScanned: 0, hits: -1, details: [] } };
  }
}
function safeEvidence(runDir: string): EvidenceVerifyResult | { error: string } {
  try {
    return verifyEvidence(runDir);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * 产出验收报告 —— **持有 evidence 临时副本的所有权**（工单 25 调用方 #2）。
 *
 * 为什么在这里统一收尾（工单 §2.2 #2 标注的"对象逃逸"难点，实测结论见下）：
 *  工单假设「`safeEvidence()` 返回的对象会被长期持有，`report.md` 里要写 `copiedTo` 供人核查，
 *  所以不能 cleanup」。**实测该前提不成立**：
 *   1. `copiedTo` 在本文件出现 **0 次** —— `report.md` 从不写临时副本路径（`grep -c` 实测 0），
 *      报告里只出现 `evPass` / `evDangling` 两个标量；
 *   2. `evidence` 是本模块的**函数内 const**，既不被返回也不写入任何产物文件，
 *      `ReportInput` 类型虽导出但全仓无人构造（`grep` 实测仅 31 行声明处命中）——
 *      即对象**不逃逸**本函数，生命周期止于本函数。
 *  ⇒ 因此不需要 `opts.keepTemp`（那会把一个不存在的约束固化成接口），
 *    选工单给出的第三个方向：**`writeVerifyReport` 结束时统一 dispose**。
 *
 * 用 try/finally 而非"读完字段立刻 dispose"：本函数是四条机器核验的汇聚点，未来大概率新增报告字段。
 * 若在读完 `pass`/`danglingRefs` 那一刻就释放，后来者读 `evidence.copiedTo` 会拿到一个已失效路径且毫无提示；
 * 而 finally 收尾使「函数内任意位置读字段都安全」，所有权边界与函数边界对齐。
 *
 * @param evidence 由 `safeEvidence()` 得到的机器事实；`{ error }` 分支没有副本可释放。
 * @returns report.md 绝对路径。
 */
function renderVerifyReport(runDir: string, evidence: EvidenceVerifyResult | { error: string }): string {
  const archive = safeArchive(runDir);
  const sensitive = safeSensitive(runDir);
  const sample = buildSampleManifest(runDir);

  const reportDir = path.join(runDir, 'verification');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, 'report.md');
  const savedHumanSection = readSavedHumanSection(reportPath, path.basename(runDir));

  const evPass = evidence && 'pass' in evidence ? evidence.pass : false;
  const evDangling = evidence && 'danglingRefs' in evidence ? evidence.danglingRefs : -1;
  const machineFail = (archive.pass ? 0 : 1) + (sensitive.pass ? 0 : 1) + (evPass ? 0 : 1);

  const lines: string[] = [];
  lines.push('# V1 验收报告（verify:report · 机器事实 + 人工勾选区）');
  lines.push('');
  lines.push('- runId: `' + path.basename(runDir) + '`');
  lines.push('- 生成: 票 19 verify:v1（脚本只出事实，不代答四项人工判断）');
  lines.push('- 机器 FAIL 计数（archive/sensitive/evidence 三项）: **' + machineFail + '**');
  lines.push('');
  lines.push('## 一、机器核验事实');
  lines.push('');
  lines.push('### 1. verify:archive（档案完整性 · 票19 bullet ②）');
  lines.push('- pass: ' + archive.pass);
  lines.push('- 检查项: ' + archive.checks.filter((c) => c.ok).length + ' 通过 / ' + archive.checks.filter((c) => !c.ok).length + ' 失败（共 ' + archive.checks.length + '）');
  for (const c of archive.checks) lines.push('  - [' + (c.ok ? 'PASS' : 'FAIL') + '] ' + c.name + ' — ' + c.detail);
  lines.push('');
  lines.push('### 2. verify:sensitive（双轨零明文 · 票19 bullet ③）');
  lines.push('- pass: ' + sensitive.pass);
  lines.push('- ① B 类文本介质：扫 ' + sensitive.bClass.filesScanned + ' 文件，原始值命中 = ' + sensitive.bClass.hits + (sensitive.bClass.hits === 0 && sensitive.bClass.filesScanned > 0 ? '（达标）' : '（未达标/未扫到）'));
  lines.push('- ② raw 全量文本：扫 ' + sensitive.raw.filesScanned + ' 文件，原始值命中 = ' + sensitive.raw.hits + (sensitive.raw.hits === 0 && sensitive.raw.filesScanned > 0 ? '（达标）' : '（未达标/未扫到）'));
  lines.push('');
  lines.push('### 3. verify:evidence（外发包自包含 · 无 raw 环境 · 票19 bullet ④）');
  lines.push('- pass: ' + evPass);
  lines.push('- 悬空引用数 = ' + evDangling + (evDangling === 0 ? '（达标）' : evDangling < 0 ? '（未执行）' : '（未达标）'));
  lines.push('- H 项（raw→包 kind 覆盖）：SKIP（无 rawTimeline，符合「无 raw 环境」语义；需 raw 时由人工/后续核对）');
  lines.push('');
  lines.push('### 4. verify:sample（抽样清单 · 票19 bullet ⑤）');
  lines.push('- T1 截图抽样 = ' + sample.screenshots.length + '（阈值 ≥' + sample.thresholds.T1 + '）');
  lines.push('- T2 struct 盲读 = ' + sample.structs.length + '（阈值 ' + sample.thresholds.T2 + '）');
  lines.push('- T3 关联链路 = ' + sample.correlationLinks.length + '（阈值 ≥' + sample.thresholds.T3 + '）');
  lines.push('- T4 视频连续性 = ' + (sample.videoContinuity ? '段数=' + sample.videoContinuity.segmentCount + ' 最大间隔=' + sample.videoContinuity.adjacentGapMaxMs + 'ms 覆盖率=' + (sample.videoContinuity.coverageRatio * 100).toFixed(1) + '% 阈值内=' + sample.videoContinuity.meetsT4 : '无视频分段'));
  lines.push('- T5 发现未交互 = ' + sample.discoveredNotInteracted.length + '（阈值 ≥' + sample.thresholds.T5 + '）');
  lines.push('- 清单落盘: `' + sample.sampleDir + '`');
  lines.push('');
  if (savedHumanSection) {
    lines.push(...savedHumanSection.replace(/> 机器 FAIL 计数 = \d+/, '> 机器 FAIL 计数 = ' + machineFail).trimEnd().split('\n'));
  } else {
    lines.push('## 二、十一条人工核验清单（**必须由人勾选，脚本不代答**）');
    lines.push('');
    lines.push('> 以下勾选框**全部留空**。截图目视 / struct 盲读 / 关联链路抽验 / 覆盖抽验四项判断只能由人做。');
    lines.push('> 每项三选一（只勾一个），DEGRADED/FAIL 须在备注写清缺口、去向与失败回指。');
    lines.push('');
    for (const it of CHECKLIST_ITEMS) {
      lines.push('### ' + it.entry + ' ' + it.title);
      lines.push('- [ ] PASS');
      lines.push('- [ ] DEGRADED（已知缺口已显式标注且写明去向：______）');
      lines.push('- [ ] FAIL（现象：______；失败回指：______）');
      lines.push('');
    }
    lines.push('## 三、抽样阈值 T1–T6（参考）');
    lines.push('');
    lines.push('| 编号 | 条目 | 阈值 |');
    lines.push('|---|---|---|');
    lines.push('| T1 | ④ 截图目视抽样 | ≥3 张（起始页 / 重要态 / 结束前最后一屏） |');
    lines.push('| T2 | ⑤ struct 盲读抽样 | 3 张 |');
    lines.push('| T3 | ⑧ 关联链路抽验 | ≥3 条真实链路 |');
    lines.push('| T4 | ⑨ 视频连续性 | 相邻段间隔 ≤1s 且覆盖会话时长 ≥90% |');
    lines.push('| T5 | ⑪ 覆盖抽验 | ≥3 项「发现未交互」 |');
    lines.push('| T6 | 全清单通过线 | 0 条 FAIL；DEGRADED ≤3 条且每条写明缺口与去向 |');
    lines.push('');
    lines.push('## 四、结论栏（**由人填写，脚本不填**）');
    lines.push('');
    lines.push('- [ ] PASS');
    lines.push('- [ ] DEGRADED');
    lines.push('- [ ] FAIL');
    lines.push('');
    lines.push('> 机器 FAIL 计数 = ' + machineFail + '；**人工四项判断未做前不得填结论**（spec §9 / 验收清单 §3 约定 1）。');
    lines.push('');
    lines.push('---');
    lines.push('STARTUP/PRE-SESSION HANG owner = 恢复半边票 02 / 根因半边 NO EXISTING OWNER（本票未处理）');
  }

  fs.writeFileSync(reportPath, lines.join('\n') + '\n', 'utf8');

  // 诚实兑现票 18 在 bundle/verify-report.json 预留的占位槽位：只填机器事实，不伪造结论
  const bundleDir = path.join(runDir, 'bundle');
  fs.mkdirSync(bundleDir, { recursive: true });
  const bundleSlot = {
    producedBy: 'ticket-19-verify-v1',
    status: 'machine-facts-only',
    ticket18Slot: { was: 'not-produced', reservedFor: 'ticket-19-verify-v1', now: 'fulfilled-with-honest-machine-facts' },
    machine: {
      archive: { pass: archive.pass, checks: archive.checks },
      sensitive: { pass: sensitive.pass, bClassHits: sensitive.bClass.hits, bClassFiles: sensitive.bClass.filesScanned, rawHits: sensitive.raw.hits, rawFiles: sensitive.raw.filesScanned },
      evidence: { pass: evPass, danglingRefs: evDangling, hSkip: true },
      sample: { counts: { screenshots: sample.screenshots.length, structs: sample.structs.length, correlationLinks: sample.correlationLinks.length, discoveredNotInteracted: sample.discoveredNotInteracted.length }, thresholds: sample.thresholds },
    },
    humanJudgments: {
      status: 'pending',
      items: CHECKLIST_ITEMS.map((i) => i.entry + ' ' + i.title),
      note: '四项判断（目视/盲读/链路/覆盖）必须由人做，脚本不代答；结论不得由脚本填写',
    },
    conclusion: null,
    note: '绝不伪造 PASS/分数/结论；结论由人填写 verification-report.md 第四节',
  };
  const bundleJson = JSON.stringify(bundleSlot, null, 1) + '\n';
  fs.writeFileSync(path.join(bundleDir, 'verify-report.json'), cleanRawPathLiterals(bundleJson), 'utf8');
  refreshBundleArchive(runDir, bundleDir);

  return reportPath;
}

/**
 * 产出 `<runId>/verification/report.md`（票19 bullet ⑥）。
 *
 * 这里是 `verifyEvidence()` 临时副本的**所有者**：副本由本函数内的 `safeEvidence()` 创建，
 * 因此也由本函数负责释放（工单 25 · 方案A · 契约 R1/R2/R3）。
 *
 * 时机：**报告写完、返回路径之后**统一 dispose（try/finally）。
 * 判据（工单 §2.2 #2）：`report.md` 中出现的 `copiedTo` 路径在报告写完后不得残留于磁盘。
 * 实测 `copiedTo` 在本文件出现 0 次（报告不写该路径），故该判据天然满足；
 * 仍在此处释放是为了保证"verify:report 跑完 ⇒ TEMP 增量归零"，不留任何例外路径。
 */
export function writeVerifyReport(runDir: string): string {
  const evidence = safeEvidence(runDir);
  try {
    return renderVerifyReport(runDir, evidence);
  } finally {
    // `{ error }` 分支没有副本可释放；dispose 幂等且不抛（R1/R2），故无需额外 try。
    if ('copiedTo' in evidence) evidence.dispose();
  }
}

/** Keep bundle/, bundle.zip, and manifest.export measurements in sync after report refresh. */
function refreshBundleArchive(runDir: string, bundleDir: string): void {
  const zipPath = path.join(runDir, 'bundle.zip');
  if (!fs.existsSync(zipPath)) return;
  const roots = [repoRoot(), runDir, path.join(repoRoot(), 'out'), os.homedir()].filter(Boolean);
  const { findings } = scanBundleDir(bundleDir, roots);
  const { bytes: zipBytes, entryCount } = writeBundleZip(bundleDir, zipPath);
  const bundleBytes = directoryBytes(bundleDir);
  const manifestPath = path.join(runDir, 'manifest.json');
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    const exportMeta = (manifest.export ?? {}) as Record<string, unknown>;
    Object.assign(exportMeta, {
      bundleBytes,
      zipBytes,
      zipEntryCount: entryCount,
      cleanliness: {
        hostAbsolutePathHits: findings.hostAbsolutePath,
        rawPathLiteralHits: findings.rawPathLiteral,
        totalHits: findings.total,
        passed: findings.total === 0,
      },
    });
    manifest.export = exportMeta;
    const serialized = JSON.stringify(manifest, null, 1) + '\n';
    if (fs.readFileSync(manifestPath, 'utf8') !== serialized) fs.writeFileSync(manifestPath, serialized, 'utf8');
  } catch {
    // A missing or malformed manifest must not make report generation fail.
  }
}

function directoryBytes(dir: string): number {
  let bytes = 0;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = fs.statSync(file);
    bytes += stat.isDirectory() ? directoryBytes(file) : stat.isFile() ? stat.size : 0;
  }
  return bytes;
}

/** Keep the human-owned checklist when machine facts are refreshed. */
function readSavedHumanSection(reportPath: string, runId: string): string | null {
  if (!fs.existsSync(reportPath)) return null;
  const existing = fs.readFileSync(reportPath, 'utf8');
  if (!existing.includes('- runId: `' + runId + '`')) return null;
  const start = existing.indexOf('## 二、十一条人工核验清单');
  return start >= 0 ? existing.slice(start) : null;
}

// ------------------------------------------------------------------ CLI

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:report] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const p = writeVerifyReport(runDir);
  console.log('[verify:report] 报告已写：' + p);
  console.log('[verify:report] bundle/verify-report.json 已诚实兑现（只含机器事实，conclusion=null）');
  process.exit(0);
}

if (require.main === module) {
  main();
}
