// .scratch/t20-p1/probe.mjs — 票 20 P-1 最小因果探针（确定性复现回路）
//
// 用**生产真实类**：TimelineWriter + SessionBoot + SnapshotCapture；只把 Playwright `Page` 换成桩，
// 以便把「snap.mark 行在首行 meta.session 落盘之前发出」这一条件**确定性地**摆出来。
//
// sink 实现 = 逐行复刻 dist/src/capture/capture-child.js 的 `emitRowWithSeq`（返回 number | null）：
//   SessionBoot.emitRow 在首行落盘前把行入缓冲 → 同步拿不到 seq → 返回 null。
//   旧实现（gate=off）：snapshot.ts 把 null 当作「行未落盘」→ 清掉截图/结构文件 + 记 fail 决策；
//                       而该行随后在 ensureSessionRow 补写里**真的落盘**了 → 时间线留下断链引用。
//   修复后（gate=on） ：SnapshotCapture 在发出前 `awaitSessionRow()` 等首行门 → seq 必定可确定。
//
// 用法: node .scratch/t20-p1/probe.mjs --gate=off|on [--n=6]
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const repo = process.cwd();

const { TimelineWriter } = require(path.join(repo, 'dist/src/timeline/writer.js'));
const { SessionBoot } = require(path.join(repo, 'dist/src/timeline/session-boot.js'));
const { SnapshotCapture } = require(path.join(repo, 'dist/src/capture/snapshot.js'));
const { loadParams } = require(path.join(repo, 'dist/src/capture/params.js'));

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.replace(/^--/, '').split('=')));
const GATE = args.gate || 'off';
const N = Number(args.n || 1);
const PAGE_URL = 'https://probe.local/app';

/** 桩 Page：只实现快照通道真正会用到的方法；evaluate 按函数源码特征分派（不执行真实页内代码）。 */
function makeStubPage(url) {
  const handlers = new Map();
  const mainFrame = { url: () => url, parentFrame: () => null, evaluate: async () => ({}) };
  return {
    url() { return url; },
    async title() { return 'PROBE'; },
    isClosed() { return false; },
    mainFrame() { return mainFrame; },
    frames() { return [mainFrame]; },
    viewportSize() { return { width: 1280, height: 720 }; },
    on(ev, cb) { if (!handlers.has(ev)) handlers.set(ev, []); handlers.get(ev).push(cb); },
    async screenshot(opts) {
      fs.writeFileSync(opts.path, Buffer.from('PROBE-PNG-' + url + '\n', 'utf8'));
      return Buffer.from('PROBE-PNG');
    },
    async evaluate(fn) {
      const src = typeof fn === 'function' ? fn.toString() : '';
      if (/readyState/.test(src)) return 'complete';
      if (/__acSnapState/.test(src)) return null;
      if (/tokens/.test(src)) return { tokens: [], nodes: 0, total: 0, truncated: false };
      if (/items/.test(src)) return { items: [], nodes: 0, total: 0, truncated: false };
      if (/innerWidth/.test(src)) return { width: 1280, height: 720 };
      return { tree: { tag: 'body', kids: [] }, landmarks: [], dialogOpen: 0, meta: { nodes: 1, budgetHit: 0, truncated: false } };
    },
  };
}

/** 逐行复刻 capture-child.js:397-417 + 805-814 的组合：SessionBoot.onRowWritten → seqCapture → 返回 seq。 */
function makeEmitRowWithSeqAndBoot(writer) {
  let seqCapture = null;
  const boot = new SessionBoot(writer, {
    onWarn: () => {},
    onRowWritten: (_input, row) => {
      if (seqCapture) seqCapture(row);
    },
  });
  const emitRowWithSeq = (input) => {
    let seq = null;
    seqCapture = (row) => { seq = row.seq; };
    try { boot.emitRow(input); } finally { seqCapture = null; }
    return seq;
  };
  return { boot, emitRowWithSeq };
}

async function oneRun(i) {
  // 产物落 OS 临时目录：本机宿主对「非临时目录」的 fs.rmSync 有按轮次的批量删除闸门
  // （node-safe-delete-shim；临时目录路径整条豁免），落 tmpdir 才能观察到产品真实的清理行为。
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-p1-probe-' + GATE + '-'));
  const runDir = path.join(base, 'run-' + String(i).padStart(2, '0'));
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  const writer = new TimelineWriter(rawDir);
  const { boot, emitRowWithSeq: emit } = makeEmitRowWithSeqAndBoot(writer);

  const stub = makeStubPage(PAGE_URL);
  const snapshot = new SnapshotCapture(
    { emit },
    {
      params: loadParams().params.snapshot,
      rawDir,
      runId: 'probe',
      structParams: {},
      onWarn: () => {},
      onLog: (m) => console.log('  [snap]' + m),
      isActivePage: () => true,
      isFinalizing: () => false,
      ...(GATE === 'on' ? { awaitSessionRow: () => boot.whenSessionRowWritten() } : {}),
    },
  );
  snapshot.wire(stub);

  // ① 在首行 meta.session 落盘**之前**发一条 snap.mark（submit-before = 立即拍照，enter 稳定窗口）
  snapshot.submitBefore({ page: { url: PAGE_URL } });

  if (GATE === 'on') {
    // 修复后：先让 fireSnapshot 走到「等首行门」，再开首行门，最后等它把行发出
    await new Promise((r) => setTimeout(r, 80));
    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: PAGE_URL } }, { fromFinalize: false });
    await new Promise((r) => setTimeout(r, 120));
  } else {
    await new Promise((r) => setTimeout(r, 80));
    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: PAGE_URL } }, { fromFinalize: false });
  }

  snapshot.flush();
  writer.seal('probe');

  const lines = fs.readFileSync(path.join(rawDir, 'timeline.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const marks = lines.filter((r) => r.kind === 'snap.mark');
  const ledger = JSON.parse(fs.readFileSync(path.join(rawDir, 'meta', 'snapshots.json'), 'utf8'));
  let dangling = 0;
  const detail = [];
  for (const m of marks) {
    for (const ref of [m.shot && m.shot.ref, m.struct && m.struct.ref].filter(Boolean)) {
      if (!fs.existsSync(path.join(rawDir, ref.file))) { dangling++; detail.push({ seq: m.seq, file: ref.file }); }
    }
  }
  const decisions = ledger.decisions || [];
  return {
    run: i,
    firstRowSeq: lines[0] ? lines[0].seq : null,
    firstRowKind: lines[0] ? lines[0].kind : null,
    totalRows: lines.length,
    snapMarkRows: marks.length,
    snapMarkSeqs: marks.map((m) => m.seq),
    danglingRefs: dangling,
    danglingDetail: detail,
    ledgerKept: decisions.filter((d) => d.decision === 'keep' || d.decision === 'keep-important').length,
    ledgerFail: decisions.filter((d) => d.decision === 'fail').length,
    ledgerErrors: decisions.filter((d) => d.error).map((d) => String(d.error).slice(0, 60)),
  };
}

const results = [];
for (let i = 1; i <= N; i++) results.push(await oneRun(i));
const tally = {
  gate: GATE,
  runs: results.length,
  runsWithDanglingRefs: results.filter((r) => r.danglingRefs > 0).length,
  totalDanglingRefs: results.reduce((a, r) => a + r.danglingRefs, 0),
  runsWithSnapMarkRow: results.filter((r) => r.snapMarkRows > 0).length,
  ledgerFailTotal: results.reduce((a, r) => a + r.ledgerFail, 0),
  ledgerKeptTotal: results.reduce((a, r) => a + r.ledgerKept, 0),
};
const doc = { TALLY: tally, results };
console.log(JSON.stringify(doc, null, 1));
const outFile = path.join(repo, '.scratch', 't20-p1', 'logs', 'probe-gate-' + GATE + '.json');
fs.writeFileSync(outFile, JSON.stringify(doc, null, 1));
console.log('written: ' + outFile);
