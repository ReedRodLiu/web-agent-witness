/**
 * verify-evidence 契约测试（票 19 票面 bullet ④ / ADR-0003）
 *
 * 验收接缝 = analysis/ 自包含契约：构造最小自包含 analysis/（满足 assertEvidenceReachable 的 A–G），
 * 验证 verifyEvidence：① 把 analysis/ 拷到 runDir 之外的临时目录（无 raw 环境）；② H 项因无 rawTimeline 而 SKIP（pass=null）；
 * ③ A–G 全过 → 整体 pass=true；④ analysis/ 缺失 → 抛错（不静默 PASS）。
 *
 * 工单 25 追加：临时副本的**显式所有权**契约（dispose / disposed）回归锁。
 * 背景：`src/verify/verify-evidence.ts` 的 `mkdtempSync` 是全量门禁里唯一的产品侧泄漏源
 * （实测单轮 11 个 `ac-evidence-no-raw-*`），根因与工单 24 的测试夹具同病：**所有权不明**。
 * 本文件下半部分的六条用例锁住 `dispose()` 的契约；其中**反向用例是核心**——
 * 若有人把 `dispose()` 写成空实现（恒真桩），只有反向用例会红。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifyEvidence } from '../src/verify/verify-evidence';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-evidence-');
}

/** 构造最小自包含 analysis/（A–G 全过、H SKIP）。 */
function buildSelfContainedAnalysis(analysisDir: string): void {
  fs.mkdirSync(path.join(analysisDir, 'evidence', 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(analysisDir, 'evidence', 'structs'), { recursive: true });
  fs.writeFileSync(
    path.join(analysisDir, 'index.json'),
    JSON.stringify({
      selfContained: true,
      entries: { evidence: 'evidence/index.json' },
      evidence: { index: 'evidence/index.json' },
      overview: { events: 1 },
    }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(analysisDir, 'evidence', 'index.json'),
    JSON.stringify({
      selfContained: true,
      seqIndex: {
        'actions.ndjson': { kinds: ['action.click'], rows: 1, seqRange: [1, 1] },
        'page-states.ndjson': { kinds: ['snap.mark'], rows: 1, seqRange: [2, 2] },
      },
    }),
    'utf8',
  );
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'actions.ndjson'), '{"seq":1,"kind":"action.click","target":{"name":"login"}}\n', 'utf8');
  fs.writeFileSync(
    path.join(analysisDir, 'evidence', 'page-states.ndjson'),
    '{"seq":2,"kind":"snap.mark","shot":{"ref":"evidence/screenshots/s1.png"},"struct":{"ref":"evidence/structs/s1.json"}}\n',
    'utf8',
  );
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'screenshots', 's1.png'), 'PNG-BYTES', 'utf8');
  fs.writeFileSync(path.join(analysisDir, 'evidence', 'structs', 's1.json'), '{"seq":2,"kind":"struct","tree":{}}', 'utf8');
  // 七清单之一：提供 REF_FIELDS + 数字 seq 引用，满足 B/B2 防真空
  fs.writeFileSync(
    path.join(analysisDir, 'pages.json'),
    JSON.stringify({ evidencePack: 'evidence/actions.ndjson#1', seq: 1 }),
    'utf8',
  );
  // D 项：screenshots 与复核清单互认
  fs.mkdirSync(path.join(analysisDir, 'redaction'), { recursive: true });
  fs.writeFileSync(path.join(analysisDir, 'redaction', 'review-checklist.md'), '# review\n- evidence/screenshots/s1.png\n', 'utf8');
}

test('自包含 analysis/：verifyEvidence 整体 pass=true，H 项 SKIP（pass=null）', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  assert.equal(r.pass, true, 'A–G 全过应 PASS');
  assert.equal(r.rawProvided, false, 'verify:evidence 故意不传 rawTimeline');
  const h = r.checks.find((c) => c.name === 'H.raw-kind-coverage');
  assert.ok(h, '应包含 H 项');
  assert.equal(h!.pass, null, 'H 项应 SKIP（null），不参与判定');
  assert.equal(r.danglingRefs, 0, '悬空引用应为 0');
  // 拷贝落在 runDir 之外（无 raw 环境）
  assert.notEqual(path.dirname(r.copiedTo), runDir, '拷贝目录不应等于 runDir');
  assert.ok(fs.existsSync(r.copiedTo), '拷贝目录应存在');
  assert.ok(!fs.existsSync(path.join(r.copiedTo, 'raw')), '拷贝内不应含 raw（无 raw 环境）');
  // 工单 25 调用方 #3：断言全部跑完才 dispose（上面三条断言依赖副本真实存在）
  assert.equal(r.disposed(), false, 'dispose 前 disposed() 应为 false');
  r.dispose();
  assert.equal(fs.existsSync(r.copiedTo), false, 'dispose 后拷贝目录必须已删除');
  assert.equal(r.disposed(), true, 'dispose 后 disposed() 应为 true');
});

test('analysis/ 缺失：verifyEvidence 抛错（不静默 PASS，回指整理阶段）', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  assert.throws(() => verifyEvidence(runDir), /analysis\//, '缺失 analysis/ 必须抛错');
});

// ─────────────────────────── 工单 25：临时副本的显式所有权契约 ───────────────────────────

/** TEMP 中 verifyEvidence 建的「无 raw 副本」目录数（只数自己那类，不扫别人的目录）。 */
function countEvidenceTempDirs(): number {
  return fs
    .readdirSync(os.tmpdir(), { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith('ac-evidence-no-raw-')).length;
}

test('dispose() 幂等：连调两次不抛，且第二次后目录仍不存在', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  assert.ok(fs.existsSync(r.copiedTo), '前置：dispose 前目录应存在');
  r.dispose();
  assert.doesNotThrow(() => r.dispose(), 'R1：第二次 dispose 不得抛异常（幂等）');
  assert.equal(fs.existsSync(r.copiedTo), false, 'R1：第二次 dispose 后目录仍应不存在');
  assert.equal(r.disposed(), true, '重复 dispose 后 disposed() 仍为 true');
});

test('dispose() 后目录真被删：existsSync(copiedTo) === false', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  const dir = r.copiedTo;
  assert.equal(fs.existsSync(dir), true, '前置：dispose 前目录应存在');
  r.dispose();
  assert.equal(fs.existsSync(dir), false, 'dispose 后目录必须从磁盘消失（否则泄漏未清）');
  // R3：只删自己那一个目录 —— runDir 侧的 analysis/ 必须毫发无损
  assert.ok(fs.existsSync(path.join(runDir, 'analysis')), 'R3：dispose 不得触碰调用方的 analysis/');
});

test('disposed() 反映状态：dispose 前 false、后 true', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  assert.equal(r.disposed(), false, '新建结果尚未 dispose，disposed() 必须为 false');
  r.dispose();
  assert.equal(r.disposed(), true, 'dispose 执行后 disposed() 必须为 true');
});

test('R4 防回归：dispose 后 copiedTo 字段仍在且为非空 string（不得置空）', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  const before = r.copiedTo;
  r.dispose();
  // R4：置空会让 verify-report / verify-v1 打印得到 undefined，故必须保留原值。
  assert.equal(typeof r.copiedTo, 'string', 'R4：dispose 后 copiedTo 仍须是 string');
  assert.ok(r.copiedTo.length > 0, 'R4：dispose 后 copiedTo 不得为空串');
  assert.equal(r.copiedTo, before, 'R4：dispose 只标注失效，不得改写路径本身');
});

test('反向（关键）：不调 dispose 时目录仍在 —— 证明上面几条判据非恒真', () => {
  // 本用例**故意不调用** dispose()。
  // 若 dispose 被写成恒真桩（例如误用「反正返回前就删」的自毁实现，或 existsSync 被打桩），
  // 下面这条断言就会失败 —— 这就是本工单回归锁的可证伪锚点。
  // 反之若有人把 verifyEvidence 改成「返回前就删干净」，本用例会因目录不存在而变红，
  // 恰好挡住工单 §2 明令禁止的那种改法。
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const r = verifyEvidence(runDir);
  // 未 dispose ⇒ 目录必须在磁盘上可见
  assert.equal(fs.existsSync(r.copiedTo), true, '不调 dispose 时副本目录必须仍在（否则 dispose 的删除断言是恒真的）');
  assert.equal(r.disposed(), false, '未调 dispose 时 disposed() 必须为 false');
  // 收尾：反向用例自己造出来的副本必须清掉，否则本文件自身会泄漏（探针判据要看这个）。
  r.dispose();
  assert.equal(fs.existsSync(r.copiedTo), false, '收尾 dispose 后目录应已删除');
});

test('抛错路径不泄漏：analysis/ 缺失时 TEMP 中 ac-evidence-no-raw-* 增量为 0', () => {
  const before = countEvidenceTempDirs();
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  assert.throws(() => verifyEvidence(runDir), /analysis\//);
  assert.equal(countEvidenceTempDirs(), before, '抛错路径不得留下无 raw 副本（增量为 0）');
});

test('R5 抛错路径不泄漏：analysis 存在但 copyDir 中途抛错时，增量也必须为 0', () => {
  // 上一条（analysis/ 缺失）在**建目录之前**就抛了，天然不泄漏 ⇒ 它无法证伪「建了目录后抛错也回收」。
  // 本条构造真正的「建目录之后」抛错：analysis 是**文件**而非目录 ⇒ existsSync 通过 ⇒
  // mkdtemp 已建目录，随后 copyDir 的 readdirSync 抛 ENOTDIR（实测该构造稳定抛错）。
  const before = countEvidenceTempDirs();
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'analysis'), 'not-a-directory', 'utf8');
  assert.throws(() => verifyEvidence(runDir), (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOTDIR', 'analysis 是文件时应抛 ENOTDIR');
  assert.equal(countEvidenceTempDirs(), before, 'R5：建目录之后抛错也必须回收副本（增量为 0）');
});

// ============================================================ N4 修复：失败后可重试（2026-10-06）

test('N4：dispose 清理失败时 disposed() 报 false，且再次调用会重试（不得谎报已释放）', () => {
  // 背景（独立审核 N4）：原实现把 `released = true` 放在 `rmSync` **之前**，后果可注入证实：
  //   ① 清理失败时 `disposed()` **谎报 true** —— 与该字段「如实报告是否已释放」的设计目的矛盾；
  //   ② 叠加幂等 early-return ⇒ **失败后永不重试**，临时目录永久残留。
  // 本条用「替换 fs.rmSync 使其抛错」构造失败，锁住修复后的语义。
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));

  const r = verifyEvidence(runDir);
  const target = r.copiedTo;
  assert.ok(fs.existsSync(target), '前置：副本应存在');

  const realRmSync = fs.rmSync;
  let failNext = true;
  (fs as { rmSync: typeof fs.rmSync }).rmSync = ((...args: unknown[]) => {
    if (failNext) {
      failNext = false; // 只让第一次抛错，第二次（重试）放行
      throw Object.assign(new Error('N4 注入：清理失败'), { code: 'EACCES' });
    }
    return (realRmSync as unknown as (...a: unknown[]) => void)(...args);
  }) as typeof fs.rmSync;

  try {
    r.dispose();
    // ① 失败时不得报已释放
    assert.equal(r.disposed(), false, '清理失败时 disposed() 必须报 false（不得谎报已释放）');
    assert.equal(fs.existsSync(target), true, '清理失败时目录应仍在（供重试）');
    // ② 再次调用应重试（这是「失败可恢复」的含义）
    r.dispose();
    assert.equal(r.disposed(), true, '重试成功后 disposed() 必须报 true');
    assert.equal(fs.existsSync(target), false, '重试成功后目录应真被删除');
    // ③ 幂等：已成功后连调不再动作
    r.dispose();
    assert.equal(r.disposed(), true, '成功后重复 dispose 仍报 true（幂等）');
  } finally {
    (fs as { rmSync: typeof fs.rmSync }).rmSync = realRmSync;
    // 若测试中途失败，目录可能仍在——交给文件级 cleanupAllTempDirs 兜底。
  }
});

// ============================================================ #51：E 项宿主路径误报回归锁

test('#51 内容副本介质的二进制/URL 字节不得触发 E 项宿主路径误报', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  // 内容副本：响应体摘要里的瓦片 URL 路径 + 二进制转义字节（真实 run 的误报来源）
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'),
    JSON.stringify({ seq: 3, kind: 'net.body', digest: { keys: ['tile'], sample: { tile: 'D:/VectorTile/fujian/14' }, raw: 't:\\u0017\\u0006\\u000f\\u000b' } }) + '\n',
    'utf8',
  );
  const r = verifyEvidence(runDir);
  assert.deepEqual(r.result.hostPathHits, [], '内容副本介质不得产生宿主路径命中：' + JSON.stringify(r.result.hostPathHits));
  const e = r.checks.find((c) => c.name === 'E.no-raw-pointers');
  assert.equal(e!.pass, true, 'E 项应 PASS（' + e!.detail + '）');
  r.dispose();
});

test('#51 真阳性对照：框架自造文本里的真实宿主路径仍须被 E 项拦下', () => {
  const root = tmpRoot();
  const runDir = path.join(root, 'run');
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  buildSelfContainedAnalysis(path.join(runDir, 'analysis'));
  const idxPath = path.join(runDir, 'analysis', 'index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8')) as Record<string, unknown>;
  idx.hostPathProbe = 'D:\\development\\网页采集\\out\\run-x';
  fs.writeFileSync(idxPath, JSON.stringify(idx), 'utf8');
  const r = verifyEvidence(runDir);
  const e = r.checks.find((c) => c.name === 'E.no-raw-pointers');
  assert.equal(e!.pass, false, '框架自造文本里的宿主路径必须被拦下（否则误报修复会把拦截力一起删掉）');
  assert.ok(r.result.hostPathHits.some((h) => h.file === 'index.json'), JSON.stringify(r.result.hostPathHits));
  r.dispose();
});