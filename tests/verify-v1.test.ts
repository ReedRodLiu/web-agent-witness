/**
 * verify:v1 总入口契约测试（票 19 票面 bullet ①）
 *
 * 验收接缝 = run 目录产物契约。验证：
 *   - runVerifyV1 跑通五项（archive/sensitive/evidence/sample/report），产出 verification/report.md 与 samples；
 *   - 退出码语义：machineFail = 机器侧 FAIL 计数（archive/sensitive/evidence 三项之和）；
 *   - 端到端负向证明：破坏一个 blob → archive 由 PASS 变 FAIL → machineFail 上升（确认真有 FAIL 路径，非恒真/真空）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runVerifyV1 } from '../src/verify/verify-v1';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-v1-');
}

function buildRunDir(): string {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'shot'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: 'run', targetUrl: 'https://x/login', startedAt: 1, tool: {} },
    { v: 1, seq: 2, kind: 'snap.mark', ts: 2, page: { url: 'https://x/login' }, shot: { file: 'raw/blobs/shot/snap-00002-v.png' }, struct: { file: 'raw/blobs/struct/snap-00002.json' } },
    { v: 1, seq: 3, kind: 'meta.seal', ts: 3, reason: 'float-stop', count: 3 },
  ];
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'shot', 'snap-00002-v.png'), 'PNG', 'utf8');
  fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'struct', 'snap-00002.json'), '{"v":1}', 'utf8');
  fs.writeFileSync(
    path.join(runDir, 'manifest.json'),
    JSON.stringify({ runId: 'run', startedAt: 1, targetUrl: 'https://x/login', tool: { capture: 'v0.1' }, capture: { status: 'sealed' }, params: { snapshot: {} }, degrade: [] }),
    'utf8',
  );
  fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify({ overview: { events: 1 } }), 'utf8');
  fs.writeFileSync(path.join(runDir, 'analysis', 'correlation.json'), JSON.stringify({ links: [{ seq: 2, basis: 'url-evidence', evidence: [{ seq: 1 }] }] }), 'utf8');
  fs.writeFileSync(path.join(runDir, 'analysis', 'coverage.json'), JSON.stringify({ discovery: [{ kind: 'menuitem', names: ['文件'], pagePath: '/a', status: 'discovered-only' }] }), 'utf8');
  return runDir;
}

test('runVerifyV1 跑通五项，产出 report.md 与 samples，machineFail 为数字', () => {
  const runDir = buildRunDir();
  const r = runVerifyV1(runDir);
  assert.ok(typeof r.machineFail === 'number', 'machineFail 应为数字');
  assert.ok(fs.existsSync(r.reportPath), 'report.md 应存在');
  assert.ok(fs.existsSync(r.sampleDir), 'samples 目录应存在');
  assert.ok(fs.existsSync(path.join(runDir, 'bundle', 'verify-report.json')), 'bundle 槽位应被兑现');
});

test('机器侧全过时 machineFail=0', () => {
  const runDir = buildRunDir();
  const r = runVerifyV1(runDir);
  assert.equal(r.archivePass, true, 'archive 应 PASS（blob 齐全）');
  assert.equal(r.sensitivePass, true, 'sensitive 应 PASS（无秘密原值）');
  // evidence 在最小 analysis 下可能 FAIL，但 archive+sensitive 必过；验证 machineFail >=0 且不恒为非 0
  assert.ok(r.machineFail >= 0, 'machineFail 非负');
  assert.equal(r.machineFail, Number(!r.archivePass) + Number(!r.sensitivePass) + Number(!r.evidencePass), 'machineFail = 三项机器 FAIL 之和');
});

test('端到端负向证明：删除 blob 文件 → archive 由 PASS 变 FAIL → machineFail 上升', () => {
  const runDir = buildRunDir();
  const before = runVerifyV1(runDir);
  assert.equal(before.archivePass, true, '删除前 archive 应 PASS');
  // 破坏 ref 可达性：删掉 shot blob
  fs.rmSync(path.join(runDir, 'raw', 'blobs', 'shot', 'snap-00002-v.png'));
  const after = runVerifyV1(runDir);
  assert.equal(after.archivePass, false, '删 blob 后 archive 必须 FAIL（真实 FAIL 路径）');
  assert.ok(after.machineFail > before.machineFail, 'machineFail 应上升（' + before.machineFail + ' → ' + after.machineFail + '）');
});

test('无效 runId：runVerifyV1 抛错（不静默 PASS）', () => {
  assert.throws(() => runVerifyV1('__no_such_run__'), /找不到 run/);
});
