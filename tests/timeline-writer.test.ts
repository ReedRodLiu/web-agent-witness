/**
 * run 目录契约测试（V1 唯一验收接缝 = 「一个 run 目录」产物契约，Spec Testing Decisions）
 *
 * 断言对象：run 目录里的外部可观察产物（raw/timeline-*.ndjson 分片（工单02 起）的行、manifest.json），
 * 不 mock 内部模块、不断言私有实现。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TimelineWriter, TimelineRow, readTimelineRows, listTimelineShards } from '../src/timeline/writer';
import { createManifest, readManifest, updateManifest, manifestPath } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpDir(): string {
  return createTempDir('ac-run-');
}

function readRows(runDir: string): TimelineRow[] {
  return readTimelineRows(path.join(runDir, 'raw')) as TimelineRow[];
}

/** 一行可解析的 NDJSON（手工构造历史/遗留分片用）。 */
function rowLine(seq: number, kind: string): string {
  return JSON.stringify({ v: 1, seq, kind, ts: 1000 + seq, recv: 1000 + seq, page: { url: 'https://x/' + seq } }) + '\n';
}

function shardNames(rawDir: string): string[] {
  return fs.readdirSync(rawDir).filter((f) => /^timeline(?:-\d{6})?\.ndjson$/.test(f)).sort();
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

// ============================================================ D1：时间线主文件命名（冻结契约 raw/timeline.ndjson）
test('D1 首片 = raw/timeline.ndjson（冻结主文件名）；仅滚动时才续号 timeline-000001.ndjson…', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir, { maxFileBytes: 300 });
  writer.write({ kind: 'meta.session', ts: 1, page: { url: 'https://x' }, runId: path.basename(runDir), targetUrl: 'https://x', startedAt: 1, tool: {} });
  assert.equal(writer.timelineFile, path.join(rawDir, 'timeline.ndjson'), '首片必须恒为冻结主文件名 timeline.ndjson');

  const N = 60;
  for (let i = 2; i <= N; i++) {
    writer.write({ kind: 'action.click', ts: 1000 + i, page: { url: 'https://x/' + i }, target: { name: 'b' + i } });
  }
  const names = shardNames(rawDir);
  assert.ok(names.includes('timeline.ndjson'), '主文件 timeline.ndjson 存在');
  assert.ok(names.includes('timeline-000001.ndjson'), '滚动片自 timeline-000001.ndjson 起');
  assert.ok(!names.includes('timeline-000000.ndjson'), '不存在 000000 占位片（首片即主文件）');

  const shards = listTimelineShards(rawDir);
  assert.equal(path.basename(shards[0]), 'timeline.ndjson', 'timeline.ndjson 视为第 1 片且必须排最前');
  const rows = readRows(runDir);
  assert.equal(rows.length, N, '总行数跨片不丢');
  assert.deepEqual(rows.map((r) => r.seq), Array.from({ length: N }, (_, i) => i + 1), 'seq 跨片连续自 1 起');
});

test('D1 反向：主文件若被命名为 timeline-000001.ndjson（缺 timeline.ndjson）必须被判失败', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), rowLine(1, 'meta.session')); // 缺陷实现
  const mainFileIsTimelineDotNdjson = (dir: string): boolean =>
    fs.existsSync(path.join(dir, 'timeline.ndjson')) && path.basename(listTimelineShards(dir)[0]) === 'timeline.ndjson';
  assert.equal(mainFileIsTimelineDotNdjson(rawDir), false, '缺 timeline.ndjson 应判失败');
});

test('D1 排序确定：timeline.ndjson 与编号片并存时主文件恒排最前（不依赖 V8 稳定排序的偶然性）', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 故意乱序创建：先编号片、后主文件
  fs.writeFileSync(path.join(rawDir, 'timeline-000002.ndjson'), rowLine(3, 'action.click'));
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), rowLine(2, 'action.click'));
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rowLine(1, 'meta.session'));
  assert.deepEqual(
    listTimelineShards(rawDir).map((f) => path.basename(f)),
    ['timeline.ndjson', 'timeline-000001.ndjson', 'timeline-000002.ndjson'],
    '顺序必须是 主文件 → 000001 → 000002',
  );
  assert.deepEqual(readRows(runDir).map((r) => r.seq), [1, 2, 3], '按分片序拼接后 seq 自 1 连续');
});

test('D1 向后兼容：纯编号分片的遗留 run 仍可读，reopen 续写不覆盖已有片、滚动续号不撞号', () => {
  const runDir = path.join(tmpDir(), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 遗留形态（票 01 之前/之中）：只有编号分片，没有 timeline.ndjson
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), rowLine(1, 'meta.session') + rowLine(2, 'action.click'));
  fs.writeFileSync(path.join(rawDir, 'timeline-000002.ndjson'), rowLine(3, 'action.click'));
  assert.deepEqual(readRows(runDir).map((r) => r.seq), [1, 2, 3], '遗留编号分片按序可读');

  const before1 = fs.readFileSync(path.join(rawDir, 'timeline-000001.ndjson'), 'utf8');
  const before2 = fs.readFileSync(path.join(rawDir, 'timeline-000002.ndjson'), 'utf8');
  const w = TimelineWriter.reopen(rawDir, { maxFileBytes: 300 });
  for (let i = 0; i < 12; i++) w.write({ kind: 'action.click', ts: 2000 + i, page: { url: 'https://x/' + i } });

  assert.equal(fs.readFileSync(path.join(rawDir, 'timeline-000001.ndjson'), 'utf8'), before1, '已有分片 000001 逐字节未被改写');
  assert.ok(fs.readFileSync(path.join(rawDir, 'timeline-000002.ndjson'), 'utf8').startsWith(before2), '已有分片 000002 只追加不覆盖');
  const names = shardNames(rawDir);
  assert.ok(!names.includes('timeline.ndjson'), '遗留 run 不应被凭空造出主文件名而改变读取顺序');
  assert.deepEqual(readRows(runDir).map((r) => r.seq), Array.from({ length: 15 }, (_, i) => i + 1), 'reopen 续写 seq 接续自 1 连续');
});
