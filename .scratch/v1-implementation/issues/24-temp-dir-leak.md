# 工单：测试夹具目录泄漏治本（H1 · 回归测试驱动）

> 本工单由主会话（主会话 = orchestrator）签发。实现者请勿自行扩大范围。
> 权威反馈回路 = `.scratch/temp-leak-probe.cjs`（已建成、可变红）。
> **不得由开发方自宣 PASS** —— 实现完成后主会话会新开独立审核子代理复核。

---

## 1. 问题陈述（已实测确认，非推断）

### 1.1 现象

单轮全量门禁 `node scripts/run-tests.mjs` 在隔离 TEMP 下遗留 **113 个 `ac-*` 目录**，涉及 17 个前缀：

| 前缀 | 数量 | 前缀 | 数量 | 前缀 | 数量 |
|---|---:|---|---:|---|---:|
| ac-crash | 23 | ac-dl | 6 | ac-boot | 4 |
| ac-verify | 15 | ac-sample | 6 | ac-org | 4 |
| ac-evidence | 13 | ac-dynk | 3 | ac-decl | 2 |
| ac-sensitive | 11 | ac-report | 2 | ac-scan | 2 |
| ac-export | 10 | ac-net | 1 | ac-video | 1 |
| ac-run | 9 | ac-zip | 1 | | |

单文件实测：`verify-archive` 15 个 · `crash-safety` 25 个 · `verify-evidence` 3 个。
对照：`organize-evidence`（36/36 PASS）**0 泄漏** ⇒ 不是"全部都漏"，是有区分度的。

### 1.2 影响（量化）

宿主 `%TEMP%` 现状实测 **21,164 个 `ac-*` 目录 / 2,407 文件 / 68.4 MiB**；
**仅遍历这些目录项就耗时 53.7 秒**（这解释了为何 `policy-completeness` 门禁在污染环境下从 ~80s 涨到 17 分钟）。

### 1.3 根因

测试 helper 函数（`tmpRunDir()` / `tmpRoot()` 等）用 `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` 返回**裸目录**，
调用方需自行清理，但多数调用点未清理。

**反例（已做对的样板）**：`tests/bundle-clean.test.ts` 5 处全部使用
`try { ... } finally { fs.rmSync(dir, { recursive: true, force: true }); }`。

**数据**：24 个测试文件含 `mkdtempSync`，其中仅 14 个文件含规范的 force `rmSync`。
**`tests/harness.ts` 不是正确的接缝** —— 它是浏览器（playwright）测试脚手架，仅被 5 个文件 import，
而全部泄漏文件**都不 import 它**；把 Node 侧临时目录 helper 塞进去会引入无谓的 playwright 依赖。

---

## 2. 设计契约（H1 = 治本，H2 编排层清扫**不做**）

### 2.1 新增文件：`tests/temp-dir.ts`

提供一个**最小、无依赖**（只用 `node:fs` / `node:os` / `node:path`）的临时目录接缝：

```ts
/**
 * tests/temp-dir.ts — 测试临时目录的统一创建与**强制清理**接缝
 *
 * 存在理由（实测）：`node scripts/run-tests.mjs` 单轮在隔离 TEMP 下遗留 113 个 ac-* 目录
 * （宿主 TEMP 已积压 21,164 个，仅遍历目录项即耗时 53.7s）。根因是各测试文件用
 * `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` 造夹具后未清理。
 * 正确样板见 tests/bundle-clean.test.ts（try/finally + rmSync(recursive,force)）。
 *
 * 契约：
 *  - createTempDir：登记到本模块的注册表（进程内唯一真值）；
 *  - cleanupAllTempDirs()：**幂等**、递归 force、吞异常（清理失败不得让测试变红，
 *    那是测试基础设施问题不是被测代码问题，但必须可被 verifyTempDirClean 观测到）；
 *  - verifyTempDirClean()：返回泄漏明细（注册表未清项 + TEMP 中残留的 ac-* 目录），
 *    供回归测试断言。
 */
export function createTempDir(prefix?: string): string;
export function cleanupAllTempDirs(): { removed: number; failed: number };
export function verifyTempDirClean(): { registry: string[]; onDisk: string[] };
```

**硬性要求**（评审会逐条查）：
1. `cleanupAllTempDirs()` 必须在 `recursive: true, force: true` 下执行，且**连续调两次不报错**（幂等）。
2. 清理**不得**吞掉"注册表未清"这一事实 —— `verifyTempDirClean()` 要能报出来。
3. **不得**在 helper 内部对 TEMP 做任何"全目录清扫"式的破坏性操作（不得遍历删除 TEMP 下别人的目录）。
4. 清理失败时**记录但不抛出**（`{removed, failed}` 计数由返回值承载）。
5. 导出的类型标注风格须与仓库既有 `tests/*.ts` 一致（`node:` 前缀内置导入）。

### 2.2 回归测试（**先写测试，看它红**）

新增 `tests/temp-dir.test.ts`，至少覆盖：

| 用例 | 断言 |
|---|---|
| 正向：create + cleanupAll 后 | `verifyTempDirClean().registry.length === 0` |
| **反向（关键）**：故意不清理 | `verifyTempDirClean().onDisk.length > 0` —— **证明判据非恒真** |
| 幂等：连续两次 `cleanupAllTempDirs()` | 不抛异常，第二次 `removed === 0` |
| 清理失败可观测：构造一个被占用/无效的目录 | `cleanupAllTempDirs().failed > 0` 且不抛出 |

> **纪律**：反向用例是本工单的核心。删掉它，整个回归锁就退化成恒真断言。
> 参考仓库既有做法：`tests/policy-completeness.test.ts` §2-F1 有"非真空反证"节，务必对齐这个思路。

### 2.3 迁移 24 个文件

把泄漏源从「裸 `mkdtempSync` + 各自清理（或不清理）」改为「`createTempDir` + 集中清理」。

**必须迁移的文件**（按实测泄漏前缀，14 个文件有动态确认的泄漏证据）：
`crash-safety` · `verify-archive` · `verify-evidence` · `organize-evidence`（已零泄漏，
但**仍要迁移以统一接缝**）· `verify-sensitive` · `export-bundle` · `timeline-writer` ·
`download-record` · `redaction-dynamic-key` · `organize` · `session-boot` ·
`verify-sample` · `verify-report` · `verify-v1`

**其余含 `mkdtempSync` 的文件**（静态命中，需一并检查处理）：
`organize-m1-m2` · `organize-m3-flows` · `organize-m4` · `organize-m5-coverage` ·
`organize-m5-coverage-merge` · `organize-redaction` · `redaction-consumer-contract` ·
`declarative-redaction-boundary` · `snapshot-result-protection` · `snapshot-settlement` ·
`bundle-zip` · `network-body-policy`

> **迁移方式由你判断**，但每处必须满足：
> - 夹具目录由 `createTempDir` 创建；
> - 该测试的清理在测试结束时保证执行（`after` 钩子 / `finally` / 文件级 teardown 均可）；
> - **不得**为了让门禁变绿而 `rmSync` 掉不属于本测试的目录；
> - 保持各测试的**原有断言与语义不变**（只改目录生命周期，不改测什么、怎么测）。

### 2.4 不得触碰（越界即 BLOCK）

- ❌ 不得修改 `src/**` —— 本工单是纯测试基础设施修复，产品代码零改动。
- ❌ 不得修改 `dist/**`（那是构建产物）。
- ❌ 不得改 `config/default-rules.json`、`docs/**`、`.scratch/v1-implementation/**`。
- ❌ **不做 H2**（不在 `scripts/run-tests.mjs` 加编排层清扫）。
- ❌ 不得放宽任何现有断言来换取绿灯。
- ❌ 不得删除或 skip 任何现有测试用例。

---

## 3. 验收判据（主会话独立复核用，你必须能自证）

按顺序执行，每步都要给出**实测数字**：

```bash
# ① 编译
npm run build            # EXIT=0

# ② 回归测试自证（先看红后看绿，见 2.2 纪律）
node --test dist/tests/temp-dir.test.js

# ③ 单文件判据（原为 RED）
ISO=.scratch/tlp-v; rm -rf $ISO; mkdir -p $ISO
TEMP="D:/development/网页采集/$ISO" TMP="D:/development/网页采集/$ISO" \
  node --test dist/tests/verify-archive.test.js > $ISO/r.txt 2>&1
node .scratch/temp-leak-probe.cjs verify $ISO     # 期望 GREEN

# ④ 逐文件确认（14 个动态确认过的文件必须全 GREEN）
# ⑤ 全量门禁 + 泄漏总量（基线：113 个 → 期望 0）
ISO=.scratch/tlp-all; rm -rf $ISO; mkdir -p $ISO
TEMP="D:/development/网页采集/$ISO" TMP="D:/development/网页采集/$ISO" \
  node scripts/run-tests.mjs > $ISO/r.txt 2>&1
node .scratch/temp-leak-probe.cjs verify $ISO     # 期望 RED 0 个

# ⑥ 全量门禁的既有残留不得恶化（基线：unit 466/468 + headful 5/5）
```

**已知且允许不动的两项残留**（基线对照已确认非本轮引入，禁止"顺手修"）：
- `verify-archive.test.js` P1#1 `spawnSync node EBUSY`（本机沙箱残留）
- `video-budget.test.js` 票 07 标准档 覆盖率 88.90% < 90%（R1-4 族负载敏感 flake）

---

## 4. 交付物

1. `tests/temp-dir.ts`（新接缝）
2. `tests/temp-dir.test.ts`（回归测试，**含反向用例**）
3. 26 个测试文件的迁移（清单须逐文件列出，说明每处的清理时机）
4. 一份简短报告 `.scratch/v1-implementation/temp-leak-fix-report.md`：
   根因 · 修法 · 前后数字对比（113 → ?）· 已知残留 · **如实标注未验证项**
5. **不得** commit / push（由主会话统一处理）

---

## 5. 交付前自检清单

- [ ] `npm run build` EXIT=0
- [ ] 回归测试里有**能变红**的反向用例（自己跑一次证明它会红）
- [ ] 24+ 文件全部迁移完毕，无遗留裸 `mkdtempSync`
- [ ] `src/**` 零改动（`git diff --stat src/` 无输出）
- [ ] 全量门禁 113 → 0
- [ ] 既有 2 项残留未恶化（466/468 + 5/5）
- [ ] 报告里的每个数字都是实测，不含"应该/预计"
