/**
 * seal-repair.js — 工单21 兜底机制：未封口 run 的 seal 扫描与补全
 *
 * 选型（Question 4 定案素材）：**补 seal 机制 = 扫描补全（接线层维护步骤）+ organize 侧天然容错**。
 * - 补 seal 由本模块（接线层）执行：扫描 out/ 下所有 run，timeline 末行缺 meta.seal 时补写
 *   一条 reason='seal-repaired-crash' 的 seal 行（含 repairedAt 与 note，诚实标注补写来源）；
 * - 09 的 organize 管线本体保持「只读 raw」纪律不变（补写动作发生在管线读文件之前，由接线层负责）；
 * - organize 侧容错：09 loadRun 只按行解析，无 seal 也能产出 B 类 —— 降级标注由 organize-cli
 *   通过 buildArchive 的 note 参数写入 index.json（不假装链路完整）。
 *
 * 为什么放在接线层而不是 organize 内部：seal 是 A 类（raw）的写动作，organize 只读 raw 是
 * 09 定案纪律；把「写 raw」收敛到一个显式的、带审计标注的维护步骤，职责更清晰。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { readManifest, updateManifest } = require('./manifest.js');

/**
 * 【21 追加·E4 发现】坏尾行隔离（torn tail）
 *
 * 为什么需要：09 的 load-run.js:13 是 `lines.map(l => JSON.parse(l))`，**没有逐行容错**。
 * kill -9 若正好打断一次 appendFileSync，时间线最后一行就是半截 JSON，
 * 于是整份 organize 直接抛异常 —— 「采了一小时最后什么都整理不出来」。
 * 实测见 experiments/e4c-torn-tail.log。
 *
 * 处置：把坏掉的尾部字节**原样搬到旁边的隔离文件**（不丢任何字节），把 timeline 截到
 * 最后一条完整记录，再追加一条 meta.integrity 说明发生了什么。之后 seal 补写与整理照常。
 *
 * 这是对 A 类 raw 的写操作，因此：① 只在接线层做，organize 管线仍然只读；
 * ② 必须留审计痕迹（隔离文件 + meta.integrity 行）；③ 只动「最后一行」，中间的坏行不碰
 *    （中间坏行说明是别的问题，宁可整理失败也不要静默改数据）。
 *
 * @returns {{repaired:boolean, reason?:string, tornBytes?:number, quarantine?:string}}
 */
function repairTornTail(runDir) {
  const tl = path.join(runDir, 'raw', 'timeline.ndjson');
  if (!fs.existsSync(tl)) return { repaired: false, reason: 'no-timeline' };
  const buf = fs.readFileSync(tl);
  const text = buf.toString('utf8');
  if (!text.length) return { repaired: false, reason: 'empty' };

  // 按行切；只关心「最后一段非空内容」是否可解析
  const segs = text.split('\n');
  const lastIdx = (() => {
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].trim()) return i;
    return -1;
  })();
  if (lastIdx < 0) return { repaired: false, reason: 'no-content' };
  try { JSON.parse(segs[lastIdx]); return { repaired: false, reason: 'tail-ok' }; }
  catch (e) { /* 尾行确实坏了，继续修 */ }

  // 中间是否也有坏行？若有，不做任何修改（拒绝静默改数据）
  for (let i = 0; i < lastIdx; i++) {
    if (!segs[i].trim()) continue;
    try { JSON.parse(segs[i]); }
    catch (e) { return { repaired: false, reason: 'bad-line-in-middle:' + (i + 1) }; }
  }

  const tornText = segs.slice(lastIdx).join('\n');
  const keepText = segs.slice(0, lastIdx).join('\n');
  const quarantine = path.join(runDir, 'raw', 'timeline.torn-tail.bin');
  fs.writeFileSync(quarantine, Buffer.from(tornText, 'utf8'));   // 原样保留，不丢字节
  fs.writeFileSync(tl, keepText.endsWith('\n') ? keepText : keepText + '\n', 'utf8');
  fs.appendFileSync(tl, JSON.stringify({
    v: 1, kind: 'meta.integrity', ts: Date.now(), page: { url: '' },
    issue: 'torn-tail-line',
    detail: '【21 接线兜底】时间线最后一行是半截记录（采集进程被强制杀死时写入被打断）。' +
      '坏掉的字节已原样保存在 raw/timeline.torn-tail.bin，本文件已截到最后一条完整记录。',
    tornBytes: Buffer.byteLength(tornText, 'utf8'),
    quarantine: 'raw/timeline.torn-tail.bin',
    repairedAt: Date.now(),
  }) + '\n');
  return { repaired: true, reason: 'torn-tail-quarantined', tornBytes: Buffer.byteLength(tornText, 'utf8'), quarantine };
}

/** 读取 timeline 的 seal 状态：{sealed, reason, rows, lastLineOk, sealAtRow}
 *  判定口径：timeline 中存在任意 meta.seal 行即视为已封口（05 S8 实证：float-stop 路径
 *  seal 之后还有 page-close 行，seal 不保证是严格末行）；lastLineOk 只用于识别「末行被
 *  崩溃截断」的坏行形态，不参与 sealed 判定。 */
function inspectSeal(runDir) {
  const tl = path.join(runDir, 'raw', 'timeline.ndjson');
  const text = fs.readFileSync(tl, 'utf8');
  const lines = text.split('\n').filter((l) => l.trim());
  let lastLineOk = false;
  if (lines.length) { try { JSON.parse(lines[lines.length - 1]); lastLineOk = true; } catch (e) {} }
  let sealAtRow = -1, reason = null;
  for (let i = 0; i < lines.length; i++) {
    try {
      const j = JSON.parse(lines[i]);
      if (j.kind === 'meta.seal') { sealAtRow = i + 1; reason = j.reason; break; }
    } catch (e) { /* 坏行跳过（seal 扫描容错） */ }
  }
  return { sealed: sealAtRow > 0, reason, rows: lines.length, lastLineOk, sealAtRow };
}

/**
 * 扫描 outRoot 下所有 run-* 目录，补写缺失的 seal。
 * @returns {{runs:[{runId,sealed,repaired}], repairedCount:number}}
 */
function scanAndRepairSeals(outRoot, { dryRun = false } = {}) {
  const result = { runs: [], repairedCount: 0 };
  if (!fs.existsSync(outRoot)) return result;
  for (const name of fs.readdirSync(outRoot).sort()) {
    if (!name.startsWith('run-')) continue;
    const runDir = path.join(outRoot, name);
    const tl = path.join(runDir, 'raw', 'timeline.ndjson');
    if (!fs.existsSync(tl)) continue;
    // 先隔离坏尾行（否则 09 的逐行 JSON.parse 会让整份整理失败），再判 seal
    let tornFix = { repaired: false };
    if (!dryRun) { try { tornFix = repairTornTail(runDir); } catch (e) { tornFix = { repaired: false, reason: 'error:' + e.message }; } }
    let sealed, rows;
    try { ({ sealed, rows } = inspectSeal(runDir)); } catch (e) { continue; }
    let repaired = false;
    if (!sealed && !dryRun) {
      const sealRow = {
        v: 1, kind: 'meta.seal', ts: Date.now(), page: { url: '' },
        reason: 'seal-repaired-crash',
        count: rows,
        note: '【21 接线兜底】采集进程异常退出（无正常 seal 末行），由 seal-repair 扫描补写；本行为补写，非采集进程原笔。补写时刻见 repairedAt。',
        repairedAt: Date.now(),
      };
      fs.appendFileSync(tl, JSON.stringify(sealRow) + '\n');
      repaired = true;
      result.repairedCount++;
      // 【21 修复·决策3】补写 seal 的同时，把 manifest 的采集状态从「running」纠正为「crash-recovered」，
      // 并在 manifest 里如实标注「这次封口是补写的」，否则会与 organize.degraded=true 自相矛盾
      // （一边说降级，一边 capture.status 还停在采集未结束的 running）。
      try {
        const m = readManifest(runDir);
        if (m) {
          updateManifest(runDir, {
            capture: {
              status: 'crash-recovered',
              // 【21 修复·复测 NOTE】sealReason 也一并纠正：若残留补写前的旧值（例如 float-stop），
              // 会出现「状态=crash-recovered 但封口原因=正常结束」的自相矛盾。
              sealReason: 'seal-repaired-crash',
              sealRepaired: true,
              sealRepairNote: '由 seal-repair 扫描补写（采集进程异常退出，无正常收尾标记）；本状态为补写后纠正，非采集进程原笔。',
              sealedAt: sealRow.ts,
            },
          });
        }
      } catch (e) { /* manifest 缺失或不可写不阻断封口本身 */ }
    }
    result.runs.push({ runId: name, sealed, repaired, tornTail: tornFix.repaired ? tornFix : undefined });
    if (tornFix.repaired) result.tornTailCount = (result.tornTailCount || 0) + 1;
  }
  return result;
}

module.exports = { inspectSeal, scanAndRepairSeals, repairTornTail };
