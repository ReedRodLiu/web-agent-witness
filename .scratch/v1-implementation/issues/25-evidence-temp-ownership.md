# 工单 24 补充：产品侧泄漏源（方案 A — 显式所有权）

> 主会话签发。承接工单 24 的第二阶段。
> 前置：工单 24 已完成测试侧迁移（全量泄漏 530 → 12），其中 **11 个来自本工单的产品代码**。
> 权威反馈回路 = `.scratch/temp-leak-probe.cjs`（前缀口径已于 2026-10-06 修正为 `/^ac-/`）。

---

## 1. 现状

### 1.1 唯一泄漏点

`src/verify/verify-evidence.ts:63`

```ts
export function verifyEvidence(runDir: string): EvidenceVerifyResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(analysisDir)) { throw ... }
  const copiedTo = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-no-raw-'));  // ← 泄漏
  copyDir(analysisDir, copiedTo);
  const result = assertEvidenceReachable(copiedTo);
  return { runId, pass, analysisSource, copiedTo, rawProvided: false, danglingRefs, checks, result };
}
```

全量门禁单轮产生 **11 个** `ac-evidence-no-raw-*` 残留（迁移前 26 个，测试侧 `verify-evidence.test.ts` 已修 2 个）。

### 1.2 为什么不能直接删

`copiedTo` 有**真实消费方**，删了会破坏语义：

| 消费方 | 用途 |
|---|---|
| `tests/verify-evidence.test.ts:82-84` | 断言 `r.copiedTo` 存在、不等于 `runDir`、且内部**不含 `raw/`** |
| `src/verify/verify-evidence.ts:97`（CLI `main()`） | `console.log('  无 raw 临时副本 = ' + r.copiedTo …)` —— 打印给**人核查** |

即：这份临时副本是「交给验收人眼看的无 raw 环境证据」，**不是纯粹的中间产物**。

### 1.3 全部调用方（4 处，务必逐个处理）

| # | 文件 | 形态 | 风险 |
|---|---|---|---|
| 1 | `src/verify/verify-v1.ts:58` | `const ev = verifyEvidence(runDir); evidencePass = ev.pass;` | 短作用域，易加 finally |
| 2 | `src/verify/verify-report.ts:76`（`safeEvidence`） | `return verifyEvidence(runDir)` —— **返回类型 `EvidenceVerifyResult \| {error}`** | ⚠ **对象逃逸**：结果跨函数传递，生命周期长于 `verifyEvidence` 调用 |
| 3 | `tests/verify-evidence.test.ts:74` | `const r = verifyEvidence(runDir)`，随后断言 `r.copiedTo` | 需在断言**之后**才清理 |
| 4 | `tests/verify-evidence.test.ts:91` | `assert.throws(() => verifyEvidence(runDir))` | 抛错路径不得泄漏（抛错前是否已建目录？需查证并保证） |

---

## 2. 设计约束（方案 A：显式所有权）

**核心语义**：谁创建谁清理，且**清理时机由消费方显式决定**（不能函数返回前就删——那会让 `copiedTo` 断言与 CLI 打印失效）。

### 2.1 建议契约（在 `src/verify/verify-evidence.ts` 上）

```ts
export interface EvidenceVerifyResult {
  runId: string;
  pass: boolean;
  analysisSource: string;
  /** 无 raw 临时副本路径。⚠ 仅在 dispose() 之前有效；dispose 后该目录已删除。 */
  copiedTo: string;
  /** 显式所有权：释放 copiedTo 目录。幂等（连调两次不报错）。清理失败不抛（基础设施问题不该让 verify 变红）。 */
  dispose(): void;
  /** dispose 是否已执行（供报告/断言如实标注，避免"路径还在但已失效"的误报）。 */
  disposed(): boolean;
  // …既有字段不变（rawProvided / danglingRefs / checks / result）
}
```

**硬性要求**：

| # | 要求 | 为什么 |
|---|---|---|
| R1 | `dispose()` **幂等** —— 连调两次不抛 | 调用方容易在 `finally` 与显式路径都调一次 |
| R2 | `dispose()` **清理失败不抛异常** | 与 `tests/temp-dir.ts` 的既定契约一致；且 verify 的 pass/fail 不该被临时目录清理失败污染 |
| R3 | 清理范围**只限自己创建的那一个目录** | 严禁扫/删 TEMP 下任何其他目录 |
| R4 | `dispose()` 后 `copiedTo` 字段**保留**（不置空），由 `disposed()` 标注失效 | 否则 `verify-report`/`verify-v1` 打印它会得到 undefined |
| R5 | `verifyEvidence` 抛错时**不得泄漏** | 调用方 #4 的 `assert.throws` 场景；需在 `copyDir` 之前就把"建了目录"这件事纳入 try 保护 |
| R6 | CLI `main()` 路径必须 `dispose()`（在打印完之后） | 人已看到路径 → 打印后即可清理 |

### 2.2 4 个调用方的处理（逐个都要改，不得遗漏）

- **#1 `verify-v1.ts`**：`try { … } finally { ev.dispose(); }`（注意现有 try/catch 结构，`dispose` 不能被 `catch` 吞掉的具体路径吞掉）。
- **#2 `verify-report.ts`** ⚠ **最难**：对象逃逸。`safeEvidence` 返回的结果会被 `writeVerifyReport` 长期持有并读取字段。
  你需要**自己选一种**并写清理由，可选方向（不限于此）：
  - 让 `safeEvidence` 的调用方在**用完所有字段后** `dispose()`；
  - 或给 `verifyEvidence` 增加 `opts.keepTemp?: boolean`（`verify-report` 需要把路径写进 `report.md` 供人核查 ⇒ 该路径下不清理；其余路径清理）；
  - 或 `writeVerifyReport` 结束时统一 dispose。
  **判据**：`report.md` 里出现的 `copiedTo` 路径在报告写完后**必须不再残留于磁盘**（除非显式声明为「有意保留」）。
- **#3 `tests/verify-evidence.test.ts:74`**：断言全部跑完后再 `r.dispose()`；并**新增一条断言**：`dispose()` 后 `fs.existsSync(r.copiedTo) === false` 且 `r.disposed() === true`。
- **#4 `tests/verify-evidence.test.ts:91`**：确认抛错路径不泄漏，并**加断言**验证。

### 2.3 回归测试（必须先写、先看红）

在 `tests/verify-evidence.test.ts` 补：

| 用例 | 断言 |
|---|---|
| `dispose()` 幂等 | 连调两次不抛；第二次目录仍不存在 |
| `dispose()` 后目录真被删 | `existsSync(r.copiedTo) === false` |
| `disposed()` 反映状态 | dispose 前 `false`、后 `true` |
| dispose 后 `copiedTo` 字段仍在 | `typeof r.copiedTo === 'string'` 且非空（R4 防回归） |
| **反向（关键）**：不调 dispose | 目录**仍在** ⇒ 证明判据非恒真，且泄漏确实由未 dispose 造成 |
| 抛错路径不泄漏 | 走 `assert.throws` 那条后，TEMP 中 `ac-evidence-no-raw-*` 增量为 0 |

> **纪律**：反向用例是核心。删掉它，本工单的回归锁就退化为恒真断言。
> 参考既有做法：`tests/policy-completeness.test.ts` §2-F1 的「非真空反证」节、`tests/temp-dir.test.ts` 的反向用例。

---

## 3. 不得触碰

- ❌ 不得删除 `copiedTo` 字段或把临时副本改为"不打印不返回" —— 那会破坏人核查能力与既有断言。
- ❌ 不得让 `dispose()` 抛出异常（违反 R2）。
- ❌ 不得在 `dispose()` 里扫 TEMP 删别人的目录（违反 R3）。
- ❌ 不得为了让门禁变绿而放宽既有断言、skip 测试。
- ❌ 不得改 `docs/schema-v0.1.md`（冻结输入）。
- ❌ 不得改 `config/default-rules.json`。
- ❌ 不做 H2（不在 `scripts/run-tests.mjs` 加编排层清扫）。
- ❌ **不 commit、不 push**（主会话统一处理）。

---

## 4. 验收判据（主会话独立复核）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
npm run build                    # ① EXIT=0

# ② 回归测试（含反向用例）
node --test dist/tests/verify-evidence.test.js
node --test dist/tests/verify-v1.test.js
node --test dist/tests/verify-report.test.js

# ③ 单文件判据（原为 RED，期望 GREEN）
ISO=.scratch/tlp-ev; rm -rf $ISO; mkdir -p $ISO
TEMP="D:/development/网页采集/$ISO" TMP="D:/development/网页采集/$ISO" \
  node --test dist/tests/verify-evidence.test.js > $ISO/r.txt 2>&1
node .scratch/temp-leak-probe.cjs verify $ISO

# ④ 全量门禁 + 泄漏总量
ISO=.scratch/tlp-final; rm -rf $ISO; mkdir -p $ISO
TEMP="D:/development/网页采集/$ISO" TMP="D:/development/网页采集/$ISO" \
  node scripts/run-tests.mjs > $ISO/r.txt 2>&1
node .scratch/temp-leak-probe.cjs verify $ISO   # 期望 0；至少 ac-evidence 归零

# ⑤ 既有残留不得恶化（基线 unit 469/472 或 466/468 视口径，见主会话说明）
```

### ⚠️ 必须无沙箱复跑

本机 WorkBuddy 注入的 `node-brokered-fs-shim.cjs` 会按"每轮累计删除数"拦截 `rmSync`，
在**沙箱内**会让 `organize-evidence` 等报 `EPERM`、并让 `cleanupAllTempDirs` 的删除被拒
⇒ **后台（沙箱内）跑的失败可能是假 RED，且"有残留"可能是环境所致**。
判"是否回归"与判"泄漏是否真清"都**必须**用无沙箱路径复跑一次。
（已确证：`organize-evidence` 沙箱内 `EPERM` 报 fail，无沙箱 36/36 PASS。）

### 已知且**允许不动**的残留

- `verify-archive.test.js` P1#1 `spawnSync node EBUSY`（本机沙箱残留）
- `video-budget.test.js` 票 07 标准档 覆盖率 88.90% < 90%（R1-4 族负载敏感 flake）

---

## 5. 交付物

1. `src/verify/verify-evidence.ts` —— 所有权契约（`dispose` / `disposed`）+ 抛错路径不泄漏
2. 4 个调用方的逐个改造（**逐个列出，说明各自的 dispose 时机**）
3. `tests/verify-evidence.test.ts` 的回归用例（含反向）
4. 报告追加到 `.scratch/v1-implementation/temp-leak-fix-report.md`（**沿用工单 24 的报告文件，追加一节，不要新建**）
5. 报告中必须包含：全量泄漏的前后数字、`ac-evidence` 归零的证据、
   **你在 #2 `verify-report` 对象逃逸上做的选择及理由**、以及任何未验证项（如实写，不要粉饰）

## 6. 自检清单

- [ ] `npm run build` EXIT=0
- [ ] 6 条回归用例齐全，且**反向用例实测能变红**（贴出"红"那次输出）
- [ ] 4 个调用方全部改造，逐个有 dispose 时机说明
- [ ] `dispose()` 幂等 + 不抛 + 只删自己那一个目录（三条都验过）
- [ ] 抛错路径不泄漏
- [ ] 全量门禁 `ac-evidence` 归零（无沙箱复跑确认）
- [ ] 既有 2 项残留未恶化
- [ ] 报告每个数字都是实测
