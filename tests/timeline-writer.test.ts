/**
 * run 目录契约测试（V1 唯一验收接缝 = 「一个 run 目录」产物契约，Spec Testing Decisions）
 *
 * 断言对象：run 目录里的外部可观察产物（timeline.ndjson 行、manifest.json），
 * 不 mock 内部模块、不断言私有实现。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TimelineWriter, TimelineRow } from '../src/timeline/writer';
import { createManifest, readManifest, updateManifest, manifestPath } from '../src/manifest';
import { generateRunId } from '../src/run-id';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ac-run-'));
}

function readRows(runDir: string): TimelineRow[] {
  const text = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8');
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as TimelineRow);
}

test('信封字段 v/seq/kind/ts/recv/page 齐备且 seq 全局单调从 1 连续（F2/F3）', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  for (let i = 0; i < 5; i++) {
    writer.write({
      kind: 'action.click',
      ts: 1788416000000 + i,
      page: { url: 'https://example.biz/console', title: '工作台' },
      target: { tag: 'button', name: '查询' + i },
    });
  }
  const rows = readRows(runDir);
  assert.equal(rows.length, 5);
  rows.forEach((row, i) => {
    assert.equal(row.v, 1, 'v 必须 = 1');
    assert.equal(row.seq, i + 1, 'seq 必须从 1 开始逐行连续');
    assert.equal(typeof row.ts, 'number', 'ts 为裸 epoch 毫秒');
    assert.equal(typeof row.recv, 'number', 'recv 为 Node 到达时刻');
    assert.ok(row.page && typeof row.page.url === 'string', 'page{url} 为对象');
    assert.equal(row.kind, 'action.click');
  });
  // 内容字段随行保留
  assert.equal(rows[2].target && (rows[2].target as Record<string, unknown>).name, '查询2');
});

test('首行可为 meta.session、末行 meta.seal 带 reason 与 count 且 count == 总行数', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const startedAt = Date.now();
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  writer.write({
    kind: 'meta.session',
    ts: startedAt,
    page: { url: 'https://example.biz/login' },
    runId: path.basename(runDir),
    targetUrl: 'https://example.biz/login',
    startedAt,
    tool: { capture: 'v0.1.0-ticket01', playwright: 'test', chromium: 'test' },
  });
  writer.write({ kind: 'action.nav', ts: startedAt + 10, page: { url: 'https://example.biz/login' } });
  const seal = writer.seal('float-stop');
  assert.ok(seal);
  const rows = readRows(runDir);
  assert.equal(rows[0].kind, 'meta.session');
  assert.equal(rows[0].runId, path.basename(runDir));
  assert.equal(rows[rows.length - 1].kind, 'meta.seal', 'meta.seal 必须是末行');
  assert.equal(rows[rows.length - 1].reason, 'float-stop');
  assert.equal(rows[rows.length - 1].count, rows.length, 'seal.count 与总行数自洽');
  assert.equal(writer.count, rows.length);
});

test('seal 之后写入一律丢弃（meta.seal = 末行契约）', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  writer.write({ kind: 'action.click', ts: 1, page: { url: 'x' } });
  writer.seal('stdin-enter');
  const rejected = writer.write({ kind: 'action.click', ts: 2, page: { url: 'x' } });
  assert.equal(rejected, null, 'seal 后 write 返回 null');
  assert.equal(writer.seal('context-close'), null, '重复 seal 幂等');
  const rows = readRows(runDir);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].kind, 'meta.seal');
});

test('capture-time 秘密阻断接缝：setRowSanitizer 在写盘前改写行（工单11 接线点）', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  writer.setRowSanitizer((row) => {
    if (row.kind === 'action.input' && row.value) return { ...row, value: '<password>' };
    return row;
  });
  writer.write({ kind: 'action.input', ts: 1, page: { url: 'x' }, value: 'secret-value' } as never);
  const rows = readRows(runDir);
  assert.equal((rows[0] as Record<string, unknown>).value, '<password>');
});

test('manifest：创建 → 阶段浅合并回写 → 读取', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  createManifest(runDir, {
    startedAt: 111,
    targetUrl: 'https://example.biz/login',
    tool: { capture: 'v0.1.0-ticket01' },
    capture: { status: 'running', stats: { events: 0 } },
  });
  assert.ok(fs.existsSync(manifestPath(runDir)));
  updateManifest(runDir, { capture: { status: 'sealed', sealReason: 'float-stop' } });
  updateManifest(runDir, { organize: { status: 'ok' } });
  const m = readManifest(runDir);
  assert.ok(m);
  assert.equal(m.runId, path.basename(runDir));
  assert.equal((m.capture as Record<string, unknown>).status, 'sealed');
  // 阶段浅合并：先写的 stats 不被后写阶段覆盖丢失
  const stats = (m.capture as Record<string, unknown>).stats as Record<string, unknown>;
  assert.deepEqual(stats, { events: 0 });
  assert.equal((m.organize as Record<string, unknown>).status, 'ok');
  assert.equal(m.startedAt, 111);
});

test('runId 形如 run-<UTC紧凑>-<4hex>（schema Q2，Windows 目录名安全）', () => {
  const id = generateRunId(new Date('2026-09-03T15:30:00Z'));
  assert.match(id, /^run-\d{4}-\d{2}-\d{2}T\d{6}-[0-9a-f]{4}$/);
  assert.equal(id, /^run-2026-09-03T153000-[0-9a-f]{4}$/.exec(id)?.[0], 'UTC 紧凑时间一致');
  assert.ok(!id.includes(':'), '不含冒号（Windows 目录名安全）');
});
