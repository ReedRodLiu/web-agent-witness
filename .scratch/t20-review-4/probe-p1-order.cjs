/**
 * 独立探针：复刻 tests/snapshot-settlement.test.ts 的 runFirstRowRace(true)，
 * 但加密集时序日志，定位「带首行门仍然出现断链」的触发次序。
 * 只读使用 dist/ 产物；不修改任何 src/tests。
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
  let evalImpl = () => ({ lastSig: Date.now(), lastAny: Date.now(), lastLongTask: Date.now() });
  let shotImpl = async () => { throw new Error('stub 不应触发截图'); };
  const page = {
    url: () => url,
    title: async () => 'STUB-TITLE',
    isClosed: () => closed,
    frames: () => [],
    evaluate: async () => evalImpl(),
    on: (event, cb) => { (handlers[event] = handlers[event] || []).push(cb); },
    screenshot: async (opts) => shotImpl(opts),
  };
  return {
    page,
    fire(e) { for (const cb of handlers[e] || []) cb(); },
    setShot(fn) { shotImpl = fn; },
  };
}

function makeBootSink(writer) {
  let seqCapture = null;
  const boot = new SessionBoot(writer, {
    onWarn: (m) => log('  [boot.warn]', m),
    onRowWritten: (_input, row) => { if (seqCapture) seqCapture(row); },
  });
  const rawEmit = boot.emitRow.bind(boot);
  boot.emitRow = (input) => {
    const before = writer.bufferedCount !== undefined ? undefined : undefined;
    const r = rawEmit(input);
    log('  [boot.emitRow] kind=' + String(input && input.kind) + ' → ' + r + ' (written=' + boot.sessionRowWritten + ', sealed=' + writer.isSealed + ', buffered=' + boot.bufferedCount + ')');
    return r;
  };
  const rawEnsure = boot.ensureSessionRow.bind(boot);
  boot.ensureSessionRow = (input, opts) => {
    log('  [boot.ensureSessionRow] called (bufferedBefore=' + boot.bufferedCount + ')');
    const r = rawEnsure(input, opts);
    log('  [boot.ensureSessionRow] returned', JSON.stringify(r), '(bufferedAfter=' + boot.bufferedCount + ')');
    return r;
  };
  const rawGate = boot.whenSessionRowWritten.bind(boot);
  boot.whenSessionRowWritten = () => {
    log('  [boot.whenSessionRowWritten] requested');
    return rawGate().then(() => { log('  [boot.whenSessionRowWritten] RESOLVED'); });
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
    const shot = r.shot;
    if (shot && shot.ref && shot.ref.file) refs.push(shot.ref.file);
    const st = r.struct;
    if (st && st.ref && st.ref.file) refs.push(st.ref.file);
    for (const f of refs) if (!fs.existsSync(path.join(rawDir, f))) out.push({ seq: Number(r.seq), file: f });
  }
  return out;
}

async function runFirstRowRace(withGate) {
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-p1-probe-'));
  log('rawDir =', rawDir);
  const writer = new TimelineWriter(rawDir);
  const { boot, emit } = makeBootSink(writer);
  const stub = makePageStub('https://p1.internal/app');
  stub.setShot(async (o) => { fs.writeFileSync(o.path, Buffer.from('P1-PNG')); log('  [shot] written', path.basename(o.path)); });
  const cap = new SnapshotCapture({ emit }, {
    params: FROZEN_PARAMS.snapshot,
    rawDir,
    structEnabled: false,
    ...(withGate ? { awaitSessionRow: () => boot.whenSessionRowWritten() } : {}),
  });
  cap.wire(stub.page);
  log('① cap.submitBefore()');
  cap.submitBefore({ page: { url: 'https://p1.internal/app' } });
  await wait(30);
  log('② boot.ensureSessionRow()');
  boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: 'https://p1.internal/app' } });
  await wait(80);
  log('③ cap.flush()');
  cap.flush();
  log('④ writer.seal()');
  writer.seal('p1-test');
  const rows = readTimelineRows(rawDir);
  const marks = rows.filter((r) => r.kind === 'snap.mark');
  const dang = danglingSnapRefs(rawDir);
  log('rows =', rows.map((r) => r.seq + ':' + r.kind).join(', '));
  log('snap.mark count =', marks.length, 'dangling =', JSON.stringify(dang));
  return { rawDir, marks: marks.length, dangling: dang.length, detail: dang };
}

(async () => {
  const withGate = process.argv[2] !== 'nogate';
  const n = Number(process.argv[3] || 6);
  let dang = 0, noMark = 0;
  for (let i = 0; i < n; i++) {
    log('############ run ' + (i + 1) + ' withGate=' + withGate);
    const r = await runFirstRowRace(withGate);
    if (r.dangling > 0) dang++;
    if (r.marks === 0) noMark++;
  }
  log('TALLY danglingRuns=' + dang + '/' + n + ' noMarkRuns=' + noMark + '/' + n);
  process.exit(0);
})();
