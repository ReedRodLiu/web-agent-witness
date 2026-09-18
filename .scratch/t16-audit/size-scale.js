#!/usr/bin/env node
/**
 * 50MB 软上限体积实测：合成一个「长会话」run（N 张快照 + 大截图），走真实 runOrganize，
 * 用**默认** 50MB 阈值（不注入小阈值）观察：
 *   - 证据包实测字节与构成占比；
 *   - 超过 50MB 时 size.withinCap=false + warning 提示切裁剪档（不静默截断）；
 *   - 切裁剪档（reps）后体积下降。
 * 用法: node .scratch/t16-audit/size-scale.js <N> <shotKB>
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runOrganize } = require('../../dist/src/organize/organize-cli');
const { createManifest } = require('../../dist/src/manifest');
const { generateRunId } = require('../../dist/src/run-id');

const N = Number(process.argv[2] || 260);
const SHOT_KB = Number(process.argv[3] || 220);
const BASE_TS = 1788416000000;
const URL = 'https://fixture.local/list?mobile=13800000000&token=DEMOtoken12345678';

function buildRun() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-size-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: URL, tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const shotBuf = Buffer.alloc(SHOT_KB * 1024, 0x41);
  const rows = [];
  let seq = 0;
  rows.push({ v: 1, seq: ++seq, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page: { url: URL, title: '' }, targetUrl: URL });
  for (let i = 1; i <= N; i++) {
    const sid = 'snap-' + String(i).padStart(5, '0');
    const struct = {
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: URL, title: '列表 ' + i,
      viewport: { width: 1280, height: 720 }, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'body>button#b', name: '导出' }] },
      landmarks: [], dialogOpen: 0, frames: [], meta: { visited: 1, nodes: 2, textChars: 5, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    };
    const sj = JSON.stringify(struct);
    fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', sid + '.json'), sj, 'utf8');
    const shotRel = 'blobs/shot/' + sid + '-v.png';
    fs.writeFileSync(path.join(rawDir, shotRel), shotBuf);
    if (i % 50 === 0) {
      rows.push({ v: 1, seq: ++seq, kind: 'action.click', ts: BASE_TS + i * 100 + 1, recv: BASE_TS + i * 100 + 2, page: { url: URL, title: '' }, target: { tag: 'button', name: '导出 ' + i, path: 'body>button#b' } });
    }
    rows.push({
      v: 1, seq: ++seq, kind: 'snap.mark', ts: BASE_TS + i * 100, recv: BASE_TS + i * 100 + 1, page: { url: URL, title: '列表 ' + i },
      snapshotId: sid, why: 'dom-change', important: i % 40 === 0 ? 1 : 0,
      shot: { ref: { file: shotRel, sha256: 'a'.repeat(8), size: shotBuf.length } },
      struct: { ref: { file: 'blobs/struct/' + sid + '.json', sha256: 'b'.repeat(8), size: sj.length } },
    });
  }
  rows.push({ v: 1, seq: ++seq, kind: 'meta.seal', ts: BASE_TS + N * 100 + 1000, recv: BASE_TS + N * 100 + 1001, page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1 });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

const MB = (b) => (b / 1048576).toFixed(2) + 'MB';

const runDir = buildRun();
console.log(`合成 run: ${N} 快照, 截图 ${SHOT_KB}KB/张`);

// ---- 默认档（rep-important）----
runOrganize(runDir);
let idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'index.json'), 'utf8'));
console.log('默认档 rep-important + structs=all:');
console.log('  measuredBytes=' + MB(idx.size.measuredBytes), 'softCap=' + MB(idx.size.softCapBytes), 'withinCap=' + idx.size.withinCap);
console.log('  warning=' + JSON.stringify(idx.size.warning));
console.log('  stats=' + JSON.stringify(idx.stats));
const ev = path.join(runDir, 'analysis', 'evidence');
const byMedia = {};
for (const e of fs.readdirSync(ev, { withFileTypes: true })) {
  if (e.isDirectory()) { let s = 0; for (const f of fs.readdirSync(path.join(ev, e.name))) s += fs.statSync(path.join(ev, e.name, f)).size; byMedia[e.name + '/'] = s; }
  else byMedia[e.name] = fs.statSync(path.join(ev, e.name)).size;
}
const tot = Object.values(byMedia).reduce((a, b) => a + b, 0);
for (const [k, v] of Object.entries(byMedia).sort((a, b) => b[1] - a[1])) console.log(`  ${(100 * v / tot).toFixed(1).padStart(5)}%  ${MB(v).padStart(9)}  ${k}`);

// ---- 极限裁剪档（reps）----
runOrganize(runDir, { evidence: { shots: 'reps', structs: 'reps' } });
idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'index.json'), 'utf8'));
console.log('极限裁剪档 reps + structs=reps:');
console.log('  measuredBytes=' + MB(idx.size.measuredBytes), 'withinCap=' + idx.size.withinCap, 'screenshots=' + (idx.media['screenshots/'].files) + ' structs=' + (idx.media['structs/'].files));
