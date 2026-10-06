/**
 * tests/temp-dir.test.ts — 临时目录接缝的回归锁（工单 24 §2.2）
 *
 * 存在理由（实测）：`node scripts/run-tests.mjs` 单轮在隔离 TEMP 下遗留 113 个 `ac-*` 目录
 * （宿主 TEMP 已积压 21,164 个，仅遍历目录项即耗时 53.7s）。根因是各测试用
 * `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` 造夹具后未清理。
 * 正确样板见 tests/bundle-clean.test.ts（try/finally + rmSync(recursive,force)）。
 *
 * 本文件测的是**接缝自身的契约**，不测任何产品代码。四个用例对应工单 §2.2 表格：
 *   ① 正向   —— create + cleanupAll ⇒ registry 清空；
 *   ② 反向   —— 故意不清理 ⇒ onDisk 非空（**证明判据非恒真**，本文件的核心）；
 *   ③ 幂等   —— 连调两次不抛，第二次 removed === 0；
 *   ④ 失败可观测 —— 构造一个删不掉的目录 ⇒ failed > 0 且不抛异常。
 *
 * ⚠️ 反向用例为何是关键：若��有人把 verifyTempDirClean 写成永远返回空的桩函数，
 * 正向用例会通过（恒真），只有反向用例会红。删掉反向用例，整个回归锁就退化成恒真断言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  createTempDir,
  cleanupAllTempDirs,
  verifyTempDirClean,
} from './temp-dir';

/** 收尾兜底：本文件自身不留残留（不依赖被测接缝的清理是否正确）。 */
function forceRemove(p: string): void {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {
    /* 兜底清理失败不使测试变红 —— 那是基础设施问题，不是被测行为 */
  }
}

test('正向：createTempDir 登记进注册表，cleanupAllTempDirs 后 registry 清空', () => {
  const before = verifyTempDirClean();
  assert.equal(before.registry.length, 0, '前置条件：注册表应为空（否则上一用例泄漏污染本用例）');

  const dir = createTempDir('ac-tmpdir-pos-');
  try {
    assert.ok(fs.existsSync(dir), 'createTempDir 必须真的在磁盘上建出目录');
    assert.ok(
      verifyTempDirClean().registry.includes(dir),
      '创建后必须出现在注册表里（否则清理无从谈起）',
    );

    cleanupAllTempDirs();

    const after = verifyTempDirClean();
    assert.equal(after.registry.length, 0, '清理后注册表必须为空');
    assert.equal(fs.existsSync(dir), false, '清理后目录必须已从磁盘消失');
  } finally {
    forceRemove(dir);
  }
});

test('反向（关键）：故意不清理时 verifyTempDirClean 必须在 onDisk 报出残留 —— 证明判据非恒真', () => {
  // 本用例**故意不调用** cleanupAllTempDirs。若 onDisk 恒为空（即判据是恒真桩函数），
  // 下面的断言必然失败；因此这条断言就是整个回归锁的"可证伪锚点"。
  const dir = createTempDir('ac-tmpdir-neg-');
  try {
    assert.ok(fs.existsSync(dir), '未清理的目录应确实存在于 TEMP 中');

    const snap = verifyTempDirClean();
    assert.ok(
      snap.onDisk.includes(dir),
      `故意不清理的目录必须被 onDisk 报出（实际 onDisk=${snap.onDisk.length} 项）`,
    );
    assert.ok(snap.registry.includes(dir), '未清理的目录也必须仍在注册表里');

    // 反向判据的两侧：清理掉之后 onDisk 必须不再报它 ⇒ 证明该判据随行为变化，非恒真。
    cleanupAllTempDirs();
    assert.equal(
      verifyTempDirClean().onDisk.includes(dir),
      false,
      '清理后 onDisk 不得再报该目录（与上面"未清理时被报出"构成对照）',
    );
  } finally {
    forceRemove(dir);
  }
});

test('幂等：连续两次 cleanupAllTempDirs 不抛异常，且第二次 removed === 0', () => {
  createTempDir('ac-tmpdir-idem-');
  createTempDir('ac-tmpdir-idem-');

  const first = cleanupAllTempDirs();
  assert.ok(first.removed >= 2, `首次清理应至少移除 2 个目录（实测 ${first.removed}）`);
  assert.equal(first.failed, 0, '正常路径下不应有清理失败');

  const second = cleanupAllTempDirs();
  assert.equal(second.removed, 0, '第二次清理无新增可删，removed 必须为 0');
  assert.equal(second.failed, 0, '第二次清理不应产生失败');
  assert.equal(verifyTempDirClean().registry.length, 0, '两次清理后注册表应为空');
});

test('清理失败可观测：删不掉的目录使 failed > 0，且不抛异常（失败只计数不抛出）', () => {
  // 构造"删不掉"：把某目录设为**本进程的工作目录**再删它。
  // Windows 上对进程 cwd 执行 rmSync 会抛 EBUSY（实测，见 .scratch/exp/rmfail3.cjs）。
  // 这比"造一个只读目录 / 传一个不存在的路径"可靠：force:true 会让不存在的路径静默成功，
  // 只读目录在本机也可被权限绕过 —— 两者都会让本用例退化为恒真。
  const held = createTempDir('ac-tmpdir-held-');
  const originalCwd = process.cwd();
  fs.writeFileSync(path.join(held, 'marker.txt'), 'x', 'utf8');

  let result: { removed: number; failed: number };
  process.chdir(held); // 此刻 held 是 cwd ⇒ 接缝删它必失败
  try {
    result = cleanupAllTempDirs();
  } finally {
    process.chdir(originalCwd);
  }

  assert.ok(
    result.failed > 0,
    `删不掉的目录必须计入 failed（实测 removed=${result.removed} failed=${result.failed}）`,
  );
  assert.ok(
    Number.isInteger(result.removed) && Number.isInteger(result.failed),
    '返回值必须携带 {removed, failed} 整数计数',
  );
  // 工单 §2.1 硬性要求 2：清理不得吞掉「注册表未清」这一事实。
  // 必须在第二次清理**之前**断言 —— cwd 恢复后该目录已可删，再调一次就会成功并出注册表。
  assert.ok(
    verifyTempDirClean().registry.includes(held),
    '清理失败的目录必须仍留在注册表里（不得吞掉"注册表未清"这一事实）',
  );

  // 关键：清理失败不得把异常抛给调用方（那会让"基础设施问题"变成"测试变红"）。
  assert.doesNotThrow(() => cleanupAllTempDirs(), '清理失败不得抛出异常');
  // cwd 恢复后同一目录应能被删掉 ⇒ 证明上一轮的 failed 源于真实占用，而非路径本身不可删。
  assert.equal(
    verifyTempDirClean().registry.includes(held),
    false,
    '解除占用后再次清理必须成功（证明上一轮 failed 是真实占用而非路径恒不可删）',
  );
  forceRemove(held);
});