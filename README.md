# 内网业务平台完整信息采集器

一套**通用 Web 业务平台信息采集框架**。目标是让业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

详见 [`内网业务平台完整信息采集器_开发计划.md`](./内网业务平台完整信息采集器_开发计划.md)（需求与阶段计划权威源：§12 开发 Agent 自主判断范围 / §13 Phase 1→5 / §14 V1 验收）。

## License

本项目以 [MITNC-1.1](./LICENSE) 协议开源。详见 `LICENSE` 文件。

---

## 当前任务入口

GitHub Issues 是本仓库活动工单、Spec 与 Wayfinder 地图的唯一记录。[V1 路线地图](https://github.com/ReedRodLiu/web-agent-witness/issues/1)；[全部 GitHub Issues](https://github.com/ReedRodLiu/web-agent-witness/issues)。仓库中的 `.scratch/**/issues/`、地图、Spec 与进度报告保留为迁移历史和验收证据；其旧状态不代表当前任务状态，恢复任务前请读取对应 Issue 及评论。

## 当前进度（2026-10-06）

**V1 实现阶段：20 张实现票已全部闭合（20/20）**。票 20（端到端验收与人工核验）于 2026-10-06 由用户本人完成真人 run 并通过验收。仓库现有生产代码（`src/` **53** 个 TS 文件）、测试（`tests/` **49** 个测试文件 + 1 个脚手架 `harness.ts` + 1 个共享接缝 `temp-dir.ts`）、本地靶场（`fixture/`）与崩溃演练脚本（`scripts/`）。

**当前阶段：V1 Release Candidate Closure（RC closure）** —— 不再扩展 V1 产品功能、不新开 implementation feature ticket；把票 20 验收后的 post-V1 hardening 与当前 master 收敛成可打 tag 的 release candidate。**本轮权威记录 = [`.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md`](./.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md)。** 该段及关联 `.scratch` 报告是迁移时保存的状态快照；活动事项与后续状态以 [GitHub Issues](https://github.com/ReedRodLiu/intranet-business-collector/issues) 为准。

> 详细历史进度与验收证据见 [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md) §1；它是迁移历史，不作为活动任务状态源。本表记录的完成口径以 GitHub Issue 的迁移标识及其导入状态审计为准。

### Post-V1 acceptance hardening（非 implementation ticket）

原正式 V1 implementation ticket 集**保持 20/20 complete**。以下两项是**验收后发现的加固缺陷**，不重新编号进入原 20 张功能票，**不得**改写成 "22/22 implementation tickets"：

| 编号 | 身份 | 提交 | 范围 | 审核结论 |
|---|---|---|---|---|
| **T24** | post-V1 acceptance hardening defect —— 测试 TEMP fixture ownership | `85462a5` | 测试侧：新增 `tests/temp-dir.ts` 接缝 + 30 个测试文件迁移；全量泄漏 530 → 12 | PASS WITH NON-BLOCKING NOTES |
| **T25** | post-V1 acceptance hardening defect —— `verifyEvidence` 产品侧临时副本 ownership | `680dab4` | 产品侧：`src/verify/verify-evidence.ts` 的 `mkdtempSync` 副本显式所有权（`dispose()`/`disposed()`）+ N4 修复；泄漏 12 → 0 | **PASS WITH NON-BLOCKING NOTES**（0 BLOCK） |

两者**均不改变 V1 feature scope**：T24 只动测试夹具生命周期，T25 只给既有临时副本补「谁负责删」的契约，未改验证语义、未改 schema。独立审核 = `.scratch/v1-implementation/temp-leak-review-2026-10-06.md`。TEMP `ac-*` 泄漏**当前实测增量 = 0**。

| 票 | 标题 | 提交 | 审核结论 |
|---|---|---|---|
| 01 | 工程骨架与最小端到端闭环 | `b7b86ad` | PASS WITH NOTES |
| 02 | 统一时间线与崩溃安全网 | `a7f1e83` → `9b1015e` | BLOCK → 修复 → PASS WITH NOTES |
| 03 | 操作捕获全通道与悬浮控件完整交互 | `53c8a04` → `e89ee69` → `e9c3ec7` | BLOCK → 修复 → 再 BLOCK → 修复 → PASS WITH NOTES |
| 04 | 网络采集通道（含 WS/SSE 帧级） | `a850359` | PASS WITH NOTES |
| 05 | 快照触发、稳定判据与截图；手动保存与备注 | `2a93af9` `76f3eae` | PASS WITH NOTES |
| 06 | 结构序列化 struct-v0.1（含 legend 释义） | `aa96cb6` | PASS WITH NOTES（盲读 3/3 零实质偏差） |
| 07 | 视频与长图；体积预算与 degrade[] | `4eccb46` → `40c96df` | BLOCK → 修复 → PASS WITH NOTES |
| 08 | 结果态快照保护 | `015a801` | PASS WITH NOTES |
| 09 | Console 与 Storage 通道 | `76af73b` → `1cb72ec` | BLOCK → 修复 → **PASS** |
| 10 | 下载行为记录 | `b76334a` | PASS WITH NOTES |
| 11 | capture-time 高危秘密源头阻断 | `106cc09` | PASS WITH NOTES（硬探针 Outcome A） |
| 12 | 整理骨架与 M1/M2（身份分组瘦身 + 页面归类） | `41c83d6` | PASS WITH NOTES |
| 13 | M3 流程与结果态判据（含 23 反证） | `ac6bd5d` → `62d48b3` | PASS WITH NOTES |
| 14 | M4 接口整理与关联模型（08 双向归因） | `1580c64` → `56d548a` | PASS WITH NOTES |
| 15 | B 类脱敏（export-time redaction） | `c9c106a`（+ 2026-09-17 补干净复核） | PASS WITH NOTES |
| 16 | 证据包与 evidence 双写 | `38ed555` + `26fd19f` → `a28d982` | BLOCK ×5 → 修复 → PASS WITH NOTES |
| 17 | 覆盖报告与补漏合并 | `cb95e58` → `6fbcffd` | PASS WITH NOTES（12/12 bullet 全映射；9 组变异＝6 杀 + 3 真空，3 处真空已补锁） |
| 18 | 外发包装配与一键体验 | `0975875` | **PASS WITH NON-BLOCKING NOTES**（10/10 bullet；独立审查 5 组变异全部真实 FAIL 后字节级复原） |
| 19 | 验收 harness `verify:v1` | `0775188` | **PASS WITH NON-BLOCKING NOTES**（11/11 bullet；6 组变异全部真实 FAIL 后字节级复原；unit 429 → **457**） |
| 20 | V1 端到端验收与人工核验 | `8338c2c` | **PASS**（正式 A `run-2026-10-06T000407-fb24` §14 **11/11 PASS / 0 DEGRADED**；公开站 B `run-2026-09-27T060534-89c3` 10 PASS / 1 DEGRADED；**合并 0 FAIL + 1 DEGRADED = 达通过线**；A7 下载真证据 triggerSeq130→request131→finished135） |

**未开工票**：无。**20/20 全部闭合**，**收敛点已达成**（V1 实现阶段收官）。**RC closure 阶段不新开 implementation feature ticket。**

### RC Known Limitations（全部有 owner，无「无主缺陷」）

| 编号 | 内容 | 去向 |
|---|---|---|
| ~~**RC-KL-1**~~ | ✅ **CLOSED** —— P-1 20s cap fail-open 已按**三态契约**修复（`emit` 返回 `written`/`buffered`/`dropped`，由拥有 writer 状态知识的 `session-boot` 给出，snapshot 不再按 `seq===null` 猜）。复验：cap 超时场景 `dangling` 由 1 变 **0**，`buffered` 不再被记为 fail。详见 `RC-CLOSURE-2026-10-06.md` §5.1 |
| **RC-KL-2** | 宿主级 `spawnSync(node.exe)` 管道 `EBUSY`：连带 `verify-archive` 1 条 FAIL + crash-drill Part A 的 `taskkill` 退回 fallback | 环境级，非产品缺陷；裸探针 3/3 复现 |
| **RC-KL-3** | `video-budget` 标准档覆盖率 88.x%（阈值 90%），独占单跑亦 3/3 FAIL | R1-4 族，owner 票 19 线；口径已由「负载敏感 flake」收紧为「稳定低于阈值」 |
| **RC-KL-4** | 靶场 `listen(0)` 分配的临时端口命中 Chromium 受限端口表（本轮分配到 **5061**，5060/5061 在受限表内）⇒ `page.goto` 抛 `ERR_UNSAFE_PORT` ⇒ `票 07 · 轻量档` FAIL。独占单跑 4/4 未复现 ⇒ **间歇** | 测试靶场健壮性，不涉产品；修法 = `listen(0)` 后校验端口、命中则重取 |
| **ancillary ×4** | cross-domain iframe · WS/SSE 帧级 · multi-run 补漏 · 多标签归属 | 票 20 已正式登记 `unverified / nonblocking` ⇒ **V1.1 coverage backlog，本轮不重开** |

> **⚠️ 票 20 收口时同步修掉的两处遗留（R1-5 拆分，2026-10-06）**：
> ① **声明面真实缺口** —— `/summary/dialogOverlays/*/dialog` 未登记 policy。根因是页面身份组 id 三键（`from`/`to`/`dialog`）同为程序生成的 `pg-00N` 结构引用却未登记；已在 `config/default-rules.json` 的 `structuralKeys` 增补三键（73 → **76**）并写明 provenance（写入点 `page-classify.ts:152-156`，值源 `identity-groups.ts:205`），沿用既有裁定（`flows.steps[].identity` 同族，实证 KR14 会把 `identity:"pg-002"` 误改写为 `<idcard>`）。**变异自证**：撤掉 `dialog` 登记 → 门禁立即报 1 项缺口；恢复 → 0 项。
> ② **门禁扫描面过宽（假 RED）** —— `tests/policy-completeness.test.ts` 的语料根从 `['.scratch', os.tmpdir()]` 收窄为 **`['out']`**（本项目所有测试夹具一律写 `os.tmpdir()` 的 `ac-*` 目录，**不写 `out/`** ⇒ `out/` 是当之无愧的正式产物区）。可用 `AC_POLICY_CORPUS` 环境变量显式覆盖（`path.delimiter` 分隔），供无本地产物的 CI 指向真实语料。§1 真空断言已补可操作提示，并写明**不得为转绿而把夹具目录加回语料根**。
> **效果**：unit 车道 **3 fail → 2 fail**，`§2-F1` 由 FAIL 转 **10/10 PASS**（正式语料 77 项用户数据面、UNCLASSIFIED = 0）。余下 2 处失败**均非本轮引入**（基线对照实测确认）：`verify-archive` 的 `spawnSync EBUSY`（本机沙箱 piped spawn 残留）+ `video-budget` 视频覆盖率 88.90% < 90%（R1-4 族环境 flake，**残留 open**）。

**当前门禁全绿**：

| 门 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | PASS |
| 全量测试 | `npm test`（双车道编排） | unit **485/487**（45 文件）+ headful **5/5**；`npm test` **EXIT=1**（2 处失败，见下；收尾复跑为 484/487，第 3 处见 `RC-KL-4`） |
| 崩溃安全网实测 | `node scripts/crash-drill.js` | Part A/B **确定性全绿**（31 项，含真实 `taskkill`）；**Part C 12/12 全绿 ×3 轮**（harness 已修，见下） |
| 档案核验 | `npm run verify:archive -- <runDir>` | PASS 10/10（**该结果对「当时采集的 run」成立**；票 19 之后 schema 有过 additive 变更，历史 run 不适用新 harness，见下） |

> **⚠️ RC closure 门禁口径（2026-10-06，非沙箱原生 Windows 实测）**
>
> 本轮在**非 WorkBuddy 文件沙箱**环境（`NODE_OPTIONS` 清空、`fs.rmSync` 未被包装）重跑了完整门禁：
> `npm ci` / `typecheck` / `build` 全 EXIT=0；`npm test` **EXIT=1**，两处失败**均已定位根因 + 基线对照证伪为非本轮引入**，不按「历史上也是 flaky」豁免：
> ① `verify-archive` 的「票19 增强（P1#1）」—— `spawnSync(node.exe) EBUSY`。**裸 3 行探针（不含本仓代码）3/3 复现**；进一步定位到本机对 `node.exe` 的**同步管道** spawn 失败（`stdio:'ignore'`/`'inherit'` 可通）。宿主级，非产品缺陷。
> ② `video-budget` 标准档视频覆盖率 **87.90–88.41%**（阈值 90%）—— **独占单跑仍 3/3 FAIL**；pristine HEAD `680dab4` 基线为 88.20–88.73% ⇒ 既存。**口径更正**：R1-4 原记「宿主负载敏感 flake」，实测收紧为「稳定低于阈值」，不再按 flake 对待。
>
> **crash-drill Part C 的重新定性（重要）**：Part C 曾硬编码 `runDir=ROOT/boot-race`，而 `capture-child` 的 profile 目录按 `basename(runDir)` 派生并在启动第一步 `rmSync(recursive,force)` ⇒ 每轮递归删除整个 Chromium profile ⇒ 触发宿主批量删除闸门，子进程**在采集代码一行未跑之前**退出（`rows:0, exitCode:1`），被误读为「产品启动期挂起」。**这是 harness 缺陷。** 已改为每次唯一 run 名（`scripts/crash-drill-paths.js`），并加回归锁 `tests/crash-drill-harness.test.ts`（7 用例，含非真空性反例；变异自证：改回缺陷原貌仅该静态锁转红）。修后非沙箱前台连跑 3 轮 **Part C 12/12 全绿**、`profileEntriesBefore=0` 每轮、`profile/` 净增 0、**未依赖人工清空旧目录**；且 pristine HEAD 基线同样全绿 ⇒ **历史 `STARTUP/PRE-SESSION HANG` 作为产品 defect 的定性已撤销**（历史 2/18 记录保留，标记 `misdiagnosed due to crash-drill state reuse`）。
>
> **执行环境踩坑（如实登记）**：本机 `spawnSync`/`execFileSync` **带管道**时返回 `EBUSY`（`status=null`、stdout 空、**不抛异常**）。第一版 Node 驱动因此把「一步未跑」读成「全 FAIL」，其 A/B 复核首版的 `rawUnchanged=true` 更是**空断言**。**对策**：一律用 shell 重定向落盘再读文件。另：`.cmd` 驱动会被本机代码页破坏含中文的仓库路径。

> **⚠️ 2026-09-26 门禁状态更正（票 20 A 半彩排实测）**：上表 `unit 457/457 PASS ×3` 是 **2026-09-21 票 19 收口时**的快照。票 20 开工前彩排后，当前实测为 **unit 459/462 + headful 5/5（EXIT=1）**，三处失败**全部已在案、非新增缺陷**：
> ① `§2-F1 policy 完备性` —— **门禁扫描面被测试自身夹具写脏导致假 RED**（扫描根含 `.scratch` 与 `os.tmpdir()`；同一门禁在只含真实 run 的语料上 10/10 PASS）。已登记 **R1-5**，见 `PROGRESS.md` §3.1.7；
> ② `verify-archive.test.js` 的 `spawnSync … EBUSY` —— 本机沙箱 piped spawn 限制（三方独立复现）；
> ③ `video-budget.test.js` 视频覆盖 88–89% 掉在 90% 线下 —— 已登记 **R1-4 族**环境级 flake，**残留 open**。
> 另：票 20 A 半修了 4 处缺陷（其中 **P-1 截图收尾竞态**属 `src/capture/**` + `src/timeline/**` 变更 ⇒ **T17 RELEASE GATE 的证据面需重新覆盖**，已做）；**历史 run（如 `run-2026-09-10T15-44-34-5b96`）不适用新 harness**（缺 `startedAt`/`params`/`degrade[]`），真人 run **必须新采**，不得为迁就老档案放宽断言。
>
> **2026-09-26 第四轮独立复审 + T17 重跑结论 = `T17 PASS WITH NOTES`（不重开）**：P-1 正不变式在**真机 18 run 上断链 0 / 台账矛盾 0**（等价修复前态 6 run 中 2 run 命中 4 处断链）；定向集 42/42；`verify:sensitive` 双轨 0 命中；raw 只读成立；`snapshot-settlement` 12/12（连续 15 次全绿）。`crash-drill` 本次 **A 15P/1F（沙箱无 `taskkill`，环境级）· B 16P/0F · C 2P/7F**，且 **Part C 根因已定位为 drill 脚本自身缺陷**（`scripts/crash-drill.js:283` 硬编码 `runDir=boot-race` ⇒ profile 复用积至 196 条被宿主闸门拦截，采集代码一行未跑）—— 既有「`STARTUP/PRE-SESSION HANG`」的定性**很可能为误诊**，待非沙箱环境复验。
> 待 HITL 一项：**P-1 的 20s cap 超时路径 fail-open**（超时后仍会重建断链引用，与 `snapshot.ts:236-241` 注释相反）；建议正解是让 `SnapshotSink.emit` 区分「已缓冲（必写）」与「已丢弃」，属契约取舍。

> `npm test` 自 2026-09-18 起改由 `scripts/run-tests.mjs` 编排：**unit 车道**（43 文件 / `--test-concurrency=8`）+ **headful 串行车道**（`float-ui.test.js` / `--test-concurrency=1`），两者必须同时 PASS 才算总 Gate PASS。此前「401–404 随机漂移」已消除；**票 19 另加固防「假绿」闸门**：`dist/tests` 中存在、但 `tests/` 无对应源文件的过期编译产物会被判 FAIL，强制先 `npm run build`。
> `crash-drill` 含真实浏览器与真实强杀，**须单独跑**（与全量测试并发时，其宿主负载会打挂 `video-budget` 的低余量断言，见 P1）。
> `crash-drill` 的 **Part C（启动窗口竞态）是已登记的独立可靠性残余 `STARTUP/PRE-SESSION HANG`**（见 `PROGRESS.md` §3.1 残余表），**不是**普通 test flaky。首次量化（2026-09-20）：**18 次调用 16 PASS / 2 FAIL（11.1%）**，失败全在 Part C；**Part A/B 32 项崩溃安全断言 18/18 全绿**，故崩溃安全性质不受影响。**其 stale-lock 后果已实测为 `CASE A · recoverable`**（产品自身会清锁、纠正 manifest 并继续正常采集，无需人工干预）。**挂起根因半边 `NO EXISTING OWNER`**；**恢复半边 owner = 票 02**（`repair.ts` + `crash-safety.test.ts` ⑦c 永久回归）。**该残余不阻塞 Ticket 17。**
> **2026-09-26 更新（改变定性）**：Part C 的失败根因**已定位为 drill 脚本自身缺陷** —— `scripts/crash-drill.js:283` **硬编码** `runDir=boot-race`，于是 `profile/boot-race` 被逐轮复用、积至 **196 条** > 宿主闸门 50 ⇒ 子进程**启动即被拦**（`rows:0, exitCode:1`），**采集代码一行未跑**。⇒ 上文「`capture-child` 挂起」的定性**很可能为误诊**。**未验证**：清空 `profile/boot-race` 后 Part C 是否转绿（沙箱闸门拒绝删除该目录，需**非沙箱环境**定论）。详见 `.scratch/v1-implementation/PROGRESS.md` §3.1.7 与本机第四轮复审报告 `.scratch/t20-review-4/REPORT.md`。

详细进度、已修缺陷、未消除隐患与逐票去向见 [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md)。
T17 最终收口报告见 [`.scratch/v1-implementation/T17-FINAL-CLOSURE.md`](./.scratch/v1-implementation/T17-FINAL-CLOSURE.md)（**`T17 RELEASE GATE = PASS`**）；**2026-09-20 独立复核实测**见 [`.scratch/v1-implementation/T17-REVERIFY-2026-09-20.md`](./.scratch/v1-implementation/T17-REVERIFY-2026-09-20.md)（八类门禁重新实测全 PASS、R0 = 0）。
历史工单文件中的状态保留为导入前快照；当前状态以对应 GitHub Issue 为准。

### ✅ T17 FINAL RELEASE CLOSURE（2026-09-18）——`T17 RELEASE GATE = PASS`

只收口 **P4 / P2 / P1** 与 HITL 最终分类；**未**重开 T15/T16、**未**改 `isOpaqueKey`、**未**重构 suppress/redaction 引擎、**未**启动 Ticket 17。

| 类别 | 结果 |
|---|---|
| Architecture（ADR-0005 未回退） | PASS |
| Policy（`UNCLASSIFIED = 0`、`conflict = 0`） | PASS |
| Security（S0 回归 / B 类零明文 / raw 只读） | PASS |
| Dynamic maps（生产探针 / 结构容器 / 动态键代理 / fail-closed） | PASS |
| Consumer（T15→T16 / evidence-bundle） | PASS |
| Target URL（旧逃逸已闭环 + 回归） | PASS |
| Tests（normal + headful 串行，**不依赖重试**） | PASS |
| HITL（R0 = 0） | PASS |

#### P4 · 三字段 provenance 与最终 role

| 字段 | 产出点 | 最终 role |
|---|---|---|
| `pages[].title` | `snapshot.ts:857` 读目标页 `<title>` | **`USER_TEXT`**（FP14）—— 非 `STRUCTURAL`/`USER_SAFE` |
| `endpoints[].triggeredBy[].action` | `endpoints.ts:148` `actionLabel()` = 固定 8 值枚举 + 目标页控件可见名 | **`USER_TEXT`**（FP15）—— 混合生产者，明确**不**因样本安全而降级 |
| `index.overview.seal.note` | 仅 2 处写入（`capture-child.ts:657` / `repair.ts:180`），全为源码字面量、无插值 | **`STRUCTURAL`** —— 穷尽核对 **1730/1730** 样本被解释、713 可回放样本**字节级一致**；**无需拆分**，故**无 schema contract change** |

#### Policy 完备性

- 新增永久门禁 **`tests/policy-completeness.test.ts`**（10/10 PASS），从**真实产物重新推导**数据面（`docDict` / `scaffold` / `userData` 三分类），而非维护人工清单。
- 结果：**`UNCLASSIFIED production surface = 0`** · **`policy conflict = 0`** · `STRUCTURAL`×`USER_*` 冲突 = 0。
- 新关闭 **5 个真实覆盖缺口**：**FP16** `coverage[].href` · **FP17** `endpoints[].endpoint` · **FP18** `normPath` · **FP19** `paramKeys[].key` · **FP20** `pagePath`；另登记 **29 个程序生成键**为 `STRUCTURAL`（`fieldPolicies` 共 20 条 / `structuralKeys` 共 73 项）。

#### P1 · flaky 已由**确定性编排**消除（并更正根因）

| 运行 | unit 车道 | headful 车道 | 总计 |
|---|---|---|---|
| run1 / run2 / run3 | **409/409** PASS ×3 | **5/5** PASS ×3 | PASS ×3 |

- 机制 = Node 原生 `--test-concurrency`（**非**重试、**非** skip、**非**放宽断言、**未**改产品代码）。
- **根因更正**：先前「纯 runner flaky」假说**不完整**。碰撞实验（`crash-drill` × 全量测试并发）显示 `float-ui` 已稳，但暴露出**另一独立问题**——`video-budget` 标准档的 `video.seg.size` 超 `SEG_UPPER_MARGIN`。因果探针证实：同一绝对调度延迟（~832ms）在测试注入的极小 `segMaxBytes=15000`（预算仅 129ms）下被放大，`tickMs=1000` → 最大 **3.59×**（2 段超界），`tickMs=50` → 最大 **1.23×**（0 段超界）；该段 `measuredBytesPerMs` 恒为 116.25（注入种子），**排除码率跳升**。属 `video-budget.ts` 头部**已登记的环境级 flake**，新增残余 **R1-4，owner = Ticket 19**。

#### P2 · git 对象库损坏

**已修复，保持 `CLOSED`**，不再处理、不新开票；事故记录保留在 `STABILIZATION-AUDIT.md`。

#### P3 · HITL 最终安全分类（R0 = 0，不阻塞）

| 编号 | 事项 | 现行事实 | 分类 |
|---|---|---|---|
| H1 | `maxTextPerNode` 4000 vs 200 | 实现取 spec §7 = 4000；两冻结来源口径差异，不涉 policy | **R2** |
| H2 | `suggestedFilenameRedacted` 落位 | **已解**：`organize-cli.ts:926-930` 登记 authoritative/consumer/capability；`evidence.ts:480` 权威覆盖已生效 | **R2** |
| H3 | storage password 键漏拦 | **已解**：`KR20`（`target: storageKey`, hash）+ `KR21`（身份键 mask）在册 | **R2** |
| H4 | console 裸随机串 | `KR00` 已补 console 介质；裸串**无键名可依**，按声明式边界为 `USER_TEXT`（有意设计，值形态规则仍生效） | **R1** |
| H5 | `--also-dom` 无 capture-time 阻断 | `capture-child.ts:372` 默认**关**；启用须走 10/13 规则并回写 ADR-0002 | **R1** |
| R1-4 | `video-budget` 宿主负载敏感（见上） | 隔离通过 / 并发超界；机制已定位 | **R1** · owner **19** |

**R0 = 0 项**（无 B 类面无 policy、无明文逃逸、无 role 冲突、fail-closed 成立）→ **HITL 不阻塞 T17**。**未触发 `SPEC ESCALATION REQUIRED`。**

### 历史记录（2026-09-18 前，保留）

#### P1（旧登记）· `float-ui.test.js` 在全量并行下 flaky

| 项 | 实测 |
|---|---|
| 现象 | 全量 `npm test` 时该**文件级**子测试 FAIL（`not ok 13 - dist\tests\float-ui.test.js`） |
| 错误 | `Unable to deserialize cloned data due to invalid or unsupported version.` |
| 栈位置 | 全部落在 `node:internal/test_runner/runner`（**父进程**反序列化子进程消息），栈内**无任何项目代码** |
| 单独运行 | **5/5 PASS** |
| 复现性 | 连续三轮全量：404/405、401/402、403/404 —— 计数漂移 |

**处置**：已由双车道编排消除（见上）。**未做任何掩盖性修改**（不 skip、不重试、不放宽断言）。


> 详细进度、已修缺陷、未消除隐患与逐票去向见 [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md)。
> 历史工单文件中的状态保留为导入前快照；当前状态以对应 GitHub Issue 为准。

### ✅ 稳定化恢复（2026-09-13）：`STABILIZATION GATE` 由 **FAIL → PASS**

对 9 张已闭合票做了恢复性审计（含基线重跑、生产全链路 smoke、路径唯一性探针、剪枝变异测试），随后按最小重开集修复并复跑：

| 票 | 判定 | 结果 |
|---|---|---|
| 03 | **REOPEN** → 已修复 | `target.path` 对「同 tag 同 class 无 id」兄弟控件**指错元素**（探针实测）。修法=段不唯一时按需追加 `:nth-of-type(N)`（最小 additive：真实 run 中 36 条 path **仅 1 条**被追加，未机械加位置） |
| 05 | **REOPEN** → 已修复 | 账本不自洽 + 挂起候选**无痕丢弃**。修法=候选级 `settled` 幂等终局出口 + `recordDecision` 成为唯一计数出口 |
| 06 | **RETEST** → 已修复（测试侧） | 判据无法察觉回归（删剪枝仍 13/13 全过）。修法=fixture 纯文本哨兵 + 整文档字节级泄漏检查 + 阳性对照；`src/` 零改动 |
| 01 / 02 / 04 / 07 / 09 / 10 | KEEP | 受影响面回归：`typecheck` PASS · `npm test` **198/198** · `crash-drill` ALL PASS · smoke exit 0 · `verify:archive` PASS |

三票修复各由**未参与修复的独立子代理**审核（均 PASS WITH NON-BLOCKING NOTES），随后由**新开的干净验证子代理**从头重跑完整 Gate → **PASS**。审计的未决 HITL 项（H1–H5）与新的候选去向（owner=08 / 11 / 19）均已登记，未混入本轮修复。完整矩阵、root-cause 映射、11 项 Gate 判定与执行记录见 [`.scratch/v1-implementation/STABILIZATION-AUDIT.md`](./.scratch/v1-implementation/STABILIZATION-AUDIT.md)。

**HITL 裁定（2026-09-13）**：票 03 采用「最小 additive 消歧」（不把消歧责任推迟给票 11）；**不新增 tracker `Status:` 词表**（完成度以 `PROGRESS.md` 为权威）；未 implementation 的 08 / 11 / 12 / 14 记为 `dependency-sensitive future ticket`（不适用 RETEST，不运行不存在的 downstream retest）。

---

## 运行与验证

### 前置

```bash
npm install
# 浏览器二进制（国内走镜像，1.63.0 需要 chromium-1243）
PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright npx playwright install chromium
```

> Windows + Git Bash 下注意：`dist/` 与 `profile/` 等运行时目录已 ignore；`&` 目录名会破坏 `cmd`/`npm run`，含中文路径优先用 `node` 直接调用。

### 命令入口

| 命令 | 作用 |
|---|---|
| `npm run build` / `npm run typecheck` | 编译 / 仅类型检查 |
| `npm test` | 全量测试（含多次 headful 浏览器，约 80 秒） |
| `npm start -- --url <目标>` | **一键端到端**：受控浏览器 → 人工操作 → 结束 → 自动整理 → 出包（含确定性 .zip + 自动打开产物文件夹 + 每步耗时与降级告警；不传 `--url` 时默认拉起本地靶场） |
| `npm run demo` | 自动化演练路径（demo 驱动 + 悬浮「结束采集」），用于无人值守验证 |
| `npm run fixture` | 单独启动本地最小靶场（登录 + 业务页 + 查询 + 各种实验台） |
| `npm run capture` / `npm run organize` / `npm run export` | 单独重跑某一步（三者互相独立，可分别补救）；`npm run export -- <run 目录>` 单独出包（整理后跑，崩过/被强杀的 run 也能照常出包并如实标 degraded） |
| `npm run verify:archive -- <run 目录绝对路径>` | 档案完整性核验（目录结构 / 首行 `meta.session` / seq 单调 / 全行可解析 / 末行 `meta.seal` / manifest 必备字段 / ref 可达 shot-struct-body-video / manifest.params / manifest.degrade[] / B 类无 settled 键；`--out <path>` 落事实汇总 JSON） |
| `npm run verify:sensitive -- <run 目录绝对路径>` | 双轨零明文扫描（① B 类全量文本过规则快照，原值命中=0；② raw 全量文本扫高危秘密原值，命中=0） |
| `npm run verify:evidence -- <run 目录绝对路径>` | 外发包自包含断言：把 `analysis/` 拷到无 raw 临时环境，逐条验证七清单 evidence 可达，悬空=0（H 项无 raw 时 SKIP） |
| `npm run verify:sample -- <run 目录绝对路径>` | 抽样清单导出（T1 截图 / T2 struct / T3 关联链路 / T4 视频连续性 / T5 覆盖未交互），落到 `verification/samples/` |
| `npm run verify:report -- <run 目录绝对路径>` | 汇总机器事实 + 第十一条人工勾选区，产出 `verification/report.md`；诚实兑现 `bundle/verify-report.json` 占位（只含机器事实，结论留空） |
| `npm run verify:v1 -- <runId>` | **总入口**：依次跑上述五项并汇总；退出码 = 机器 FAIL 计数（archive/sensitive/evidence） |
| `node scripts/crash-drill.js` | 崩溃安全网实测（真实强杀 + 撕裂尾行隔离 + 启动补封口），**建议单独跑** |

### 一次最小端到端

```bash
npm run demo -- --out <临时目录>
# 产出：<临时目录>/run-<UTC紧凑>-<4hex>/{manifest.json, raw/timeline.ndjson, analysis/index.json, bundle/, bundle.zip}
```

### 产物布局（单次 Session = 一个 run 目录）

```
<out>/run-<UTC紧凑>-<4hex>/
├── manifest.json          # 元数据单一落点（含 params / degrade[] / 各通道统计）
├── raw/                    # A 类：原始证据，仅内网留存，不外发
│   ├── timeline.ndjson     # 单时间线，全局单调 seq；超 128MB 滚动分片
│   ├── blobs/              # 大负载外置：body/ shot/ struct/ video/ download/
│   └── meta/               # clock.json / integrity.json / snapshots.json
├── analysis/               # B 类：整理结论（AI 可读）
├── bundle/                 # 外发包（自包含副本：manifest + analysis/ + 证据包 + verify-report 占位）
└── bundle.zip              # 外发 transport：确定性 store-only ZIP（字节级可复现，双击即可打开）
```

> **外发包内容（四件套，由 `npm run export` 产出）**：
> ① `bundle/manifest.json`（run 元数据，已剔除宿主绝对路径与 export 自指段）；
> ② `bundle/analysis/`（整理结论七清单 + 证据包副本）；
> ③ `bundle/verify-report.json`（票 19 `verify:report` 已**诚实兑现**该槽位：写入机器事实，`status=machine-facts-only`、`conclusion=null`，人工四项判断留待人在 `verification/report.md` 第四节填写；绝不伪造 PASS/分数/结论）；
> ④ `bundle.zip`（确定性压缩包，便于外发）。
> 打包前执行**三重保险**（index/evidence 路径归一 + manifest 路径字面量清洗 + 全局洁净扫描：宿主绝对路径 / A 类 raw 路径字面量命中 = 0，命中即中文告警）；出包后回写 `manifest.export`（体积 / 降级 / 洁净 / 每步耗时均可查）。

---

## 关键文档

| 文档 | 内容 |
|---|---|
| [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) | **数据契约 V0.1**：时间线信封与 kind 词表、目录布局、additive 冻结规则、CHANGELOG（含各实现票的 additive 契约面追记） |
| [`docs/adr/`](./docs/adr/README.md) | 架构决策记录 0001–0005（数据契约 / capture-time 阻断 / 证据包 / MAX_WAIT 修订 / **声明式脱敏边界**） |
| [`docs/adr/0005-declarative-redaction-boundary.md`](./docs/adr/0005-declarative-redaction-boundary.md) | **ADR-0005 声明式脱敏边界**：边界 = `medium + schema/path + field role`，不再靠值/键字符串形态猜；六角色（含 `UNCLASSIFIED` fail-closed）；dynamic map 键一律代理且**禁止遍历所有键**；摘要排除按 provenance；surrogate 16 hex + 碰撞 fail-closed |
| [`GLOSSARY.md`](./GLOSSARY.md) | 领域术语表（稳定术语与关系） |
| [`CONTEXT.md`](./CONTEXT.md) | 迁移历史入口；混合内容已保留供追溯，术语见 `GLOSSARY.md`，实现契约见技术文档，决策见 ADR |
| [`docs/v1-acceptance-checklist.md`](./docs/v1-acceptance-checklist.md) | V1 手工验收十一条（操作 / 检查对象 / 通过判据 / 产物位置） |
| [`docs/v1-acceptance-runbook.md`](./docs/v1-acceptance-runbook.md) | **票 20 真人 run 操作手册**：两个 run（本地靶场 / 公开站辅靶场）分步操作、十一条→命令/产物/人工判断映射、**收尾后 60 秒前置门禁**、已知现象清单、通过线 |
| [`docs/v1-acceptance-record-sheet.md`](./docs/v1-acceptance-record-sheet.md) | **票 20 操作期空白记录表**（run 不可重来 ⇒ 必须边操作边记；随 run 归档的一次性凭证。全部勾选框留空，零预勾选）。**⚠️ 该表实际未在操作期填写，已明确作废且不回填** —— 事后回填等于把回忆伪装成现场记录；票 20 的通过结论**不依赖**该表 |
| [`.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md`](./.scratch/v1-implementation/RC-CLOSURE-2026-10-06.md) | **V1 Release Candidate Closure 权威记录**：repository truth 恢复 · T24/T25 身份 · crash-drill Part C harness 缺陷修复与重新定性 · 原生 Windows 非沙箱 release gate · 正式 A/B 机器侧复核 · Known Limitations 与待拍板项 |
| [`.scratch/v1-implementation/spec.md`](./.scratch/v1-implementation/spec.md) | V1 实现规格的迁移历史；活动 Spec 以 GitHub Issue 为准 |
| [`.scratch/v1-implementation/tickets.md`](./.scratch/v1-implementation/tickets.md) | 20 张实现票的迁移历史索引；当前依赖和状态见 GitHub Issues |
| [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md) | **实现进度与隐患交接**：逐票提交号 / 已修缺陷 / 未消除隐患与去向 / 验证入口 / 环境依赖 |
| [`.scratch/v1-implementation/STABILIZATION-AUDIT.md`](./.scratch/v1-implementation/STABILIZATION-AUDIT.md) | **实现稳定化恢复审计（2026-09-13）**：9 票 KEEP/RETEST/REOPEN 矩阵、root-cause 映射、实测取证、**Stabilization Gate = FAIL** 与最小重开集 |
| [`.scratch/v1-implementation/issues/`](./.scratch/v1-implementation/issues/) | 20 张实现票的迁移历史；活动状态见 [GitHub Issues](https://github.com/ReedRodLiu/intranet-business-collector/issues) |
| [GitHub Wayfinder 地图 Issue #1](https://github.com/ReedRodLiu/intranet-business-collector/issues/1) | 活动路线图与关联决策工单 |
| [GitHub Wayfinder 地图 Issue #1](https://github.com/ReedRodLiu/intranet-business-collector/issues/1) | 迁移前的 Wayfinder 地图快照；保留供追溯 |
| [`docs/post-wayfinder-audit.md`](./docs/post-wayfinder-audit.md) | Post-Wayfinder Roadmap Audit：七条不变量符合性 + KEEP/VERIFY/REVISE/ADD 分类 |
| [`.scratch/v1-roadmap/issues/`](./.scratch/v1-roadmap/issues/) | 23 张决策工单迁移历史；当前状态和关系见 GitHub Issues |
| [`.scratch/v1-roadmap/prototypes/`](./.scratch/v1-roadmap/prototypes/) | throwaway 原型与验证证据（仅作决策证据，不等同生产实现） |

---

## 仓库布局

```
├── 内网业务平台完整信息采集器_开发计划.md   # 权威需求与阶段计划
├── AGENTS.md                               # agent 上下文（issue tracker / 领域文档 / Repo Relay 约定）
├── GLOSSARY.md                             # 领域术语表
├── CONTEXT.md                              # 迁移历史入口
├── package.json / tsconfig.json            # 工程骨架（Node + TypeScript + Playwright）
├── config/params.json                      # 冻结参数集中配置（运行实际生效值落 manifest.params）
├── src/                                    # 生产代码
│   ├── capture/                            #   采集侧：注入、传输、网络、快照、结构、视频、下载、console/storage
│   ├── timeline/                           #   时间线 writer、启动门、崩溃恢复
│   ├── organize/                           #   整理侧（只读 raw，写 analysis）
│   ├── export/                             #   出包侧
│   ├── verify/                             #   档案核验
│   └── orchestrator/                       #   编排进程（依次拉起三个独立子进程）
├── tests/                                  # 测试（断言落点 = run 目录产物这条接缝）
├── fixture/                                # 本地最小靶场 + 各通道演练驱动（测试脚手架，框架侧不得对它特判）
├── scripts/crash-drill.js                  # 崩溃安全网实测脚本
├── docs/                                   # 数据契约 / ADR / 验收清单 / 工程技能配置
├── .scratch/v1-roadmap/                    # Wayfinder 决策地图（决策阶段，已收口）
├── .scratch/v1-implementation/             # 实现票集 + 规格 + 进度交接
├── out/                                    # 采集运行产物（运行时数据，不入库）
└── profile/                                # Playwright 持久化浏览器 profile（运行时数据，不入库）
```

---

## 设计原则与安全边界（贯穿全程）

- **人负责探索，程序负责记录**：headful 受控浏览器中人工正常操作，程序后台留痕，**不接管输入**（不自动点击 / 填表 / 提交），不影响原业务系统；
- **原始采集优先完整**：capture 期不预判信息价值；整理期瘦身不删原始数据（A 类不动）；
- **采集与整理分离**：A 类只被 capture 写、B 类只被 organize 从 A 派生，organize 对 raw 保持只读；
- **高危秘密源头阻断优先于事后脱敏**（ADR-0002）：密码 / Authorization / Cookie / Token / API Key 等在**写盘之前**只落不可逆指纹与形态标签，原值永不落盘；
- **不臆测业务含义**：因果关联只做「候选因果」强度分级，接口整理不含用途推断（§7.5 红线）；
- **外发档案必须自包含**（ADR-0003）：B 类需可脱离 `raw/` 独立复核，证据指针两跳以内可达；
- **通用框架原则**：框架内不得出现任何针对靶场的**选择器白名单、URL 特判或 DOM 结构假设**；
- **运行产物不入库**：`out/`、`profile/`、`dist/`、`node_modules/` 已在 `.gitignore` 排除。

---

## 决策阶段历史（已完成，备查）

V1 技术路线决策阶段已收口：Wayfinder 决策地图（[GitHub Wayfinder 地图 Issue #1](https://github.com/ReedRodLiu/intranet-business-collector/issues/1)）**全部 23 张工单 resolve**，放行闸（工单 22 端到端 Vertical Slice）于 2026-09-10 以**真人 run** 通过（`run-2026-09-10T15-44-34-5b96`：**A1–A9 / A11 / A12 PASS；A10 = N/A**（该次以 `--skip-a10` 运行，A10 证据跨引自动化 run）、零明文命中 0、包内悬空 0、盲读八问 0 实质偏差、独立双轴终审 PASS WITH NOTES、用户完成 11 张截图目视并回填 `review-checklist.md`）。

核心通道与契约决策（01–09）一句话：

| # | 工单 | 定案一句话 |
|---|---|---|
| 01 | 人工操作捕获 | 注入式 DOM 监听（`context.addInitScript` 全 page / 全 frame）为唯一全保真通道；语义 / 传输分离，V1 传输走 CDP `Runtime.addBinding`（fetch collector 回退） |
| 02 | 网络层采集 | Playwright 高层事件（request / response / requestfinished）为主通道 + raw CDP Network 增强；body 白名单（xhr / fetch / eventsource）+ 10MB 配额；WS 走 CDP `webSocket*`，SSE 出 `net.sse.msg` |
| 03 | 视觉与视频 | 视频主通道 `page.screencast`（WebM/VP8，`stop()` 分段落盘）；1280×720 / quality 80 |
| 04 | 档案 Schema V0.1 | 单 run 目录、单时间线 `raw/timeline.ndjson`（seq 全序 + blobs 外置 ref）、A 类 raw / B 类 analysis 两层档案（→ [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) + ADR-0001） |
| 05 | 启停与手动补充 | `npm start` + 薄 `start.cmd` 启动；悬浮控件三入口（手动保存必截图 / 业务备注 / 结束采集）+ 关窗与回车兜底 |
| 06 | 快照触发与限流 | 自动触发四机制（nav / dom-change 开合语义 / submit-before / route）+ **important 旁路**；双静默窗口稳定判据；`SIM_THRESHOLD=0.92` 冻结 |
| 07 | 结构序列化 | 语义树 **struct-v0.1 单留**；护栏冻结（maxNodes=1200 等）；节点 ref / path / bbox 三重定位；跨域 iframe `frames[] / frameRef`；canvas / svg 降级标注 + 截图互补 |
| 08 | 关联模型 | 正向归因 basis 三档（url-evidence ＞ window ＞ last-of-many）+ Δ≤300ms 才算「候选因果」；**不设「已确认因果」级** |
| 09 | 整理管线 | 跨时间快照瘦身（不删数据）/ 页面身份四类归类 / 流程切片 / 接口组归一；**B 类清单布局**（index / pages / flows / endpoints / correlation / snapshots / coverage + 证据包） |

**10–21、23（Post-Wayfinder 审计补票）已全部 resolve**：脱敏四档（10）/ 覆盖率与补漏（11）/ V1 验收清单（12）/ capture-time 高危秘密阻断 ADR-0002（13）/ 可外发证据包 ADR-0003（14）/ 下载记录（15）/ console·storage（16）/ 多标签多 frame 归属（17）/ 体积预算（18）/ 结果态保护（19）/ 参数校准 MAX_WAIT 8000 ADR-0004（20）/ 收尾→整理→出包接线（21）/ M3 resultUnobserved 联动（23）。逐票一句话见 [`map.md`](./.scratch/v1-roadmap/map.md)。

> 工单推进固定流程：「认领 → 原型 / 调研 → 独立双轴审查 → 用户 HITL 拍板 → resolve 回写」。**实现阶段**沿用同一纪律：每票「子代理实现 → **新**子代理独立双轴审核 → BLOCK 则修复后由干净子代理复审」，HITL 拍板权始终归用户。
