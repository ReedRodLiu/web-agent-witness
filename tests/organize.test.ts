/**
 * 整理子进程契约测试（接缝 = run 目录产物）
 *
 * 只断言外部可观察行为：给定一份 raw/，整理后 analysis/index.json 里有什么、
 * 同一份 raw 反复整理是否字节一致（Spec 不变量：确定性整理）、raw 是否保持只读。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpDir(): string {
  return createTempDir('ac-org-');
}

/** 合成一份最小 raw（meta.session + 若干 action 行 + meta.seal），返回 run 目录。 */
function makeRawRun(withSeal = true): string {
  const runDir = path.join(tmpDir(), generateRunId());
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo',
    startedAt: 1788416000000,
    targetUrl: 'https://fixture.local/login',
    tool: { capture: 'v0.1.0-ticket01' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const rows: object[] = [
    {
      v: 1, seq: 1, kind: 'meta.session', ts: 1788416000000, recv: 1788416000000,
      page: { url: 'https://fixture.local/login', title: '' },
      runId: path.basename(runDir), targetUrl: 'https://fixture.local/login',
      startedAt: 1788416000000, tool: { capture: 'v0.1.0-ticket01' }, mode: 'demo',
    },
    {
      v: 1, seq: 2, kind: 'action.page-open', ts: 1788416000050, recv: 1788416000051,
      page: { url: 'https://fixture.local/login', title: '' },
    },
    {
      v: 1, seq: 3, kind: 'action.click', ts: 1788416001000, recv: 1788416001002,
      page: { url: 'https://fixture.local/login', title: '登录' },
      target: { tag: 'button', name: '登录', path: 'form>button' },
    },
    {
      v: 1, seq: 4, kind: 'action.nav', ts: 1788416002000, recv: 1788416002001,
      page: { url: 'https://fixture.local/app', title: '业务页' },
    },
    {
      v: 1, seq: 5, kind: 'action.click', ts: 1788416003000, recv: 1788416003003,
      page: { url: 'https://fixture.local/app', title: '业务页' },
      target: { tag: 'button', name: '查询', path: 'div>button' },
    },
  ];
  if (withSeal) {
    rows.push({
      v: 1, seq: 6, kind: 'meta.seal', ts: 1788416009000, recv: 1788416009001,
      page: { url: '', title: '' }, reason: 'float-stop', count: 6,
    });
  }
  fs.writeFileSync(
    path.join(runDir, 'raw', 'timeline.ndjson'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8',
  );
  return runDir;
}

function sha(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

test('整理产出 analysis/index.json：概览 / 统计 / entries 指针 / 词汇表 / 脱敏声明', () => {
  const runDir = makeRawRun();
  runOrganize(runDir);
  const indexFile = path.join(runDir, 'analysis', 'index.json');
  assert.ok(fs.existsSync(indexFile), 'index.json 必须存在');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  assert.equal(index.v, 1);
  assert.equal(index.kind, 'b-archive.index');
  assert.equal(index.runId, path.basename(runDir));
  // 概览
  assert.equal(index.overview.targetUrl, 'https://fixture.local/login');
  assert.equal(index.overview.seal.reason, 'float-stop');
  assert.equal(index.overview.degraded, false, '正常封口的 run 不降级');
  // 统计
  assert.equal(index.summary.timelineRows, 6);
  assert.equal(index.summary.byKind['action.click'], 2);
  assert.equal(index.summary.badJsonRows, 0);
  // entries 指针（票 12 起 pages/snapshots、票 13 起 flows、票 14 起 endpoints/correlation、票 17 起 coverage 为真实指向）
  assert.ok(index.entries && typeof index.entries === 'object');
  assert.equal(index.entries.pages, 'pages.json');
  assert.equal(index.entries.flows, 'flows.json');
  assert.equal(index.entries.endpoints, 'endpoints.json');
  assert.equal(index.entries.correlation, 'correlation.json');
  assert.equal(index.entries.coverage, 'coverage.json');
  // 词汇表 + 脱敏声明
  assert.ok(index.vocabulary && typeof index.vocabulary === 'object');
  assert.ok(index.redaction && 'profile' in index.redaction);
});

test('确定性整理：generatedAt/rawCompletedAt 由 raw 推导，同 raw 重跑字节一致，raw 保持只读', () => {
  const runDir = makeRawRun();
  const rawBefore = sha(fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson')));
  const manifestBefore = sha(fs.readFileSync(path.join(runDir, 'manifest.json')));

  runOrganize(runDir);
  const first = fs.readFileSync(path.join(runDir, 'analysis', 'index.json'));
  const index = JSON.parse(first.toString('utf8'));
  assert.equal(index.generatedAt, 1788416009001, '取 raw 内最大时间戳（ts/recv 取大者）');
  assert.equal(index.rawCompletedAt, index.generatedAt, 'rawCompletedAt 与 generatedAt 同值（additive）');

  runOrganize(runDir);
  const second = fs.readFileSync(path.join(runDir, 'analysis', 'index.json'));
  assert.ok(first.equals(second), '同一份 raw 反复整理必须字节一致');

  assert.equal(sha(fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'))), rawBefore, 'organize 只读 raw');
  assert.equal(sha(fs.readFileSync(path.join(runDir, 'manifest.json'))), manifestBefore, 'organize 不改 manifest（本测试直调管线）');
});

test('未封口 raw 仍可整理，且如实标注降级（不假装链路完整）', () => {
  const runDir = makeRawRun(false);
  runOrganize(runDir);
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(index.overview.degraded, true);
  assert.equal(index.overview.seal.sealed, false);
});

test('raw 缺失时整理失败且不产出 index.json', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  fs.mkdirSync(runDir, { recursive: true });
  assert.throws(() => runOrganize(runDir));
  assert.ok(!fs.existsSync(path.join(runDir, 'analysis', 'index.json')));
});
