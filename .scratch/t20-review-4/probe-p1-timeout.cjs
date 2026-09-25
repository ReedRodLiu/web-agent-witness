/**
 * 第四轮复审 · P-1 超时路径直接实证（只读使用 dist/，不改 src/tests）。
 *
 * 问题：`SnapshotCapture` 在发出 `snap.mark` 前 `waitBounded(awaitSessionRow(), 20_000)`。
 *   - 若首行门在 20s 内打开 → 行直写、seq 可确定（正常路径）；
 *   - 若**超时**（首行门 20s 未开）→ 源码注释说「最坏退化为既有行为（行被丢弃 → 清理 → fail，
 *     档案仍自洽，不会产生断链引用）」。
 *
 * 本探针不修改 cap，而是给一个**永不 resolve** 的 awaitSessionRow（= 首行门永远不开），
 * 于是必然走满 20s cap，可直接观测超时路径的真实后果。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FROZEN_PARAMS } = require('../../dist/src/capture/params.js');
const { SnapshotCapture } = require('../../dist/src/capture/snapshot.js');
const { TimelineWriter, readTimelineRows } = require('../../dist/src/timeline/writer.js');
const { SessionBoot } = require('../../dist/src/timeline/session-boot.js');

const T0 = Date.now();
const log = (...a) => console.log('[' + String(Date.now() - T0).padStart(6, ' ') + 'ms]', ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function makePageStub(url) {
  const handlers = {};
  let closed = false;
  let shotImpl = async () => {
    throw new Error('stub 不应触发截图');
  };
  const page = {
    url: () => url,
    title: async () => 'STUB-TITLE',
    isClosed: () => closed,
    frames: () => [],
    evaluate: async () => ({ lastSig: Date.now(), lastAny: Date.now(), lastLongTask: Date.now() }),
    on: (e, cb) => {
      (handlers[e] = handlers[e] || []).push(cb);
    },
    screenshot: async (o) => shotImpl(o),
  };
  return { page, setShot(fn) { shotImpl = fn; } };
}

function makeBootSink(writer) {
  let seqCapture = null;
  const boot = new SessionBoot(writer, {
    onWarn: (m) => log('  [boot.warn]', m),
    onRowWritten: (_i, row) => {
      if (seqCapture) seqCapture(row);
    },
  });
  const rawEmit = boot.emitRow.bind(boot);
  boot.emitRow = (input) => {
    const r = rawEmit(input);
    log('  [boot.emitRow] ' + input.kind + ' → ' + r + ' (written=' + boot.sessionRowWritten + ', sealed=' + writer.isSealed + ', buffered=' + boot.bufferedCount + ')');
    return r;
  };
  const rawEnsure = boot.ensureSessionRow.bind(boot);
  boot.ensureSessionRow = (i, o) => {
    const r = rawEnsure(i, o);
    log('  [boot.ensureSessionRow] →', JSON.stringify(r), '(bufferedAfter=' + boot.bufferedCount + ')');
    return r;
  };
  return {
    boot,
    emit(input) {
      let seq = null;
      seqCapture = (row) => { seq = row.seq; };
      try { boot.emitRow(input); } finally { seqCapture = null; }
      log('  [sink.emit] returned seq=' + seq);
      return seq;
    },
  };
}

function danglingSnapRefs(rawDir) {
  const out = [];
  for (const r of readTimelineRows(rawDir)) {
    if (r.kind !== 'snap.mark') continue;
    const refs = [];
    if (r.shot && r.shot.ref && r.shot.ref.file) refs.push(r.shot.ref.file);
    if (r.struct && r.struct.ref && r.struct.ref.file) refs.push(r.struct.ref.file);
    for (const f of refs) if (!fs.existsSync(path.join(rawDir, f))) out.push({ seq: Number(r.seq), file: f });
  }
  return out;
}

(async () => {
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-p1-timeout-'));
  log('rawDir =', rawDir);
  const writer = new TimelineWriter(rawDir);
  const { boot, emit } = makeBootSink(writer);
  const stub = makePageStub('https://p1.internal/app');
  stub.setShot(async (o) => { fs.writeFileSync(o.path, Buffer.from('P1-PNG')); log('  [shot] written', path.basename(o.path)); });
  const cap = new SnapshotCapture({ emit }, {
    params: FROZEN_PARAMS.snapshot,
    rawDir,
    structEnabled: false,
    // 永不 resolve ⇒ 必然走满 FIRST_ROW_GATE_WAIT_CAP_MS（20s）⇒ 直接观测超时路径
    awaitSessionRow: () => new Promise(() => {}),
  });
  cap.wire(stub.page);

  log('① cap.submitBefore()（首行尚未落盘）');
  cap.submitBefore({ page: { url: 'https://p1.internal/app' } });
  log('   —— 等 21s，让 waitBounded 的 20s cap 真实耗尽 ——');
  await wait(21000);
  log('② 首行门（迟到的）ensureSessionRow()');
  boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: 'https://p1.internal/app' } });
  await wait(120);
  log('③ cap.flush()');
  cap.flush();
  log('④ writer.seal()');
  writer.seal('p1-timeout');
  await wait(50);

  const rows = readTimelineRows(rawDir);
  const marks = rows.filter((r) => r.kind === 'snap.mark');
  const dang = danglingSnapRefs(rawDir);
  let ledger = null;
  try { ledger = JSON.parse(fs.readFileSync(path.join(rawDir, 'meta', 'snapshots.json'), 'utf8')); } catch { /* absent */ }
  const dec = (ledger && ledger.decisions) || [];
  log('rows =', rows.map((r) => r.seq + ':' + r.kind).join(', '));
  log('snap.mark count =', marks.length, 'dangling =', JSON.stringify(dang));
  log('ledger =', JSON.stringify({ kept: dec.filter((d) => d.decision === 'keep').length, fail: dec.filter((d) => d.decision === 'fail').length, errors: dec.map((d) => String(d.error || d.skipReason || '').slice(0, 70)) }));
  console.log(JSON.stringify({ RESULT: { marks: marks.length, dangling: dang.length, detail: dang, kept: dec.filter((d) => d.decision === 'keep').length, fail: dec.filter((d) => d.decision === 'fail').length } }));
  process.exit(0);
})();
