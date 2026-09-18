#!/usr/bin/env node
/**
 * Honesty probe: current-contract raw whose snap.mark rows reference struct/shot blobs
 * that are ABSENT on disk ("行有、文件无", ticket 07 的同族缺陷).
 * Question: does the pack label the resulting omission as a CROP POLICY (misleading)
 * or does it disclose "ref unreadable"?
 */
const fs = require('fs'), os = require('os'), path = require('path');
const SANDBOX = 'D:/development/wb-wt/rev-16e';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');
const { createManifest } = require(SANDBOX + '/dist/src/manifest.js');
const { generateRunId } = require(SANDBOX + '/dist/src/run-id.js');
const { assertEvidenceReachable } = require(SANDBOX + '/dist/src/verify/evidence-reachability.js');

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev16honest-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: 1, targetUrl: 'https://rev.local/login', tool: {}, capture: { status: 'sealed' } });

// current contract shape: ref.file — but NO blob files written at all
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: 1, recv: 1, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 2, kind: 'action.page-open', ts: 2, recv: 3, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 3, kind: 'snap.mark', ts: 4, recv: 5, page: { url: 'https://rev.local/', title: 'x' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    stable: { waitMs: 1, readyState: 'complete' },
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 }, format: 'struct-v0.1', nodes: 4, frames: 0, landmarks: 0 },
    longShot: { chunkCount: 1, chunks: [{ index: 0, ref: { file: 'blobs/shot/snap-00001-full.jpg', sha256: 'c'.repeat(8), size: 3 } }] } },
  { v: 1, seq: 4, kind: 'meta.seal', ts: 6, recv: 7, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);
const A = path.join(runDir, 'analysis');
console.log('=== page-states.ndjson (blob files absent in raw) ===');
console.log(fs.readFileSync(path.join(A, 'evidence/page-states.ndjson'), 'utf8').trim());
const evIdx = JSON.parse(fs.readFileSync(path.join(A, 'evidence/index.json'), 'utf8'));
console.log('\n=== media ===');
for (const [k, v] of Object.entries(evIdx.media)) console.log('  ' + k + ': produced=' + v.produced + ' rows=' + v.rows + ' files=' + v.files + ' policyNote=' + (v.note || '-'));
console.log('\n=== notIncluded kinds ===');
console.log('  ' + evIdx.notIncluded.map((x) => x.kind).join('\n  '));
console.log('\n=== any field mentioning missing/unreadable blob? ===');
const blob = fs.readFileSync(path.join(A, 'evidence/page-states.ndjson'), 'utf8') + fs.readFileSync(path.join(A, 'evidence/index.json'), 'utf8');
console.log('  mentions "缺失" or "unreadable" or "不可读":', /缺失|不可读|unreadable/.test(blob));
console.log('\n=== production assertion on this pack (raw provided) ===');
const r = assertEvidenceReachable(A, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
for (const c of r.checks) console.log('  [' + (c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL') + '] ' + c.name + ' :: ' + c.detail);
console.log('  overall pass = ' + r.pass);
console.log('\nrunDir=' + runDir);
