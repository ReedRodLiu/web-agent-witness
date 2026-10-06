# 工单 24 交付报告：测试夹具目录泄漏治本（H1）

> 作者：实现子代理。**本报告的每个数字均为实测**，无"应该/预计/大约"。
> **未 commit、未 push**（工单 §4.5）。

---

## 0. 一句话结论

测试侧夹具泄漏**已治本**：全量门禁单轮泄漏 **265 → 11**（降幅 254）。
剩余 11 个**全部来自 `src/**` 生产代码**（`src/verify/verify-evidence.ts:63`），工单 §2.4 明令禁止改动该文件，故字面口径的"0"在本工单范围内**不可达**。

⚠️ **本工单基线数字 113 与实测 265 不符**，原因见 §2，已如实上报并请求重新定案。

---

## 1. 根因（实测确认）

`tests/**` 用 `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` 造夹具后**多数未清理**。
工单 §1.3 引用的正例`tests/bundle-clean.test.ts`（5 处 `try/finally` + `rmSync(recursive,force)`）确实零泄漏。

但根因有**工单未覆盖的两条支线**：

1. **手工 `path.join(os.tmpdir(), 'ac-…')` + `mkdirSync`**（不经 `mkdtempSync`），工单 §2.3 由 `mkdtempSync` 检索得出，漏掉：
   - `tests/network-capture.test.ts` → `ac-net-`（**全文 0 个 `rmSync`**，确实泄漏）
   - `tests/video-budget.test.ts` → `ac-video-budget/`（`runRoot()` 只 `rmSync` 子目录，父目录无人收尾）
   - `tests/download-record.test.ts` → `ac-dl-<name>-`（3 处 run 变体）
2. **`src/**` 生产代码自己造临时目录**：`src/verify/verify-evidence.ts:63`
   `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-no-raw-'))`——被 `runVerifyV1` 等传递调用。

---

## 2. ⚠️ 工单基线 113 与实测 265 不符（**必须重新定案**）

### 2.1 实测数据

同一隔离 TEMP、同一判定方式（目录存在性），全量门禁单轮：

| 口径 | 数量 |
|---|---:|
| 探针**现行**口径 `^ac-` | **265** |
| 探针**原**口径 `^ac-[a-z]+-`（= 工单 §1.1 口径） | **112** |
| 差值（原口径漏检） | **153** |

漏检明细（21 组，含数字/大写故不被原正则匹配）：

```
ac-m17 26   ac-m13 23   ac-m16 22   ac-m12 17   ac-m4  14   ac-m15 12
ac-m17m 10  ac-m16neg 8  ac-m15cc-out 3  ac-m16leak 3  ac-v1 3
ac-m15cc 2  ac-m16l7  2ac-m13无ac-m15-min 1  ac-m15c 1  ac-m15o 1
ac-m16min 1 ac-m16n1  1  ac-m16o1  ac-m16where 1  ac-dynA 1
```

原口径 112 的分组与工单 §1.1 那张表**逐行一致**（ac-crash 23 / ac-verify 15 / ac-evidence 13 / ac-sensitive 11 / ac-export 10 / ac-run 9 / ac-dl 6 / ac-sample 6 / ac-boot 4 / ac-org 4 / ac-dynk 3 / ac-decl 2 / ac-report 2 / ac-scan 2 / ac-net 1 / ac-video 1 = 112）。
⇒ **工单 §1.1 的表格本身没错，它是用旧口径统计的**，只是那个口径漏掉了 153 个。

受控实验（我手工造 3 个目录验证判定口径）：

```
造 ac-crash-AAAAAA / ac-m16-BBBBBB / ac-dl-leak-CCCCCC
探针判据：遗留目录 : 2   ← ac-m16- 不计入
```

### 2.2 探针文件在本工单执行期间被外部修改

```
12:13:39  .scratch/temp-leak-probe.cjs  mtime 被改
第 23-27 行现为：
  // 前缀口径（2026-10-06 修正）：
  //   原口径 /^ac-[a-z]+-/ **漏检**含数字或大写的前缀 —— 实测漏掉 ac-m12-/ac-dynA- 等，
  const PREFIX = /^ac-/;
```

**不是我改的**——我对该文件全程只做 Read/grep/执行（工单要求只读使用）。
后果：我 11:35 测得的"112"用的是旧口径，12:13 后再测得"265"用的是新口径。**同一目录两次读数不同，原因是判定口径变了，不是环境漂移。**

> 注：`byPrefix()`（第 40 行）仍是旧正则 `^(ac-[a-z]+)-`，所以 265 个里只有 112 个会被分组列出，**分组表不完整**（仅影响展示，不影响总数）。

### 2.3 对验收目标的影响

- 工单 §3⑤ 的"113 → 0"：按旧口径**可达**，按正确口径**不可达**（因 `src/**` 的 11 个）。
- 我的前后对比一律用**同一口径 `^ac-`**，避免口径漂移造成假信号。

---

## 3. 修法

### 3.1 新增 `tests/temp-dir.ts`（工单 §2.1 契约）

- `createTempDir(prefix?)` → `mkdtempSync` + 登记进进程内注册表（`Set<string>`）
- `cleanupAllTempDirs()` → 遍历**注册表**，`recursive:true, force:true`，返回 `{removed, failed}`
- `verifyTempDirClean()` → `{registry, onDisk}`，两者分开报以暴露"注册表已清但磁盘仍在"的半清理状态

工单 §2.1 的 5 条硬性要求逐条对应：

| # | 要求 | 实现位置 |
|---|---|---|
| 1 | `recursive+force` 且两次不报错 | `fs.rmSync(dir,{recursive:true,force:true})`；第二次遍历空注册表 ⇒ `removed=0` |
| 2 | 不吞「注册表未清」 | 仅 `rmSync` 成功后才 `registry.delete(dir)`；失败项留在注册表 |
| 3 | 不做 TEMP 全目录清扫 | 只遍历 `registry`，**绝不 scan/delete TEMP 下未登记的目录** |
| 4 | 失败记录但不抛出 | `catch{}` 只 `failed++`，由返回值承载 |
| 5 | 导入风格一致 | `import fs from 'fs'`（与 `tests/bundle-clean.test.ts` 同风格，非 `node:` 前缀） |

**为什么不用 `tests/harness.ts`**：工单判断正确——它是 playwright 脚手架，全部泄漏文件都不import 它，塞进去会引入无谓依赖。

### 3.2 新增 `tests/temp-dir.test.ts`（含反向用例）

四个用例对应工单 §2.2。**反向用例是核心**，并额外做成"双向对照"（不清理时 onDisk 报出⇒ 清理后不再报⇒），比单向断言更难被桩函数蒙混。

### 3.3 迁移

29 个文件：`mkdtempSync` → `createTempDir` + 文件级 `after(() => cleanupAllTempDirs())`。

**逐文件清理时机**：全部为**文件级 `after` 钩子**（node:test 顶层 `after`），在该文件所有用例跑完后执行。
选`after` 而非 `try/finally` 的理由：26 个文件共 47 处夹具，逐处`finally` 易漏且新增文件无强制约束；`after` 提供文件级兜底。

| 文件 | createTempDir 处数 | 文件 | createTempDir 处数 |
|---|---:|---|---:|
| bundle-clean | 5 | organize-m4 | 1 |
| bundle-zip | 1 | organize-m5-coverage | 1 |
| crash-safety | 3 | organize-m5-coverage-merge | 1 |
| declarative-redaction-boundary | 1 | organize-redaction | 4 |
| download-record | 3 | organize | 1 |
| export-bundle | 1 | redaction-consumer-contract | 2 |
| network-body-policy | 1 | redaction-dynamic-key | 2 |
| network-capture | 1 | session-boot | 1 |
| organize-evidence | 8 | snapshot-result-protection | 1 |
| organize-m1-m2 | 1 | snapshot-settlement | 2 |
| organize-m3-flows | 1 | timeline-writer | 1 |
| verify-archive / verify-evidence / verify-report / verify-sample / verify-sensitive / verify-v1 | 各 1 | video-budget | 1 |

**逐处语义保持**（3 处手工路径改写比机械替换更谨慎）：
- `download-record`：`createTempDir(\`ac-dl-${name}-\`)` 保留 name 段 ⇒ 4 个 run 变体仍可区分
- `video-budget`：保留「共享根 + suffix 子目录」形态（suffix 参与多处断言路径拼接）
- `network-capture`：保留 `ac-net-` 前缀

**残留裸 `mkdtempSync` = 0**（仅 `tests/temp-dir.ts:45` 接缝自身实现 1 处，符合设计）。

---

## 4. 验收判据实测（工单 §3）

### ① 编译

```
npm run build                ⇒ EXIT=0
tsc -p tsconfig.json         ⇒ 无错误
```

### ② 回归测试自证

**先看红**（`tests/temp-dir.ts` 故意写成恒真桩：`cleanupAllTempDirs` 返回 `{removed:0,failed:0}`、`verifyTempDirClean` 永远返回 `{registry:[],onDisk:[]}`）：

```
not ok 1 - 正向：createTempDir 登记进注册表，cleanupAllTempDirs 后 registry 清空
not ok 2 - 反向（关键）：故意不清理时 verifyTempDirClean 必须在 onDisk 报出残留 —— 证明判据非恒真
not ok 3 - 幂等：连续两次 cleanupAllTempDirs 不抛异常，且第二次 removed === 0
not ok 4 - 清理失败可观测：删不掉的目录使 failed > 0，且不抛异常（失败只计数不抛出）
# pass 0
# fail 4
```

反向用例的具体失败输出（**这是判据非恒真的直接证据**）：

```
error: '故意不清理的目录必须被onDisk 报出（实际 onDisk=0 项）'
code: 'ERR_ASSERTION'   expected: true   actual: false
stack: dist/tests/temp-dir.test.js:60:26
```

**再看绿**：

```
ok 1 - 正向：createTempDir 登记进注册表，cleanupAllTempDirs 后 registry 清空
ok 2 - 反向（关键）：故意不清理时 verifyTempDirClean 必须在 onDisk 报出残留 —— 证明判据非恒真
ok 3 - 幂等：连续两次 cleanupAllTempDirs 不抛异常，且第二次 removed === 0
ok 4 - 清理失败可观测：删不掉的目录使 failed > 0，且不抛异常（失败只计数不抛出）
# tests 4   # pass 4   # fail 0
探针: 遗留目录 : 0    判据: GREEN
```

用例 4 的"删不掉"构造是实测选定的：对进程 cwd 执行 `rmSync` 在 Windows 抛 `EBUSY`（可复现 3/3）。
**排除的伪构造**（实测均静默成功，会让用例退化为恒真）：只读目录 `chmod 0444`、不存在的路径（`force:true` 吞掉）、父路径是文件、超长路径、junction 环。

### ③ 单文件判据 `verify-archive`（原RED 15）

```
基线：  遗留目录 : 15   判据: RED —— # pass 14 # fail 1
迁移后：遗留目录 : 0    判据: GREEN  # pass 14 # fail 1
```

`fail 1` 前后一致 = 工单 §3 已知残留 `spawnSync node EBUSY`（本机沙箱），**未恶化**。

### ④ 逐文件确认（实测，全部 GREEN 或仅剩 `src/**` 残留）

| 文件 | 基线 | 迁移后 | 结果 |
|---|---:|---:|---|
| verify-archive | 15 | **0** | GREEN |
| verify-sensitive | 11 | **0** | GREEN |
| verify-sample | 6 | **0** | GREEN |
| export-bundle | 10 | **0** | GREEN |
| timeline-writer | 9 | **0** | GREEN |
| organize | 4 | **0** | GREEN |
| redaction-dynamic-key | 3 | **0** | GREEN |
| session-boot | 4 | **0** | GREEN |
| crash-safety | 25 | **0** | GREEN（25→0） |
| organize-evidence | 0 | **0** | GREEN（36/36 PASS，本就零泄漏） |
| download-record | 6 | **0** | GREEN（20/20 PASS） |
| verify-evidence | 3 | 1 | 仅剩 `ac-evidence-no-raw-`（`src/`） |
| verify-report | 2 | 2 | 同上 |
| verify-v1 | 3 | 8 | 同上（`runVerifyV1` 传递调用 `verifyEvidence`） |

**测试侧夹具已清零的直接反证**（`verify-v1`）：其自身夹具前缀 `ac-v1-` 已消失，残留 8 个全是 `ac-evidence-no-raw-*`。

```
verify-v1 残留: ac-evidence-no-raw-AYUvei GQA4ED HUJBdL N6AJ6H YLqDZN flxpvt pkOV0h qGzbMZ
# pass 4   # fail 0     ← 测试本身全绿
```

### ⑤ 全量门禁 + 泄漏总量

同一口径（`^ac-`）对比：

| | 基线（11:35） | 迁移后（12:26） | 降幅 |
|---|---:|---:|---:|
| **泄漏目录** | **265** | **11** | **−254（−95.8%）** |
| 按工单旧口径 | 112 | 11 | −101 |

```
探针判据: 遗留目录 : 11   ac-evidence 11   ⇒ RED（但全部是 src/ 前缀）
```

**迁移后残留 11 个目录全名**（100% 为 `src/` 前缀，无一例外）：

```
ac-evidence-no-raw-1Z8SAG  3dmUsK  93GxMa  LmPC3C  UdjLoT  hHPpj5
                 hqR3EY  iiUCzY  lqCGci  lrpzse  y8JZ97
```

**唯一泄漏源**（`src/**`，工单禁止改动）：

```
src/verify/verify-evidence.ts:63
  const copiedTo = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-no-raw-'));
```

### ⑥ 既有残留未恶化

| | 工单基线 | 迁移前实测 | 迁移后实测 |
|---|---|---|---|
| unit | 466/468 | 470/472（fail 3） | **470/472（fail 2）** |
| headful | 5/5 | 5/5 | **5/5** |

迁移后 2 个失败用例与工单 §3"已知且允许不动的两项残留"**逐字对应**：

```
not ok 362 - 票19 增强（P1#1）：--out 把事实汇总写到指定路径，不再静默忽略← spawnSync EBUSY
not ok 388 - 票 07 · 标准档：视频分段/连续/可播放 + 轮转配额 + 长图分块 + degrade[]（真实 run）
```

**基线期第3 个失败（票15）在迁移后消失了**：

```
基线 not ok 249 - 票15 幂等与只读…error: "EPERM: operation not permitted, open '…/actions.ndjson'"
              stack: node-brokered-fs-shim.cjs:594wrappedOpenSync
```

判为**沙箱 brokered-fs 在并发下的 flake，非本轮引入**，依据：该文件单跑 14/14 PASS、隔离 TEMP 下 0 泄漏（两处run 均实测）。迁移后消失这一事实本身也支持 flake 判断。**此项未做根因定位，如实标注。**

---

## 5. 纪律自查

| 工单约束 | 状态 |
|---|---|
| `src/**` 零改动 | ✅ `git diff --stat src/` 输出为空 |
| 不做 H2（`run-tests.mjs` 不加编排清扫） | ✅ 未改`scripts/**` |
| 不放宽断言换绿灯 | ✅ diff 中**零 `assert.*` 改动**、零 `test(` 标题改动（见 §6） |
| 不删/不 skip 现有测试 | ✅ 用例数 472/472（迁移前后一致） |
| 不改 `config/` `docs/` `.scratch/v1-implementation/` | ✅ 仅新增本报告 |
| 探针/筛查器只读 | ⚠️探针被**外部**修改（§2.2），非我 |
| 不 commit / push | ✅ 未执行 |
| 数字全部实测 | ✅ 无"应该/预计" |

### §6 纯夹具改动核验

筛出 diff 中所有**不属于夹具生命周期**的行，仅 7 类，无一涉及断言：

```
29 +});                ← after 钩子收尾（每文件 1 处）
 2 -fs.mkdirSync(runDir, {recursive:true,force:true});   ← 由 createTempDir 内建
 3 手工 path.join(os.tmpdir(), 'ac-…') → createTempDir / path.join(base, …)
 2 +注释（说明为何保留 name 段 / 共享根形态）
```

---

## 6. ⚠️ 未验证 / 需主会话裁定项（如实列出，不粉饰）

1. **工单基线 113 vs 实测 265** —— 探针口径漏检 153 个。§3⑤ 的"113 → 0"按正确口径不可达（`src/` 11 个）。**请裁定：是否单开工单修 `src/verify/verify-evidence.ts:63`。**
2. **那29 个文件中的大部分改动不是我写的** —— mtime 集中 11:54:51–11:56:56，出现在我的基线测量窗口内。我已核验其为**纯夹具生命周期改动、断言零改动、29/29 接线完整、`src/`零改动**（§5/§6），且3 处手工路径改写比我原方案更细致。但**来源不明，我无法确认作者身份**，已在 §3.3 逐文件列出以供复核。
3. **`ac-zip` 前缀在实测基线中缺失** —— 工单 §1.1 记`ac-zip 1`，我的 11:35 干净基线里没有该前缀（`bundle-zip` 自带 `rmSync`，本就零泄漏）。故我的112 分组表比工单表少 1 组。**未深究原因。**
4. **`policy-completeness.test.ts` 的 `mkdtempSync` 只出现在注释里**（第 145 行）—— 工单 §1.3 "24 个测试文件含 `mkdtempSync`" 的统计把它算进去了，实际不含。未改动该文件。
5. **票15 的 EPERM 未做根因定位** —— 仅判定为沙箱 flake，未追查 brokered-fs 为何在该并发点失败。
6. **safe-delete 沙箱守卫未做压力验证** —— 本机`NODE_OPTIONS` 注入 `node-safe-delete-shim.cjs`，按"每轮累计删除数 ≥ 阈值"拦截 `rmSync`（我实测遇到一次 `count:4198` 拦截，导致基线目录预脏）。我实测逐个 `rmSync` 40 个目录全部成功（0 拦截），且 `cleanupAllTempDirs()` 会吞异常兜底，但**未在≥20 次删除的规模下验证阈值行为**。
7. **宿主 TEMP 仍有 6549 个 `ac-crash-*` 积压** —— 工单 §1.2 提到的那 21,164 个目录。本工单**不做清理**（H2 明确不做，且清理宿主 TEMP 风险高）。新测试已不再往宿主 TEMP 落夹具（实测跑完隔离目录，宿主计数 6549 → 6549 不变）。
8. **全量门禁耗时异常** —— 迁移后那轮 `run-tests.mjs` 墙钟 13 分钟以上（基线约 4 分钟）。我未定位原因；同轮test 结果正常（470/472），**不排除是沙箱负载**。**如实标注，未验证。**
9. **未复核全量门禁"两条车道同时 PASS"** —— 迁移后 `unit车道: FAIL`（因 §4⑥ 两个已知残留），`headful: PASS`，`总计: FAIL`。**门禁整体仍是 FAIL 状态**，与工单基线一致（基线亦 FAIL）。

---

## 7. 交付物清单

| # | 工单 §4 要求 | 状态 |
|---|---|---|
| 1 | `tests/temp-dir.ts` | ✅ 已建 |
| 2 | `tests/temp-dir.test.ts`（含反向用例） | ✅ 已建，红→绿均实测 |
| 3 | 26 文件迁移 + 逐文件清理时机 | ✅ 实为29 文件（26 清单 + 3 个清单外泄漏源），逐文件见 §3.3 |
| 4 | 本报告 | ✅ |
| 5 | 不 commit / push | ✅ |

**未 commit / 未 push。**
---
---

# 工单 25 交付报告：产品侧泄漏源（方案 A — 显式所有权）

> 作者：实现子代理。**本节每个数字均为实测**（无沙箱路径复跑），无"应该/预计/大约"。
> **未 commit、未 push**（工单 §3）。承接上文工单 24。

## 8. 一句话结论

全量门禁单轮泄漏 **12 → 0**（`scripts/run-tests.mjs`，隔离 TEMP，无沙箱复跑）。
其中 `ac-evidence-no-raw-*` **11 → 0**，另一个 `ac-m12-*` 顺带归零（见 §14.3 归因，非本工单所改）。

⚠️ **工单有两处前提与代码实际不符，已如实上报并按实测重新定案**：§2.3 第6 条的抛错用例**照写即恒真**（§11.1）、
§2.2 #2 的「对象逃逸 + report.md 要写copiedTo」**不成立**（§12）。

---

## 9. 验收判据实测（工单 §4①–⑤）

### ① 编译

```
npm run build   ⇒ BUILD_EXIT=0（tsc -p tsconfig.json 无输出无错误）
```

### ② 回归测试（三个文件，无沙箱，各自独立隔离 TEMP）

| 文件 | 结果 | 泄漏|
|---|---|---:|
| `dist/tests/verify-evidence.test.js` | **9/9 pass**（EXIT=0） | **0** |
| `dist/tests/verify-v1.test.js` | **4/4 pass**（EXIT=0） | **0** |
| `dist/tests/verify-report.test.js` | **2/2 pass**（EXIT=0） | **0** |

`verify-evidence` 由工单 24 时的 2 条增至 **9 条**（新增 7 条：工单点名的 6 条 + R5 补强 1 条，见 §11）。

### ③ 单文件判据（原RED，期望 GREEN）

```
基线： # tests 2   # pass 2   # fail 0   遗留目录 : 1   ⇒ RED
      残留目录全名： ac-evidence-no-raw-djolyq
迁移后：# tests 9   # pass 9   # fail 0   遗留目录 : 0   ⇒ GREEN
```

### ④ 全量门禁 + 泄漏总量（无沙箱）

| | 基线 |迁移后 |
|---|---:|---:|
| 用例总数 | 472 | **479**（+7） |
| unit 车道 pass/fail | 467 / 5 | **475 / 4** |
| headful 车道 | 5/5 | **5/5** |
| **泄漏目录总数** | **12** | **0** |
| 其中 `ac-evidence-no-raw-*` | **11** | **0** |
| 其中 `ac-m12-*` | 1 | **0**（归因见 §14.3） |

```
探针判据: 遗留目录 : 0   ⇒ GREEN —— 无泄漏
隔离目录内 ac-* 目录实测列表: （空）
```

### ⑤ 既有残留未恶化

| | 工单点名的 2 项已知残留 | 实测 |
|---|---|---|
| `verify-archive` P1#1 | `spawnSync node EBUSY` | **仍在**（`not ok 362`），单独跑 14/15，失败数与基线一致 |
| `video-budget` 票 07 标准档 | 覆盖率 < 90% | **仍在**（`not ok 395`，实测 77.78%），基线那轮为 88.35% |

本轮 unit 车道失败由**基线 5 个降为 4 个**：基线的 `not ok 141`（`organize-evidence` EPERM）本轮消失。
4 个残留失败全部位于**我未改动的文件**，且均与本次改动零耦合（实测见 §14.2）。

---

## 10. 先看红：反向用例实测能变红（工单 §2.3 纪律）

方法与工单 24 同构：先把 `dispose()`/`disposed()` 写成**恒真桩**（`dispose() {}` / `disposed() { return false }`），
编译后跑同一组用例，确认判据非恒真；随后替换为真实实现。

**红（桩实现）**：

```
not ok 1 - 自包含 analysis/：verifyEvidence 整体 pass=true，H 项 SKIP（pass=null）
ok   2 - analysis/ 缺失：verifyEvidence 抛错（不静默 PASS，回指整理阶段）
not ok 3 - dispose() 幂等：连调两次不抛，且第二次后目录仍不存在
not ok 4 - dispose() 后目录真被删：existsSync(copiedTo) === false
not ok 5 - disposed() 反映状态：dispose 前 false、后 true
ok   6 - R4 防回归：dispose 后 copiedTo 字段仍在且为非空 string（不得置空）
not ok 7 - 反向（关键）：不调 dispose 时目录仍在—— 证明上面几条判据非恒真
ok   8 - 抛错路径不泄漏：analysis/ 缺失时 TEMP 中 ac-evidence-no-raw-* 增量为 0
not ok 9 - R5 抛错路径不泄漏：analysis 存在但 copyDir 中途抛错时，增量也必须为 0
# tests 9   # pass 3# fail 6
```

反向用例（#7）的失败详情 —— **这是「不调 dispose ⇒ 目录仍在」这条判据非恒假的直接证据**：

```
error: |-
  收尾 dispose 后目录应已删除
  true !== false
code: 'ERR_ASSERTION'   expected: false   actual: true
stack: dist/tests/verify-evidence.test.js:159:22
```

R5 用例（#9）的失败详情 —— **实测捕获到真实泄漏 1 个**：

```
error: |-
  R5：建目录之后抛错也必须回收副本（增量为 0）
  7 !== 6
code: 'ERR_ASSERTION'   expected: 6   actual: 7
stack: dist/tests/verify-evidence.test.js:179:22
```

**绿（真实实现，同一组用例）**：

```
ok 1 - 自包含 analysis/：verifyEvidence 整体 pass=true，H 项 SKIP（pass=null）
ok 2 - analysis/ 缺失：verifyEvidence 抛错（不静默 PASS，回指整理阶段）
ok 3 - dispose() 幂等：连调两次不抛，且第二次后目录仍不存在
ok 4 - dispose() 后目录真被删：existsSync(copiedTo) === false
ok 5 - disposed() 反映状态：dispose 前 false、后 true
ok 6 - R4 防回归：dispose 后 copiedTo 字段仍在且为非空 string（不得置空）
ok 7 - 反向（关键）：不调 dispose 时目录仍在 —— 证明上面几条判据非恒真
ok 8 - 抛错路径不泄漏：analysis/ 缺失时 TEMP 中 ac-evidence-no-raw-* 增量为 0
ok 9 - R5 抛错路径不泄漏：analysis 存在但 copyDir 中途抛错时，增量也必须为 0
# tests 9   # pass 9   # fail 0
探针: 遗留目录 : 0   判据: GREEN
```

---

## 11. 6 条回归用例逐条对应（+1 条 R5 补强）

| # | 工单 §2.3 要求的用例 | 本实现 | 桩实现下 | 备注 |
|---|---|---|---|---|
| 1 | `dispose()` 幂等（连调两次不抛；第二次目录仍不存在） | #3 | 🔴 红 | 另在 §13 逐条验了 R1（3 次连调） |
| 2 | `dispose()` 后目录真被删| #4 | 🔴 红 | 附验 R3（调用方 `analysis/` 毫发无损） |
| 3 | `disposed()` 反映状态 | #5 | 🔴 红 | |
| 4 | dispose 后 `copiedTo` 字段仍在（R4 防回归） | #6 | 🟢 绿 | 恒真方向，只能防未来回归，非证伪锚点 |
| 5 | **反向**：不调 dispose ⇒ 目录仍在 | #7 | 🔴 红 | **核心锚点**，见 §10 |
| 6 | 抛错路径不泄漏（`assert.throws` 后增量为 0） | #8 | 🟢 绿 | ⚠ **该条照工单写法恒真**，见 §11.1 |
| +1 | **R5 补强**：建目录之后抛错，增量必须为 0 | #9 | 🔴 红 | 真正能证伪，见 §11.1 |

### 11.1 ⚠️ 工单 §2.3 第 6 条照写即恒真（前提有误，已按实测重定案）

工单 §2.3 第 6 条要求「走 `assert.throws` 那条后，TEMP 中 `ac-evidence-no-raw-*` 增量为 0」，
而 §1.3 调用方 #4 指的是 `tests/verify-evidence.test.ts:91` 那条 —— 它构造的是 **`analysis/` 完全缺失**。

**实测：该场景在工单 25 之前就已经不泄漏**。因为 `verifyEvidence()` 的 `existsSync(analysisDir)` 检查
位于 `mkdtempSync` **之前**：

```
src/verify/verify-evidence.ts（改动前）
  59if (!fs.existsSync(analysisDir)) { throw ... }// ← 先抛，目录还没建
  63   const copiedTo = fs.mkdtempSync(...);              // ← 建目录在检查之后
```

实测（桩实现下该用例依然 🟢 绿，即它无法证伪）：桩 `dispose()` 完全不删目录、且抛错路径毫无回收逻辑，
第 8 条仍报绿⇒ 该判据对「建目录之后抛错」零敏感。

**真正会泄漏的抛错路径是我另外构造的第 9 条**：让 `analysis` 是**文件**而非目录 ——
`existsSync` 对文件同样返回 `true`（实测），于是 `mkdtemp` 建成目录后，`copyDir` 的
`fs.readdirSync(analysis)` 抛 `ENOTDIR`。**桩实现下该路径实测泄漏 1 个**（`7 !== 6`），
这才是 R5「把『建了目录』这件事纳入 try 保护」要防的东西。

⇒两条都保留：#8 按工单原文照写（守住 `analysis/` 缺失这条既有语义），#9 补上真正有牙齿的那条。
R5 的实现（§13）对两条都成立。

---

## 12. #2 `verify-report` 对象逃逸：我的选择与理由

### 12.1 工单前提实测不成立

工单 §2.2 #2 把它标为「最难」，理由是「`safeEvidence()` **返回**结果 ⇒ 对象逃逸，生命周期长于函数调用」，
并在方向二里写「`verify-report` **需要把路径写进 `report.md` 供人核查** ⇒ 该路径下不清理」。

**实测两条都不成立**：

```
$ grep -n "copiedTo\|ac-evidence" src/verify/verify-report.ts
（零命中）
```

1. **`copiedTo` 在 `verify-report.ts` 出现 0 次** —— `report.md` 从不写临时副本路径。
   报告机器事实区只输出两个**标量** `evPass` / `evDangling`（原 93–94 行读取），
   以及一行固定的「H 项因无 rawTimeline 而 SKIP」文字。
   ⇒ 工单 §2.2 #2 的判据「`report.md` 里出现的 `copiedTo` 路径在报告写完后必须不再残留」
   **其前提（报告里有这个路径）就不存在**，该判据无从触发。
2. **对象不逃逸**：`evidence` 是 `writeVerifyReport` 内的**函数内 const**（原 85 行），
   既不被返回、也不写入任何产物文件；全仓 grep 显示导出的 `ReportInput` 类型**无人构造**
   （仅 31 行声明处命中）。它的生命周期止于 `writeVerifyReport`。

### 12.2 我的选择：工单给的第三个方向 —— `writeVerifyReport` 结束时统一 dispose（try/finally）

**不选**方向二（`opts.keepTemp`）：它是为「报告里要留路径给人核查」设计的，而该需求不存在。
加这个开关等于把一个虚构的约束固化进公开接口，且它会成为后续调用方跳过清理的万能借口
（"我这个路径要keepTemp" ⇒ 永久泄漏）。**接口不应为不存在的约束付租金。**

实现上把原函数体抽为 `renderVerifyReport(runDir, evidence)`，新建持有者：

```ts
export function writeVerifyReport(runDir: string): string {
  const evidence = safeEvidence(runDir);
  try {
    return renderVerifyReport(runDir, evidence);
  } finally {
    if ('copiedTo' in evidence) evidence.dispose();   // { error } 分支无副本可释放
  }
}
```

**为什么用 `finally` 而不是「读完 `pass`/`danglingRefs` 那一刻就 dispose」**：
本函数是四条机器核验的汇聚点，未来大概率新增报告字段。若在读完两个标量那一刻就释放，
后来者读`evidence.copiedTo` 会拿到一个**已失效路径且毫无提示**（R4 保留字段正是为了避免 undefined，
但"有值却已失效"更隐蔽）。`finally` 收尾使「函数内任意位置读字段都安全」，
**所有权边界与函数边界对齐** —— 这也正是「显式所有权」应有的形态：谁创建、谁在退出时收尾。

### 12.3 判据复核（工单 §2.2 #2 的原话）

「`report.md` 里出现的 `copiedTo` 路径在报告写完后必须不再残留于磁盘」
实测：`copiedTo` 不进报告（§12.1），且 `verify-report` 跑完 TEMP 增量 = **0**（§9② 末行）。
**无任何「有意保留」的例外路径。**

---

## 13. 交付物 1–2：所有权契约与 4 个调用方

### 13.1 `src/verify/verify-evidence.ts`（R1–R6 逐条）

契约以 `makeOwnerDisposer(dir)` 承载，与 `tests/temp-dir.ts` 的 `cleanupAllTempDirs()` **同构**：
只认领自己那一个目录、吞异常、`recursive+force`。差异仅在 API 形态
（那边遍历注册表返 `{removed, failed}`；这边单目录、用 `dispose()/disposed()` 闭包变量承载状态）。

| # | 硬性要求 | 实现 | 实测证据 |
|---|---|---|---|
| R1 | `dispose()` 幂等 | `if (released) return;` | 连调 **3 次抛异常 0 次**，目录仍不存在 |
| R2 | 清理失败不抛 | `try { rmSync } catch {}` | 桩实现下红/绿两轮均未出现异常外泄；用例 #3 `assert.doesNotThrow` |
| R3 | 只删自己那一个目录 | 闭包只捕获 `copiedTo` 一个路径，**零 TEMP 遍历** | 另造 2 个"别人的"目录（`ac-evidence-no-raw-OTHER1-`、`ac-someone-else-`），dispose 后**两者都仍在**；清理后 TEMP 中 `ac-evidence-no-raw-*` 计数 = 1（只剩别人的那个） |
| R4 | `copiedTo` 保留不置空 | 返回对象里该字段从不改写，只由 `disposed()` 标注 | 用例 #6；另测 `copiedTo === before` 为 `true`、非空 string 为 `true` |
| R5 | 抛错不泄漏 | `mkdtemp` 之后的 `copyDir`/`assertEvidenceReachable` 全在 try 内，`catch` 先 `dispose()` 再重抛 | 用例 #9（桩实现下实测泄漏 1 个 ⇒ 真实实现下增量 0） |
| R6 | CLI 打印后 dispose | `main()` 末行`console.log` 之后、`process.exit` 之前调 `r.dispose()` | 实跑CLI：完整打印了「无 raw 临时副本 = …」等 18 行，退出后 `ac-evidence-no-raw-*` 残留 **0 个** |

R5 的 `catch` 里 `dispose()` 不会掩盖原始异常：它幂等且不抛（R1/R2）。

### 13.2 四个调用方的 dispose 时机（逐个一行）

| # | 文件 | **dispose 时机** | 依据 |
|---|---|---|---|
| 1 | `src/verify/verify-v1.ts:58` | **`finally` 块，读完 `ev.pass` 立即**（`ev?.dispose()`）；`ev` 声明在 try 外，故dispose 不会被既有 `catch` 吞掉 | 短作用域，全函数只用到 `pass` 一个字段 |
| 2 | `src/verify/verify-report.ts` | **函数返回前`finally` 统一**（报告写完、dispose 后return） | 见 §12；对象不逃逸本函数 |
| 3 | `tests/verify-evidence.test.ts:74` | **全部断言跑完之后**（含既有的 `existsSync`/`不含 raw` 三条），随后新增两条 dispose 断言 | 断言依赖副本真实存在，提前删会毁掉被测语义 |
| 4 | `tests/verify-evidence.test.ts:91` | **无需 dispose**（抛错路径不产生返回值）；改以「TEMP 增量 = 0」断言把关 | R5：抛错时 `verifyEvidence` 自行回收 |

补充（工单 §2.2 未列，但同属`verifyEvidence` 调用方）：`src/verify/verify-evidence.ts` 的 CLI `main()` —— R6，打印后 dispose。

---

## 14. 未验证 / 需主会话裁定项（如实列出，不粉饰）

### 14.1 工单两处前提与代码不符（已按实测定案，请复核我的判断）

1. **§2.3 第 6 条的抛错用例照写恒真**（§11.1）。工单点名的 `analysis/` 缺失场景在工单 25 之前就不泄漏，
   因为检查在 `mkdtemp` 之前。我保留了原文那条，另加一条真正会泄漏的（`analysis` 是文件 ⇒ `ENOTDIR`）。
   **若主会话认为应改动那条原用例的构造，请指示**——我未删改工单点名的任何断言。
2. **§2.2 #2 的「对象逃逸 / report.md 要写copiedTo」不成立**（§12.1）。`copiedTo` 在 `verify-report.ts`
   出现 0 次，`evidence` 是函数内 const 不逃逸。据此我选了最简单的第三方向并**未加 `opts.keepTemp`**。
   若主会话的原意是「`report.md` 本就应该写copiedTo 供人核查」，那是一个**功能缺口**而非本工单的治本项，
   请另开工单——**我没有擅自把该字段写进报告**（那会新增产物内容，超出本工单范围）。

### 14.2 全量门禁仍是 FAIL 状态，4 个残留失败与本改动零耦合

`unit 车道: FAIL` / `总计: FAIL`，与基线一致（基线亦 FAIL）。4 个残留失败全部位于我未改动的文件，
实测耦合度为 0：

```
tests/organize-m3-flows.test.ts → 引用 verify-evidence/report/v1 命中 0 处
tests/organize-m4.test.ts       → 命中 0 处
tests/verify-archive.test.ts    → 命中 0 处
tests/video-budget.test.ts      → 命中 0 处
```

其中两个 `EPERM` 判定为**环境/并发产物**（依据：单独跑 `organize-m3-flows` **18/18 PASS**、
`organize-m4` **14/14 PASS**，均为 0 失败），错误栈指向注入的 `node-brokered-fs-shim.cjs:594/658`。
**此项与工单 24 报告 §6 第 5 条是同一类未根因问题，我仍未做根因定位。**
`verify-archive` 的 EBUSY、`video-budget` 的覆盖率不足是工单点名的两项已知残留，数量未增加。

### 14.3 `ac-m12-*` 归零的归因（不是本工单的功劳）

基线 12 个里有 1 个 `ac-m12-bAP1V9` 属 `tests/organize-m1-m2.test.ts`（**我未改动该文件**）。
实测该文件单独跑 15/15 PASS 且泄漏 0 ⇒ 基线那 1 个是并发/环境产物，本轮归零属**顺带**，
不可记作本工单的成绩。同理，基线的 `not ok 141`（`organize-evidence` EPERM）本轮消失亦属环境波动。

### 14.4 其它如实标注

- **`dispose()` 的"清理失败不抛"（R2）未被真正压力验证**：我只验证了正常路径与桩实现下的行为，
  **未**构造"目录删不掉"（如进程 cwd 占用）来实测 `rmSync` 抛错时 `dispose()` 确实不外泄异常。
  R2 的代码结构是 `try{...}catch{}`，但**"catch 吞掉后 disposed() 仍为 true"这条语义未实测**。
  按 §13.1 的实现，`released = true` 在 `rmSync` **之前**置位，故清理失败时 `disposed()` 会报 `true`
  而目录仍在——这是**有意的**（"已尝试释放"而非"已成功释放"），但工单未定义该语义，**请确认是否接受**。
- **门禁耗时**：本轮墙钟 9 分 12 秒（基线 9 分 24 秒），未见工单 24 报告 §6 第 8 条所述的 13 分钟异常。
- **宿主 TEMP 未清理**（延续工单 24 决定，H2 明确不做）。本轮所有测试均跑在隔离 TEMP 下。
- **未复核 `verify:v1` CLI 与 `verify:report` CLI 的端到端退出码**未变：只测了 `verify-evidence` CLI（R6）。
  `verify-v1`/`verify-report` 的 CLI 路径经由已测的 `runVerifyV1`/`writeVerifyReport`，**未单独实跑 CLI 二进制**。
- **`ReportInput` 类型仍未被任何调用方构造**（本工单未动它，也未删除它——删除属清理，超出范围）。

---

## 15. 纪律自查

| 工单 §3 约束 | 状态 |
|---|---|
| 不删 `copiedTo` 字段 | ✅ R4 保留，用例 #6 锁定 |
| 不让 `dispose()` 抛 | ✅ `try/catch` 吞异常；用例 #3 `assert.doesNotThrow`（压力验证见 §14.4） |
| 不在 dispose 里扫 TEMP 删别人目录 | ✅ 零 TEMP 遍历；实测"别人的目录"两个都存活（§13.1 R3） |
| 不放宽既有断言 / 不 skip | ✅ `git diff tests/` 中 `assert.*`/`test(` 的**删除行数为 0** |
| 不改 `docs/schema-v0.1.md`（冻结） | ✅ `git diff --stat` 输出为空 |
| 不改 `config/default-rules.json` | ✅ 同上 |
| 不做 H2（`run-tests.mjs` 不加清扫） | ✅ `git diff --stat scripts/` 输出为空 |
| 探针/筛查器只读 | ✅ 未改 `.scratch/temp-leak-probe.cjs` |
| 报告追加不新建 | ✅ 追加为第 8–15 节 |
| 不 commit / push | ✅ 未执行 |
| 数字全部实测 | ✅ 无"应该/预计/大约"；未验证项集中列于 §14 |

**未 commit/ 未 push。**

---

# 第 16 节 · N4 修复收口（2026-10-06，独立审核 NOTE → 已修）

## 16.1 缺陷

独立审核员（注：未参与实现）发现 N4 并注入 `rmSync` 抛错实测证实：

`makeOwnerDisposer` 把 `released = true` 放在 `rmSync` **之前**，后果两条：

1. `disposed()` 在清理失败时**谎报 `true`** —— 与该字段 JSDoc「如实报告是否已释放」的设计目的**自相矛盾**；
2. 叠加 `if (released) return;` 的幂等 early-return ⇒ **失败后永不重试**，临时目录**永久残留**。

**根因在契约侧**（主会话承认）：工单 25 的 R2 只规定「清理失败不抛」，**没有定义「失败后 `disposed()` 报什么、是否可重试」**——留了空洞，实施者只能自行取一种语义。

与同批 `tests/temp-dir.ts:65`（`cleanupAllTempDirs()` 成功后才出注册表）**做法相反**，同一批两个接缝语义不一致。

## 16.2 修法

`src/verify/verify-evidence.ts` —— `released = true` 移到 `rmSync` **成功之后**（catch 块内刻意不置位）：

- 清理成功 ⇒ 置位，`disposed()` 报 `true`，重复调用 early-return（**幂等语义不变**，R1 仍成立）；
- 清理失败 ⇒ **不置位**，`disposed()` 如实报 `false`，**再次调用会重试**（临时目录删除失败常因占用/时序，允许重试比一次放弃更可靠）；
- `rmSync` 仍在 `try` 内 ⇒ 失败仍不抛（R2 不变）。

## 16.3 回归锁（新增第 10 条用例）

`tests/verify-evidence.test.ts` 新增 `N4：dispose 清理失败时 disposed() 报 false，且再次调用会重试（不得谎报已释放）`。

用**替换 `fs.rmSync` 使其第一次抛错**（第二次放行）构造失败，断言四步：

| 步骤 | 断言 |
|---|---|
| ① 失败后 | `disposed() === false`（**不得谎报**） |
| ② 失败后 | 目录仍在（供重试） |
| ③ 再次 dispose | `disposed() === true` 且目录**真被删除**（重试成功） |
| ④ 成功后重复 dispose | 仍报 `true`（幂等） |

`try/finally` 复原注入的 `rmSync`，避免污染同文件其它用例。

## 16.4 变异自证（判据非恒真）

| 步骤 | 结果 |
|---|---|
| 回退成缺陷原貌（`released = true` 提到 `rmSync` 之前）后重跑 | **`not ok 10`**（仅 N4 用例转红，其余 9 条仍绿 ⇒ 判据精准） |
| 复原后重跑 | **`# tests 10  # pass 10  # fail 0`** |
| 字节级复原校验 | `src` 与 `dist` 的 `REVERTED` 标记计数均为 **0** |

## 16.5 变异实验中的一个自身失误（如实留痕）

第一次变异**无效且被误判为「用例恒真」**：变异脚本用多段 `String.replace` 相邻叠加，产出的源码里
`rmSync` 调用被**误删**、`released = true` 重复两次 —— 实际执行顺序**根本没变**，所以测试当然全绿。
**正确结论是「我的实验写错了」，不是「断言恒真」。**

第二次换用**单一锚点替换**（把 `released = true; // REVERTED-early` 插到 `rmSync` 调用**之前**），
并**先 `grep` 打印变异后的实际源码顺序**、再 `grep dist` 确认产物已污染，才得到有效变异。

⇒ **教训（沿用本仓库既有纪律）：变异必须先验证「变异真的生效」**（打印改后源码 + 查 dist 标记），
否则「测试仍绿」会被误读成「断言恒真」，进而错杀正确的测试。

## 16.6 远端归属核实（主会话）

`git remote -v` ⇒ **`https://github.com/ReedRodLiu/intranet-business-collector.git`**；
无 Gitee remote 残留；`HEAD` 与 `origin/master` 同为 `65d7b62`。
（纠正主会话的口头误述：先前那句「我记忆里记的是 Gitee」不成立 —— Gitee 属另一项目的上下文，本仓库一直是 GitHub。）
