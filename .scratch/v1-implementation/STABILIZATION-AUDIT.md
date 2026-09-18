# V1 Implementation Stabilization / Recovery Audit

> 审计日期：2026-09-13 ｜ 审计对象：`master @ 8c24696`（V1 `/implement` 流水线，9/20 票闭合）
> 权威输入：`spec.md` / `tickets.md` / `issues/01..20` / `PROGRESS.md` / `CONTEXT.md` / `docs/schema-v0.1.md` / `docs/adr/0001–0004` / `docs/v1-acceptance-checklist.md` / `git log bd3eef0..HEAD`
> 纪律：**本轮只审计，不改代码**；Spec 与 Accepted ADR 为冻结输入；不新增 product ticket。
> 证据口径：★ = 本审计**实测复现**（探针 / 变异 / 真实 run）；☆ = 代码读证（路径存在且逻辑可推）；◇ = 仅继承既有登记（未独立复现）。

---

## A. 当前状态

| 指标 | 值 |
|---|---|
| 已闭合 implementation tickets | **9 / 20**（01–07、09、10） |
| 未开工 | 11（08、11–20） |
| 本地 vs `origin/master` | `origin/master = ca00781`，本地 `HEAD = 8c24696` → **领先 1 个提交**（README 同步提交未推） |
| 工作树 | 仅 1 个 Wayfinder 期遗留未跟踪文件（`prototypes/17-…/run.log`），无脏改动 |

### A.1 本轮重跑的基线（全部在审计当时重跑，非引用旧结论）

| 门 | 命令 | 本次实测结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | **PASS**（exit 0） |
| 全量测试 | `npm test` | **186 / 186 PASS**（71.6s，129 顶层用例） |
| 崩溃安全网 | `node scripts/crash-drill.js` | **ALL PASS**（Part A/B/C 全绿，24s，本次未出现 flake） |
| 生产端到端 smoke | `npm run demo -- --out …` | **exit 0**，6.4s，76 行时间线 |
| 档案完整性 | `npm run verify:archive -- <runDir>` | **PASS**（6 项检查全绿） |

**Production Vertical Smoke 逐项对照（§6 要求）**

| 要求 | 实测 |
|---|---|
| 启动正式入口 | ✅ `npm run demo` → `dist/src/orchestrator/run-session.js`（生产编排进程） |
| 创建 run | ✅ `run-2026-09-13T050959-206c` |
| 浏览器产生真实操作 | ✅ demo 驱动 16 步（登录/SPA 路由/查询/跨文档导航/匿名控件/右键/焦点/输入/下拉/复选框/粘贴/Esc/弹窗开闭/表单提交/备注） |
| timeline 产生事件 | ✅ 76 行，seq 1→76 连续无缺口 |
| ≥1 个视觉证据 | ✅ `raw/blobs/shot/snap-00001-v.png`（61 283 B，sha256 自洽） |
| 网络/结构/操作基础输出 | ✅ net 6 req + 6 resp + 4 body；struct `nodes=7`；12 类 action 齐备 |
| 正常结束 | ✅ `meta.seal{reason:"float-stop", count:76}` |
| seal / finalize | ✅ 首行 `meta.session`、末行 `meta.seal`，无补写标记 |
| organize | ✅ `analysis/index.json`（76 行，`degraded=false`） |
| （export-time 脱敏） | ⚠️ 未实现（票 15），产物**自我声明不得外发**（见 D-8 / Gate 第 6 项） |
| export | ✅ `bundle/{manifest.json, analysis/index.json}` |
| 最终 analysis bundle 可读 | ✅ JSON 良构、入口指针自洽 |

> 结论：**当前 production slice 本身可稳定运行**（Gate 第 7、8 项通过）。本轮的 Gate 失败并非来自「跑不起来」，而来自**判据未被真正验证**与**两处代码级缺陷**。

---

## B. 已知事故 Root-Cause Mapping

### B.1 流水线过程中已发生并被修复的 7 项缺陷（全部由独立审核挖出，非实现方自报）

| # | 票 | Observed failure | production code path | 受影响不变量 | 下游 | 现状 |
|---|---|---|---|---|---|---|
| D1 | 02 | 时间线主文件被静默改名 `timeline-000001.ndjson` | `timeline/writer.ts` 分片命名 | spec §0「不得静默改写」/ 冻结文档 11 处 | 全部（档案入口） | ✅ 已修（`9b1015e`）回归在 `timeline-writer.test.ts` |
| D2 | 02 | 启动窗口内关窗 → 首行 = `meta.seal`、永不补封口、无标注 | `capture-child` 中 `context.on('close')` 早于 `meta.session` 写入 | 「首行恒为 meta.session」/ 崩溃安全网 | 02/19/20 | ✅ 已修（`session-boot.ts` 首行门）；`crash-drill` Part C **本次实测复现并全绿** |
| D3 | 03 | shadow DOM 内操作漏采 / 错误归属宿主 | `inject-script.ts` 用 `e.target` 而非 `composedPath()[0]` | 「操作不漏采、归属正确」 | 05/09/11/12 | ✅ 已修（`e89ee69`）；`shadow-dom.test.ts` 覆盖 |
| D4 | 03 | CHANGELOG 声称已覆盖 closed shadow，实为不实陈述 | 契约文档（schema CHANGELOG） | 「契约文档不得虚述」 | 全部 | ✅ 已修（`e9c3ec7`） |
| D5 | 07 | 轮转预算按「上一段实测码率」外推，单段可达冻结上限的 8.8×–29×；测试只断言「≥上限」 | `capture/video.ts` 轮转预算 | spec §7 冻结上限被强制 | 18 | ✅ 已修（`40c96df`）；本次实测 `segMaxBytes=15000 → 单段最大 21705（1.45×，上界 2.5×）`，双向断言成立 |
| D6 | 09 | `console.entry.text` 明文直落 A 类 raw（`console.log('password=…')`） | `capture/console.ts` 缺值形态抑制 | **ADR-0002 红线**（capture-time 阻断） | 11/15/16/18 | ✅ 已修（`1cb72ec`）；`console-storage.test.ts` 覆盖 |
| D7 | 07 | 本票自带标准档验收测试 ~50% 概率失败 | 测试自身（不可信） | 「判据非恒真、可信」 | 07 | ✅ 已修（`40c96df`）；本次重跑 21 段/覆盖 96.29% 稳定通过 |

**共同点（流程结论，值得保留）**：7/7 皆为「子代理自评 PASS、独立审核挖出」；**审核方对 `dist/` 编译产物做变异测试、确认断言真会 FAIL，是本流水线唯一持续有效的护栏**（本轮再次独立验证了这条经验的价值，见 C.2）。

### B.2 未消除隐患 —— 本轮逐条定位到 owner 与真实影响

| # | 隐患 | production code path | owner 票 | 本审计判定 | 严重度 |
|---|---|---|---|---|---|
| **N1** | **收尾/关页时挂起快照候选「零留痕」**：`page.on('close')` 直接 `ps.pending = null`，不写任何决策行 | `capture/snapshot.ts:346-349` ☆ | **05** | **真实缺陷**。用户在中途关标签页时，一张本该拍的重要态快照**无声消失且无任何记录**。注：`snapshotCapture.flush()`（teardown 路径，`capture-child.ts:590`）**有**留痕，故缺口限于「关页早于收尾」这一窗口 | 中（静默丢失 + 无痕） |
| **N2** | 快照决策账本不自洽：`decisions.length !== kept + skipped + failed` | `snapshot.ts`：`recordDecision` 7 处调用点中，**2 处未配套计数**（`handleManualSave` 找不到页面 :435；`flush()` 挂起候选 :453） | **05** | **真实缺陷**（算术级，确定性）。读档方无法用 `summary` 对账 `decisions` | 低–中（产物内部不自洽） |
| **N3** | **`target.path` 对「同 tag + 同 class、无 id」的兄弟控件不唯一** | `capture/inject-script.ts:197-207`（`pathOf` **不产出** `:nth-of-type(N)`） | **03**（原登记为 11，**归因错误**） | **真实缺陷，★已实测复现**（见 C.1）。票 03 自身判据要求「可定位回原元素」，一般情形**不成立** | 高（操作定位可指错元素；见 C.1 可达性论证） |
| **N4** | 结构树剪枝判据「探针只查具名控件、不查文本块」 | 测试断言面（`tests/struct-serialization.test.ts` 判据⑤/⑥） | **06**（测试缺陷，非生产缺陷） | **★已实测证明**：把 `display:none` 剪枝从编译产物中删掉，**测试仍 13/13 全过**（见 C.2） | 高（回归不可见：`display:none` 区文本会漏进结构树而无人察觉） |
| N5 | `verify:archive --out` 参数被静默忽略 | `verify/verify-archive.ts:156`（只取首个非 `--` 参数） | 19（未开工） | 登记正确；README 已如实标注 | 低 |
| N6 | `session.seal-repaired` / `session.crash-recovered` 两份字符串常量 | `timeline/repair.ts:39-40` 与 `capture/degrade.ts:30-31` | 19 | 登记正确（集中化） | 低 |
| N7 | `profile/` 堆积 280+ 个 Chromium profile 永不回收 | `capture/profile.ts` | 卫生问题 | 登记正确；属磁盘卫生，非主线 | 低 |
| N8 | 环境 flake（密集 headful 后 Part C 偶发失败 / 随机端口 / `exit=3221226505`） | 环境 | — | 本轮 `npm test` + `crash-drill` 一次通过，未复现；维持「首次失败先重跑」口径 | 低 |
| N9 | `.scratch/retest-zip/` —— **Wayfinder 原型产物被纳入 git**（19 个文件），内含 `screenshots/undefined.png` | 仓库卫生（非生产代码） | — | **新发现**。属原型证据入库，文件名 `undefined.png` 暴露原型期缺陷；建议移出或改放于忽略目录（删除需用户确认） | 低（卫生 / 易误导） |

### B.3 本轮新增观察（此前未登记）

| # | 观察 | Root cause | 判定 |
|---|---|---|---|
| O1 | smoke run 中出现 `[警告] 长图补拍失败：page.screenshot: Target page, context or browser has been closed` | 收尾抢占：最后一张快照的长图补拍尚未完成，页面已被关闭 | **不判缺陷**。票 07 明示「长图失败不影响该快照本身」，且已如实告警（非静默）。登记为 watch item，可折入 08/19 |
| O2 | `manifest.capture.network.cdpOffsetMedianMs ≈ 1.789e12`（≈ epoch 毫秒量级，非常规「小偏移」） | `network.ts:708` 语义 = `wall×1000 − mono×1000`，即 **mono→epoch 的换算常数**；其量级由 CDP `timestamp` 基准（系统/浏览器启动）决定 | **已排查，非缺陷**（数值量级与语义自洽） |
| O3 | `net.sse.msg` 曾被记为「未实现」 | 实为**票 04 已实现并测试**（`network.ts:1228`；`network-capture.test.ts` 判据⑥） | 旧 carry-over 已过期；无需处理 |

---

## C. 关键实测证据（本轮新取证）

### C.1 ★ `target.path` 可回环唯一性 —— 生产缺陷（票 03）

探针直接驱动**生产注入脚本**（`buildInjectScript()`），页面含两个「同 tag 同 class、无 id」的兄弟控件，**点击第二个**：

```
recorded path : "span.ghost-action < div#wrap"
reversed sel  : "div#wrap > span.ghost-action"
querySelector : {"found":true,"text":"FIRST","clicked":false}
判定          : FAIL（未命中被点元素）
```

**可达性论证（非合成边角）**：工具栏图标按钮、表格行内操作按钮、卡片底部按钮组普遍是「同 tag + 同 class + 无 id」。`pathOf` 不产出 `:nth-of-type(N)`，因此这些场景下 `target.path` 系统性指向**第一个**同类元素。
**对照组**：`struct.ts` 的 `cssPath`（票 06）**已**产出 `tag:nth-of-type(N)`，回环唯一性成立 —— 说明修法在既有代码中已有先例，属方言不一致，而非设计必然。
**归属纠正**：原登记把该项「去向」写在票 11（对齐链）。实测表明对齐链**无法**补救——它在消费时才需要消歧，而消歧信息（兄弟序号）在采集期就未被记录。**owner = 03**。

### C.2 ★ 变异测试：票 06 剪枝判据无法察觉回归

| 步骤 | 结果 |
|---|---|
| ① 备份 `dist/src/capture/struct.js`，将剪枝 `if (!cs \|\| cs.display === 'none') return null;` 改为 `if (!cs) return null;` | 变异注入成功 |
| ② 直接驱动生产 `captureStruct()`，页面含 `display:none` 区（具名按钮 + 文本块） | 变异前：两者**均不落树**（剪枝正常）<br>变异后：**两者均落树**（剪枝确已失效） |
| ③ 在**同一变异**下运行 `node --test dist/tests/struct-serialization.test.js`（真实 run，57s） | **13 / 13 全部 PASS**，断言仍打印「display:none 剪枝：0 次」 |
| ④ 复原 `dist` 并复跑 | 剪枝恢复正常 |

**机理（比登记更精确）**：判据只查**具名控件**是否落树；而隐藏区的**控件**本就被 `isVisible` 过滤掉，**文本块**才是真正会漏的那一类。因此断言「passes for the wrong reason」，删掉剪枝也照样绿。
**性质界定**：**测试缺陷**，不是生产缺陷 —— 当前生产代码的剪枝**是对的**（步骤②变异前已验证）。

### C.3 测试是否真的测试 production path（§4 逐项回答）

| 检查项 | 结论 | 证据 |
|---|---|---|
| test 是否 import 正式 `src/` 实现 | ✅ **是**（全部 23 个测试文件） | 逐一核对 import 图：`../src/**` |
| 是否仍偷偷调用 Wayfinder prototype | ✅ **否** | 全库 grep：`tests/` 中 `prototypes`/`.scratch` 仅 1 处**注释**（说明盲读夹具位置），无运行期引用 |
| 是否复制 prototype 逻辑做 fake implementation | ✅ **未发现** | 测试接缝 = `capture-child` 真实子进程 / `dist` 真实入口 |
| 是否 mock 掉关键边界 | ✅ 基本未 mock；9 个测试文件 `spawn` **真实** `dist/src/capture/capture-child.js` | `capture-e2e` / `console-storage` / `crash-safety` / `download-record` / `float-stop-fallback` / `network-capture` / `snapshot-trigger` / `struct-serialization` / `video-budget` |
| fixture 是否与 production schema 一致 | ✅ 用同一 `fixture/server.js` 靶场，与 `npm run demo` 同源 | 且 `src/` 内**无任何**靶场 IP/选择器特判（grep `127.0.0.1`/`ghost-action` 仅命中采集器自身 collector 端口，属生产传输层） → 票 01 通用框架原则成立 |
| PASS 是否只证明单元函数、未证明真实 wiring | ⚠️ **部分成立** | 见下 |
| integration path 是否真正走正式入口 | ⚠️ **部分** | 见下 |
| Error / close / finalize 路径是否实际执行 | ✅ `crash-drill` A/B/C 真实强杀 + 补封口 + 启动窗口收尾；`float-stop-fallback` 覆盖兜底 catch | 本次重跑全绿 |

**两处真实覆盖盲区（均归票 19，未开工）**

1. **顶层编排 `run-session.js` 无自动化测试**：所有集成测试都直接 `spawn capture-child`，**没有任何测试走 `run-session`**（一键链路）。本审计的 smoke 是**手工**驱动的唯一一次全链路实证 → 归 19/20。
2. **判据反向性不足**：C.2 已证；另 `verify:archive --out`（N5）无测试。

---

## D. Completed Ticket Matrix

### D.1 已闭合 9 票

| 票 | 判定 | 证据 / 理由 |
|---|---|---|
| **01** 工程骨架与最小端到端闭环 | **KEEP** | ★ 手工全链路 smoke exit 0；`verify:archive` PASS；首行/末行/seq 全对；三独立子进程崩溃隔离有 `crash-drill` Part C 佐证；`src/` 无靶场特判（C.3）。注：当前 `bundle/` 已自我声明「不得外发」（票 18 兑现前为**如实限制**，非缺陷） |
| **02** 统一时间线与崩溃安全网 | **KEEP** | D1/D2 已修且有回归；★ `crash-drill` A/B/C 全绿（含真实 `taskkill`、撕裂尾行字节级隔离、`sha256` 相等、补封口标注、manifest `crash-recovered`） |
| **03** 操作捕获全通道与悬浮控件完整交互 | **REOPEN** | ★ C.1 实测：`target.path` 对同 tag 同 class 兄弟**指错元素**，票 03 自身判据⑤「可定位回原元素」不成立（一般情形）。D3/D4 已修，不改变本结论 |
| **04** 网络采集通道（含 WS/SSE 帧级） | **KEEP** | `net.sse.msg` 已实现并测试（O3，旧 carry-over 过期）；O2 `cdpOffsetMedianMs` 已排查非缺陷；★ smoke 中 net 通道 6 req/6 resp/4 body 正常 |
| **05** 快照触发、稳定判据与截图；手动保存与备注 | **REOPEN** | ☆ N1（`page.on('close')` 丢弃挂起候选且零留痕）+ ☆ N2（`decisions.length ≠ kept+skipped+failed`，2 处 `recordDecision` 未配套计数）。票 05 判据⑦「决策留痕完整」未成立；且触碰 Gate 第 3 项「不存在 silent data loss」 |
| **06** 结构序列化 struct-v0.1（含 legend 释义） | **RETEST** | **生产实现正确**（C.2 步骤②变异前验证剪枝有效）；但★判据无法察觉剪枝回归 → 需**补强断言（覆盖文本块）**后重跑。非生产缺陷 |
| **07** 视频与长图；体积预算与 degrade[] | **KEEP** | D5/D7 已修且双向断言（★ 实测 1.45× ≤ 2.5× 上界）；轻量档/`video.encoder-fail`/`net.quota`/`session.*` 反向用例齐备（判据⑨反向用例可 FAIL）。O1 长图收尾抢占为**已声明非致命行为**，不判缺陷 |
| **09** Console 与 Storage 通道 | **KEEP** | D6 已修（capture-time 值形态抑制），`console-storage.test.ts` 覆盖；本票独立审核结论为 **PASS**（非「WITH NOTES」）。N4/存储 KR10 缺口属**已登记**去向 13/16 |
| **10** 下载行为记录 | **KEEP** | 必记字段齐备；URL 鉴权参数 capture-time 阻断有实测断言；`ERR_ABORTED` → `expectedDownload` 标注落地。**遗留 HITL 项 H2**（`suggestedFilenameRedacted` 落位）已在 schema CHANGELOG ⑨ 如实登记，属**待裁定口径**而非缺陷 |

### D.2 尚未 implementation 的票（**不适用** KEEP / RETEST / REOPEN 语义）

> **分类修正（用户 2026-09-13 HITL 裁定）**：未 implementation 的票**不能**标记为 `RETEST` —— 本审计原本写「12/14 → 修复后 RETEST」是**分类错误**，已按裁定改为 **`dependency-sensitive future ticket`**。
> 含义 = 后续 implementation 时**必须消费本轮修复后的 03 / 05 语义**，并针对这些历史缺陷**建立对应 regression coverage**；**现在不运行不存在的 downstream retest**。

| 票 | 分类 | 必须消费的已修语义 / 依赖要求 |
|---|---|---|
| **08** 结果态快照保护 | **dependency-sensitive future ticket** | 与 05 同源文件 `snapshot.ts`：必须在 **05 修复版**（candidate 终局 disposition 可审计）之上实现，不得回退 ledger 语义 |
| **11** capture-time 源头阻断 | **dependency-sensitive future ticket** | 须消费 03 修复后的 `target.path` 新形态（`:nth-of-type` 消歧）；其规则引擎承担 N4 之外的全部已知秘密缺口（裸随机串、URL/JSON/storage 键名） |
| **12** 整理骨架 M1/M2 | **dependency-sensitive future ticket** | 消费 `target.path`（对齐链）→ 实现时须以 03 修复后的方言为输入基线，并补 path 消歧的 regression coverage |
| **14** M4 接口/关联 | **dependency-sensitive future ticket** | 消费 `target.path` / `target.href` → 同上 |
| 13 M3 流程 | 未开工 | 依赖 08；无本轮新增语义要求 |
| 15 B 类脱敏 | 未开工 | **必须权威产出 `suggestedFilenameRedacted`**（H2 裁定后） |
| 16 证据包 | 未开工 | 同上（原型 `build-evidence.js` 会优先取 raw 值 → 弱掩码可直达 B 类，属**已登记**风险） |
| 17 覆盖报告 | 未开工 | 依赖 12/13 |
| 18 外发包装配 | 未开工 | 依赖 11/16/17；**当前 `bundle/` 尚不可外发**（自我声明），18 落地前不得对外 |
| 19 验收 harness `verify:v1` | 未开工 | **吸收** N5 / N6 / C.3 两处覆盖盲区（run-session 无测试、判据反向性不足） |
| 20 V1 端到端验收 | 未开工 | 收敛点；须在恢复链修复 + 干净复测之后 |

> 未开工票同样**不适用 `BLOCKED`** —— 它们按依赖图本就在等待，与本次故障无关。

---

## E. Minimal Reopen Set

> 原则：**只修 owner，再让下游复测**；不为「感觉不好」reopen。

| 顺序 | 票 | 判定 | 缺陷 | 最小修法 | 需 HITL 裁定？ |
|---|---|---|---|---|---|
| 1 | **03** | **REOPEN** | N3：`pathOf` 不产出兄弟序号 → `target.path` 可指错元素 | 在 `pathOf` 的段形态中 additive 追加 `:nth-of-type(N)`（与 `struct.ts` 既有方言对齐）；schema CHANGELOG **纯追加**追记 | **是**：段形态属 01 冻结口径（「遇 id 截断」），改法需在「① additive 追记」与「② 改判据措辞、把消歧正式移交 11」之间择一 |
| 2 | **05** | **REOPEN** | N1 挂起候选零留痕 + N2 账本不自洽 | N1：`page.on('close')` 丢弃 `ps.pending` 时走 `recordDecision`（照抄 `flush()` 现有写法）；N2：两处 `recordDecision` 补 `this.failed++`（或改为由 `recordDecision` 统一维护计数） | 否（缺陷修复，不改冻结语义/阈值） |
| — | **06** | **RETEST only** | N4：判据无法察觉剪枝回归 | **补强测试**（不属 Reopen）：反向 fixture 断言 `display:none` 区**文本块**亦不落树；并以「删剪枝 → 必 FAIL」自检 | 否 |

**Minimal Reopen Set 执行结果（2026-09-13）**：**三项全部收口** —— 03 → `82f5689`（独立审核 PASS WITH NOTES）· 05 → `4e09c25`（独立审核 PASS WITH NOTES）· 06 → `a97d18a`（测试侧，独立审核 PASS WITH NOTES，无阻塞项）。各票审核的**新发现**均已登记去向（owner=08 / 11 / 19），未混入本轮范围。

**依赖传播理由**
- 03 是**采集期根因**，其产物（`target.path`）被 11/12/14 消费；不修 11，11 会把消歧缺口一起继承。
- 05 与 08 共用 `snapshot.ts`；若先做 08，会在有缺陷的账本语义上继续加机制 → **先 05 后 08**。
- 06 无需改代码，只需让既有判据**真的能失败**。

**不属于 Minimal Reopen Set（明确保留）**：N5 / N6 / C.3 两处盲区 → 全部归未开工的 **19**，不提前开票、不就地修；N7 / N9 → 仓库卫生，需用户确认后再处理；O1 → watch item。

---

## F. 下游复测范围（**按用户 2026-09-13 裁定修正**）

> 原则：**只对「已经完成且确实受影响」的票做 RETEST**；不因为存在依赖就机械 reopen；**未 implementation 的 08 / 11 / 12 / 14 不运行不存在的 downstream retest**，改记 **dependency-sensitive future ticket**（见 §D.2）。

| 对象 | 处理 | 内容 |
|---|---|---|
| **03 / 05 / 06 自身** | RETEST / review | 各自的 N3 / N1+N2 / N4 回归（§H 执行序 ②③④） |
| **已完成票中受 03/05 实际改动影响者** | RETEST | 范围由 **03 / 05 实际改动的 production dependency graph** 决定，由主会话在修复 diff 落地后逐项判定；**预判**：03 → 其自身套件 + 任何断言 `target.path` 字面量的用例（`action-capture` / `shadow-dom`）；05 → 其自身套件 + 断言快照账本/计数的用例（`snapshot-trigger`）、以及 `crash-drill` Part A/C |
| **06（测试）** | RETEST（测试侧） | 补强后重跑，**并做完整 mutation proof：正常代码 PASS → 禁用 pruning 必 FAIL → 复原再 PASS** |
| **08 / 11 / 12 / 14** | **dependency-sensitive future ticket** | 不在本轮复测；实现时消费修复后语义并补 regression coverage |
| **全部已闭合票（共享底座）** | RETEST | 修复落地后由**干净验证子代理**整跑：`npm run typecheck` + `npm test`（全量，非只跑失败项）+ `node scripts/crash-drill.js` + 一次 `npm run demo` 全链路 smoke + `verify:archive` + N3/N4/N5 回归探针 |

---

## G. Stabilization Gate

| # | 门禁条件 | 判定 | 依据 |
|---|---|---|---|
| 1 | 已关闭票不存在**未解释**的 Spec violation | ❌ | 03 的判据⑤一般情形不成立，且此前**归因错误**（记在 11），属未解释违约 |
| 2 | 已知故障全部有 root cause | ⚠️ | D1–D7 全部有根因；但 N3 的 owner 归因错误已纠正，N1/N2 首次给出精确代码位置 |
| 3 | 不存在 silent data loss | ❌ | N1：挂起快照候选在关页时**无痕消失** |
| 4 | 不存在 schema corruption | ✅ | ★ 时间线/analysis 自洽；`verify:archive` 6 项全绿；无坏行、无撕裂残留 |
| 5 | 不存在 seq / run ownership 明显错误 | ✅ | ★ seq 1→76 连续；`runId` 单源；崩溃场景下 `crash-drill` 全绿 |
| 6 | 不存在高危秘密泄漏 | ✅（**带声明边界**） | 未实现完整 capture-time 规则（归 11/ADR-0002），但**每一项缺口均已如实登记**；当前 `bundle/` 自我声明「不得外发」；无**未声明**泄漏。**18 落地前不得对外发** |
| 7 | 正常结束与异常路径不明显破坏 run | ✅ | ★ `crash-drill` A/B/C 全绿；smoke 正常收尾 |
| 8 | 当前 production slice 能稳定运行 | ✅ | ★ smoke exit 0，6.4s，全链路产物齐备 |
| 9 | 当前测试确实覆盖 production implementation | ❌ | ★ C.2：删剪枝测试仍全绿；且 `run-session` 顶层编排**零自动化覆盖** |
| 10 | 所有 reopened ticket 已完成独立 `/code-review` | ❌ | 尚未修复，自然未审 |
| 11 | 主会话重新验收 | ⏸ | 待修复后由**新开干净验证子代理**从头重跑 |

### G.0 初次判定（2026-09-13，修复前）：**`STABILIZATION GATE = FAIL`**

失败项：**1、3、9（硬失败）**；**10、11（程序性未完成）**。
**失败性质**：底座**没有结构性崩坏**（4、5、6、7、8 项全绿），但**判据的可信度不足**（9）＋**两处采集期代码缺陷**（1、3）。因此**不允许**进入 Ticket 10+，也**不需要**推倒既有 9 票。

### G.1 恢复后复跑（2026-09-13，**新开未参与修复的干净 verification 子代理**）：**`STABILIZATION GATE = PASS`**

复跑方 = 未参与 03/05/06 任何修复的独立验证子代理；**从头重跑全部检查项**（含未失败项），非只重跑失败项。

| 检查项 | 复跑实测 |
|---|---|
| `npm run typecheck` | exit 0 |
| 全量 `npm test` | **198 / 198 PASS**（78.5s，无 flake） |
| `node scripts/crash-drill.js` | **ALL PASS**（A: 真 `taskkill /F /T`，shards=4 / rows=24 / badJsonRows=0；B: 撕裂尾行 105B 隔离；C: 启动窗口 exit=0，首行 `meta.session`、末行 `meta.seal`、seq 连续） |
| 生产 smoke `npm run demo` | exit 0，84 行，6.9s，全链路产物齐备 |
| `verify:archive` | **PASS 6/6** |
| **N3 回归探针**（复跑方自写） | path=`span.ghost-action:nth-of-type(2) < div#group1` → 定位回**被点元素**（标记=yes）；剥序号对照定位到**另一元素**（判据非恒空）→ PASS |
| **N4 变异复跑**（复跑方自跑） | 基线 13/13 → 禁用剪枝 **11 pass / 2 fail**（失败点即哨兵，error 原文照录）→ 复原 13/13；`dist` 已复原、树干净 |
| **N5 探针** | `--out` 仍被当作首个位置参数（flag 名失效）；`<run 绝对路径>` 正常 PASS → 与 README / PROGRESS 登记一致，**票 19 已受理缺陷，非 Gate 失败** |
| 账本对账（复跑方自有 run） | `decisions 5 = kept 3 + skipped 2 + failed 0`；终局全合法；timeline `snap.mark`=3 == `manifest.capture.snapshot.kept`=3；`settled` 零泄漏进产物 |

**11 项条件复评**：1 PASS（N3 已修；≤5 层未锚定残留边界**已解释**并登记 owner=票 11）· 2 PASS · 3 PASS（唯一终局出口 + 候选级幂等守卫，专用套件 10/10）· 4 PASS · 5 PASS · 6 PASS（**带声明边界**；复跑方如实声明**未做字节级秘密扫描**）· 7 PASS · 8 PASS · 9 PASS（变异证明成立；`run-session` 顶层编排零自动化覆盖属**已登记**豁免，owner=19）· 10 PASS（三票各有未参与修复的独立审核，结论均 PASS WITH NON-BLOCKING NOTES）· 11 PASS（本复跑即主会话验收载体）。

**复跑方如实声明的未验项**：① 条件 6 未做字节级秘密扫描（仅核登记边界与外发自我声明）；② 条件 10 未亲历审核会话（依据提交信息 + 登记在案的审核新发现）；③ 未构造 `page.on('close')` 竞态的真实生产 run（以专用套件 10/10 + 读码 + 账本对账佐证）；④ 其自有 smoke `failed=0`，故未能判定 fail 终局真实性（主会话另一次 run 另有 4 条 fail 终局，逐条核对**均为真实**：1 条 route 候选 `evaluate` 抛错、3 条收尾后 `page.screenshot: page has been closed`）。

**主会话另做的独立证据**：`D:/tmp/reg-affected/run-2026-09-13T065323-2870` —— 36 条带 `target.path` 的行中**仅 1 条**出现 `:nth-of-type`（`div.menu-item:nth-of-type(3) < aside < div.layout < body < html`），证明消歧**按需追加、未机械加位置**；且该实例是真实菜单项同形兄弟 —— **N3 在真实页面结构上确实可达**，非合成边角。

---

## H. 恢复执行序（**用户 2026-09-13 HITL 裁定的权威版本**）

**Decision = B：Gate FAIL → 先修最小恢复链，不继续新 ticket，不重新 `/wayfinder`、不重新 `/to-spec`、不重做已完成票。**

```
① Audit checkpoint
   audit report + README / PROGRESS 事实同步 → 单独 commit（不含任何功能修复）
   确认工作树干净；本地领先 remote 的提交不得静默丢失 → 才进入 ②

② REOPEN 票 03（N3，target.path 定位歧义）
   新开干净 implementation 子代理：/implement + /tdd，只解决定位歧义 + 直接 regression
   → 关闭开发子代理 → 另开独立 /code-review 子代理
   → review 必须**实际检查 sibling probe**，不得只看 unit test PASS

③ REOPEN 票 05（N1 + N2，snapshot ledger / pending candidate silent-drop）
   新开干净 implementation 子代理
   目标 = **每个进入 ledger 的 candidate 都有可审计的 terminal disposition**（而非单纯让计数公式相等）
   优先遵守当前冻结 schema / 票 05 语义；**不得随意新增状态种类**
   若现有契约无法表达 page-close 等结局 → 报告主会话，**不自行改 schema**
   → 独立 /code-review

④ RETEST 票 06（N4，判据强度）
   **production pruning 实现保持不动**，只修测试判据
   新增能真正覆盖 display:none pruning 的 sentinel / fixture
   执行 mutation proof：正常 PASS → 禁用/删除 pruning 必 FAIL → 复原再 PASS
   → 独立 review

⑤ 受影响的**已完成**票回归
   按 03 / 05 实际改动的 production dependency graph 判定范围；不机械 reopen
   尚未 implementation 的 08 / 11 / 12 / 14 只登记未来依赖要求（dependency-sensitive future ticket）

⑥ 重跑完整 Stabilization Gate
   **新开未参与 03/05/06 修复的干净 verification 子代理**
   从头执行：typecheck / 完整 test suite / crash drill / production smoke / archive verification
   + 本次 N3 / N4 / N5 对应 regression probes（**不得只重跑曾经失败的检查**）

⑦ Gate PASS 后才恢复剩余 implementation tickets
   若仍 FAIL → 重新做 failure → owner ticket mapping，只处理新的最小 reopen set
   **禁止为尽快恢复进度而放宽已有断言或修改冻结 Spec**
```

### H.1 本轮 HITL 裁定（已生效）

| # | 议题 | 裁定 |
|---|---|---|
| R1 | 票 03 修法取向 | **方案 ①**：保留「`target.path` 能定位回原元素」既有判据，在现有 selector / path 方言上做**最小 additive 消歧** —— 仅当 segment 对同 tag / 同 class sibling **不唯一**时追加 `:nth-of-type(N)`。**优先保持现有 path 稳定性，不机械地给所有层级加位置索引。**不把采集期已丢失的消歧责任推迟到票 11。schema CHANGELOG **只记录已发生的 path 生成语义强化**，不重新设计 target schema |
| R2 | 票 03 验收方式 | 必须由**真实 sibling probe** 证明 `capture target.path → querySelector(path)` **重新定位到实际被点击的原元素**，而非仅证明 selector 合法 |
| R3 | tracker `Status:` 字段 | **暂不新增 status vocabulary**。维持现有 Matt tracker 约定；完成度以 `PROGRESS.md` / implementation tracker 为权威，不为显示「implemented pending HITL」而临时扩充 `Status:` 枚举 |
| R4 | 08 / 11 / 12 / 14 分类 | 修正为 **`dependency-sensitive future ticket`**（原 `RETEST` 为分类错误）；现在不运行不存在的 downstream retest |
| R5 | `.scratch/retest-zip/` | **不属于 Stabilization blocker，本轮不删除**。Gate PASS 后单独做 repository hygiene：先核查是否仍被 docs / tests / Ticket Answer / evidence 引用；确属重复或临时产物，再提「从 Git tracking 移除 + 补 `.gitignore`」的最小方案，**不与恢复修复 commit 混在一起** |

### H.2 为什么不是「直接继续」

Gate 第 1、3、9 项硬失败。若跳过，11 会继承错误的路径方言、08 会建在不可信的账本语义上、19 会把「无法失败的判据」写进验收总入口 —— 越往后修越贵。

### H.3 执行记录（2026-09-13，已完成）

| 步 | 内容 | 结果 / 存证 |
|---|---|---|
| ① | Audit checkpoint（审计报告 + README/PROGRESS 事实同步，**不含功能修复**） | commit **`3e723a9`**；提交前核对工作树仅文档变更；`git status` 干净后进入 ② |
| ② | REOPEN 03（N3） | 干净实现子代理 → commit **`82f5689`**；独立审核 PASS WITH NON-BLOCKING NOTES；**审核另发现**≤5 层封顶未锚定残留边界（已登记，owner=11，修法须走 ADR） |
| ③ | REOPEN 05（N1+N2） | 干净实现子代理（+ 一次收口残留缺口的干净跟进子代理）→ commit **`4e09c25`**；独立审核 PASS WITH NON-BLOCKING NOTES；**审核另发现** `fireNow` 无 rejection 处理、`handleManualSave` 兜底静默返回、真实 run 对账断言的敏感面 —— 三项均已登记（owner=08 / 19），**不在本轮范围** |
| ④ | RETEST 06（N4，测试侧） | 干净子代理（**生产剪枝实现零改动**，`git diff src/` 为空）→ commit **`a97d18a`**；独立审核 PASS WITH NON-BLOCKING NOTES，无阻塞项 |
| ⑤ | 受影响**已完成**票回归 | 范围按 03/05 实际改动的 production dependency graph 判定：**03 接缝**（`action.target.path`）= 03/01 的 6 个用例文件；**05 接缝**（`snapshot.ts` 决策账本）= 05/06 及消费快照计数的 07/09/10/02/04 用例。实测：`typecheck` exit 0 · **198/198** · `crash-drill` ALL PASS · smoke exit 0 · `verify:archive` PASS · 账本自洽 · 无 `settled` 入盘 |
| ⑥ | 重跑完整 Stabilization Gate | **新开未参与修复的干净 verification 子代理**从头跑全部检查 + N3/N4/N5 探针 → **`STABILIZATION GATE = PASS`**（见 §G.1） |
| ⑦ | 恢复剩余 implementation tickets | **条件已满足**；`08` 为下一张（implement 时须消费 05 修复后的账本语义）。认领前仍按既有纪律等主会话/用户放行 |

**未做（按裁定留待后续，且不与恢复 commit 混提）**：`.scratch/retest-zip/` 仓库卫生（R5）—— 已完成只读引用核查：**除本审计报告自身与其 R5 裁定外，无任何 docs / tests / Ticket Answer / evidence 引用**（140 KB / 19 文件，自包含的 Wayfinder 期 retest 包）。最小方案见 §J。

---

## I. 待裁定的 HITL 项（**已登记，非本轮新增**；未解决，但**不构成 Gate 阻塞**）

> **✅ 2026-09-18 结项（T17 FINAL RELEASE CLOSURE）**：H1–H5 已按 **ADR-0005 现行标准**完成最终安全分类，**R0 = 0，不阻塞 T17**。逐项裁定见 [`.scratch/v1-implementation/T17-FINAL-CLOSURE.md`](./T17-FINAL-CLOSURE.md) §5 与 `PROGRESS.md` §6.5：
> **H1 → R2**（两冻结来源口径差异，不涉 policy）· **H2 → R2**（已由票 15/16 收口，权威覆盖已生效）· **H3 → R2**（`KR20`/`KR21` 已在册）· **H4 → R1**（policy 显式、非静默放行，属知情接受边界）· **H5 → R1**（默认关，启用须走 10/13 并回写 ADR-0002）。另新增 **R1-4**（`video-budget` 宿主负载敏感，owner = 票 19）。
> 下表的 P4 行（`pages[].title` / `endpoints[].action` / `index.overview.note`）亦已于同轮关闭：**`USER_TEXT` / `USER_TEXT` / `STRUCTURAL`**，并新增 FP14–FP20 使 `UNCLASSIFIED production surface = 0`。**本表保留为历史记录。**

| # | 项 | 来源登记 | 影响 |
|---|---|---|---|
| **H1** | `maxTextPerNode` 取 **4000**（spec §7 冻结值总表）还是 **200**（工单 07 Answer Q2） | schema CHANGELOG 票 06 追记⑦「须 HITL 复核」 | 两个冻结来源冲突；当前实现取 spec §7。**属既有 Spec 内部冲突**，早已登记，非本次新发现 |
| **H2** | `suggestedFilenameRedacted`：capture 期预览值 vs organize 期权威产出 | schema CHANGELOG 票 10 追记⑨「须 HITL 裁定」 | 决定 15/16 是否必须权威覆盖；当前按「capture 预览 + organize 权威覆盖」暂记 |
| **H3** | storage 通道 password 键漏拦（KR10 未进 storageKey 索引） | 票 16 追记④「V1 实现期修复」 | 由 13/16 收口；22 的 raw 零明文扫描须覆盖 storage |
| **H4** | console「无键名裸随机串」不被识别为秘密 | 票 09 CHANGELOG ⑤ | 由 11 完整规则引擎收口 |
| **H5** | `--also-dom` DOM 对比件不做 capture-time 阻断 | 票 06 追记⑧「已知边界」 | 默认关闭；若启用须走 10/13 文本介质规则并回写 ADR-0002 |

> 本审计**未**触发 `SPEC ESCALATION REQUIRED`：H1/H2 是**已登记**的冻结来源口径差异，属于「两个已接受决策口径不一致」的**已知项**，已被 CHANGELOG 如实记录并挂 HITL；不存在需要推翻 Wayfinder 决策的新硬事实，也无 Spec 自相矛盾到无法实现的情形。**不重新进入 `/wayfinder`。**

---

## J. Repository truth 同步（§10）

| 项 | 状态 | 处理 |
|---|---|---|
| `README.md` 进度、门禁表、命令入口、布局、文档链接 | ✅ 与实现一致（2026-09-13 版）；三处门禁值本轮**独立复现一致** | 无需改 |
| `README.md` §150 决策史称工单 22「A1–A12 全 PASS」 | ⚠️ 与事实不符（真人 run 实际 **A10 = N/A**，`--skip-a10`，证据跨引自动化 run） | **已就地更正**（纯事实修正，非产品决策） |
| `PROGRESS.md` §1「本地领先 `origin/master` 16 个提交」 | ⚠️ 过期 | **已就地更正**为实际值 |
| `PROGRESS.md` §3.1 缺失「N3 owner 应为 03」「N4 已实测证实」 | ⚠️ 不完整 | **已就地追加**本审计指针 + 归因纠正 |
| ADR index（`docs/adr/README.md`） | ✅ 0001–0004 完整，无缺漏 | 无需改 |
| 20 张 implementation 票的 `Status:` 字段（9 张已闭合票仍写 `ready-for-agent`） | ⚠️ 漂移 | **已裁定（R3）：暂不新增 status vocabulary**，维持现有 Matt tracker 约定；完成度以 `PROGRESS.md` / implementation tracker 为权威。**不扩充 `Status:` 枚举**，故 20 个文件保持原样 |
| `.scratch/retest-zip/`（19 个 Wayfinder 原型产物已入库，含 `screenshots/undefined.png`） | ⚠️ 仓库卫生 | **已裁定（R5）：不属 Stabilization blocker，本轮不删除**。Gate PASS 后的只读核查已完成：**无任何 docs / tests / Ticket Answer / evidence 引用**（唯一提及来自本审计报告及其 R5 裁定本身）；目录自包含、140 KB / 19 文件。**最小方案（待用户确认后单独执行，不与恢复 commit 混提）**：`git rm -r --cached .scratch/retest-zip` + `.gitignore` 增一行 `.scratch/retest-zip/` —— 仅**停止跟踪**，磁盘文件保留（零数据丢失）；若用户认为该原型证据已无留存价值，再另行逐项确认物理删除 |
| `.scratch/v1-roadmap/prototypes/17-…/run.log` | ✅ 已知未跟踪遗留 | 无需处理 |
| `git push` | ⏸ 本地领先 1 个提交 | **未推送**（远程写操作须用户当次显式授权） |

---

## K. 本审计的局限（如实声明）

1. **N1 未独立复现 3/3**：其「关页早于收尾」窗口需构造竞态；本审计以**代码路径读证**（`snapshot.ts:346-349` 丢弃 `pending` 且不写决策）+ 既有 3/3 复现记录为准，**未**由本审计重新计数。标注为 ☆ 而非 ★。
2. **仅 03 的缺陷做了全链路探针复现**；其余判定基于「读证 + 既有测试 + 本轮基线重跑」，未逐票构造独立反证。
3. **真实公网/内网站点仍未取证**（§3.1 已登记）：本轮全部样本来自本地靶场与合成页面；内网适配为独立后续 effort，不在本审计范围。
4. **未运行 `/code-review` 技能本身**：本审计是**恢复性审计**，不替代修复后的独立双轴审查。
5. `crash-drill` 与 `npm test` 各只重跑一次，环境 flake（N8）在样本量 1 下不可评估。
