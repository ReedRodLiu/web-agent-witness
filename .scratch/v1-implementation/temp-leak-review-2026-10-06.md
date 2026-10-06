# 独立审核报告：临时目录泄漏治本（工单 24 + 工单 25）

> **审核方立场**：独立审核，未参与两单实现。**不采信实施者任何自述**，所有数字均为本人复跑所得。
> 审核日期：2026-10-06审核对象：`issues/24-temp-dir-leak.md`、`issues/25-evidence-temp-ownership.md`
> 基线commit：`65d7b620`（工作区未提交，符合工单纪律）

---

## 结论：**PASS WITH NON-BLOCKING NOTES**

治本效果属实且可复现（**全量泄漏 0**，本人独立实测），R1–R6 六条契约全部落地且非恒真，
无越界改动，无 assertion放宽/skip/删测试，未 commit，未改冻结输入。

**但实施者报告中有一处事实性错误**（把 4 个门禁残留失败说成"位于我未改动的文件"，实际 4 个全都被本轮改动过），
以及**一处 R2 清理失败语义的设计缺陷**（比实施者自述的更严重：失败后**永不再重试**）。
两者均不推翻治本结论，故判 PASS WITH NON-BLOCKING NOTES，但必须留痕。

| 档位 | 数量 | 事项 |
|---|---:|---|
| **BLOCK** | **0** | —— |
| NOTE | 6 | N1–N6（见末章） |

---

## 0. 审核方法与自证

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
```

- **全部判定性复跑均在无沙箱路径**（`dangerouslyDisableSandbox: true`）。
  理由见N6：沙箱内 WorkBuddy 注入的 `node-brokered-fs-shim.cjs` 会伪造 `EPERM`，且按"每轮累计删除数"
  拦 `rmSync`，会让 dispose 被拒 ⇒ 假 RED + 假"有残留"。
- 变异测试**已字节级复原**，自证见 §4.3。
- 基线对照用 `git worktree add`另建 pristine HEAD（已`worktree prune` 清理）。
- `.scratch/temp-leak-probe.cjs` / `temp-leak-scan.cjs` **全程只读**（仅 `verify` 模式读取）。
- 本人新增的探针只放`.scratch/aud-backup/`，**未改任何实现代码**（唯一临时改动是变异，已复原）。

---

## 1. Q1 — 数字是否属实 ✅（结论属实，但"530"是伪前提）

### 1.1 本人独立复跑的数字

| 项 | 本人实测 | 实施者声称 | 判定 |
|---|---:|---:|---|
| **全量门禁泄漏目录总数** | **0** | 0 | ✅ 属实 |
| 全量门禁用例总数 | **479** | 479 | ✅ 属实 |
| unit 车道 pass/fail | **475 / 4** | 475 / 4 | ✅ 属实 |
| `verify-evidence.test.js` | **9 pass / 0 fail**，泄漏 0 | 9/9 | ✅ 属实 |
| `verify-v1.test.js` | **4 pass / 0 fail**，泄漏 0 | 4/4 | ✅ 属实 |
| `verify-report.test.js` | **2 pass / 0 fail**，泄漏 0 | 2/2 | ✅ 属实 |

复跑命令（隔离 TEMP，无沙箱）：

```bash
ISO=.scratch/aud-q1-after; mkdir -p $ISO
TEMP="D:/development/网页采集/$ISO" TMP="D:/development/网页采集/$ISO" \
  node scripts/run-tests.mjs > $ISO/r.txt 2>&1
node .scratch/temp-leak-probe.cjs verify .scratch/aud-q1-after
```

探针输出：

```
遗留目录 : 0
判据: GREEN —— 无泄漏
```

`r.txt` 内TAP 汇总（第 3198–3201 行）：

```
# tests 479
# pass 475
# fail 4
```

> **口径说明（重要）**：本轮门禁在 headful 车道（`float-ui.test.js`，浏览器 headful）
> 上挂起超过 1 小时未收尾，我主动终止了该进程。**这不影响泄漏结论**，理由见 §1.3。

### 1.2 "530 → 12 → 0" 的前三段：**"530" 无出处，是工单 25 的伪前提**

用户要求核验的 "530" 我全仓追查，结论：

- `530` 在**工单 24 原文与工单 24 交付报告中均无出处**（`grep -rn "530"` 命中 0）。
- 唯一出处是**工单 25 自己第 4 行的前置描述**：
  `.scratch/v1-implementation/issues/25-evidence-temp-ownership.md:4`
  > 前置：工单 24 已完成测试侧迁移（全量泄漏 530 → 12）

- 而**实施者没有照抄这个数字**，其报告 `temp-leak-fix-report.md:10` 明确写：
  > 测试侧夹具泄漏已治本：全量门禁单轮泄漏 **265 → 11**（降幅 254）。
  > ⚠️ **本工单基线数字 113 与实测 265 不符**，原因见 §2，已如实上报并请求重新定案。

**审核方判断**：工单 25 写的 "530" 与工单 24 原文的 "113" 两处都不作数。
实施者**拒绝沿用未经实测的前置数字、并显式标注分歧**，这是**正确的做法**（若实施者顺着写530→0，
反而是编造）。真实基线是**265**，故正确表述为 **265 → 11 →（+11）12 → 0**。

⚠️ 一处**待裁定的口径断层**（NOTE N1）：工单 25 写"24 完成后 12"，实施者报告写"11"。
差1 个 `ac-m12-bAP1V9`，实施者在 §14.3 归因为并发产物（该文件单跑 15/15 PASS、泄漏 0）。
本人未复现出这1 个（本人两轮复跑均直接为 0），**倾向支持**其归因，但**未做根因定位**。

### 1.3 为何 headful 挂起不影响泄漏结论

`tests/float-ui.test.js` 全仓 `os.tmpdir|mkdtemp` 命中 **0 次**（本人实测 `grep -c` = 0），
它只import playwright，产物为 `playwright_chromiumdev_profile-*`（隔离目录实测可见），
**不产生任何 `ac-*` 目录**。故泄漏判据（`/^ac-/` 目录）的权威来源是 unit 车道，而 unit 车道已完整跑完并收口。
本人在 headful 期间及终止后各查一次隔离目录，`ac-*` 计数**两次均为 0**。

---

## 2. Q2 — 判据本身可信吗 ✅（口径无缺陷，不构成 BLOCK）

用户明确要求"若发现口径缺陷直接报 BLOCK"。**我逐项搜过后，未发现缺陷，故不报 BLOCK。**

### 2.1 `os.tmpdir()` 全仓用法（含手工拼接，不只 `mkdtempSync`）

`grep -rn "os\.tmpdir()" src/ tests/ scripts/` 全量枚举，**逐类归类**：

| 形态 | 数量 | 处置 |
|---|---:|---|
| `mkdtempSync(join(os.tmpdir(), 'ac-…'))` | 1（`src/verify/verify-evidence.ts:107`） | 本轮治本对象 |
| `tests/temp-dir.ts:45` `createTempDir(prefix)` | 1 | 本轮新接缝，**全仓唯一 mkdtemp 入口** |
| 手工 `join(os.tmpdir(), 'ac-…')` + `mkdirSync` | 16 处字面量 | 见下表|
| 临时**文件**（非目录） | 1（`ac-params-missing-*.json`） | 见 §2.4 |
| 仅读TEMP 做**路径断言**（不建目录） | 4（`console-storage`×2 / `snapshot-trigger` / `struct-serialization:594`） | 不产生目录 |
| 固定名共享根 | 1（`scripts/crash-drill.js:54` `ac-crash-drill`） | **不在门禁内**（见 §2.5） |

手工拼接的 16 个字面量前缀（`grep -rhoE "join\(os\.tmpdir\(\),\s*'[^']*'"` 去重）：
`ac-console-` / `ac-console-secret-` / `ac-crash-drill` / `ac-e2e-` / `ac-evidence-no-raw-` /
`ac-fallback-` / `ac-params-missing-` / `ac-probe-ambiguity-` / `ac-render-` / `ac-result-e2e-` /
`ac-snap-` / `ac-storage-` / `ac-struct-` / `ac-struct-gzip-` / `ac-suppress-e2e-` / `ac-xxx-`

### 2.2 有没有前缀不以 `ac-` 开头却仍是本项目夹具的目录？**没有**

我把仓库里**所有** `createTempDir()` 实参（55 个前缀）+所有 `join(os.tmpdir(),…)` 字面量（16 个）
合并去重后逐个检查，**全部以 `ac-` 开头**，无一例外。`/^ac-/` 口径**无漏检**。

反向确认口径修正是必要的且已到位：探针原口径 `/^ac-[a-z]+-/` 会漏掉含数字/大写的前缀
（`ac-m12-`、`ac-m16o-`、`ac-dynA-` 等）。现口径 `/^ac-/` 是正确口径。
`tests/temp-dir.ts:36` 的 `FIXTURE_PREFIX` 与探针一致（都是 `/^ac-/`），**两处口径同步，无漂移**。

### 2.3 有没有 `mkdtempSync` 出现在**注释**里被误计？**没有误计，且不影响判定**

`mkdtempSync` 在注释中出现 4 处（`policy-completeness.test.ts:145`、`temp-dir.test.ts:6`、
`temp-dir.ts:8`、`verify-evidence.test.ts:9`）——这些是**文档字符串**，不产生任何目录。
关键点：探针 `snapshot()` 判据是 **`e.isDirectory() && PREFIX.test(e.name)`**，
即**只数磁盘上真实存在的目录**，不读源码文本 ⇒ **注释里的 `mkdtempSync` 在原理上就不可能被计入**。
口径机制上不存在误计可能。

### 2.4唯一理论盲区（NOTE N2，非 BLOCK）

探针 `snapshot()` 只统计**目录**（`e.isDirectory()`），而仓库里存在**临时文件**用法：
`tests/params-config.test.ts:94` → `ac-params-missing-<ts>.json`。

- 实测**不泄漏**：该路径只被 `loadParams` **读取**（用于验证"配置缺失回落内置冻结值"），从不写入。
  本人实测隔离目录内该文件**未被创建**。
- 但这是**口径的真实盲区**：若将来有人改成"先写再读"，泄漏会被探针**静默漏掉**。
- 判定：**不报 BLOCK**（当前无实际泄漏，且探针是只读纪律对象、我不改）。
  建议后续把判据扩为`isDirectory() || isFile()`。

### 2.5 `scripts/crash-drill.js` 的固定名 `ac-crash-drill` 不在门禁口径内（NOTE N3，非 BLOCK）

`scripts/crash-drill.js:54` 的`ROOT = join(os.tmpdir(), 'ac-crash-drill')` 是**固定名共享根**，
非 `mkdtemp`、非随机后缀，且第 357–358 行 `rmSync` + `mkdirSync` 重建。
`grep -n "crash-drill" scripts/run-tests.mjs` 命中 **0** ⇒ **它是独立脚本，不在全量门禁内**，
其目录不进入 `run-tests.mjs` 的隔离 TEMP 统计。这解释了工单 24 报告 §6 提到的分组口径差异，
**不是本次改动引入**，也不是判据缺陷。

---

## 3. Q3 — 契约 R1–R6 逐条核验

实现位于 `src/verify/verify-evidence.ts:58-71`（`makeOwnerDisposer` 闭包）与 `:101-132`（`verifyEvidence`）。

| # | 契约 | 判定 | 我的独立证据 |
|---|---|---|---|
| R1 | `dispose()`幂等 | ✅ | 实现 `if (released) return;`（:61）。用例 #3 连调两次 `assert.doesNotThrow`，本人复跑通过。 |
| R2 | 清理失败不抛 | ⚠️ **语义有缺陷** | 实现 `try{rmSync}catch{}`（:63-68）确实不抛。**但失败语义有问题，见 §3.2**。 |
| R3 | 只删自己那一个目录 | ✅ **无反例** | 见 §3.1 专项实测。 |
| R4 | dispose 后 `copiedTo` 仍在 | ✅ | 返回对象 `:124` 该字段从不改写；用例 #6 断言 `typeof === 'string'`、非空、且 `=== before`。本人复跑通过。 |
| R5 | 抛错路径不泄漏 | ✅ | `mkdtemp` 之后全部包在 try 内（:112-119），`catch` 先 `dispose()` 再 `throw e`。**且实施者补的用例 #9 真有牙齿**（见 §4）。 |
| R6 | CLI 打印后清理 | ✅ **本人独立实跑** | 见 §3.3。 |

### 3.1 R3 反例专项：dispose 是否可能删掉不属于它的目录？**不可能**（✅ 通过）

我不止读代码，**实测造"别人的目录"**（探针 `.scratch/aud-backup/probe-r3-counterexample.cjs`）：
造 2 个**同前缀** `ac-evidence-no-raw-OTHERONE/TWO` + 1 个**异前缀** `ac-someone-else-entirely`，
各放哨兵文件，然后 dispose 自己的副本：

```
我的副本已删            = true（期望 true）
别人同前缀 #1 仍在        = true（期望 true）
别人同前缀 #2 仍在        = true（期望 true）
别人异前缀 #3 仍在        = true（期望 true）
哨兵文件完好 #1        = true
哨兵文件完好 #3        = true
调用方 analysis/ 完好   = true
TEMP 中 ac-evidence-no-raw-* 计数 = 2（期望 2：只剩别人的两个）
```

**结构性论证**：`makeOwnerDisposer(dir)` 的 `dir` 是**闭包捕获的单个字符串**，
来自 `mkdtempSync` 的返回值（:107→:110），**函数体内零TEMP 遍历、零前缀匹配、零 glob**。
不存在"按前缀批量删"的代码路径 ⇒ R3 在结构上不可能被违反。

### 3.2 R2 失败语义：**我判定这是设计缺陷（NOTE N4，非 BLOCK）**

实施者自述："把 `released = true` 放在 `rmSync` 之前，所以清理失败时 `disposed()` 报true 而目录仍在"，
并主动列为未验证项请主会话裁定。我**实测了**这条路径（注入 `fs.rmSync` 抛错）：

```
copiedTo                    = ...ac-evidence-no-raw-vZB14n
dispose 前存在                = true
dispose 前 disposed          = false
--- rmSync 被注入为抛错 ---
dispose() 是否抛异常          = 否            ← R2 名义上满足
disposed() 报= true     ← 问题：谎报"已清理"
目录是否仍在磁盘             = true     ← 问题：实际未删
失败后再 dispose() 抛        = 否
恢复 rmSync 后目录仍在        = true    ← 问题：幂等 early-return ⇒ 永不重试
```

**我的立场：这是设计缺陷，且比实施者描述的更严重。** 三点理由：

1. **`disposed()` 语义与文档自相矛盾。** 接口注释（`verify-evidence.ts:44`）写
   "供报告/断言**如实标注**'路径已失效'"。但清理失败时路径**仍然有效**，
   `disposed()` 却报 `true` ⇒ 调用方会据此打印"已清理"，而磁盘上目录还在。
   这正是该字段被设计出来要**避免**的"误报"，实现反而制造了它。
   （与 `tests/temp-dir.ts:65` 的对照很说明问题：那边**只在 `rmSync` 成功后**才`registry.delete(dir)`，
   并让失败项留在注册表里以便 `verifyTempDirClean()` 观测到。**同一批工单里两种相反做法。**）

2. **失败后永不重试。** `released = true` 早置+ 幂等 `early-return` ⇒ 一旦失败，
   后续任何 `dispose()` 都是 no-op，**目录永久残留**且无人再尝试。
   实测最后一行「恢复 rmSync 后目录仍在 = true」即证据。
   这与"治本"目标直接冲突：本工单的全部价值就是"不残留"，而 R2 的实现让"删不掉"变成"永久删不掉"。

3. **本机不是假想场景。** 本机 `node-brokered-fs-shim.cjs` 会按累计删除数拦 `rmSync` 抛 `EPERM`
   ⇒ 这条分支在**本机实测可触发**，不是理论风险。

**为什么仍判 NOTE 而非 BLOCK**：当前 4 个调用方（`verify-v1` 短作用域、`verify-report` finally、
CLI、测试）都是"dispose 后即丢弃对象"的形态，`disposed()` 在生产路径上**没有被用于任何判定**，
故缺陷当前**不产生错误的对外结论**，也不影响泄漏数字（正常路径 `rmSync` 不抛）。
但它是**已实测可触发的语义陷阱**，一旦将来有人写 `if (!r.disposed()) 告警` 就会误判。
**建议修法**（不属本工单范围，留给主会话裁定）：把 `released = true` 移到 `rmSync` **成功之后**，
或让 `disposed()` 如实反映"已释放"而非"已尝试"，并给失败留重试路径。

### 3.3 R6 专项：CLI 打印后清理（✅ 本人独立实跑，非采信自述）

实施者 §14.4 称"未复核 `verify:v1`/`verify-report` CLI"、只测了 `verify-evidence` CLI。
我**独立实跑**了 `verify-evidence` CLI（真实 run `out/run-2026-09-06T19-21-25-9247`）：

```
CLI EXIT=1
[verify:evidence] run=run-2026-09-06T19-21-25-9247
  源 analysis/ = out\run-2026-09-06T19-21-25-9247\analysis
  无 raw 临时副本 = ...\ac-evidence-no-raw-xFGxME（H 项因无 rawTimeline 而 SKIP）
  ... 共 18 行完整打印，含全部A–H 检查项与结论
遗留目录 : 0
判据: GREEN —— 无泄漏
```

⇒ 人眼需要的路径**先打印、后清理**，R6 成立。（`EXIT=1` 是因为该历史 run 的 analysis 不自洽、
七清单检查 FAIL，与本工单无关。）

---

## 4. Q4 — 回归测试是否非恒真✅（变异测试出真红，且已字节级复原）

### 4.1 变异方法

把 `dispose` 内的 `fs.rmSync(dir, { recursive: true, force: true });` **桩掉**（保留 try/catch 结构）：

```ts
try {
  // R3：只删 dir 这一个，绝不扫 TEMP。
  // ==== AUDIT MUTATION（临时变异，审核后必须复原）====
  // 变异点：把 rmSync 桩掉，使 dispose() 不再真正删除目录。
  // void dir;
} catch {
```

`npm run build` ⇒ **EXIT=0**，随后跑同一组用例。

### 4.2 变异体的"红"输出（真实 FAIL，非恒真）

```
TEST EXIT=1
not ok 1 - 自包含 analysis/：verifyEvidence 整体 pass=true，H 项 SKIP（pass=null）
ok   2 - analysis/ 缺失：verifyEvidence 抛错（不静默 PASS，回指整理阶段）
not ok 3 - dispose() 幂等：连调两次不抛，且第二次后目录仍不存在
not ok 4 - dispose() 后目录真被删：existsSync(copiedTo) === false
ok   5 - disposed() 反映状态：dispose 前 false、后 true
ok   6 - R4 防回归：dispose 后 copiedTo 字段仍在且为非空 string（不得置空）
not ok 7 - 反向（关键）：不调 dispose 时目录仍在 —— 证明上面几条判据非恒真
ok   8 - 抛错路径不泄漏：analysis/ 缺失时 TEMP 中 ac-evidence-no-raw-* 增量为 0
not ok 9 - R5 抛错路径不泄漏：analysis 存在但 copyDir 中途抛错时，增量也必须为 0
# tests 9
# pass 4
# fail 5

遗留目录 : 7
判据: RED —— 7 个夹具目录未清理（泄漏成立）
```

**5 条真实 FAIL + 泄漏探针 RED**。反向用例 #7 的失败详情：

```
not ok 7 - 反向（关键）：不调 dispose 时目录仍在 —— 证明上面几条判据非恒真
  location: 'dist/tests/verify-evidence.test.js:143:22'
  error: |-
    收尾 dispose 后目录应已删除
    true !== false
  code: 'ERR_ASSERTION'
  expected: false
  actual: true
```

R5 用例 #9 的失败详情（**实测捕获真实泄漏 1 个**）：

```
not ok 9 - R5 抛错路径不泄漏：analysis 存在但 copyDir 中途抛错时，增量也必须为 0
  location: 'dist/tests/verify-evidence.test.js:169:22'
  error: |-
    R5：建目录之后抛错也必须回收副本（增量为 0）
    7 !== 6
  code: 'ERR_ASSERTION'
```

**结论：9 条用例非恒真。** 桩掉 `rmSync` 必红，且**探针同步判RED**（7 个残留）。
用户要求"若无法让任何用例变红 ⇒ 报 BLOCK"——**未触发该条件**。

**关于用户点名的第 6 条断言**：实施者自述工单 §2.3 第 6 条（`analysis/` 缺失 ⇒ 增量 0）
"照写即恒真"，并补了用例 #9（`analysis` 是**文件** ⇒ `existsSync` 为 true ⇒ `mkdtemp` 后
`copyDir` 抛 `ENOTDIR`）作为真正有牙齿的那条。
**我核验此说法属实**：`:103` 的 `existsSync(analysisDir)` 在 `:107` 的 `mkdtempSync` **之前**，
故"analysis 缺失"确实在**建目录之前**就抛了，天然不泄漏 ⇒ 该条确实无法证伪。
**而补强的 #9 在变异体下真的红了（7 !== 6）⇒ 补强必要且有效。**
用户第 6 条声明（"analysis/ 是文件时 `existsSync` 对文件返回 true 会抛 ENOTDIR 且泄漏，实测泄漏 1 个"）
—— **完全属实**，我以变异体输出独立证实。

### 4.3 复原自证（字节级）

```bash
cp .scratch/aud-backup/PRISTINE.ts src/verify/verify-evidence.ts
md5sum       → c7384c9fd7e32d578f6e952210ffce53   （与变异前基线逐位相同）
git hash-object → b41f9d91affa6fd171a565ab50f6087663535b96  （与变异前基线逐位相同）
diff 备份 vs 现文件 → 空（字节级还原）
grep -rn "AUDIT MUTATION" src/ tests/ dist/ → 0 命中（无残留）
```

复原后重编译复跑，**绿已回归**：`BUILD EXIT=0` / `# tests 9 # pass 9 # fail 0` / `遗留目录 : 0`。

---

## 5. Q5 — 越界检查 ✅（零越界）

| 检查项 | 结果 | 证据 |
|---|---|---|
| 放宽既有断言 | ✅ 无 | `git diff -- tests/` 中被删行含 `assert|test(|expect` 的命中 **0** |
| skip / only / todo | ✅ 无 | 新增行中 `.skip(`/`.only(`/`.todo(` 命中 **0** |
| 删测试 | ✅ 无 | 同上；`tests/` 删除行合计 81 行，**全部**为被替换的 `mkdtempSync(...)` 行与 import 行 |
| 改`docs/schema-v0.1.md` | ✅ 零 | `git diff --stat -- docs/ config/` 输出**为空** |
| 改 `config/default-rules.json` | ✅ 零 | 同上 |
| 改 `scripts/`（含 H2 编排层） | ✅ 零 | `git diff --stat -- scripts/` 输出**为空** |
| commit | ✅ **未 commit** | `git log -1` = `65d7b62`（票 20 的 docs 提交，**与本两单无关**）；本轮改动全部停留在工作区未提交 |
| 探针只读 | ✅ | `.scratch/temp-leak-probe.cjs` 未出现在 `git status` 修改清单 |

> `package.json` 在 `git status` 里显示 ` M`，但 `git diff --numstat` 输出为空、
> 且 `git hash-object` 与 `HEAD:package.json` **哈希相同**（`d38b2e70…`）⇒ **内容零变化**，
> 仅为 CRLF/LF 行尾标记，不构成改动。

### 5.1 30 个测试文件迁移是否只改目录生命周期？✅（抽查 4 个，零断言改动）

按要求抽查 `bundle-clean` / `crash-safety` / `organize-evidence` / `verify-archive`，
`git diff` 逐行看**全部改动只有两类**：

1. `import { test }` → `import { test, after }` + 追加
   `after(() => { cleanupAllTempDirs(); });`
2. `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` → `createTempDir('ac-xxx-')`

**"测什么、怎么测"完全未动**：无一处 `test(` 标题、`assert.*` 期望值、fixture 内容、
被测对象调用发生变化。`organize-evidence` 改动最多的 13 处也全是 `makeEvidenceRun`/`makeMinimalRun`/
`clone`等**造目录函数**内部一行替换，其后所有断言路径拼装逻辑不变。

唯一**带语义说明**的改动在 `video-budget.test.ts`（保留了"共享根 + suffix 子目录"形态，
因为 suffix 参与多处断言路径拼接）——实现者的处理**正确且已注释说明**。

---

## 6. Q6 — 门禁既有残留是否恶化 ✅（未恶化，4 个失败均为既有/环境类）

本人复跑 unit 车道**独立核对失败清单**（非引用实施者）：

| # | 失败用例 | 归属文件 | 原因 | 归因判定 |
|---|---|---|---|---|
| 193 | 字节级幂等：flows.json 字节一致 | `organize-m3-flows.test.js:569` | `EPERM … node-brokered-fs-shim.cjs:594` | **环境类** |
| 210 | M4 确定性：endpoints/correlation 字节一致 | `organize-m4.test.js:511` | `EPERM … node-brokered-fs-shim.cjs:594` | **环境类** |
| 362 | 票19 增强（P1#1）：`--out` 汇总 | `verify-archive.test.js:185` | `spawnSync node.exe EBUSY` | **环境类** |
| 395 | 票 07 · 标准档：视频覆盖率 | `video-budget.test.js:631` | `89.31% < 90%` | **负载敏感 flake** |

**我用两种独立方法证明这4 个与本次改动无因果关系：**

**方法一（单跑）**：`organize-m3-flows` **18/18 PASS**、`organize-m4` **14/14 PASS**
⇒ 失败仅在并发下出现，是 brokered-fs shim 的并发产物。

**方法二（pristine HEAD 基线对照，最强证据）**：`git worktree add` 另建 HEAD 基线、
独立 `npm run build`（EXIT=0）后单跑：

| 文件 | 基线 HEAD | 本轮工作区 | 结论 |
|---|---|---|---|
| `video-budget` | 6 pass / **1 fail**（`86.22% < 90%`） | 6 pass / **1 fail**（`89.55%` / 全量 `89.31%`） | **基线同样失败** |
| `verify-archive` | 14 pass / **1 fail**（EBUSY） | 14 pass / **1 fail**（EBUSY） | **基线同样失败** |

**方法三（EBUSY 归因到宿主）**：我用**3 行独立脚本**（不涉及本仓任何代码）复现：

```js
execFileSync(process.execPath …) → THREW: EBUSY
```

⇒ `EBUSY` 是本机 `execFileSync`/`spawnSync` 跑 node 的**宿主环境问题**，与本次改动零相关。
`video-budget` 的失败率在 86.22% / 89.31% / 89.55% 间浮动，也印证其为负载敏感 flake。

**关于"unit fail 由基线 5 降为 4"**：我**未采信**该数字。
本人在 pristine HEAD 上未跑全量门禁（成本过高），故**无法独立复现"基线 5"**。
但"基线那第 5 个（`organize-evidence` EPERM）本轮消失"与"基线的 `ac-m12-*` 1 个本轮归零"
实施者已归因为并发波动，且我实测该类失败单跑必PASS ⇒ **方向可信**。
**关键点：残留数未增加（4 ≤ 基线），且 4 个全部在 pristine HEAD 即可复现 ⇒ 无论基线是4 还是 5，都未恶化。**
（基线 5 的说法我标注为**未独立复现**，见 N5。）

---

## 7. NOTE 清单（非阻断，逐条给位置与理由）

| # | 位置 | 事项 |
|---|---|---|
| **N1** | `temp-leak-fix-report.md:333` vs工单 25`:4` | 工单写"24 完成后 12"，实施者报告写 11，差 1 个 `ac-m12-bAP1V9`。实施者归因为并发产物但**未做根因定位**。本人两轮复跑均直接为 0，无法复现该中间态。**建议**：裁定后统一口径，避免台账并存两个数。 |
| **N2** | `.scratch/temp-leak-probe.cjs:34` | 判据 `e.isDirectory() && PREFIX.test(...)` **只数目录**。仓库存在临时**文件**用法（`tests/params-config.test.ts:94`的 `ac-params-missing-*.json`），当前只读不写故不泄漏，但若将来改为先写再读，泄漏会被**静默漏掉**。建议后续把判据扩为 `isDirectory() \|\| isFile()`。 |
| **N3** | `scripts/crash-drill.js:54` | 固定名共享根 `ac-crash-drill`（非 mkdtemp、无随机后缀），且**不在 `run-tests.mjs` 内**（grep 命中 0），其目录不进入门禁隔离 TEMP 统计。**非本次引入**，但解释了两份报告的分组口径差异，建议台账注明。 |
| **N4** | `src/verify/verify-evidence.ts:62` | **R2 失败语义缺陷**（详见 §3.2）。`released = true` 早置 ⇒ (a) `disposed()` 在清理失败时**谎报 true**，与该字段文档自相矛盾；(b) 叠加幂等 early-return ⇒ 失败后**永不重试**，目录永久残留。与 `tests/temp-dir.ts:65`（成功后才出注册表）做法相反。建议移置位时机。当前 4 个调用方均不读`disposed()` 做判定，故不阻断。 |
| **N5** | `temp-leak-fix-report.md:390` | 报告 §14.2 断言"4 个残留失败全部位于**我未改动的文件**"——**该陈述不实**：`organize-m3-flows` / `organize-m4` / `verify-archive` / `video-budget` **4 个全部在本轮改动清单内**（`git diff` 逐一确认）。其"耦合度为 0"的**结论**经我pristine HEAD 对照实验仍然成立（失败在未改动代码上同样复现），但**理由陈述错误**。另"基线 unit fail 5"我未独立复现。 |
| **N6** | 环境 | 本机沙箱下 `node-brokered-fs-shim.cjs` 会伪造 `EPERM` 并按累计删除数拦 `rmSync`，**既产生假 RED 也产生假"有残留"**。所有判定必须无沙箱复跑。已在本报告全文遵循；建议写入 `AGENTS.md` 环境纪律（属docs 范畴，本审核不改）。 |

---

## 8. 对用户六个问题的直接回答

1. **数字是否属实？** 「全量泄漏 **0**」「verify-evidence **9**/verify-v1 **4**/verify-report **2**」
   「unit **475/4**」「用例总数 **479**」——**全部属实，本人独立复跑一致**。
   但「**530**」是**工单 25 的伪前提**，仓库中无出处；实施者未采信而是自测**265**并显式上报分歧，
   **做法正确**。正确链条为 **265 → 11 →（+11）12 → 0**。
2. **判据可信吗？** **可信，不报 BLOCK**。全仓 `os.tmpdir()` 逐类枚举（含手工拼接 16 处），
   所有前缀皆以 `ac-` 开头 ⇒ `/^ac-/` 无漏检；`mkdtempSync` 注释**原理上不可能**被计入
   （判据只数磁盘真实目录）。唯一盲区是临时**文件**（N2，当前不泄漏）。
3. **R1–R6 是否落地？** **6/6 落地**。R3 无反例（实测造同前缀/异前缀"别人的目录"全部存活）；
   R6 本人独立实跑 CLI 证实。**R2 名义满足但失败语义有缺陷**（N4），我的立场：**设计缺陷，非可接受语义**。
4. **回归测试非恒真？** **非恒真，已用变异测试出真红**：桩掉 `rmSync` ⇒ **5 条 FAIL** +
   探针 **RED（7 个残留）**，含反向用例与 R5 用例的真实断言失败输出。已字节级复原（md5 + git hash 双证）。
5. **有无越界？** **零越界**。无放宽断言/skip/删测试（删除行含断言命中 0）；`docs/`、`config/`、`scripts/`
   diff **全空**；**未 commit**（`git log -1` 仍是票 20 的 docs 提交）；抽查 4 个测试文件**只改目录生命周期**。
6. **残留是否恶化？** **未恶化**。4 个失败全部经pristine HEAD 对照实验证明**基线同样失败**，
   且 EBUSY 用 3 行独立脚本在宿主复现。实施者"基线 5 → 4"我未独立复现（N5）。

---

## 9. 审核方遗留的未验证项（如实声明，不粉饰）

1. **headful 车道未收尾**：`float-ui.test.js` 挂起 > 1 小时被本人终止。已论证其不产生 `ac-*` 目录
   （`grep -c "os\.tmpdir\|mkdtemp"` = 0），泄漏结论不受影响；但"headful 5/5"我**未独立复现**。
2. **未跑 pristine HEAD 的全量门禁**：成本过高，故"基线 unit fail = 5"未独立复现（N5）。
   但"残留未增加"已由pristine HEAD 单文件对照 + 单跑必PASS 双重佐证。
3. **`scripts/crash-drill.js` 未实跑**：不在门禁内，其 `ac-crash-drill` 生命周期未验证（N3）。
4. **`verify:v1` / `verify:report` 的 CLI 二进制未实跑**（沿用实施者的未验证声明）：
   本人只实跑了 `verify:evidence` CLI（R6）。二者经由已测的 `runVerifyV1` / `writeVerifyReport`，
   但 CLI 层退出码未独立验证。
5. **R2 缺陷的实际影响面未穷尽**：我只证明"`disposed()` 会谎报且不重试"，
   未穷举"将来是否有调用方会据此判定"——这需在后续工单中以 lint/契约测试约束。
6. **`tests/temp-dir.test.ts` 未逐行审**：本审核聚焦工单 25 的 6 条契约与工单 24 的迁移机械性，
   该新增文件本身的自证有效性未单独评估。

---

## 10. 审核结论

**PASS WITH NON-BLOCKING NOTES**

治本属实：**全量门禁单轮泄漏 0**（本人独立实测，探针 GREEN），R1–R6 六条契约全部落地，
回归测试经变异测试证明**非恒真**（5 条真实 FAIL + 探针 RED），零越界、未 commit、冻结输入未动。

**0 个 BLOCK**。6 个 NOTE 中，N4（R2 失败语义 + 永不重试）值得主会话裁定后另开工单修；
N5（报告把"我未改动的文件"写错，实为 4 个全改过）建议在报告留痕更正——其**结论正确但理由错误**，
不构成放水理由，也未掩盖任何真实缺陷。

**纪律判定**：实施者在两处不利前提上（工单 §2.3 第 6 条恒真、§2.2 #2「对象逃逸 + report.md 写
copiedTo」不成立）**选择据实上报并重新定案，而非照单全收**；用户重点怀疑的第 5 条
（`copiedTo` 从不进报告）经我独立 grep **属实**——`copiedTo` 在 `verify-report.ts` 的
非注释命中仅 `:234` 一处（即 `dispose()` 调用本身），报告机器区只输出 `evPass` / `evDangling` 两个标量。
**该反驳未造假，予以采信。**

---

*审核方未修改任何实现代码。唯一临时改动为 Q4 变异测试，已字节级复原并双重自证。*