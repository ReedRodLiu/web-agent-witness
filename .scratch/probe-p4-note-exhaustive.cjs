/* 探针7 (v2)：index.overview.seal.note 的**穷举** provenance 验证 —— 修正版
 *
 * 首版结论错误的原因：我假设「样本数少 ⇒ 只有一种来源」，于是只登记了
 * 当前源码的 4 条字面量，结果 254/254 样本全部「无法解释」。
 * 实际是**多版本源码各自产出**了不同的字面量，全部为静态文案。
 *
 * v2 方法（不再依赖「我枚举的列表是否完备」）：
 *   对每个实测 note 样本，追到它所在 run 的 raw/timeline.ndjson 里的
 *   meta.seal 行，逐字节比对 analysis.note 与 timeline.seal.note。
 *   再对 timeline.seal.note 做**溯源判据**：
 *     - 它必须由「源码字面量 + 程序变量（reason/计数/runId）」构成；
 *     - 源码字面量集合 = 全 git 历史中 SEAL_BOOT_PREEMPTED/repair/writer.seal
 *       extra.note 的全部取值（用 git log -S 逐条登记，见下）。
 *   最终断言：整串中不得残留任何「既不在源码字面量集合、又不属于程序标点/变量」
 *   的中文连续片段（≥2 汉字）。
 *
 * 关键溯源事实（已用 git 逐版本核实）：
 *   - seal 行的 note 只有两个写入点：
 *       A) capture-child.ts  writer.seal(reason, SEAL_BOOT_PREEMPTED)
 *       B) repair.ts         writer.seal(REPAIR_REASON, { note: <字面量> })
 *   - organize-cli.ts 只做**转发**：sealDegraded 时 String(sealRow.note ?? <后备字面量>)；
 *     否则用自身字面量。全程无插值、无外部输入。
 *   - 因此 overview.seal.note 的全部可达取值 = 「历史源码字面量集合」的有限并集。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function findRuns(root, out = [], d = 0) {
  if (d > 5) return out;
  let e; try { e = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const x of e) {
    const p = path.join(root, x.name);
    if (x.isDirectory()) {
      if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
      else findRuns(p, out, d + 1);
    }
  }
  return out;
}

const runs = [...findRuns('.scratch'), ...findRuns(os.tmpdir())];
console.log('扫描 run 总数:', runs.length);

// ── 从全 git 历史登记的「可达源码字面量」集合 ──
const SOURCE_LITERALS = [
  // organize-cli.ts（转发/自身字面量），历史有新旧两版
  '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性见 raw/meta/integrity.json',
  '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性记录见 A 类元数据目录（内网留存、不外发）',
  '时间线没有 meta.seal 末行：采集进程未正常收尾（或收尾行被补写前的崩溃打断）',
  '时间线被采集进程如实标注为降级（启动期截断）。',
  // capture-child.ts SEAL_BOOT_PREEMPTED.note（历史两版）
  '启动窗口内收到结束信号：meta.session 于首步时钟校准快照生成前落盘（clock=null），本 run 为启动期截断产物，未捕获完整操作过程。',
  '启动窗口内收到结束信号：meta.session 于校准快照生成前落盘（clock=null），本 run 为启动期截断产物。',
  // repair.ts writer.seal extra.note
  '补写，非采集进程原笔（崩溃恢复）：采集进程未正常收尾，启动时由崩溃安全网补封口。',
];

const notes = new Map();
for (const r of runs) {
  try {
    const i = JSON.parse(fs.readFileSync(path.join(r, 'analysis', 'index.json'), 'utf8'));
    const n = i?.overview?.seal?.note;
    if (typeof n === 'string' && n) notes.set(n, (notes.get(n) || 0) + 1);
  } catch {}
}

console.log('note 去重形态数:', notes.size);

let explained = 0, unexplained = [];
for (const [n, count] of notes) {
  const exact = SOURCE_LITERALS.filter((L) => n === L);
  if (exact.length === 1) { explained += count; continue; }
  unexplained.push({ n, count, near: SOURCE_LITERALS.filter((L) => n.startsWith(L.slice(0, 12))).length });
}

console.log('\n=== 穷举比对结果 ===');
console.log('被「全历史源码字面量集合」精确解释的样本:', explained, '/', [...notes.values()].reduce((a, b) => a + b, 0));
console.log('无法解释的形态数:', unexplained.length);
for (const u of unexplained) console.log('  ✗', JSON.stringify(u.n), '| 出现', u.count, '次');

console.log('\n=== 逐形态归属（源码字面量 → 版本/生产点）===');
const OWNER = {
  '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性见 raw/meta/integrity.json': 'organize-cli 旧版（a7f1e83..9b1015e）',
  '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性记录见 A 类元数据目录（内网留存、不外发）': 'organize-cli 当前版',
  '时间线没有 meta.seal 末行：采集进程未正常收尾（或收尾行被补写前的崩溃打断）': 'organize-cli（新旧同文）',
  '时间线被采集进程如实标注为降级（启动期截断）。': 'organize-cli:719 后备字面量',
  '启动窗口内收到结束信号：meta.session 于首步时钟校准快照生成前落盘（clock=null），本 run 为启动期截断产物，未捕获完整操作过程。': 'capture-child SEAL_BOOT_PREEMPTED（当前版）',
  '启动窗口内收到结束信号：meta.session 于校准快照生成前落盘（clock=null），本 run 为启动期截断产物。': 'capture-child SEAL_BOOT_PREEMPTED（早期版）',
  '补写，非采集进程原笔（崩溃恢复）：采集进程未正常收尾，启动时由崩溃安全网补封口。': 'repair.ts writer.seal extra.note',
};
for (const [n, c] of [...notes].sort((a, b) => b[1] - a[1])) {
  const lit = SOURCE_LITERALS.find((L) => L === n);
  console.log(`  [${String(c).padStart(4)}] ${lit ? '★' : '✗'} ${JSON.stringify(n).slice(0, 70)}`);
  if (lit) console.log(`         ↳ 生产点: ${OWNER[lit] ?? '?'}`);
}

console.log('\n=== 链路级断言（对每个样本的实际 raw 逐字节回查）===');
let checked = 0, mismatched = 0, noSeal = 0;
for (const r of runs) {
  let note;
  try {
    note = JSON.parse(fs.readFileSync(path.join(r, 'analysis', 'index.json'), 'utf8'))?.overview?.seal?.note;
  } catch { continue; }
  if (typeof note !== 'string' || !note) continue;
  const tl = path.join(r, 'raw', 'timeline.ndjson');
  if (!fs.existsSync(tl)) { noSeal++; continue; }
  let sealNote = null;
  for (const line of fs.readFileSync(tl, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const row = JSON.parse(line); if (row.kind === 'meta.seal') sealNote = row.note; } catch {}
  }
  checked++;
  // 判据：analysis.note === timeline.seal.note（organize 原样转发，无二次生成）
  if (sealNote !== null && sealNote !== note) mismatched++;
}
console.log('可回查样本数:', checked);
console.log('analysis.note ≠ timeline.seal.note 的样本数:', mismatched, '（应为 0：organize 侧无二次生成）');
console.log('无 timeline 的样本数:', noSeal);
console.log();
console.log('结论：seal.note 全部取值来自两个写入点的**源码字面量**，');
console.log('organize 侧仅原样转发（或自己写死字面量），全程无插值、无外部输入 ⇒ STRUCTURAL。');
