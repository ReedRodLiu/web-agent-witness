/**
 * verify-sample 契约测试（票 19 票面 bullet ⑤ / 阈值 T1–T5）
 *
 * 验收接缝 = run 目录产物契约：直接构造 / 断言 `out/<runId>` 下的外部产物（raw 时间线 + analysis 清单），
 * 不 mock 内部模块。验证：
 *   - T1 截图抽样：从 snap.mark 抽 shot.ref，覆盖 起始/重要态/末屏 角色；
 *   - T2 struct 抽样：抽 struct.ref；
 *   - T3 关联链路：从 correlation.json 抽候选（含 evidence seq）；
 *   - T4 视频连续性：机器可测事实（相邻间隔 / 覆盖率），仅出事实不判结论；
 *   - T5 覆盖抽验：从 coverage.json 抽「发现未交互」（status=discovered-only）。
 * 健壮性：缺 correlation/coverage 时不崩溃、对应清单为空（只出事实）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildSampleManifest } from '../src/verify/verify-sample';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-sample-');
}

function buildRunDir(
  opts: { withCorrelation?: boolean; withCoverage?: boolean; withVideo?: boolean; correlation?: unknown } = {},
): string {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: 'run', targetUrl: 'https://x/login', startedAt: 1, tool: {} },
    { v: 1, seq: 2, kind: 'snap.mark', ts: 2, page: { url: 'https://x/login' }, shot: { file: 'raw/blobs/shot/snap-00002-v.png' }, struct: { file: 'raw/blobs/struct/snap-00002.json' } },
    { v: 1, seq: 3, kind: 'snap.mark', ts: 3, page: { url: 'https://x/login' }, why: 'dialog-open', important: true, shot: { file: 'raw/blobs/shot/snap-00003-v.png' }, struct: { file: 'raw/blobs/struct/snap-00003.json' } },
    { v: 1, seq: 4, kind: 'snap.mark', ts: 4, page: { url: 'https://x/home' }, shot: { file: 'raw/blobs/shot/snap-00004-v.png' }, struct: { file: 'raw/blobs/struct/snap-00004.json' } },
    { v: 1, seq: 5, kind: 'meta.seal', ts: 5, reason: 'float-stop', count: 5 },
  ];
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  // 视频分段（T4）
  const videoRows = [
    { v: 1, seq: 6, kind: 'video.seg', ts: 6, seg: 1, startMs: 0, endMs: 5000, path: 'raw/blobs/video/seg-1.webm' },
    { v: 1, seq: 7, kind: 'video.seg', ts: 7, seg: 2, startMs: 5000, endMs: 10000, path: 'raw/blobs/video/seg-2.webm' },
  ];
  fs.appendFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), videoRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  if (opts.correlation !== undefined) {
    fs.writeFileSync(path.join(runDir, 'analysis', 'correlation.json'), JSON.stringify(opts.correlation), 'utf8');
  } else if (opts.withCorrelation !== false) {
    fs.writeFileSync(
      path.join(runDir, 'analysis', 'correlation.json'),
      JSON.stringify({
        links: [
          { seq: 2, basis: 'url-evidence', evidence: [{ seq: 5 }] },
          { seq: 3, basis: 'window', evidence: [{ seq: 6 }] },
          { seq: 4, basis: 'time-proximity', evidence: [{ seq: 7 }] },
        ],
      }),
      'utf8',
    );
  }
  if (opts.withCoverage !== false) {
    fs.writeFileSync(
      path.join(runDir, 'analysis', 'coverage.json'),
      JSON.stringify({
        discovery: [
          { kind: 'menuitem', names: ['文件'], pagePath: '/a', status: 'discovered-only' },
          { kind: 'button', names: ['提交'], pagePath: '/b', status: 'interacted' },
          { kind: 'menuitem', names: ['设置'], pagePath: '/c', status: 'discovered-only' },
          { kind: 'link', names: ['帮助'], pagePath: '/d', status: 'discovered-only' },
        ],
      }),
      'utf8',
    );
  }
  return runDir;
}

test('完整 run：T1–T5 抽样清单均产出（计数达阈值），并落盘 verification/samples/', () => {
  const runDir = buildRunDir({});
  const m = buildSampleManifest(runDir);
  assert.ok(m.screenshots.length >= 1, 'T1 应抽到截图（≥1）');
  assert.ok(m.structs.length >= 1, 'T2 应抽到 struct（≥1）');
  assert.equal(m.correlationLinks.length, 3, 'T3 应抽到 3 条正向关联链路');
  assert.equal(m.reverseSignals.length, 0, '该 fixture 无反向条目，T3b 应为 0');
  assert.ok(m.correlationLinks.every((c) => c.evidenceSeqs.length > 0), '每条链路应带 evidence seq');
  assert.ok(m.discoveredNotInteracted.length >= 3, 'T5 应抽到 ≥3 项发现未交互（实际 ' + m.discoveredNotInteracted.length + '）');
  assert.ok(m.videoContinuity, 'T4 应有视频连续性事实');
  assert.equal(m.videoContinuity!.meetsT4, true, '相邻 0 间隔 + 全覆盖应满足 T4');
  assert.ok(fs.existsSync(path.join(m.sampleDir, 'index.md')), '应落 index.md');
  assert.ok(fs.existsSync(path.join(m.sampleDir, 'screenshots.sample.json')), '应落 screenshots 清单');
});

test('截图抽样覆盖起始页 / 重要态 / 末屏 角色', () => {
  const runDir = buildRunDir({});
  const m = buildSampleManifest(runDir);
  const roles = new Set(m.screenshots.map((s) => s.role));
  assert.ok(roles.has('start'), '应含起始页截图');
  assert.ok(roles.has('important'), '应含重要态截图（important:true）');
  assert.ok(roles.has('last'), '应含末屏截图');
});

test('缺 correlation.json / coverage.json：不崩溃，对应清单为空（只出事实）', () => {
  const runDir = buildRunDir({ withCorrelation: false, withCoverage: false });
  const m = buildSampleManifest(runDir);
  assert.equal(m.correlationLinks.length, 0, '缺 correlation 时正向链路清单为空');
  assert.equal(m.reverseSignals.length, 0, '缺 correlation 时反向信号源清单为空');
  assert.equal(m.discoveredNotInteracted.length, 0, '缺 coverage 时未交互清单为空');
  assert.ok(m.videoContinuity, '视频连续性仍应计算');
  assert.ok(fs.existsSync(m.sampleDir), '抽样目录仍应生成');
});

// ---------------------------------------------------------------- T3 计数口径回归锁
// 背景（票 20 复审 §2.1）：T3 阈值单位是「≥3 条真实链路」（清单 §2.8 / §5 T3），样本口径取自
// **正向候选** forward；反向 `reverse` 是「信号源分类」，既不是链路也没有 evidence，**不得计入 T3 条数**。
// 下面这组断言即为该口径的变异哨兵：若把计数改回 forward+reverse（合并计数），前两条测试必然转红。

test('T3 计数只计正向候选：forward=M / reverse=K 分开计数，反向不抬高 T3', () => {
  const M = 3;
  const K = 4;
  const correlation = {
    forward: Array.from({ length: M }, (_, i) => ({
      reqSeq: 10 + i,
      basis: i === 0 ? 'url-evidence' : 'window',
      alts: [],
      evidence: [{ seq: 100 + i }],
    })),
    reverse: Array.from({ length: K }, (_, i) => ({
      snapSeq: 50 + i,
      cls: i % 2 === 0 ? 'single' : 'other',
      candidates: [],
      evidence: [{ seq: 200 + i }],
    })),
    chains: [],
  };
  const runDir = buildRunDir({ correlation });
  const m = buildSampleManifest(runDir);

  // ① T3 条数 == M（而非 M+K）
  assert.equal(m.correlationLinks.length, M, `T3 应只计正向 ${M} 条，而不是 ${M + K} 条`);
  assert.equal(m.reverseSignals.length, K, `反向信号源应单列 ${K} 条`);
  assert.notEqual(m.correlationLinks.length, M + K, 'T3 计数不得等于 forward+reverse');

  // ② 反向条目不进 T3 计数，但确实出现在输出里（信息不丢）
  const md = fs.readFileSync(path.join(m.sampleDir, 'index.md'), 'utf8');
  const t3Head = md.match(/## T3 关联链路抽验[^\n]*/)?.[0] ?? '';
  const t3bHead = md.match(/## T3b 反向信号源分类[^\n]*/)?.[0] ?? '';
  assert.match(t3Head, new RegExp(`实际 ${M} 条`), `T3 标题应写实际 ${M} 条：${t3Head}`);
  assert.ok(!new RegExp(`实际 ${M + K} 条`).test(t3Head), 'T3 标题不得出现合并计数');
  assert.match(t3bHead, new RegExp(`实际 ${K} 条`), `T3b 标题应写实际 ${K} 条：${t3bHead}`);
  assert.ok(md.includes('snapSeq=50'), '反向条目应出现在输出（含 snapSeq 定位）');
  assert.ok(md.includes('src=single'), '反向条目应保留 src 分类');
  assert.ok(md.includes('snapSeq=50 basis=— src=single evidence=[200]'), '反向行应保留 evidence 字段');
  assert.ok(md.includes('reqSeq=10 basis=url-evidence evidence=[100]'), '正向行应以 reqSeq= 显式定位并保留 evidence');

  // 落盘 JSON 同时保留两类信息
  const sample = JSON.parse(fs.readFileSync(path.join(m.sampleDir, 'correlation.sample.json'), 'utf8')) as {
    forwardLinks: unknown[];
    reverseSignals: unknown[];
  };
  assert.equal(sample.forwardLinks.length, M, 'correlation.sample.json 的 forwardLinks 应保留正向条目');
  assert.equal(sample.reverseSignals.length, K, 'correlation.sample.json 的 reverseSignals 应保留反向条目');
});

test('T3/T3b 两节恒渲染：为 0 时也如实写 0，不省略该节', () => {
  // 无 correlation.json：两节都为 0
  const runDir = buildRunDir({ withCorrelation: false });
  const m = buildSampleManifest(runDir);
  assert.equal(m.correlationLinks.length, 0);
  assert.equal(m.reverseSignals.length, 0);
  const md = fs.readFileSync(path.join(m.sampleDir, 'index.md'), 'utf8');
  assert.match(md, /## T3 关联链路抽验[^\n]*实际 0 条/, '正向为 0 时 T3 节仍应渲染并写 0');
  assert.match(md, /## T3b 反向信号源分类[^\n]*实际 0 条/, '反向为 0 时 T3b 节仍应渲染并写 0');
});

test('T3/T3b 两节恒渲染：仅反向非空时 T3 仍写 0', () => {
  // 公开站 run R3 的真实形态：forward=0 / reverse=2 → T3 必须写 0（旧口径会误报 2 条）
  const runDir = buildRunDir({
    correlation: {
      forward: [],
      reverse: [
        { snapSeq: 6, cls: 'single', evidence: [6, 5] },
        { snapSeq: 19, cls: 'single', evidence: [19, 5] },
      ],
      chains: [],
    },
  });
  const m = buildSampleManifest(runDir);
  assert.equal(m.correlationLinks.length, 0, '无正向候选时 T3 必须为 0');
  assert.equal(m.reverseSignals.length, 2, '反向条目仍应单列出来');
  const md = fs.readFileSync(path.join(m.sampleDir, 'index.md'), 'utf8');
  assert.match(md, /## T3 关联链路抽验[^\n]*实际 0 条/, 'T3 应如实写 0 条');
  assert.match(md, /## T3b 反向信号源分类[^\n]*实际 2 条/, 'T3b 应写 2 条');
  assert.ok(md.includes('snapSeq=6 basis=— src=single evidence=[6,5]'), '反向条目不应丢失');
});
