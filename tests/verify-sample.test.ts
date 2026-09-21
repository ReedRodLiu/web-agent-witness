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
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildSampleManifest } from '../src/verify/verify-sample';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ac-sample-'));
}

function buildRunDir(opts: { withCorrelation?: boolean; withCoverage?: boolean; withVideo?: boolean } = {}): string {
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
  if (opts.withCorrelation !== false) {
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
  assert.equal(m.correlationLinks.length, 3, 'T3 应抽到 3 条关联链路');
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
  assert.equal(m.correlationLinks.length, 0, '缺 correlation 时链路清单为空');
  assert.equal(m.discoveredNotInteracted.length, 0, '缺 coverage 时未交互清单为空');
  assert.ok(m.videoContinuity, '视频连续性仍应计算');
  assert.ok(fs.existsSync(m.sampleDir), '抽样目录仍应生成');
});
