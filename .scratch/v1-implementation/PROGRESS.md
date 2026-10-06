# V1 实现进度与隐患交接（/implement 流水线）

> 生成于 2026-09-13。来源：`.scratch/v1-implementation/tickets.md`（20 张 tracer-bullet 票）+ `spec.md`。
> 纪律：每票「子代理 /implement → **新**子代理独立双轴审核」；审核三档 PASS / PASS WITH NOTES / BLOCK；**BLOCK 后修复必须新开干净子代理复审**。全部提交**仅本地**，本次为止未推送。
>
> **⚠️ 2026-09-13 稳定化恢复记录：`STABILIZATION GATE` 由 FAIL 转 **PASS**。** 三票已按最小重开集收口（03 `82f5689` / 05 `4e09c25` / 06 `a97d18a`），详见 [`STABILIZATION-AUDIT.md`](./STABILIZATION-AUDIT.md)。该轮已就地更正本文件 §1 的「领先提交数」与 §3.1 的三处归因。

---

## 1. 进度总览

> **当前阶段 = V1 Release Candidate Closure（RC closure，2026-10-06）。** 不再扩展 V1 产品功能、不新开
> implementation feature ticket；目标是把票 20 验收后的 post-V1 hardening 与当前 master 收敛成可打 tag 的
> release candidate。**本轮权威记录 = [`RC-CLOSURE-2026-10-06.md`](./RC-CLOSURE-2026-10-06.md)。**

| 指标 | 值 |
|---|---|
| 已闭合票（实现 + 独立审核通过） | **20 / 20**（01–19 全部闭合；票 16 最终验收 PASS WITH NOTES；**票 15 产物在票 16 期间被修改，已补干净复核 PASS WITH NOTES**，见 §1.4；**票 18 / 票 19 = PASS WITH NON-BLOCKING NOTES**，见 §1.1；**票 20 = PASS**，见 §1.5） |
| **Post-V1 acceptance hardening（非 implementation ticket）** | **T24** = 测试 TEMP fixture ownership（`85462a5`）· **T25** = `verifyEvidence` 产品侧临时副本 ownership（`680dab4`）。两者**均不改变 V1 feature scope**，独立审核均 **PASS WITH NON-BLOCKING NOTES**（0 BLOCK）。**不重新编号进入原 20 张功能票，不得改写成 "22/22 implementation tickets"。** 见 §1.6 |
| 未开工票 | **0** —— V1 实现阶段已收官；RC closure 阶段不新开功能票 |
| 当前 master HEAD | **`680dab4`** = GitHub `origin/master`（2026-10-06 实测 ahead/behind = **0/0**）。⚠️ `.agent/CURRENT.md` 原记的 `8338c2c` 是**票 20 收口时**的 HEAD，已被 T24/T25 超越，本轮已按实测真相纠正 |
| 当前门禁（**原生 Windows非沙箱实测；RC-KL-1 修复后**） | `npm run typecheck` / `npm run build` 全 **EXIT=0** · `npm test` **EXIT=1**（unit **492 tests / 490 pass / 2 fail**（46 文件）+ headful **5/5**，302s）。**2 处失败与修复前完全同一** ⇒ **本轮新增 FAIL = 0**：① `verify-archive` P1#1 = 宿主级 `spawnSync(node.exe)` 管道 `EBUSY` = **RC-KL-2**（**裸 3 行探针 3/3 复现**，`stdio:'ignore'/'inherit'` 可通）；② `video-budget` 标准档覆盖率 **87.90–88.41%**（阈值 90%，独占单跑亦 3/3 FAIL；pristine 基线 88.20–88.73%）= **RC-KL-3** ⇒ **R1-4 口径由「负载敏感 flake」收紧为「稳定低于阈值」**。TEMP `ac-*` **全程增量 = 0**（63887 → 63887）· `policy-completeness` **10/10 PASS** |
| crash-drill Part C | **harness 缺陷已关闭；产品 defect 定性已撤销。** 详见 §1.7 |
| **RC-KL-1（P-1）** | ✅ **CLOSED**（2026-10-06，用户裁定 Option B）—— 三态契约 `written`/`buffered`/`dropped`，由 `session-boot` 给出，snapshot 不再按 `seq===null` 猜；复验 cap 超时场景 `dangling` 由 1 变 **0**。详见 §1.10 |
| T17 Release Gate | **`PASS`**（2026-09-18 首次；2026-09-20 独立复核实测再次 PASS，八类门禁全 PASS、R0 = 0；报告 = `.scratch/v1-implementation/T17-FINAL-CLOSURE.md` + `T17-REVERIFY-2026-09-20.md`，schema CHANGELOG ⑱） |

### 1.1 已闭合票

| 票 | 提交 | 审核结论 |
|---|---|---|
| 01 工程骨架与最小端到端闭环 | `b7b86ad` | PASS WITH NOTES（接续既有半成品，未丢弃） |
| 02 统一时间线与崩溃安全网 | `a7f1e83` → `9b1015e` | **BLOCK** → 修复 → PASS WITH NOTES |
| 03 操作捕获全通道与悬浮控件完整交互 | `53c8a04` → `e89ee69` → `e9c3ec7` | **BLOCK** → 修复 → **再 BLOCK** → 修复 → PASS WITH NOTES |
| 04 网络采集通道（含 WS/SSE 帧级） | `a850359` | PASS WITH NOTES |
| 05 快照触发、稳定判据与截图；手动保存与备注 | `2a93af9` `76f3eae` | PASS WITH NOTES |
| 06 结构序列化 struct-v0.1（含 legend 释义） | `aa96cb6` | PASS WITH NOTES（**盲读 3/3 零实质偏差**） |
| 07 视频与长图；体积预算与 degrade[] | `4eccb46` → `40c96df` | **BLOCK** → 修复 → PASS WITH NOTES |
| 08 结果态快照保护 | `015a801` | PASS WITH NOTES（含 05 两条残留收口；独立审查 4 项变异证伪全部成功并复原） |
| 09 Console 与 Storage 通道 | `76af73b` → `1cb72ec` | **BLOCK** → 修复 → **PASS** |
| 10 下载行为记录 | `b76334a` | PASS WITH NOTES |
| 11 capture-time 高危秘密阻断 | `106cc09` | PASS WITH NOTES（**硬探针 Outcome A**：ARCHIVE EVIDENCE SUFFICIENT；独立审查 3 组变异证伪全部成功并字节级复原） |
| 12 整理骨架与 M1/M2（身份分组瘦身 + 页面归类） | `41c83d6` | PASS WITH NOTES（独立审查 5 组变异证伪全部命中守门测试并字节级复原；M1/M2 与工单 09 原型逐式一致） |
| 13 M3 流程与结果态判据（含 23 反证） | `ac6bd5d` → `62d48b3` | PASS WITH NOTES（并行波①；独立审查 6 组变异命中，N1 测试缺口由 `62d48b3` 补齐封堵并变异自证） |
| 14 M4 接口整理与关联模型（08 双向归因） | `1580c64` → `56d548a` | PASS WITH NOTES（并行波①；独立审查 5 组变异命中；窗口算子裁定经三源独立复核取原型算子正确） |
| 15 B 类脱敏（export-time redaction） | `c9c106a` | PASS WITH NOTES（波②；独立审查 5 组变异命中；介质矩阵诚实性经逐字段审计核实）。**⚠ 2026-09-17：该票产物在票 16 期间被修改（六次提交），已补干净复核 → PASS WITH NOTES，原 PASS 实质成立，见 §1.4；同日 Contract Recovery 轮独立复审 = `T15 RECOVERY PASS`，见 §1.5** |
| 16 证据包与 evidence 双写 | `38ed555` + 六轮 `26fd19f`→`a28d982` | PASS WITH NOTES（**五轮 BLOCK → 修复 → 最终验收 PASS WITH NOTES**：11/11 bullet、三条强制接缝实测通过、自建独立解析器零悬空、ADR-0003 三判据满足、`src/capture/**` 零触碰；见 §1.4） |
| 17 覆盖报告与补漏合并 | `cb95e58` → `6fbcffd` | PASS WITH NOTES（独立审查 12/12 bullet 全映射、5 项「定案 vs 原型」裁定逐句核实为真、9 组变异＝6 杀 + 3 真空；3 处测试真空由 `6fbcffd` 就地补锁并三组变异自证；**B 序先于 16**，见 §1.3） |
| 18 外发包装配与一键体验 | `0975875` | **PASS WITH NON-BLOCKING NOTES**（独立审查 10/10 bullet 满足；**5 组变异全部真实 FAIL 后字节级复原**；关键否定 = `sanitizeManifestForBundle` **不构成第二套规则源**，只复用 `redactDoc` 经 FP05 产出的权威值；诚实性专项通过 = verify-report 确为 `not-produced` 占位未伪造、含 NUL 二进制内嵌宿主路径仍被捕获、`bundle/` 内无墙上时钟。NOTE N1 文档数字失实**已由主会话当场更正**；N2 `toZipEntryName` 不剥离 `..` 段（当前不可达）登记待收；N3/N4 无需处理。主会话独立复跑：unit **429/429** + headful **5/5** ×3 零漂移、`crash-drill` ALL PASS） |
| 19 验收 harness（`verify:v1`） | 见 `git log`（本轮） | **PASS WITH NON-BLOCKING NOTES**（独立审查：**11/11 bullet 满足**且每个关键断言经变异实证有真实 FAIL 路径（6 组「改得坏、复原可证」，无真空断言）；冻结约束**零触碰**（`src/capture/**` `git diff` = 0、schema 零改动）；**诚实性实测通过** = `bundle/verify-report.json` 为 `conclusion:null` / `status:machine-facts-only`、report.md **36 个空勾选框 0 预勾选**、`verify:archive --out` **真落盘**（上一轮死穴已修——首轮半成品曾因它引入回归而失败）；防假绿闸门经独立复现确会 FAIL。主会话独立复跑：unit **457/457** + headful **5/5** **×3 零漂移**。**5 项非阻塞 NOTE**：N1 文档数字失实（**已由主会话更正**）· N2 `REDACTED_FORM_RE` 为 `FINGERPRINT_FORM_RE` 的**本地复刻**且有 3 处偏差（`{8,}` / `/i` / 额外掩码形态）——**检测用五值形态 RE 确为 import 复用，满足 ADR-0005 单一规则源**，仅防护栏未同源 · N3 DELIVERABLE 对 `PROGRESS:287` 措辞不准（**实为纯越界，未新增失败语义测试**）· N4 闸门可扩展 · N5 死代码。**另注**：实现者自称首跑见过「unit 车道 FAIL 而真实失败 0」的 `node:test` IPC 抖动，**主会话连跑 3 轮未复现**，如实登记为未复现观察） |

### 1.2 未开工票及其依赖

```
16 证据包 ← 15✓ 13✓ 14✓ 17✓        （已闭合 `38ed555`+`a28d982`）
17 覆盖报告 ← 12✓ 13✓              （已闭合 `cb95e58`+`6fbcffd`）
18 外发包装配 ← 02✓ 07✓ 09✓ 10✓ 11✓ 16✓ 17✓   （已闭合 `0975875`）
19 验收 harness verify:v1 ← 18✓            （已闭合，见 §1.1）
20 V1 端到端验收与人工核验 ← 19✓             （已闭合 `8338c2c`，见 §1.5）
```

**前沿**：**无**（20/20 闭合）。**收敛点已达成** —— V1 实现阶段收官。

### 1.6 T24 / T25 · post-V1 acceptance hardening（2026-10-06，**非 implementation ticket**）

**身份界定（口径，不得漂移）**：原正式 V1 implementation ticket 集**保持 20/20 complete**。
T24 / T25 是票 20 验收之后才发现的**加固缺陷**，
**不重新编号进入原 20 张功能票**，**不得**为数字漂亮改写成 "22/22 implementation tickets"。

| 编号 | 身份 | 提交 | 范围（**均不改变 V1 feature scope**） | 独立审核 |
|---|---|---|---|---|
| **T24** | 测试 TEMP fixture ownership | `85462a5` | 测试侧：新增 `tests/temp-dir.ts`（`createTempDir`/`cleanupAllTempDirs`/`verifyTempDirClean` 三条契约）+ 30 个测试文件迁移。**只改目录生命周期，不改各测试「测什么、怎么测」** | PASS WITH NON-BLOCKING NOTES |
| **T25** | `verifyEvidence` 产品侧临时副本 ownership | `680dab4` | 产品侧：`src/verify/verify-evidence.ts` 的 `mkdtempSync` 副本补**显式所有权**（`EvidenceVerifyResult.dispose()`/`.disposed()`，R1–R6 契约）；四个调用方逐个改造。**未改验证语义、未改 schema** | **PASS WITH NON-BLOCKING NOTES**（0 BLOCK） |

- 治本效果（实测）：全量门禁 `ac-*` 泄漏 **530 → 12 → 0**；门禁总量 468 → **487 tests**。
- T24 未用 `tests/harness.ts`：它是 playwright 浏览器脚手架，全部泄漏文件都不import它，塞 Node 侧helper 会引入无谓的 playwright 依赖。
- T25 **未加 `opts.keepTemp`**：实施者核验后拒绝 —— 工单假设的「对象逃逸 + report.md 要写 copiedTo」实测不成立，且 `keepTemp` 会变成「跳过清理的万能借口」。
- T25 的 **N4 修复**（独立审核注入 rmSync 抛错实证）：原实现把 `released = true` 放在 `rmSync` **之前** ⇒ 清理失败时 `disposed()` **谎报 true**，且叠加幂等 early-return ⇒ **失败后永不重试、目录永久残留**。修法 = `released = true` 移到 `rmSync` **成功之后**（失败报 false + 允许重试），与 `tests/temp-dir.ts` 的「成功后才出注册表」对齐。
- **TEMP `ac-*` 当前实测增量 = 0**（RC closure 非沙箱实测：全量门禁 63879 → 63879；A/B 复核 63886 → 63886）。宿主 TEMP 的 63,879 个历史存量**未清也未增**（清理属破坏性操作，须用户显式授权）。
- 权威材料：工单 `issues/24-temp-dir-leak.md` · `issues/25-evidence-temp-ownership.md`；报告 `temp-leak-fix-report.md`；审核 `temp-leak-review-2026-10-06.md`。

### 1.7 crash-drill Part C · harness 缺陷关闭 + 产品 defect 定性撤销（2026-10-06 RC closure）

**缺陷（harness，非产品）**：`scripts/crash-drill.js` 的 Part C 曾硬编码 `runDir = ROOT/boot-race`。因果链：

1. `src/capture/capture-child.ts:390-396` 按 **`path.basename(runDir)`** 派生 profile 目录 ⇒ 固定 run 名 ⇒ 每轮复用同一个 `profile/boot-race`；
2. capture-child 启动第一步即 `fs.rmSync(profileDir, { recursive:true, force:true })` ⇒ **每轮递归删除一整个 Chromium profile**；
3. 在注入 `node-brokered-fs-shim` 的宿主上触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED` ⇒ 子进程**在采集代码一行未跑之前**退出（`rows:0, exitCode:1`）；
4. 该现象被读成「产品 `capture-child` 启动期挂起」⇒ **误诊**。

**修法（产品代码 `src/**` 零改动）**：新增 `scripts/crash-drill-paths.js` 一次性命名接缝——
`uniqueRunName()` / `partA/B/C RunDir()`（**每次全新目录，无任何固定 run 名常量**）/
`profileDirFor()`（与 `capture-child.ts` 派生式**逐字一致**，防两处分叉）/ `readDirEntryCount()` / `bestEffortRemove()`。
唯一 run 名 ⇒ profile 目录全新 ⇒ `rmSync` 作用在**不存在的路径**上（`force:true`，零文件删除）。
Part A/B/C 全部改用唯一 run 目录；`main()` 不再整目录 `rmSync(ROOT)`。

**回归锁** `tests/crash-drill-harness.test.ts`（**7/7 PASS**）：① 连 50 次调用互不相同（固定 `now`，唯一性只能来自随机后缀）② 三段各自唯一且非固定名 ③ `profileDirFor` 与产品派生式逐字一致 ④ **静态锁：剥注释后**扫 `crash-drill.js` 可执行代码无固定名字面量（剥注释是必需的 —— 否则缺陷说明文字会被误判，**逼实现者把注释改含混是用判据压制诚实记录**）⑤ **非真空性**：退化回固定名的复制品必须被同一判据抓住 ⑥⑦ 辅助接缝契约（幂等、失败不抛且不谎报）。
**变异自证**：改回缺陷原貌 ⇒ **仅 ④ 转红**，其余 6 条仍绿；复原后 `diff` 逐字节一致。

**实测（原生 Windows / 非 WorkBuddy 文件沙箱 / 前台连跑，`shim_injected=false`、`fs_rmSync_wrapped=false`）**：

| 轮 | Part C 断言 | runDir | `profileEntriesBefore` | exitCode | rows | 首行/末行 | seq 连续 | seal/organize 降级 |
|---|---|---|---|---|---|---|---|---|
| 1 | **12/12 全绿** | `boot-race-20261006T091844-0dde` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |
| 2 | **12/12 全绿** | `boot-race-20261006T091923-0135` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |
| 3 | **12/12 全绿** | `boot-race-20261006T092002-caa2` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |

`profile/` 项数前后均 = **6654（零净增）**；`legacy_boot_race_still_exists=yes` ⇒ **未依赖人工清空旧目录**。

**定性（结论 A：Harness fixed, product PASS）**：修 harness 后 Part C 不再复现；且**pristine HEAD `680dab4`（缺陷原貌）基线同样 Part C 全绿** ⇒ 更强结论：**Part C 在本环境从未是产品缺陷**。⇒ **撤销 `STARTUP/PRE-SESSION HANG` 作为产品 defect 的定性**；历史 2/18 记录**保留**但标记 `misdiagnosed due to crash-drill state reuse`。**不重新登记 `PRODUCT STARTUP RELIABILITY DEFECT`。**

### 1.8 RC closure · 正式 A/B 机器侧复核（2026-10-06，当前 HEAD，不重做真人操作）

| 硬要求 | Run A `run-2026-10-06T000407-fb24` | Run B `run-2026-09-27T060534-89c3` |
|---|---|---|
| archive / sensitive / evidence / sample / report / v1 | **六项全exit 0**；机器 FAIL 计数 **0** | **六项全 exit 0**；机器 FAIL 计数 **0** |
| 明文 | B 类 34 文件命中 **0**；raw 26 文件命中 **0** | B 类 21 文件命中 **0**；raw 11 文件命中 **0** |
| evidence 悬空 | **0** | **0** |
| **raw 不改** | 52 文件，聚合 sha256 `54c38b71…` 前后一致 | 25 文件，`3561f23c…` 一致 |
| `analysis/` 未被重写 | 54 文件 `c0e1586d…` 一致 | 31 文件 `765735e3…` 一致 |
| TEMP `ac-*` 增量 | **0** | **0** |
| 既有人工 section 未被覆盖 | **保留**（`- [x] PASS`；`11/11 项人工标准 PASS，0 FAIL，0 DEGRADED`） | **保留**（`- [x] DEGRADED`；`10 项 PASS、1 项 DEGRADED（§14-⑧）、0 FAIL`） |
| 原 PASS/DEGRADED 事实 | **PASS 保持** | **DEGRADED 保持** |

**如实附注**：A 的 `report.md` 页脚仍写 `STARTUP/PRE-SESSION HANG owner = 恢复半边票 02 / 根因半边 NO EXISTING OWNER`。本轮已撤销该定性的**产品侧**（§1.7），但**刻意不回改历史 run 内文字** —— 改它等于篡改验收档案；差异以 `RC-CLOSURE-2026-10-06.md` 为准。

### 1.9 RC Known Limitations（全部有 owner；RC-KL-1 已于 2026-10-06 CLOSED）

| 编号 | 内容 | 去向 |
|---|---|---|
| ~~**RC-KL-1**~~ | ✅ **CLOSED（2026-10-06，用户裁定 Option B）** —— 原缺陷：P-1 20s cap 超时 → 行入缓冲 → `emit` 得 `seq=null` → 删图记 fail → 缓冲行随后被补写 ⇒ **断链引用**（探针实证 `dangling=[{seq:2,file:blobs/shot/snap-00001-v.png}]`）。**已按三态契约修复**（`RowSubmitResult` = `written`/`buffered`/`dropped`，由 `session-boot.submitRow` 给出，snapshot 不再按 `seq===null` 猜）⇒ 复验 `dangling=0`、buffered 不记 fail。详见 §1.10 与 `RC-CLOSURE-2026-10-06.md` §5.1 | **已关闭**，不再作为 v1.0.0 Known Limitation |
| **RC-KL-2** | 宿主级 `spawnSync(node.exe)` **管道** `EBUSY`（`status=null`、stdout 空、**不抛异常**）。连带 ① `verify-archive` 1 条 FAIL ② crash-drill Part A 的 `taskkill` 调用退回 fallback。**裸 3 行探针 3/3 复现**；`stdio:'ignore'`/`'inherit'` 可通 | 环境级，非产品缺陷。**本机三处踩坑**（`spawnSync` 管道 / `.cmd` 代码页破坏中文路径 / Node 驱动把「一步未跑」读成「全 FAIL」）|
| **RC-KL-3** | `video-budget` 标准档覆盖率 **88.x%**（阈值 90%），**独占单跑亦 3/3 FAIL**（87.90–88.41%），pristine 基线 88.20–88.73% | R1-4 族，owner 票 19 线。**口径更正**：不再按 flake 对待；须补真实余量（重标阈值走 ADR / 改编码参数）或如实下调阈值 |
| **RC-KL-4** | **靶场端口命中 Chromium 受限端口表**：`fixture/server.js:1274` 用 `listen(0)` 取 OS 临时端口，本轮分配到 **5061**（5060/5061 在受限表内）⇒ `page.goto` 抛 `ERR_UNSAFE_PORT` ⇒ 采集子进程启动失败、`票 07 · 轻量档` FAIL（收尾复跑 unit **484/487** 时新增）。独占单跑 4/4 未复现 ⇒ **间歇** | 测试靶场健壮性，不涉产品。修法 = `listen(0)` 之后校验端口不在受限表内、命中则重取 |
| **ancillary ×4** | cross-domain iframe · WS/SSE 帧级 · multi-run 补漏 · 多标签归属 | 票 20 已正式登记 `unverified / nonblocking` ⇒ **V1.1 coverage backlog，本轮不重开**（不为追求「100% 覆盖」而重开）|

**已决**：GitHub repository description 已更新为与事实一致的一句话定位（仓库仍 private）· **RC-KL-1 已按 Option B 修复并由用户判定 CLOSED** · 用户已批准发布 `v1.0.0-rc1`。**仍待决**：宿主 TEMP 63,879 个 `ac-*` 历史存量是否清理（破坏性操作）。

### 1.5 票 20 收口 · V1 验收结论（2026-10-06）

**结论：PASS。** 通过线（0 FAIL 且 DEGRADED ≤3）达成。

| run | 档案 | 规模 | §14 结果 |
|---|---|---|---|
| A（本地靶场，正式） | `run-2026-10-06T000407-fb24` | 145 行 seq 连续、19 PNG + 1 整页 JPG、6 段 WebM | **11/11 PASS / 0 DEGRADED** |
| B（公开站 DemoQA） | `run-2026-09-27T060534-89c3` | 62 行、8 PNG + 2 JPG、4 段 WebM | 10 PASS / **1 DEGRADED**（§14-⑧ 客户端交互无前向业务请求） |

- **A7 下载真证据**：`analysis/evidence/downloads.ndjson` 记录 action **triggerSeq 130 → requestSeq 131 → finished 135**，263 字节 `demo-orders.csv` 内容可读；历史 4 次失败 A 档案保持封存未改。
- **机器门禁 FAIL=0**（archive 10/10、sensitive 双轨 0 命中、evidence 悬空 0）；人工四项判断与 §14 勾选已随 run 归档。
- **外发包清洁**：主会话用**独立判据**（不复用生产正则）复扫 A/B bundle —— host/raw 命中 0/0；A 唯一 1 处经定位为 JPEG **熵编码像素内的偶然字节对**（非真实路径），与工单处置口径一致。
- 证据索引：`.scratch/t20-edge-shared/{ACCEPTANCE-RESULTS, COMPLETION-AUDIT, RUN-A-20261006-FACTS, RUN-B-FACTS}.md`。
- **诚实标注**：`docs/v1-acceptance-record-sheet.md`（操作期现场填写的**一次性凭证**）**未在操作期填写、已明确作废且不回填** —— 事后回填等于把回忆伪装成现场记录，违背该表设立纪律。票 20 的通过结论**不依赖**该表。

**同批修掉 R1-5（原登记「纯夹具污染、非产品缺口」已被实测推翻 ⇒ 拆成两半各自修复）**

| 半边 | 定性 | 修法 | 验证 |
|---|---|---|---|
| ① 声明面真实缺口 | `/summary/dialogOverlays/*/dialog` 未登记 policy。页面身份组 id 三键（`from`/`to`/`dialog`）同为程序生成 `pg-00N` 结构引用却未登记；`from`/`to` 未报仅因门禁侧 `SCAFFOLD_KEYS` 恰好覆盖，**非本清单已覆盖** | `config/default-rules.json` 的 `structuralKeys` 增补三键（**73 → 76**）并写明 provenance（写入点 `page-classify.ts:152-156`，值源 `identity-groups.ts:205` 确定性编号、无外部输入）；沿用既有裁定（`flows.steps[].identity` 同族，实测 KR14 会把 `identity:"pg-002"` 误改写为 `<idcard>`）⇒ 判 STRUCTURAL | **变异自证**：撤掉 `dialog` 登记 → 门禁立即报 1 项；恢复 → 0 项（非恒真） |
| ② 门禁扫描面过宽 | 语料根 `['.scratch', os.tmpdir()]` **恰是测试自身写入位置**（夹具一律 `mkdtempSync(tmpldir,'ac-*')`；项目约定 `/tmp/` 不可靠 ⇒ 用仓库内 `.scratch/`）⇒ 夹具 run / 历史实验副本被当正式生产面 | `tests/policy-completeness.test.ts` 语料根收窄为 **`['out']`**（测试**不写** `out/` ⇒ 正式产物区）；`AC_POLICY_CORPUS` 环境变量可覆盖（`path.delimiter` 分隔）供无产物的 CI；§1 真空断言补可操作提示并写明**不得为转绿把夹具目录加回** | 正式语料 **77 项用户数据面 / UNCLASSIFIED = 0** |

**门禁效果**：unit **3 fail → 2 fail**，`policy-completeness` **FAIL → 10/10 PASS**。余 2 处经**基线对照实测**（stash 本轮改动后重跑，`video-budget` 仍 fail 1）确认**非本轮引入**。**R1-5 状态：CLOSED**（两半均已修）。


### 1.3 Post-merge closure 与集成 smoke（2026-09-14，票 16/17 开工前门）

**POST-MERGE REVIEW CLOSURE = PASS**（两个未参与实现的干净 reviewer，各出独立报告；不重开全局 Stabilization Gate）：

| 对象 | 审查范围 | 判定 | 关键证据 |
|---|---|---|---|
| 票 13 N1 补丁 `62d48b3` | review 后新增 delta + 变异证伪 + 原 Spec 保持 | **PASS**（四问全过） | 仅 +34 行测试（src 零改动）；变异 `if(false)` 亲手复现 18/18→恰 1 例 FAIL 且失败点=门禁断言→复原 18/18；`git diff ac6bd5d 9d87ff5 -- src/organize/flows.ts` 为空（门禁行自 ac6bd5d 逐字未变） |
| 票 14 rebase delta `1580c64→56d548a` | 最终 master 上的冲突解决全量 hunk + 9/9 Spec | **PASS** | endpoints.ts/correlation.ts 在 delta 中**逐字节等价**（0 silent change）；`git merge-file` 重建三方合并：organize-cli.ts 恰 17 冲突区（全仓含测试文件共 20，均机械并集）；「2 处跨票过期断言」属实且均为**强化**（正则→精确 equality+存在性）；path 归一单份、窗口 150/1500/300 无漂移方向正确、双接线共存、m3 18/18+m4 14/14 实测 |

（口径注记：自述「17 处冲突区」= organize-cli.ts 单文件口径，全仓实为 20 处，实质成立——reviewer 非阻塞备注，如实登记。）

**PRODUCTION INTEGRATION SMOKE = PASS**（正式 production path 现拍两个同源 demo run，`.scratch/smoke-16-17/`（可再生，未入库））：

- 全链产物齐：M1/M2（snapshots/pages）→ flows → endpoints（6 组）/correlation（5/6 归因）→ redaction 三件套（rules/log/review-checklist）；`verify:archive` PASS（seq 1..76 连续）。
- **raw 只读**：organize 前后 raw 全文件 sha256 逐一相同；**字节稳定**：同 raw 三份 analysis 树两两比较**仅 runId 身份字段差异**（目录名派生，既定规则），其余 0 差异。
- **evidence 追溯 0 断裂**：run1 63 个 + run2 109 个 evidence seq 全部解析；kept 快照 shot/struct sha256 全对；run2 `resultEvidence={snapSeq:84→snap-00004.bySubmitSeq=72, submitSeq:72}` 主证据路径在生产路径触发且双向可溯（run1 未触发该路径=诚实缺口，由 18 项 M3 测试覆盖）；correlation forward 5 条候选归因可溯。
- **脱敏链诚实**：已知敏感值 `Demo@Passw0rd#2026` 在 raw/**与** analysis/** 明文均 0 命中（capture-time `keyValueHits=1` 源头占位 `<password>`，export-time processed=0 属实非漏）；rulesFingerprint + `captureEngineEquivalence{relation:same-source-registered}` 在位；黑名单自检 0 命中。

**票 16/17 依赖判定（正式条文比对结论）= B：先 17（覆盖报告），再 16（证据包 final）**：
1. A 不成立——票 17 Blocked by 12/13，输入为 timeline/snapshots/pages/struct，**不消费**任何已成形 evidence bundle；
2. C 不成立——两票**同时修改 index.json 枢纽**（entries.coverage/entries.evidence、summary、vocabulary；16 另设 `selfContained:true`），且票 16 第 11 条「覆盖报告与 flows 引用的 action.* 种类在包内齐全（防悬空引用复发）」**要消费 17 的产物做完整性校验**→ 并行将重演「merge 后需重新验收」空档；
3. B 成立——coverage.json 是自包含 analysis/ 的 B 类正式产物（spec M5 七清单、ADR-0003、index `entries.coverage` 槽位已预留），先 17 后 16 可让 `assertEvidenceReachable` 对**完整七清单**验收，无二次重开。

### 1.4 票 16 全程记录与票 15 归属（2026-09-17）

**票 16 结论：PASS WITH NOTES**（最终验收：11/11 bullet、三条强制接缝实测通过、自建独立解析器零悬空、ADR-0003 三判据满足、`src/capture/**` 零触碰）。实现 `38ed555`，随后**五轮独立复审 BLOCK** → 六次提交修复/收口（`26fd19f`→`fea4293`→`1e77910`→`f243270`→`5b2ad74`→`30cd06f`→`a28d982`）。

**本轮连续五次 BLOCK 的共同根因：不在票 16，而在票 15 的产物。** 逐层追查确认两处实现欠账（工单 10 HITL 定案明列，票 15 未兑现）：

| # | 缺陷 | 定案依据 | 暴露路径 |
|---|---|---|---|
| T15-1 | **JSON 感知递归完全缺失**（引擎只对 JSON 对象树做键名扫描，字符串内的 JSON 从不解析） | 工单 10 介质矩阵「网络 body：**JSON 感知递归**（键名+值）」+ 设计缺口③「LS/JSON 字符串值需 JSON 感知递归」**「V1 实现必带」**；原型 `redact-demo.js` 的 `redactJson` 已实现 | 票 16 证据包把 raw 网络内容副本（WS 帧 / 下载样本 / body 摘要）放进 B 类包 → 字符串内键名永不被规则看见 |
| T15-2 | **KR11/KR12/KR13 介质面窄**（凭证/会话/API 键名规则只登记 netBody/netUrl/storage） | 工单 10 介质矩阵 action 行明写「input.value / submit.fields：**具名键名规则**」+ Q1「凭证类→hash」为字段类策略 | 证据包 `submit.fields` 具名凭证键、`structs/` 具名控件值 → 规则不生效 → 明文穿透 |

**票 16 缺陷演进（每轮均由独立复审发现，主会话均独立复现后才修）**：① `body-digests` 键名逃 `struct` 兜底通道 → 明文（主会话核 NOTE 时发现，非复审）；② 四处同类介质（WS/下载/submit/struct）→ BLOCK；③ 截断形态 + 散文内嵌 + 七清单传导 + `where` 回查断裂 → BLOCK；④ 多层序列化 JSON（obj-wrapper/bare re-encode/非-{前缀/截断）→ BLOCK；⑤ 「任意嵌套深度」声明被证伪 → 真收敛（`scanTextDeep` 逐层解码-递归-重编码）。

**票 15 补复核（用户裁定「回头补票 15 复核」）= PASS WITH NOTES，原 PASS 实质成立**：干净 reviewer 按票 15/工单 10 判据审定 `c9c106a→30cd06f` 的引擎/规则库 delta——授权范围判定（pair-aware / JSON 递归 / headerKeys / fallbackMedium 均属定案明列的兑现；KR11/12/13 补 `struct` 与矩阵 struct 行「过值规则」字面冲突，按 Q1 字段类策略 + 票 15 VR02/KR14 先例补齐，**需 HITL 追认矩阵行**）；规则来源纪律（`meta.deviations` 补全 KR03 x-app-key 一条）；介质矩阵逐行兑现；**票 15 原有断言无放水**（3 处 hunk 逐一裁定：「resolveWhere 委托唯一实现」与「textAuto 增 netBody」均为**如实更新+净增强**）；确定性跨进程实测成立。复核提出 8 条 NOTES，其中 N1/N2/N3/N4 已由 `a28d982` 收口（四把补锁 + deviations 补登），N5/N6/N8 如实保留待 HITL。

**票 16 收口 NOTES 处理（`a28d982`）**：验收 NOTE 1（`page-states.omittedInBundle` 把 blob 缺失/信封不识误标为裁剪档 `policy`，违反「缺失须明确表达 gap」）→ 修成三分类 `crop-policy`/`blob-missing`/`envelope-unrecognized`，legacy run 实测由假 policy 更正为 envelope-unrecognized；**验收 NOTE 4（称 `payloadTruncated` 恒报 false）经主会话实测为复核方误判**（代码在 slice 前计算，500B 帧报 true、50B 帧 false），如实记录「已核查、非缺陷」。

**待 HITL 决策的上位边界（如实登记，未擅自扩张匹配器）**：单引号伪 JSON（`{'token':'…'}`）/ 无引号键（`{token:…}`）/ URL 编码变体（`%7B%22token%22…`）——三者经引擎级实测**明文穿透**，但均**不在工单 10 授权规则矩阵内**（矩阵只授权标准 JSON 的 `jsonKey` 与自由文本 `key=value`/VR08），扩张有误伤散文（如 `{name: 张三}`）之虞；另 `DEEP_SCAN_MAX=6`（7 层及以上序列化不保证）、**内联正则量词上限（键 `{1,120}` / 值 `{0,4000}`）**、`WALK_DEPTH_CAP=64`（串内嵌套 ≥62 层不下钻）、**KR00 含 console 与矩阵「console 仅值形态」的潜伏不一致**（当前无 console 文档入 pass，无活体违规）——全部登记于 `docs/schema-v0.1.md` 2026-09-17 各条追记（含收口 delta 复审后新增的一条，登记 `omittedInBundle.reason` 三值词表 + N5/N6 残余边界）。

**需 HITL 追认项（复审 N8）**：KR11/KR12/KR13 补 `struct` 介质与工单 10 矩阵 struct 行字面「节点 name/value/text **过值规则**」存在张力——补齐依据为 Q1 字段类策略 + 票 15 先例（VR02/KR14 补 netUrl）+ KR10/14/15 基线本含 struct；建议 HITL 追认把矩阵 struct 行改为「值规则 + 凭证类键名规则（KR11/12/13）」。

**收口 delta 复审（`a28d982`）= PASS WITH NOTES，无 BLOCK**：note1 三分类经各支 fixture 实测确认可达且对称、note4 经双向实测确认**实现方正确（复核方原 NOTE 是误判）**；同时新发现两处真缺口已收口——`longShot` 省略原因原沿用视口图 map 致「长图 blob 缺失」误标裁剪档、`pair-aware` 路由无空值守卫致 `{name:'sessionid',value:''}` 产出 `sha256:e3b0c442` 噪声——各配独立回归锁（⑮/⑯）与变异自证。全程无泄漏、无冻结语义/脱敏行为回归、无 additive 越界。

### 1.5 票 15 → 票 16 Contract Recovery（2026-09-17，用户裁定的局部恢复轮）

**裁定 = A：`T15 IMPLEMENTATION DEFECT`。** 违反条款 = 票 15 checklist 第 2 条（介质矩阵生效）所引**工单 10 矩阵 netBody 行「JSON 感知递归（键名+值）」+ 设计缺口 ③「LS/JSON 字符串值需 JSON 感知递归」的「V1 实现必带」**，以及第 8 条（`action.input.value / submit.fields` **具名控件按键名**）。不是 B（票 16 新需要——两项均在工单 10 授权面内）、不是 C（接缝无空白——矩阵字面已覆盖）。引擎侧修复已由 §1.4 的六次提交落地；**本轮（`051789a` + 收口提交）为零 src/config 改动的测试侧固化 + 独立复审**。

**最小反例链（修复前 `c9c106a` 隔离工作树实测，`.scratch/recov15/`、`.scratch/recov15-orig/` 探针）**：
`raw 行内容副本（action.submit.fields / WS 帧 payload / net.request headers）` → `票 15 原实现 redactDoc` → `B 类输出保留明文` → **票 16 合法消费**（`evidence.ts` 把内容副本放进 B 类证据包，按票 15 头注释自述接缝调同一 pass、传 `userDataKeys/headerKeys`）→ `observed failure：证据包内会话/凭证明文穿透（ADR-0003 / 工单 10 红线）`。探针实测 **5 例 4 泄漏**（pair `jsessionid`、串内完整 JSON、截断 JSON、多层序列化 JSON；`authorization` 头由 KR00 兜底命中为唯一例外）。

**为什么票 15 原测试 / mutation / independent review 全 PASS（三类根因，如实）**：
1. **fixture coverage gap**——原 fixture 全部敏感值同时可被 VR01–VR08 值形态规则命中（手机/证件/邮箱/内网IP/JWT/key=value/私钥/含手机号文件名），**键名通道从未成为唯一防线**，其失效不可观测；fixture 也无 pair 形态、无串内 JSON、无不透明随机串；
2. **consumer contract 未测试**——票 16 是**第一个把 B 类全量文本喂进引擎的消费者**；pair 形态当时已由票 15 独立审查登记为 NOTE 1 过度承诺并路由到票 16 兑现（已知并挂账），**JSON 递归项则完全漏检**（该票审查未把「设计缺口③ V1 实现必带」列入核对清单）；
3. **断言强度**——原「B 类零明文扫描」仅按 `valueRules` 扫描、且只针对本票自己的产物面。

**本轮新增回归（测试侧）**：① `tests/organize-redaction.test.ts`「缺陷最小 fixture（票 16 暴露形态）」永久用例——pair 四态（敏感名/普通名+敏感值/双敏感/安全 pair）+ 串内完整 JSON + 截断 + 多层序列化 + 头名靶层（`x-app-key`）+ netBody 副本通道（`fallbackMedium`）；零明文 + 日志 `where` 全可回查 + 幂等 + **脱敏前/后同扫描器差分**阳性对照（复审 N4 收口，消除恒真式）。② 新文件 `tests/redaction-consumer-contract.test.ts`——**独立最小证据包消费者契约测试**（零引用票 16 实现文件 `evidence.ts`/`evidence-reachability.ts`）：P1 零明文 / P2 命中真实发生+非敏感逐字节保持 / P3 三方对应 / P4 规则同源（指纹相等非副本）/ P5 确定性+raw 只读 / P6 阳性对照。③ 修复前实现负向证明：新断言 **5/6 FAIL**（`resolveRedactionWhere` 导出缺失、`headerKeys` 被静默忽略）；④ 变异 6 组（pair-aware / 内联扫描 / JSON 递归 / KR12 介质面 / KR03 x-app-key / where 下钻）**全部被新回归杀死**、逐次字节级复原。

**独立复审 = `T15 RECOVERY PASS`**（干净 reviewer，`.scratch/recov15-review/REPORT.md`）：R1 票 15 checklist **11/11 成立**；R2 双构建对照复现（旧 LEAK / 新 CLEAN）；R3 自设计 2 组变异均被杀 + 复跑 6 组变异失败点逐条对应；R4 修复均可挂工单 10 原文、HITL 追认登记仍在；R5 `src/capture/**` 逐提交零改动、rules 只加不改；R6  A/B 边界全成立；R7 consumer test 独立性/非恒真/可 FAIL 均实测。**其新增登记（本轮入档）**：㈠ **裸 `key` 头名**（header 名字面 `key`）不命中 KR01–KR05 → 明文穿透 = 授权矩阵外既有边界（与 capture 侧刻意排除裸 `key` 口径一致）；㈡ **VR04 的 `10/8` 分支掩码**实测 `10.20.30.40`→`*.40`（末段保留）与「保留前两段网段」登记口径偏差 = 原型逐字继承、非本轮引入；㈢ 票 16 侧 `net-ws`/`body-digests` 的 `fallbackMedium` 接线**无独立回归锁**（主会话亲手复现：单独移除任一接线 → 3 测试文件 51/51 全绿；`downloads` 由 `textAuto` 断言抓到；实现正确、无活体泄漏——KR11/12/13 现含 `struct` 使兜底通道失去可观测差异）→ 随票 16 恢复上下文补锁（建议断言命中日志 `medium=netBody` 归属）后再交干净复审。两条规则面边界已入 schema 2026-09-17 末条追记（如实登记、不修）。

**票 16 已有工作对修复后契约的分类（逐项核过，不重写任何已验收代码）**：
- **KEEP**：证据包构建（七介质清单 / seqIndex / 双写 / 50MB 软上限 / page-states 三分类 / 确定性）、`assertEvidenceReachable` A–H 与反向用例、`organize-cli` 接线、全部 T16 测试——逐查无「建立在旧错误行为上」的逻辑（`evidence.ts` 无手写脱敏、无复制第二份规则源、无绕过递归的窄实现；`src/organize/evidence.ts` 全量 grep 仅经由 `RedactionEngine` 接口脱敏）。
- **ADAPT（已在前序轮次完成并含最终验收，非本次新改）**：① 三个内容副本 ndjson 的 `fallbackMedium:'netBody'` 接线（`26fd19f`/`fea4293`）；② `seam1` 断言对接 pair-aware（`38ed555`）；③ T15 套件 `textAuto` 期望更新为含 `netBody`（`fea4293`）；④ `where` ndjson 约定 + `resolveRedactionWhere` 导出被证据包日志复核消费（`38ed555`）；⑤ KR11/12/13 介质面补齐后证据包内容副本获得键名覆盖（`fea4293`）。
- **DISCARD**：**无**——现行 diff 中未发现任何明确建立在旧 T15 错误行为上的逻辑。
- **残留（登记路由）**：㈢ `net-ws`/`downloads` 的 `fallbackMedium` 接线独立回归锁缺失（实现正确、无活体泄漏）→ 随票 16 恢复上下文补锁后再交干净复审；其余不动。

**验证入口**：`node --test dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js`（16/16 PASS）；变异脚本 `.scratch/recov15/mutate.js`（6 组 + `verify` 模式，逐次字节级复原）。**T16 侧补锁 = 复核锁⑱**（内容副本命中按 `netBody` 归属；变异自证：移除 net-ws 或 body-digests 任一 `fallbackMedium` → 恰 FAIL）。**T15 Recovery 判定 = PASS（含 NOTES）**，T16 可恢复；`Ticket 17` 按用户指令保持暂停。

**T16 恢复验证（干净上下文子代理，`.scratch/t16-resumption/REPORT.md`）= `T16 RESUMPTION PASS`**：① 独立 E2E 探针（自写，生产入口 `runOrganize`）——analysis/ 19 文件零明文（5 对抗值）+ 非真空证明（指纹在位）+ raw 8 文件字节只读 + log/rules 零原值 + `resolveRedactionWhere` **entries=77 unresolved=0** + `assertEvidenceReachable` A–H PASS（rawKinds=16 缺失 0）+ 同 raw 重跑字节零差；② KEEP/ADAPT/DISCARD 分类核验属实（T16 两文件零手写脱敏、零 KR/VR 副本、零 legacy/补偿逻辑；三处指纹同值 `sha256:4f3fc075` 且词表===KR00.pattern）；③ delta 复审（b5f75a2）：阳性对照差分断言非恒真（四处全移 → 杀死）、复核锁⑱ 两组变异各恰 1 kill（复原 sha256 回基线）、文档登记逐条实测属实（含两条边界亲手复现）。**其新增登记（本轮入档，见 schema 同日新追记）**：**秘密作 JSON 属性名穿透**——不透明秘密出现在属性名位置时，`digest.keys[]`（不透明串原样）/ `digest.sample`（任何形态的属性名，引擎不重写结构键）穿透、日志零条目；值形态形秘密在 keys[] 被掩码（值规则对数组字符串生效）；同值在值位置正常脱敏（对照）。属既有设计口径（非本轮引入），不在工单 10 授权矩阵明文内，重写属性名属 HITL 决策面 → **如实登记、不修**。

### 1.6 票 15 dynamic-key 安全轮（2026-09-17，用户裁定升格为 S0 后修复 + 三轮复审收口）

**裁定：用户就「秘密出现在 JSON dynamic property name / map key 时穿透 B 类」裁定 `T15 SECURITY DEFECT — dynamic user-data key redaction gap`**（依据工单 10 介质矩阵「JSON 感知递归（键名 + 值）」与「B 类不得保留明文高危秘密」的安全目标），**supersedes §1.5 末段「如实登记、不修」的结论**。执行链：`a28bffb` 首轮补丁 → `94c47c1` 编码体内值形态 → **首轮干净复审 BLOCK**（4 类穿透）→ `59ef07a` 收口 → **第二轮干净复审 BLOCK**（4 类名字位穿透）→ 本轮收口（见下）。

**修复前实测（两轮 BLOCK 均由主会话亲手复现）**：① 对象键位——`sessionMap[<秘密>]` 扁平态、嵌套容器链（`sessionMap.user-1001.<秘密>`、`sessionMap.data.<秘密>`）、根级 `{<秘密>:{}}`、截断副本、socket.io 前缀帧、三类编码变体键位；② **名字位（第二轮）**——URL query 参数名（`?<秘密>=1`、`?手机号`、`data[sessionMap][<秘密>]=1` 编码/未编码两态）、`endpoints[].paramKeys[].key`、HTTP 头名（不透明串/手机号）、`submit.fields[].name`、form-urlencoded 参数名、multipart `name="…"`、HTML 裸属性名。全部零日志条目。

**实现（不建第二套引擎，全部并入既有 export-time 引擎）**：判据中枢 `keyNameRule` 三支 = 值形态 / 不透明高熵串（`isOpaqueKey`：≥12 且字母+数字且无空白/CJK）/ 内嵌敏感片段（按 `[ ] . _ - $ :` 与空白分段）；表示 = 确定性指纹代理 `sha256:<fp8>`（同键同代理、碰撞 fail closed、绝不静默合并）；作用域 = 解析自字符串的 JSON（任意深度/多层序列化/literal+bare）+ 显式声明入口，凭证容器作用域跨层继承，**schema 结构键结构性排除**（`renameMedium=null`）；对象与文本两路径共用同一判据；`resolveRedactionWhere` 同步支持 literal/bare/percent 三形态下钻。相邻收口：三类编码变体（仅 canonical 整串解码，不建通用 decode 引擎）+ 裸 `key` 头名（KR03 补 `^(key)$`）。**第三轮复审 BLOCK-A–E 补收口**：头名台账 provenance（where 改用脱敏后头名，修复原键泄进 `log.json`/`review-checklist.md`）、URL query 分隔符扩面（`;`/`|`/`~`/编码空白）、对象路径分段扩面（CJK/空格/连字符前缀）、内联名字位语法面（dataset/计算属性/GraphQL/Content-ID/数字起始键）、头名改名统一走碰撞检测入口（修复静默合并丢值）。

**过度改写边界（如实）**：凭证作用域内「纯字母词 + 标量值」豁免（`type`/`alg` 等记录字段名）；不透明判据对 UUID/订单号型**非秘密**键亦会改名（复核实测典型业务响应 67 键改名 9 = 13.4%，代价为可读性、不丢关联）→ 记为 HITL 读档口径备忘。

**回归与负向证明**：`tests/redaction-dynamic-key.test.ts` **17 用例**（主回归 / structural 保护 / determinism+只读+幂等 / 引擎判据 / ㉑ 作用域继承独立证据 / ⑲ 首轮 4 类 / ⑳ 过度改写守卫 / ㉒ 幂等护栏 / ㉓ 名字位 4 类 / ㉔ 分段判据独立证据 / ㉕ 三轮 BLOCK-A–E / ㉖ 四轮 BLOCK-A–D / 碰撞 fail-closed / 编码变体+裸 key 头）；变异 **30/35 杀死 + 5 冗余/等价存活**（`.scratch/dynkey/mutate2.js`，含六轮 BLOCK 定向变异；冗余与等价项逐条如实标注），逐次字节级复原。**独立复审七轮均出 BLOCK 且主会话均亲手复现后才修**（`.scratch/dynkey-review/REPORT.md`、`.scratch/dynkey-review2/REPORT.md`、`.scratch/dynkey-review3/REPORT.md`、`.scratch/dynkey-review4/REPORT.md`、`.scratch/dynkey-review5/REPORT.md`、`.scratch/dynkey-review6/REPORT.md`、`.scratch/dynkey-review7/REPORT.md`）。**第七轮（BLOCK-A–C）完成真收敛**：按 token 让路（转义序列不淘汰整段）／分词与判据同源（UUID 与连字符令牌整串判定、整体代理、无部分改写）／作用面改后缀判据（覆盖未知路径类字段变体）。**第六轮（BLOCK-A–D）转为结构性收敛**：前五轮逐族补规则不可收敛（每轮都在同族相邻形态再破），故新增 `scrubOpaqueTokens`（判据比 `isOpaqueKey` 更严，排除描述性 id），作用面 = netBody 内容副本全文本 + 路径/指针类字段，一次覆盖开放集形态；作用面受控（不改写散文与业务文本），误伤守卫与残余边界均如实登记。**第五轮（BLOCK-A–F）收口内容**：七清单承载的控件/操作名（名字白名单 + action 通道补充，不劫持记账）／`queryKeys[]` 真实 `string[]` 形态（第四轮属空修）／嵌套 URL 内层参数名／单字符前缀段／语法族相邻形态（XML 带属性·PI、CSS 条件、JS 名位实参、裸 form）／负向证明真空修正。**第四轮（BLOCK-A–D）收口内容**：name 位与 value 兄弟解耦（含值位语义按自身动作 mask）／`queryKeys[]` 派生视图补齐／URL fragment 名字位（`#` 与 `?` 共用处理）／文本名字位语法族（multipart·YAML·XML·JSONPath·JS·protobuf 等，用保守判据防误伤派生路径串）。

**S0/S1/S2 分类表（用户 §8 要求，Ticket 17 放行前置）**：

| 项 | 分类 | 依据 | 处置 |
|---|---|---|---|
| **dynamic JSON key**（本轮） | **S0** | 真实 fixture 可让秘密进 B 类（两轮 BLOCK 共 8 类向量实测） | **本轮已修复**（三轮复审待收） |
| 裸 `key` header name | **S0** | 对抗探针实测：高熵不透明值 + 头名字面 `key` → 明文穿透（§9 判定标准） | **本轮已修复**（KR03 补 `^(key)$`） |
| 三类编码变体（单引号伪 JSON / 无引号键 / canonical 百分号编码） | **S0** | 键锚定秘密在三形态下可恢复（实测 `{'token':'<秘密>'}` 等穿透） | **本轮已修复**（键位+值位双收口） |
| KR11/KR12/KR13 矩阵 struct 介质追认 | **S2** | 补齐方向为**净增强**（更多介质被覆盖），无明文逃逸；仅为与矩阵字面的措辞张力 | 保留原 owner（HITL 追认），**不阻塞** |
| VR04 `10/8` 分支掩码 | **S2** | 实测 `10.20.30.40` → `*.40`：**不含完整原 IP**（隐私契约成立：网段语义丢失但主机位不泄露完整地址），原型继承、非本轮引入 | 保留 S2 / HITL note，**不阻塞** |
| 秘密作 JSON 属性名（§1.5 登记项） | **S0 → 已修复** | 本轮裁定升格 | 见上 |
| **第五轮新发现 A–F**（七清单名字位 / queryKeys 真形态 / 嵌套 URL / 单字符段 / 相邻语法族 / 长键量词） | **S0 → 已修复**（长键量词项为 S2） | 五轮复审实测明文（主会话逐一复现） | 已收口，回归锁㉗ + 变异 s1–s6 |
| **第六轮新发现 A–D**（内联 CJK 段 / JSON Pointer 多段 / CSS 路径段 / INI section 名） | **S0 → 已修复** | 六轮复审实测明文（主会话逐一复现） | 已收口（结构性收敛），回归锁㉘ + 变异 t1–t3 |
| **第七轮新发现 A–C**（转义淘汰整串 / 分词粒度不一致 / 作用面枚举盲区） | **S0 → 已修复** | 七轮复审实测明文（主会话逐一复现） | 已收口（真收敛），回归锁㉙ + 变异 t1–t3 |
| **第八轮：摘要字段宽排除**（`hash`/`fileHash`/`CacheDigest`/`hashPath` 等字段的用户值被整体放过） | **S0 → 已修复** | 八轮复审实测明文（主会话复现） | 已收口（双条件判据） |
| **第八轮：值位分隔符开放空间**（空格等分隔的秘密在值/文本位） | **S0（未修·待裁决）** | 八轮复审实测（引擎级；主会话复现确认） | 登记为残余；处置建议 HITL |
| **第八轮：结构上下文非兜底面字段** | **S1（边界待裁定）** | 属设计边界（内容副本 vs 结构文本的分界） | 登记；建议 HITL |
| 描述性命名的长 id 在路径类字段（全小写+下划线） | **S2** | 非明文逃逸（仅可读性），且判据已按此收严 | 如实登记 |
| `paramKeys[].key` 等派生视图未列举落点 | **S2** | 本轮已覆盖该落点；新增派生字段须同列的**维护纪律** | 保留 note，**不阻塞** |
| keys/values 长度量词上限、`DEEP_SCAN_MAX=6`、跨对象碰撞无检测 | **S2** | 均为**非明文逃逸**的覆盖边界（超限形态可达性低，已在 schema 追记如实登记） | 保留 note，**不阻塞** |

**第九轮复审判定（收口判定轮，2026-09-17）：`= BLOCK`。**

**T1 第八轮收口部分成立**：`hash`/`fileHash`/`CacheDigest`/`hashtag`/`checksum`/`digest`/`sha256`（非 hex）/`hashPath`/`digestPath`/`item_`/`ghp_` 混合串 —— 已 clean + 代理；但 `etag`/`md5`/`sha256` **精确名 + 纯 hex 值**（用户 payload 内）、**空格分隔**秘密、**AWS 形字母秘密**（`wJalrXUtnFEMI/…`，根因是 `isOpaqueKey` 的「必须含数字」门槛）、`snap-<14小写>`/`dop_v1_<16hex>` 仍明文。26 向量 LEAK 21→10。

**T3 收敛性判定（本轮最重要）：不能收敛。** 判据 = 须能把覆盖形态表示为 spec 字面确定的有限闭集、扩面只改白名单。实测三条：① 判据含五个**各自开放**的维度（字符集门槛 × 分隔符 × 容器名 × 字段后缀 × 值形态），第九轮**每一维**都找到未闭合实例；② 每次扩面都引入反向代价且**必然撞既有契约**（轮 6 全文本兜底→破坏证据包锚点；轮 8 扩 `.`→须加 `.` 守卫→**使回归锁 ㉙⑤ 失效**并让含点秘密失去候选）；③ 九轮轨迹是**振荡**而非收敛（轮 6 自述收敛→轮 7 BLOCK；轮 7 自述真收敛→轮 8 BLOCK + 真回退；轮 8 收口→轮 9 BLOCK 且两项根因未触及）。**新增容器名/字段名不需要任何实现变更就照样漏**。

**最关键的裁定类形态仍未闭合**（与用户裁定的 T15 SECURITY DEFECT 同类）：秘密作 dynamic property name 在**无容器信号位置**（根级 `{"<纯字母 ≥12>":{}}`、空格/NBSP 分隔、长度 11、CJK 紧邻、16hex、非凭证容器名如 `keys`/`apiKeys`/`vault`/`passwords`）→ `evidence/body-digests.ndjson` 的 `digest.keys[]` 与 `digest.sample` **双双明文、台账 0 条**、bundle 同命中；而 `assertEvidenceReachable` 15/15 全绿、`verifyArchive` pass、391 门禁全绿 —— **现有全部门禁抓不到**。

**根因**：`isOpaqueKey` = `≥12 且含字母且含数字且无空白/CJK` —— 四门槛任一不满足即无候选，**键位与值位共同继承该门槛**（同源缺口，非「两套标准」）。

**最小 HITL 决策项（3 条，须用户拍板）**：
1. **覆盖口径**：是否裁定「形态空间以 spec/schema **字面枚举**的用户数据字段 + 键位空间为界」（界内一律处理，不再猜测值形态）？
2. **键位统一策略**：是否裁定「user-data 作用域内**所有 map 键一律代理**，仅留显式结构键白名单」？
3. **摘要排除作用域**：是否裁定「`sha256`/`etag`/`md5` 排除**仅作用于归档自身行字段**，不作用于用户 payload」？

**替代设计方向（第九轮复审建议）**：按介质结构 + **声明式字段清单**脱敏 —— 界内键一律指纹、值整值指纹（不做 token 猜测），界外显式版本化白名单；扩面 = 改白名单 ⇒ 满足收敛判据。**当前差距**：`user-data 字段清单`与`结构键白名单`在实现中均不存在显式集合（`userDataKeys` 是布尔门、结构键靠 `renameMedium=null` 隐式表达），即**差一个显式声明的有限界**。

**本轮处置（按用户 §13「停在该 Gate 结果」）**：不继续扩大补丁、不改设计、不启动 T17；如实登记上述结论与决策项，**待 HITL 拍板处置方向**。第八轮三项修复**零回归锁**（HEAD 提交未改任何测试）且新加的「含 `.` 跳过」守卫反向解除了 ㉙⑤ 的长度阈值锁定 —— 一并如实登记。

### 1.7 第十轮：声明式迁移（⑯）落地后的接线复验（2026-09-18）

**背景**：用户接受第九轮 `BLOCK`，裁定停止 `isOpaqueKey` 启发式补丁、转向声明式边界（ADR-0005）。⑯ 完成迁移与 CHANGELOG 登记后，本轮回执门禁并做端到端复验。

**复验结论：⑯ 的声明层**已正确落地（规则面、六角色、FP01–FP13、DM01–DM07、surrogate 16 hex 均按 ADR 实现），但**声明层 ↔ 执行层的接线存在四处缺口**，使声明在生产路径上未真正生效或过度生效。四处均为**接线级**（非设计级），本轮收口。

| # | 缺陷 | 根因 | 修法 | 独立证据 |
|---|---|---|---|---|
| ① | **DM 声明从未在生产生效** | `inDeclaredMapScope` 只支持 `file#pointer` 合一形态；生产 `evidence.ts` 一律**分离**传 `{file, pointer}` → `hash<0 → file=''` → 与非空 scope file 段比较必不等 → **恒 false** | 新增 `fileHint` 形参，调用方补入自己的 `file`（纯接线，不改声明语义） | 修正前 `digest.keys[]` 清洁实为 secondary scanner **偶然**兜住；修正后纯字母键 `sessionidentifier` 被稳定代理 |
| ② | **declared 分支过度代理** | `?? 'KEY-DECLARED-MAP'` 无条件兜底 → `sessionMap`/`regionsMap`/`page`/`data` 等 schema 容器名亦被代理 | 改为「先跑全部既有豁免、豁免不成立才代理」：`structuralKeys` → 声明 role → `dynamicKeyRule` → **未命中即保留** | 违反 Decision 2；作用域继承断裂（BLOCK-1 机制）；`digest.keys[]` 派生视图首段被污染 |
| ③ | **`USER_SENSITIVE` 对名字值位过度执行** | FP03 `correlation.actionName` 声明 `hash` → 操作可见名 `'B'` 被无条件哈希成 `sha256:df7e70e5` | 名位改**形态驱动**（`redactNameValue` 既有语义）：良性别名保留 / 不透明名代理 / 值形态按自身动作 | M4 契约要求 `actionName='B'` 保留；锁㉗ 要求不透明名零明文。**安全强度不降**：不透明名仍代理、手机号仍 mask |
| ④ | **复合动作被声明式拦截劫持（记账契约）** | `walk` 无条件拦截并用 `decl.action` 记账 → 把 `'url-channel'`/`'opaque-scrub'` 等**声明词表**写进 `log.action`，而台账契约是**四档动作** | 以 `applyDeclaredAction` 的 `default` 分支为**单一隔离点**，判据取「执行后值确实变了」；复合动作让路、**不记账** | 实测 271 条日志中 **209 条 action 非法**；修正后 62 条全部合法（mask 39 / placeholder 9 / hash 11 / drop 3） |

**② 的口径澄清（重要，防再犯）**：**「界内一律处理」≠「界内一律代理」**。DM 作用域的语义是「该位置**执行其声明的 policy**」，而 DM 声明的 policy 落在**映射键**上（`USER_DYNAMIC_MAP` 的键域），**不落在承载它的容器名上**——容器名属 schema/path，是作用域识别与 `digest.keys[]` 派生视图契约的载体。

**端到端独立性证据**（最小 run，`digest.sample.sessionMap` 植入**纯字母**键 `sessionidentifier`——任何值形态启发式都不可能命中）：

```
digest.sample  = {"sessionMap":{"sha256:73e2bfb75f87084b":{"sid":1}}}
digest.keys[]  = ["sessionMap","sessionMap.sha256:73e2bfb75f87084b","sessionMap.sha256:73e2bfb75f87084b.sid"]
```

三条断言同时成立：**DM 生效**（纯字母键被代理）+ **不过度代理**（容器 `sessionMap` 逐字保留）+ **零明文** + **派生视图契约保持**（点分路径首段仍为 `sessionMap`）。该探针是判据 ①②**同时**成立的直接证据——缺任一条输出都会变形。

**门禁复跑**：`typecheck` PASS · `build` PASS · `crash-drill` ALL PASS · `verify:archive` PASS 6/6 · 全量测试 **401–404 / 402–405 PASS**。

**唯一不稳定项 = `tests/float-ui.test.js`（**2026-09-18 T17 收口轮已消除**）**：全量并行下曾 FAIL，错误 `Unable to deserialize cloned data due to invalid or unsupported version.`，栈**全在 `node:internal/test_runner/runner`**（父进程反序列化子进程消息）、**栈内无项目代码**；单独运行 **5/5 PASS**；连续三轮失败计数随机（404/405、401/402、403/404）；该文件对 `redaction` 引用数 = **0**。判定为 Node 测试运行器在 **headful 浏览器并行**下的 IPC 序列化不稳定，属环境/工具链问题。**未做任何规避性修改**（不掩盖失败）。
→ **收口处置（T17，见 §1 与 `T17-FINAL-CLOSURE.md`）**：改**测试执行拓扑**（`scripts/run-tests.mjs` 双车道 + 原生 `--test-concurrency`），实测 **PASS ×3 连续、零漂移**。**同时更正根因登记**：先前「纯 runner flaky」不完整——碰撞实验暴露出 `video-budget.test.js` 票 07 标准档的 `video.seg.size` 超 `SEG_UPPER_MARGIN`（2.69× > 2.5×），因果探针证实为「固定调度延迟 × 极小注入 `segMaxBytes`」放大（`tickMs=1000` → 3.59×；`tickMs=50` → 1.23×），属该文件头部**已登记的「环境级 flake」**，**非产品缺陷**，新增残余 **R1-4 / owner = 票 19**。`P1 = CLOSED`（原议题范围），`R1-4` 不在本轮强改。

**git 对象库损坏（已修复，如实登记）**：开工时仓库出现 `bad tree object HEAD` / `Could not read <sha>`。根因为**松散引用/Pack 索引静默写入失败**（本项目已知陷阱）。诊断 = `multi-pack-index` 无法解析**实际存在**的对象、`HEAD` 的 tree 与父提交本地缺失；确权 = `git ls-remote origin refs/heads/master` 与本地一致（`de18c1911...`），**服务端有全部对象、无数据丢失**；修复 = `git fetch --force --refetch origin master`（强制重传）+ Node 直写 `.git/refs/remotes/origin/master`（绕开 Git Bash 静默失败路径）+ `git multi-pack-index write`。验证：`git rev-list --count HEAD` = **84**、父链完整、`git status` 正常、`git fsck` 仅剩 dangling 对象。**未执行 reset --hard / clean / 强推**。

**⑰ 已回写 `docs/schema-v0.1.md`**（CHANGELOG 纯追加条 ⑰，含①②③④根因、口径澄清、独立证据与门禁），并**修正 ⑯ 的门禁数字**（原记 404/404 已不反映复验后的实测；⑯ 的声明未真正生效）。


---

### 1.10 RC-KL-1 修复（P-1 三态契约 · Option B · 2026-10-06）

**根因**：`SessionBoot.emitRow` 返回 `boolean`，「已入缓冲（行必写、seq 待定）」与「被丢弃（永不写）」**都返回 true**；
`capture-child.emitRowWithSeq` 再压成 `number | null`。于是 `SnapshotCapture` 的 `written == null` 同时意味着
两件**语义相反**的事，而它只能**一律删 blob**。20s cap 超时制造前一种情形 ⇒ 断链引用。

**契约**（`RowSubmitResult`，由**拥有 writer 状态知识的层**给出，`snapshot` 不再重判）：

| state | seq | blob | 台账 |
|---|---|---|---|
| `written` | 必有 | 保留 | keep |
| `buffered` | **不携带**（不伪造） | **保留** | **keep，不记 fail** |
| `dropped` | — | 可删 | fail（带 reason） |

- `emitRow()` **保留原 boolean 形状不动**（避免既有 consumer silent change）；`capture-child` 新增 `emitRowWithOutcome`。
- **零漂移**：`FIRST_ROW_GATE_WAIT_CAP_MS` 仍为 `20_000`（未改 60s、未加 retry、未无限等待）；
  新增 `firstRowGateWaitCapMs` **仅作内部构造注入点**供回归秒级复现。
  **schema / 行结构 / blob 命名 / `src/organize/**` / `docs/` 全部零改动**。
- **「buffered 后必写」保证归属已核实**（保证成立，故未触发 SPEC ESCALATION）：
  `submitRow` 首行即查 `writer.isSealed` 并返回 `dropped` ⇒ 已封口的行不会进 buffer；补写走同一个 `writer.write`。
  ⚠️ 独立审查用探针找出**两条例外**（P1 先封口 ⇒ 丢 buffer；P2 `meta.session` 被拒 ⇒ 不 flush），
  生产均不可达但**已在注释明示**，并限定「本契约只保证不得删 blob」。

**回归与变异**：`tests/p1-emit-contract.test.ts`（5/5）A/B/C/D + ★自证；**4/4 mutation 全杀**（逐字节复原 + `diff`）。
⚠️ 第一版 helper 曾用 `emitRow` 自拼三态、绕过生产 `submitRow` ⇒ 变异 1 杀不掉、5/5 全绿；
改为直调后立即被杀死。**「回归全绿」≠「判据有效」。**

**独立审查**：PASS WITH NON-BLOCKING NOTES（0 BLOCK / 4 NOTE），报告 `p1-option-b-review-2026-10-06.md`；已采纳 3 条 NOTE。

**修复后实测**：native gate typecheck/build EXIT=0；`npm test` unit **492 tests / 490 pass / 2 fail** + headful **5/5**；
crash-drill **仅 Part A taskkill（RC-KL-2 已知项）**、**Part C 12/12**；TEMP `ac-*` 增量 **0**；**本轮新增 FAIL = 0**。
A/B 复核：六项 verifier 全 exit 0、悬空 0、明文 0、raw 哈希不变、人工区逐字保留。
生产路径直接复验 `.scratch/probe-p1-fixed.cjs`：`outcomes=[{"state":"buffered"}]`、**`dangling=0`**、`kept=1/fail=0`。

⇒ **用户判定 RC-KL-1 = CLOSED**，不再作为 v1.0.0 Known Limitation。

**⚠️ 另修正一条既有断言方向**：`snapshot-settlement.test.ts` 原断言「去掉首行门等待必须复现 dangling」，
契约修好后该前提**不再成立**（正确性已不依赖等待）⇒ 改为断言「**无等待也不断链**」（更强），
「缺陷确实存在过」的历史证明移交 `p1-emit-contract` 的 ★ 自证用例。**方向变化已如实说明，未静默改掉。**

## 2. 本轮发现并已修复的缺陷（全部由独立审核挖出，非实现方自报）

| # | 票 | 缺陷 | 性质 |
|---|---|---|---|
| D1 | 02 | 时间线主文件被**静默改名** `timeline.ndjson` → `timeline-000001.ndjson`，与冻结文档约 11 处不符 | 违约（spec §0「不得静默改写」） |
| D2 | 02 | `context.on('close')` 注册早于 `meta.session` 写入 → 启动窗口内关窗产出**首行 = `meta.seal`**、永不补封口、**无降级标注**的坏档 | 静默丢数据 |
| D3 | 03 | shadow DOM 内操作**漏采 / 错误归属到宿主**（`e.target` 未换 `composedPath()[0]`） | 静默错误归属 |
| D4 | 03 | closed shadow 归因仍错，而 CHANGELOG **声称「已覆盖 open/closed」** | 契约文档不实陈述 |
| D5 | 07 | 轮转预算用「上一段实测码率」外推 → 单段可达 `segMaxBytes` 的 **8.8×–29×**；且测试**只断言"≥上限"、从不断言"≤上限"** | 冻结上限未被强制 |
| D6 | 09 | `console.entry.text` 缺 capture-time 值形态抑制 → 页面 `console.log('password=…')` **明文直落 A 类 raw** | 明文凭据落盘（ADR-0002 红线） |
| D7 | 07 | 本票自带标准档验收测试 **~50% 概率失败** | 测试不可信 |

**2026-09-17 追加（票 16 波，根因在票 15 产物，详见 §1.4）**：

| # | 归属 | 缺陷 | 性质 |
|---|---|---|---|
| D8 | 15（16 暴露） | **JSON 感知递归完全缺失**——工单 10 明列「V1 实现必带」且原型已实现，V1 引擎只扫 JSON 对象树、字符串内 JSON 从不解析 → 证据包内 WS 帧/下载样本/body 摘要的会话与凭证键值**明文穿透进 B 类包** | 明文泄漏（ADR-0002/工单 10 红线，`ARCHIVE EVIDENCE` 级） |
| D9 | 15（16 暴露） | **KR11/KR12/KR13 介质面窄**——凭证/会话/API 键名规则缺 `struct`/`action`，与工单 10 矩阵「action 的 submit.fields 走具名键名规则」不符 → `submit.fields` 具名凭证键、`structs/` 具名控件值明文穿透 | 同上 |
| D10 | 16 | `page-states.omittedInBundle` 把「blob 缺失 / 信封形态不识」**误标为裁剪档 `policy`** → 外部读档方被告知错误原因 | 契约文档不实（违反「缺失须明确表达 gap」） |
| D11 | 15 | 脱敏引擎对**截断/内嵌/多层序列化**形态不覆盖（截断后 `JSON.parse` 必失败即回落值形态；散文内嵌不以 `{` 起始不触发；多层转义单遍只见最外层） | 明文泄漏（同上） |
| D12 | 15 | 递归/内联命中的日志 `where` 指针无法被 `resolveRedactionWhere` 回查（落在字符串内部）→ 破坏「日志 ↔ B 类叶子」三方对应 | 可追溯性断裂 |

**共同模式**：D8/D9/D11/D12 均由**票 16 的独立复审**挖出、主会话逐一独立复现后才修；且全部根因在**已闭合票 15**——票 15 当时拿到 PASS，是因为它的验收面没有消费者把 B 类全量文本喂进引擎。**教训：下游票会为上游票的欠账买单；「定案明列必带但未实现」的项需要在实现票自证清单里逐条点名核验。**

**共同点**：7 项全部是「子代理自评 PASS、独立审核挖出」。**审核方改 `dist/` 编译产物做变异测试、确认断言真的会 FAIL，是本流水线唯一持续有效的护栏。**

---

## 3. 隐患与遗留风险（**尚未消除**）

### 3.1 已登记的口径缺口（不影响当前判据，但须后续票收口）

| 项 | 内容 | 去向 |
|---|---|---|
| 真实站点未取证 | 视频/长图/WS/SSE/多标签/跨域 iframe 等样本**全部来自本地靶场**，未在真实公网或内网业务站点验证 | 内网适配（独立后续 effort）；spec §8 已登记 |
| `video.seg-full` 2.5× 余量 | 上界断言按**当前靶场标定**，注入小阈值下"码率跳变"实测 **8.6×**；生产受 60s 硬上限保护，但余量非普适不变量 | 补一条"低码率→高码率跳变"合成用例 |
| `net.quota` | 曾无产出方，票 07 修复已补；`disk.low-water` 是 14 码中**唯一有意不产出**者（判据⑩） | 已闭环 / 无需处理 |
| console「裸随机串」 | 无键名锚定的随机串（`console.log('REALSECRET')`）不被识别为秘密 | **已收口为边界（票 11 `106cc09`）**：工单 13 Answer ② 的高置信值形态**不含**裸随机串（强拦必误伤订单号/UUID/时间戳，票面误伤率约束优先）→ 统一引擎**刻意不拦**，登记为既有边界而非缺口（suppress.ts 头注释 + console.ts + schema 追记 ⑤ 三处如实）。原「票 11 完整规则引擎收口」措辞与实现口径的张力已按独立审查 C4 裁定改写本行 |
| `suggestedFilenameRedacted` 产出时机 | 票 10 在 **capture 期**产出预览，而 schema/CONTEXT 明写 **organize 期为权威产出点**；原型 `build-evidence.js` 会**优先取 raw 值**，弱掩码可能直达 B 类 | **票 15/16 必须权威覆盖** |
| 票 05 N1/N2 | 收尾抢占时挂起快照候选**零留痕**（复现 3/3）；`decisions.length === kept+skipped+failed` 不成立（两条 fail 路径未 `this.failed++`） | **审计改判（2026-09-13）**：**05 REOPEN**（先修 owner）；08 在 05 修复版之上实现，完成后 RETEST。N1 精确定位 = `snapshot.ts:346-349`（`page.on('close')` 丢弃 `ps.pending` 且不写决策）；N2 = `:435` / `:453` 两处 `recordDecision` 未配套计数 |
| `verify:archive --out` | 参数被**静默忽略**（只取首个非 `--` 参数） | **已收口（票 19）**：真正落盘到指定路径，独立审查实测复现 PASS |
| 收尾接线缺自动化回归 | `capture-child` 的门序/丢弃计数仅由**手工** `crash-drill` 覆盖，未进 `npm test` | **重派（2026-09-21）**：原记「票 19」，但票 19 独立审查判定**该由采集侧吸收**（验收 harness 只校验产物文件系统态，采集内部运行时行为不在其职责内）⇒ 改归 **采集侧（票 02 线）/ 或另开小票**，**残留仍 open，不得视为已处理** |
| degrade 码双份来源 | `src/timeline/repair.ts` 与 `src/capture/degrade.ts` 各有一份 `session.*` 码字符串 | **重派（2026-09-21）**：属采集侧产品重构，触碰 `src/capture/**`；票 19 未做（不扩面）⇒ 改归**采集侧 / 或另开小票** |
| 测试探针盲区 | 删掉 `display:none` 剪枝**不会**让测试失败（探针只查带 name 的控件、不查文本块） | **审计已实证（2026-09-13）**：变异注入后结构树确实漏出隐藏区（控件+文本），但测试**仍 13/13 全过**。性质 = **测试缺陷**（生产剪枝本身正确），owner = **票 06 RETEST**（补文本块反向 fixture + 变异自检）→ **已收口（2026-09-13 票 06 测试补强）**：fixture 加纯文本哨兵 `ST-HIDDEN-TEXT-SENTINEL-DO-NOT-LEAK`（`#st-hidden-zone` 内、无控件包裹），判据改整文档字节级泄漏检查 + 阳性对照；**独立复核自跑变异三态**（正常 13/13 → 剪枝失效 11 pass/2 fail 且失败点即新哨兵 → 复原 13/13），PASS WITH NON-BLOCKING NOTES |
| `path` 唯一性 | `target.path` 对无 id 的多同类兄弟**不保证唯一**，反转后 `querySelector` 可能命中错误元素 | **审计改判（2026-09-13）**：owner = **票 03**（`inject-script.ts pathOf` 不产出 `:nth-of-type(N)`），非票 11 —— 对齐链在消费期才需要消歧，而消歧信息在采集期就未被记录，**11 无法补救**。已实测复现 → **03 REOPEN** |
| `target.path` 深链未锚定（**独立审核新发现，2026-09-13**） | 链在触及 `id`/`body`/`html` 锚点**之前**已达 `≤5 层` 封顶 → path 不锚定文档根，跨子树同形链仍可能命中同名同类的**另一个**元素（实测：两棵同形深链各含 `span.leaf`，点第二个命中第一个） | **本票不修，如实登记**：属 `≤5 层` 冻结方言的既有边界，修法须动冻结方言（提层数上限 / 引入 `pathTrunc` 式不可回环标注）→ 需 HITL 走 ADR。已登记于 schema CHANGELOG 2026-09-13 追记 ②；票 11 对齐链消费 path 时须把「未锚定」视为可空/待消歧信号 |
| `void this.fireNow(...)` 无 rejection 处理（**05 独立复核新发现**） | `snapshot.ts` 手动保存 / submit-before 经 `fireNow` 进入 `fireSnapshot`；若 `sink.emit` → `writer.append`（appendFileSync）抛错（时间线 I/O 失败），该次手动保存既无终局留痕，又可能产生 unhandled rejection（复核实测：`decisions=0 / unhandledRejections=1`） | ~~归票 08 收口~~ → **已收口（票 08 `015a801`）**：`fireSnapshot` 内 `sink.emit` try/catch → fail 终局 + 孤儿文件清理；`fireNow` 整体 try/catch + `settled` 守卫兜底。回归：`snapshot-result-protection.test.ts` 残留①/①b（恰一条 fail、无 unhandledRejection、台账对账）；审查变异 M4 证伪成功 |
| `handleManualSave` 兜底静默返回（**05 独立复核新发现**） | 仅剩的 state 已关闭时（`:433-440`）静默 return；`fireNow` 的 `ps.closed` 早期返回（`:561-565`）同理 → 手动保存可无留痕丢弃 | ~~归票 08 收口~~ → **已收口（票 08 `015a801`）**：两处均改如实记 fail 决策（既有词汇，不新增状态种类）；回归：残留②/②b/②c。`fireNow` 的 `!isActivePage` 早期返回是**17 定案的有意行为**（快照/截图只拍活动页），**非缺陷**，保持未动（removed-lines 核对） |
| 真实 run 对账断言的敏感面（**05 独立复核新发现**） | ①⑬ 对账断言（`decisions.length === kept+skipped+failed`）本身是**无条件检查**，但若样本 run 的 `failed=0`，则「丢弃 `failed++`」这类变异在该样本上不可观测（聚焦用例仍可捕获，复核实测：变异下聚焦件 10/1 pass-fail、触发件 18/18 未失败） | **重派（2026-09-21）**：原记「票 19」，但票 19 独立审查判定属 `snapshot-result-protection` 测试敏感度、**非 verify 职责** ⇒ 改归**采集/快照侧**；**残留仍 open**：补一条含 `fail` 的真实 run 样本或合成夹具，使对账断言对计数漂移敏感 |
| 票 18 独立审核 NOTE **N2**（2026-09-20，**非阻塞**） | `src/export/bundle-zip.ts` 的 `toZipEntryName` **不剥离 `..` 段**（复核实测 `a/../b.txt` 原样进入 ZIP 条目名）。**当前不可达** —— bundle 内容来自 `analysis/` 副本，不产出含 `..` 的文件名；但一旦上游文件名形态变化即为**路径穿越**面。审核判定 = 非阻塞、建议归一时丢弃 `..` 段 | 归**票 19**（harness/加固）或**下一次触碰 `bundle-zip.ts` 的票**顺带收口；本票按「不扩面」纪律**未改**（改后需新开干净子代理复测） |
| 票 18 独立审核 NOTE **N1**（2026-09-20，**已收口**） | 文档数字失实：CHANGELOG ⑲ 与 `T18-REPORT.md` 称 `bundle-zip.test.ts`「13 用例」实为 **6**、称 `export-bundle.test.ts`「扩至 13」实为 **3→10**；README 称 `src/` 42 个 TS 实为 **43** | **已由主会话当场更正**并复核：新增用例 = 6+7+7 = **20**，409+20 = **429** 自洽；另查明 `tests/harness.ts` 为脚手架（0 个 `test()`）故未登记**正确**，无「静默不跑」缺口 |
| 票 19 独立审核 NOTE **N2**（2026-09-21，**非阻塞·待收**） | `src/verify/verify-sensitive.ts` 的「已脱敏形态」防护栏 `REDACTED_FORM_RE` 是 `src/capture/suppress.ts` `FINGERPRINT_FORM_RE` 的**本地复刻**，三处偏差：`{8,}`（更宽松）/ 带 `/i` / 额外含 `<password>`、`138****0000`、`192.168.*.*`。**关键区分**：检测用的五个值形态 RE **确为 `import` 复用**（满足 ADR-0005「不得新建第二套规则源」），仅此防护栏未与生产者同形 | 归**票 20 或下次触碰 `verify-sensitive.ts` 的票**顺带收（改为同源导出）；低风险 |
| 票 19 独立审核 NOTE **N3**（2026-09-21，**已更正措辞**） | 实现者 DELIVERABLE §2 把 `PROGRESS:287`（抑制器抛错 fail-closed）标为「已覆盖/越界」——独立审查**实测确认本票未新增任何失败语义测试**，措辞不准 | **已由主会话在 `PROGRESS:287` 就地更正为「重派·残留仍 open」**（见上）；DELIVERABLE 属实现者自述文件，留原样并在此登记更正 |
| 票 19 独立审核 NOTE **N4/N5**（2026-09-21，**无需处理**） | N4 = 防假绿闸门仅检测 `dist/tests/*.test.js` 孤儿、不检测 `dist/src/**`；独立审查判定 **`dist/src` 孤儿本身不产生假绿路径**（不被 run-tests 执行；若被 import 残留会被 `pretest` 的 tsc 拦下）⇒ 非必需，仅建议防御性扩展。N5 = `verify-v1.ts` 的 `evidenceSkipped` 初值 `true` 而 try/catch 均置 `false`，使「SKIP（analysis 缺失）」分支不可达 ⇒ 死代码，非缺陷 | N4 留建议；N5 留原样 |
| 票 18 独立审核 NOTE **N3/N4**（2026-09-20，**无需处理**） | N3 = `GENERIC_HOST_RE` 负向回顾 `(?<![\w/])` 对 `x:C:\…` 紧贴字母畸形串仍命中（低可达边界，实现者已自行登记）；N4 = 全量核查**未发现真空断言 / 假 N/A 逃逸口 / 只打印不判定** | N3 留原登记；N4 = 正面结论，无需去向 |
| **`run-tests.mjs` 会跑「过期编译产物」→ 假绿**（2026-09-20 实测发现，**归票 19**） | `scripts/run-tests.mjs` 用 `readdirSync` 扫描 `dist/tests/*.test.js` **枚举车道**，**不看 `package.json` 清单**；而 `tsc` **不清理已删除源文件对应的旧输出**。⇒ 任何「删掉/移走某测试 `.ts`」之后若未手工清理，`dist/` 里那份**旧 `.test.js` 仍会被执行**，于是「已删除的测试」照样参与门禁、且对着**过期编译产物**运行。**实测证据**：移走票 19 半成品的 5 个测试 `.ts` 并 `git restore package.json` 后，`npm test` 仍报 **442/442 PASS**（unit 车道列 **43 个文件**）；查出 `dist/tests/` 残留 5 个 `.test.js` + `dist/src/verify/` 残留 5 个 `.js`，移出并重建后回到真基线 **429/429（38 文件）**。**危险**：这是**假绿**——它会把「测试其实没跑/跑的是旧实现」伪装成通过 | 修法候选（票 19 范围）：① `prebuild` 或 `pretest` 先清理 `dist/`（`tsc` 无 clean）；或 ② 车道枚举改为读 `package.json` 清单并与 `dist/tests` 求交集、**对账不一致即 FAIL**；或 ③ 显式断言「`dist/tests/*.test.js` 的集合 == 登记的测试集合」。**注意 ② 会放弃「新增测试自动进车道」的便利**，需权衡。同上须配变异自证（删测试 `dist/` 不清理时必须 FAIL）|
| **【2026-10-06 RC closure：产品 defect 定性已撤销 —— misdiagnosed due to crash-drill state reuse，见 §1.7】** `STARTUP/PRE-SESSION HANG`（reliability residual）** —— 原登记为「环境 flake」，2026-09-20 提升为独立可靠性残余 | **定义**：`capture-child` 在「已写 `raw/meta/snapshots.json`」之后、「写首行 `raw/timeline.ndjson`（`meta.session`）」之前**挂起**；stdout/stderr **零输出**、无失败自述、**无内部超时**，仅由外部守护终止；遗留 `raw/meta/.capture.lock`。**频次（首次量化）**：`crash-drill` Part C 18 次中 **2 次失败（11.1%）**；两次签名完全一致，**全在 Part C**；**Part A/B 32 项崩溃安全断言 18/18 全绿**（含两次失败 run）⇒ 崩溃安全性质未受影响。**已否证**：单次 `npm test` 前置 · 背靠背重复 · Part A 残留牵连 · 端口撞 Chromium 禁表（本例 13460 不在禁表）。**明确无关**：redaction / policy / 票 15 / 票 16（零接触面）。**根因未定位**（零输出是主要障碍）。证据 = `.scratch/t17-reverify/FAIL-partC-run3.{log,evidence.json}` | **owner mapping（2026-09-20，逐票核 Spec）**：① **恢复半边**（残留锁清理 + manifest 纠偏 + 幂等 + 活锁不碰）→ **票 02（已闭合）**，理由 = `src/timeline/repair.ts:246-300` 实现，`tests/crash-safety.test.ts:479`「⑦c 无时间线的不可恢复 run」**永久回归已覆盖**，且本残余的 stale-lock 探针端到端实测 CASE A 通过。② **挂起根因半边**（启动期无内部超时 / 无失败自述 / 无进程存活守护）→ **`NO EXISTING OWNER`** —— 全 20 票 + `spec.md` 对 `watchdog` / `看门狗` / 启动生命周期 / 异常启动 / 生产加固 / 锁恢复 **均为 0 提及**；票 02 范围为「被强杀**后**的时间线可读性与补封口」，不含进程存活性。**当前不额外开票**（按主会话指示）。**stale-lock impact probe 结论 = CASE A · recoverable startup failure**（未预先删锁，全部为产品自身行为）：锁被正常启动清除 ✅ · manifest 纠偏 `crash-recovered` ✅ · 下一次启动正常完成并产出新 run（四阶段退出码 0）✅ · 二次扫描不再命中（幂等）✅ —— **不升级为 USER-RECOVERY BLOCKER**。探针 = `.scratch/t17-reverify/probe-stalelock.cjs`，结果 = `stalelock-probe-result.json` |

### 3.1.1 票 08 独立审查 NOTES（2026-09-13，PASS WITH NOTES，均不阻塞；去向已登记）

| # | NOTE | 去向 |
|---|---|---|
| 1 | `fireSnapshot` 五个 skip 分支（no-change / same-value / result-merge / result-cap / dup）的 `recordDecision` 块形态重复（各 ~15 行） | 重构候选（`skipWith(reason,…)` helper），非缺陷；不急于本票，随下次大改顺手收 |
| 2 | `settled` 不进产物目前靠类型结构保证（`DecisionRecord`/行结构无此字段），无显式负断言 | **票 19**（断言强度）：补「产物 JSON 不得出现 `settled` 键」负断言 |
| 3 | submit 宽限外的 `after-response` 候选仍受 `MIN_INTERVAL_MS` 约束（19 定案「不扩大普通限流」的接受边界）：宽限外 2s 窗口内的真实值变化会被 skip 留痕、值不进时间线 | 读档方须知边界；随**票 19** 读档文档 / 票 16 出包文档落字，不改机制 |
| 4 | document 型提交的 `valueFp.changed` 可为 0（submit-before 与 GET 导航的 evaluate 跨 commit 竞态，原型 19 已登记、Node 侧不可消除）；⑨-1 以两分支断言如实承载（两分支均保证「结果态在档案」） | 已在 commit 正文 + 测试注释如实登记；审查方裁定为「如实」非「放水」（变异 M1 证明整个集成用例可 FAIL） |
| 5 | 集成 ⑨-1 分支 B 的 `dupDecision` 断言匹配该页任意 skipReason（注释写 dup）——注释比断言窄 | 微；不变量不受影响（承载靠 submit-before 行）；下次触碰该测试时顺手对齐注释 |
| 6 | `min-interval` skip 不带 `valueFp` 维度（指纹求值前短路，06 冻结顺序不得改序）；23 反证消费对象是时间线 `snap.mark` 行，不受影响 | 已在 ⑨-5 登记；读档方须知决策文件中 min-interval 行无值指纹维度 |

### 3.1.2 票 11 独立审查 NOTES 与硬探针结论登记（2026-09-13，PASS WITH NOTES，均不阻塞）

**硬探针结论（HITL 硬门禁）**：**`ARCHIVE EVIDENCE SUFFICIENT`（Outcome A）**。`/ambiguity-lab` fixture 两子树 id 锚在第 6 层（≤5 段封顶排除）、局部链同形、两条 action 行 `target.path` 逐字节相同、反转 `querySelector` 实测命中错误元素（采集期入档 console 行为证）；archive-only 参考消费器仅靠档案字段可靠恢复两个真目标，证据不足的镜像孪生场景显式 unresolved。五用例 + 反证已入 `tests/ambiguity-probe.test.ts` 永久回归（变异：禁用文本型证据 → 7/9 FAIL，复原 → 9/9 PASS）。

**给票 12/14/17 的消费口径（实现时必须遵守，本行即登记）**：`target.path` 是候选定位依据**之一**，**不是所有场景下的全局唯一 identity**；未锚定 path（≤5 层封顶未遇 id/body/html 锚点）视为待消歧信号。实证可用的证据组合 = 信封 `page.url`（页面归属）+ `target.tag`/`target.name` ↔ struct 节点对位 + `target.path` 链 ↔ struct `path` 链逐段对位 + `ctxText` ↔ struct 最近具名祖先名 + struct `bbox`/`ref` 三重定位；证据不足必须显式 unresolved（已登记 schema 追记 ④）。

| # | NOTE | 去向 |
|---|---|---|
| 1 | 抑制器抛错 = 该行/该 blob 不落盘（**fail-closed**，「原值永不落盘」红线在结构上成立、无 fail-open 路径），但异常沿 emit 链上抛可能击穿采集会话、无测试覆盖、无 degrade 码 | **重派（2026-09-21）**：原记「票 19」，但票 19 独立审查**实测确认本票未新增任何失败语义测试** ⇒ 改归**采集 / `suppress.ts` 侧**；**残留仍 open**：补失败语义测试 + 登记口径（如需 degrade 码须走 14 码表语义，不得擅自加码） |
| 2 | `manifest.capture.suppression` 新增 additive 字段当时未做 schema CHANGELOG 追记 | **已补（验收落库）**：schema 追记 2026-09-13 票 11 条 ①②③ |
| 3 | cookie 值形态与 schema 2026-09-06 追记字面示例 `cookie:sha256:…` 偏差（实现 = 保名 + 裸指纹，与票 09 `storage.cookies` 冻结形态同形） | **HITL 知情**，schema 追记 ③ 已如实登记偏差与理由；不阻塞 |
| 4 | H4「票 11 完整规则引擎收口」措辞与实现「刻意不拦（依据 13 Answer ②）」的张力 | **已改写** §3.1 H4 行为「边界（刻意不拦）」口径（独立审查 C4 原文对照裁定） |
| 5 | 「唯一规则库」跨票接缝：capture 引擎词表为代码常量，票 15 落 `default-rules.json` 时须建立同源或等价性登记 | **票 15**（`rulesFingerprint` 已铺垫） |
| 6 | `scripts/crash-drill.js` 随票 11 提交（超「只提交 src/tests/fixture」字面范围）：partA evidence 原样内嵌完整解析行，16MB×33 行逼近 Node 字符串上限（536,870,888）实测 `RangeError` 崩溃——**pre-existing 潜在缺陷**，修复 = evidence 落行数摘要（checks 只消费计数，判据语义不变）；独立审查复现缺陷属实、裁定修复最小且「随票提交可接受」 | **保留**（scope 注记即本行）；drill 证据摘要口径随票 19 harness 一并复核 |
| 7 | 相对 URL（如 `target.href="/api?token=…"`）`new URL` 解析失败不改写——继承票 10 冻结语义，非本票回归 | **票 15/19** 评估内网相对链接普遍时的补强 |

### 3.1.3 票 12 独立审查 NOTES（2026-09-13，PASS WITH NOTES，均不阻塞；去向已登记）

| # | NOTE | 去向 |
|---|---|---|
| 1 | 票 12 B 类产出的 additive 契约面（pages/snapshots 顶层文档形态、index entries 指针与统计块、vocabulary 释义键）当时未做 schema CHANGELOG 追记 | **已补（验收落库）**：schema 追记 2026-09-13 票 12 条 ①–⑥ |
| 2 | 对工单 09 原型的 3 处 additive 偏差（staleContent 无 struct 时 `null` 如实不可判，原型 `\|\| 0` 冒充一致 / URL 归一补 `{uuid}`（09 参数处置定案本含）/ `urlPattern` 输入用代表完整 URL） | 均为增强且头注释+测试如实承载，随追记 ① 登记，无需处理 |
| 3 | 「organize 失败时 raw 完好」目前是结构性保证（写路径只指向 analysis/ + 失败用例断言抛错无产物），无「失败后 raw 字节哈希不变」显式断言 | **票 19**（断言强度候选） |
| 4 | `tests/organize-m1-m2.test.ts` 单文件 675 行、`makeSnapRun` fixture 构造器参数面较宽 | 重构候选（非缺陷；下次触碰该测试时按 M1/M2/接线分段拆 spec 构造器） |
| 5 | M3/M4 接缝 = `runOrganize` 管线步骤 7/8 显式留白（消费 m1.groupOf 身份时间序列 / net.* 行） | 无需处理；**票 13/14 直接在此接续**（接缝设计经审查确认干净） |
| 6 | 消费口径落点（如实结论）：M1/M2 产出面**不存在 `target.path` 消费点**（分组仅由 struct 内容相似度决定、归属仅按 `page.url`，无第二套 resolver）；「path/URL 不作身份键」反向回归已锁门（变异④证伪成功：禁用内容比较 → 该用例 FAIL） | 已按 §3.1.2 口径落 regression coverage（schema 追记 ⑤）；票 14（M4 归因）才是 path 消费的真正落点 |

### 3.1.4 票 13/14 独立审查 NOTES（2026-09-13，并行波①，均 PASS WITH NOTES；去向已登记）

**执行方式登记**：13/14 按用户指令**并行推进**——各在独立 git worktree 分支实现（`v1-ticket-13` / `v1-ticket-14`）+ 并行独立审查；13 先并入 master，14 由原实现子代理 rebase 解冲突（17 处冲突区全部机械合并、双方接线共存，2 处跨票过期断言如实更新）后并入；15 于两票落地后在 master 开工（脱敏面须覆盖 13/14 新产出）。

| 票 | # | NOTE | 去向 |
|---|---|---|---|
| 13 | N1 | 「仅对已标 1 的步评估」反证门禁无反向锁定（变异下 17/17 仍 PASS） | **已收口**：`62d48b3` 补反向用例并变异自证（删门禁恰此例 FAIL） |
| 13 | N2 | M3 动作归属不按 pageId/page.url 过滤（多标签下他页动作计入当前步；gap 切段无锚时 60s 仅受时长约束）——与 09 原型同病、非本票回归 | 已随 schema 票 13 追记 ⑧ 登记；多标签语义细化随票 17 面 |
| 13 | N3 | 工单 23 追记③「snap.result.bySubmitSeq」与实落扁平字段 `snap.mark.bySubmitSeq` 措辞歧义 | 已随 schema 票 13 追记 ⑤ 澄清 |
| 13 | N4 | 测试助手 4 函数跨两文件重复约 40 行 + 测试文件 762 行 | 重构候选（同 §3.1.3 NOTE 4 模式，下次触碰时收） |
| 13 | N5 | `gidOf==null` 快照跳过不入步（原型会造 null 身份步）——M1 保证有组、实际不可达 | 备案，无需处理 |
| 14 | 1 | 窗口算子裁定（08 Answer Q1 括号速记不自洽，V1 取原型算子 `[start−POST_MS, start+PRE_MS]`）经独立三源复核正确，但登记未落已提交产物 | **已收口**：schema 票 14 追记 ⑧ 落库 |
| 14 | 2 | WS evidence 面收窄（open/close 行 seq；帧级按 wsUrl 回查） | 已随 schema 票 14 追记 ③ 登记 |
| 14 | 3 | snap.mark 无 pageId，反向候选不做页级排除（multi:N 承载） | 已随 schema 票 14 追记 ⑨ 登记 |
| 14 | 4 | vocabulary 2 键未断言；无「PRE/POST 来自 params 而非常量」直接断言 | 下次触碰该测试时补；后者随票 19 断言强度候选 |
| 14 | 5 | 提交信息称 correlation.json 顶层含 items（实为 forward/reverse/chains） | 无需处理；schema 追记以实际键名为准 |
| 14 | 6 | `hasSeq` 双份、organize-cli 内外双重扫描轻微冗余 | 重构候选 |

### 3.1.5 票 15 独立审查 NOTES（2026-09-13，PASS WITH NOTES；去向已登记）

| # | NOTE | 去向 |
|---|---|---|
| 1 | `userDataKeys:true` 对 `submit.fields[{name,value}]` 的「具名控件按键名」覆盖是**过度承诺**（walk 只匹配叶子自身键、不查兄弟 `name`；body/storage 键值对形态已覆盖） | **票 16 强制接缝纪律**（pair-aware 或修注释 + 反向 fixture）；已随 schema 票 15 追记 ② 点名登记 |
| 2 | capture 期指纹幂等跳过（`REDACTED_FORM_RE`/`PLACEHOLDER_FORMS`）**零测试覆盖**（审查探针变异 11/11 仍 PASS）——防二次哈希/防重复记账全靠此护栏 | **票 19**（断言强度）；**票 16 fixture 必含预指纹值** |
| 3 | `textAuto` 在介质开关被用户禁用时可能虚报（scanned 先于 mediumOn 门计数） | 票 19 或下次触碰 redaction.ts 顺手收（门后计数） |
| 4 | 日志 `seq` 是条目级 evidence 锚（非「承载该值的精确行」） | 读档口径随票 19/18 文档落字 |
| 5 | KR00==词表逐字相等仅由测试锁门，装载期无运行时校验 | 可留测试锁门；下次触碰补一行运行时校验 |
| 6 | 工单 10 Answer「12 键名规则」与原型 13 条的文字偏差（default-rules 全量吸收无缺漏） | awareness，无需处理 |
| 7 | `buildReviewChecklist` 两段表格平行复制、覆盖合并双循环、`ACTION_KEYS` 含无产出方别名 | 重构候选（随下次大改顺手收） |

### 3.1.6 票 17 独立审查 NOTES 与补锁登记（2026-09-14，PASS WITH NOTES；均不阻塞）

**执行方式登记**：票 17 在 master 上单票推进（B 序第一票）。独立审查未参与实现，报告要点：12/12 bullet 全映射无缺项；实现方 5 项「定案 vs 原型」裁定**逐句回定案原文核对全部为真**（①五级链级序按工单 11 Answer 权威表 name=3/宽松=4，原型 2.5 草案序确未采纳；②`--gap-fill-for` 入口 + base 缺 coverage.json 显式失败且 raw 零触碰；③unexploredEntries 按 Q2 字面只有 link+menuitem 且按 footer/nav/content 分区，原型含 button 未采纳属正确取材；④页面归属=最近前置 snap.mark + ts 守卫 + page.url 同页优先，与 PROGRESS §3.1.2 口径同源；⑤div 菜单/Tab 识别为 generic 规则无靶场特判）；9 组变异＝**6 杀 + 3 真空**；确定性独立字节复现（对同 run 重跑 organize，10 个 analysis 文件 sha256 与实现方产物逐一相同）。

| # | NOTE | 去向 |
|---|---|---|
| M7 | 五级链级序（name 第 3 级 vs 宽松第 4 级）无冲突用例锁门——换原型草案序后聚焦件仍全绿（测试真空） | **已收口（`6fbcffd`）**：name 候选与宽松候选并存的 fixture + `how='name'` 断言；变异换级序 → 恰此例 FAIL |
| M8 | `:nth-of-type(N)→:nth(N)` 归一半区无测试（反转与 id 去 class 两半已锁） | **已收口（`6fbcffd`）**：跨写法正反双向 exact-path 断言 + 同写法数字漂移负例；变异去归一 → 恰此例 FAIL |
| M9 | 交互行页面归属的 ts 守卫 + page.url 同页优先两成分无回归锁（schema ⑪ 声称的覆盖侧收窄） | **已收口（`6fbcffd`）**：ts 倒挂 fixture（seq 前置但 ts 晚于动作不认领）+ 同 url 早快照优先于 seq 更近他页快照；手术式中和两条件 → 恰此例 FAIL |
| 注 1（低） | 自报聚焦拆分「18+6」实为 **19+5**（总数 24 正确） | 计数口径说明；`6fbcffd` 后为 22+6 |
| 注 2（低） | `.scratch/t17-verify` 产物早于实现提交 6 分钟，其 `manifest.determinism.note` 为旧文案（不含 coverage.json） | 可再生 scratch 产物，实质无影响；已由审查方用 `cb95e58` 重跑核验 sha256 全同 |
| 注 6（低） | `actionPageId` 同 URL 多条前置快照取**最早**一条（首个同页命中即 return），非最近同页快照；现有数据未触发 | 多访问同 URL 场景的归属边界，随下次触碰该函数评估；**M9 锁已固化现行语义** |
| 注 7（低） | `unexploredEntries` 行不带 href、link 侧以「有可访问名」替代 Q2 字面「带 href 导向性」作过滤 | href 在 discovery[]/links 视图可查，信息不丢失；awareness |
| 注 8（低） | div 型菜单项点击而 struct 未拍到时原因码落 `region-click-no-interactive-ancestor`（tag 非交互集） | 按工单 11 两码字面成立但语义属菜单盲区；如实登记 |
| 环境 | 沙箱全量首跑 `console-storage.test.js` 文件级 flake（单跑 24/24 过、复跑全量过）；主仓库 330/333 稳定 | 环境资源竞争，非代码缺陷（对齐 §3.1 环境 flake 行） |

### 3.1.7 票 20「A 半」彩排登记项（2026-09-25/26）

**背景**：票 20（端到端验收）开工前先做机器侧彩排 —— 因为全仓 `out/**/verification/` 实测 **= 0**，即票 19 交付的验收 harness **从未在真实 run 目录上实跑过**。彩排 + 独立复审 + 复审后修正 + P-1 诊断共四轮子代理，产出见 `.scratch/t20-rehearsal/`（彩排）、`.scratch/t20-review-2/`（复审）、`.scratch/t20-p1/`（缺陷诊断）。

**本轮已修（4 项，均有变异自证）**：① `package.json` 缺 `verify:sensitive` 入口（README/冻结清单 §3 均登记但实现缺失）；② `verify:sample` 的 T3 关联链路**假空**（认 `links/entries/correlations`，真实产物用 `forward/reverse`）；③ 同文件 T5 条目 `name` 恒空（读数组 `names`，真实为字符串 `name`）；④ **P-1 截图收尾竞态**（详见 `.scratch/t20-p1/REPORT.md`：`snap.mark` 引用行指向已清理的截图/结构文件 → `verify:archive` 断链 FAIL，且台账「行未落盘」与时间线确有该行自相矛盾；根因 = `SessionBoot` 首行门缓冲语义被压成 `null`；**触发变量 = 启动窗口长度（命中的 4 次均 ≥4189ms），真人 run 必然命中**；修法 = 有界等待首行门，缺省行为不变）。

**本轮登记（未修，用户裁定「登记即可」）**：

| # | 项 | 内容 | 去向 |
|---|---|---|---|
| **R1-5** | **policy 完备性门禁的扫描面可被测试自身写脏 → 假 RED** | **✅ CLOSED（2026-10-06 随票 20 收口修复）**。原登记定性「测试侧门禁健壮性缺陷，非产品/策略缺口」**已被实测推翻并拆分**：单变量对照（只改 dist 产物 `roots` → `['out']`，跑完字节级复原）后门禁**仍 FAIL**、收敛为 1 项 `/summary/dialogOverlays/*/dialog`，且该键在 `out/` 正式 A/B 中**确实存在** ⇒ 真实成因 = **①扫描面过宽（假 RED）+ ②声明面真实缺口**两个独立问题叠加。**两半已各自修复**：① 语料根收窄为 `['out']`（测试夹具一律写 `os.tmpdir()` 的 `ac-*`，不写 `out/`），另开 `AC_POLICY_CORPUS` 供 CI 覆盖；② `structuralKeys` 增补页面身份 id 三键 `from`/`to`/`dialog`（73→76，写明 provenance；`dialog` 经变异自证非恒真）。**效果**：正式语料 77 项用户数据面 UNCLASSIFIED=0，`policy-completeness` FAIL→10/10 PASS，unit 由 3 fail→2 fail（余 2 处经**基线对照实测**确认非本轮引入）。详见 §1.5。原历史记录（本轮推翻前的观测）保留于本行下方「历史登记」小节。 | ~~修法建议：收窄扫描根到显式声明的语料路径~~ **已实施**；~~严禁用「给这些位置补 policy」来消除~~ —— 遵此纪律：**只**对经穷举写入点确认为程序生成的 `from`/`to`/`dialog` 补声明，**未**对夹具形态键做任何补声明（`stepLabel`/`warning` 在正式语料中值全为 `null`、`src` 属 `/vocabulary/*`，已正确归 scaffold/docDict）。**残留 open**：无 |
| N-2 | `verify:v1` / `verify:archive` 等 5 处 `resolveRunDir` 硬编码 `repoRoot()/out`，不认 `--out` / `AC_OUT`（`paths.ts` 的 `resolveOutRoot` 覆盖语义未被 harness 复用） | runId 单参形态**只对默认 `out/` 根有效**；传目录（绝对/相对）可绕开。**已写进 runbook** 作为操作须知；去向 = 测试 harness 后续票 |
| N-3 | 历史 run 的 `verify:sensitive` **疑似误报**：raw 命中 8 处 `token=jwt%3Asha256%3A…`（已脱敏指纹的**整体 URL 编码**形态），未被 `REDACTED_FORM_RE` 幂等护栏覆盖 | 属 ADR-0005「单一规则源」口径 + FAIL 语义变更 ⇒ **需 HITL 决定**是否纳入护栏；本轮不改（避免悄悄放宽 ⑩ 判据） |
| N-6 | README 曾把 `out/run-2026-09-10T15-44-34-5b96` 记为「已知良好 run」，但新 harness 判其 **FAIL 3/10**（缺 `startedAt`/`params`/`degrade[]`） | **已在 README 就地标注**：历史 run 不适用新 harness，**真人 run 必须新采**；不得为迁就老档案放宽断言 |
| N-7 | `analysis/correlation.json` 的 `chains[]`（含 `actionSeq`/`reqSeq`/`respSeq`/`complete`）才是**字面意义**的「操作→请求→结果完整链路」；T3 现采的 `forward`/`reverse` 并非完整链路（177 份产物中 61 份 `chains` 非空，max 2 条） | **非阻塞**，本轮不采；已在 runbook「已知现象」提示真人 run 可另行查看该字段 |
| P-2 | 外发清洁扫描在公开站 run 报「宿主绝对路径 1 处（样例 `t:\`）+ 原始档案路径 6 处」⇒ `manifest.export.cleanliness.passed=false` | 出包不阻断，但会让 ⑩ 的自然判读变复杂；**未取证**是否页面内容/正则误报 ⇒ 登记待复核 |
| M2 | 快速收尾下截图**丢图**（非断链）：`demo` 路径实测 0 kept / 5 fail；慢节奏对照 7/7 稳 | 与 P-1（断链）**不同形态**，P-1 修复后仍未收口；登记 |
| 卫生 | `%TEMP%` 积压 65,009 个本项目测试泄漏的 `ac-*` 目录（约 1.4 GB 估） | **已于 2026-09-26 清理**（用户授权，脚本 `.scratch/t20-cleanup.cjs`，结果 `.scratch/t20-cleanup-result.json`）。**治本**（测试应自清理）归测试 harness 后续票 |

**第四轮独立复审 + T17 门禁重跑（2026-09-26，报告 `.scratch/t20-review-4/REPORT.md`）** —— 因 P-1 改动落在 T17 原证据面（Tests/Security）内，故合成一次做掉：

- **A1 · T3 计数口径 = PASS**：`correlationLinks` 实测只含正向；反向完整单列 `reverseSignals`/T3b 且不进 T3 计数；`reqSeq=`/`snapSeq=` 指向正确字段、`evidence=` 保留；变异改回「正向+反向」→ 2 条用例**真实 FAIL**（expected 3/actual 7；expected 0/actual 2）。
- **A2 · P-1 首行门修复 = PASS WITH NON-BLOCKING NOTES**：正不变式成立 —— **真机（saucedemo）18 run 断链 0 / 台账矛盾 0**，等价修复前态 6 run 中 2 run 命中 4 处断链；缺省路径**逐字等价**（`snapshot.ts:1151` 由 `if (this.awaitSessionRow)` 守卫，该文件 `git diff` 只有新增行）；**不加重** `STARTUP/PRE-SESSION HANG` 残余（等待有界，`Promise.race` + `clearTimeout`，首行门四出口全 settle）。
- **⚠ A2-NOTE-1（需 HITL，未修）**：**cap 超时路径 fail-open** —— 20s cap 耗尽 ⟹ writer 未封口 ⟹ 行必入缓冲 ⟹ `sink.emit` 得 `seq=null` ⟹ 删图记 fail ⟹ 缓冲行随后被 `ensureSessionRow` 补写 ⟹ **断链引用被重建**。已用探针直接实证（`.scratch/t20-review-4/probe-p1-timeout.cjs`，`awaitSessionRow` 永不 resolve、等满 20s 后打印 `dangling=[{seq:2,file:'blobs/shot/snap-00001-v.png'}]`）。与 `src/capture/snapshot.ts:236-241` 注释「不会产生断链引用」**相反**。生产 cap 从未触发（首行 1–2s 内落盘）。候选修法：**(c) 让 `SnapshotSink.emit` 区分「已缓冲（必写）」与「已丢弃」**（= P-1 根因的正解，可同时消掉这次等待）；(a) 至少更正注释。**属语义/契约取舍 ⇒ 需 HITL 拍板**。
- **crash-drill Part C 根因已定位（新，改变既有定性）**：`scripts/crash-drill.js:283` **硬编码** `runDir=boot-race` ⇒ `profile/boot-race` 逐轮复用、积至 **196 条** > 宿主闸门 50 ⇒ 子进程**启动即被拦**（`rows:0, exitCode:1`，`SAFE_DELETE_BULK_CONFIRM_REQUIRED count:173`）⇒ **采集代码一行未跑，与 P-1 无关**。⇒ 既有登记里「`capture-child` 在写首行前挂起」的定性**很可能是误诊**（把「drill 自身未启动」读成了产品挂起）。建议：drill 每轮用唯一 run 名；**未验证**「清空 `profile/boot-race` 后 Part C 是否转绿」——沙箱闸门拒绝删除该目录（196 > 50），需**非沙箱环境定论**。本轮实测：**A 15P/1F**（`kill=fallback`，沙箱无 `taskkill`，环境级）· **B 16P/0F** · **C 2P/7F**。
- **Tests = unit 459/462 + headful 5/5**（干净 TEMP）；3 处失败**全部在案，新失败 0**；`video-budget` 独占单跑回升 **89.89%**（并跑 78.81%）⇒ 印证 R1-4 负载敏感。
- **Security / Dynamic maps / 定向集**：`verify:sensitive` 真实 run 双轨 **0 命中**（16 + 8 文件）；raw 只读（前后全文件哈希一致）；`probe-dm-live` 代理✅/零明文✅/容器保留✅；Architecture+Policy+Consumer+TargetURL 定向集 **42/42**；`§2-F1` **双口径**：真实语料 **10/10**、夹具语料 **9/10**（R1-5）。
- **抽验**：彩排报告 9 项 + 第二轮复审 7 项**全部独立复现，零失实**（已 ERRATA 的两条未重复计入）。
- **T17 结论 = `PASS WITH NOTES`，不重开**：六类「被测对象未变」的门禁逐类 PASS；与 P-1 直接相关的写入/首行门/清理路径由 `snapshot-settlement` 12/12（连续 15 次全绿）、`session-boot`、crash-drill A/B、**18 次真机零断链**共同覆盖。

### 3.2 卫生问题

- `profile/` 目录已堆积 **282+** 个 Chromium profile（各票历史遗留）；每个 run 只清理自己的，其余**永不回收**。属磁盘卫生问题，与主线无关。
- `.scratch/v1-roadmap/prototypes/17-multitab-multiframe-session/run.log`（668 B，2026-09-09）为 Wayfinder 期遗留未跟踪文件，本次未纳入提交。

### 3.3 环境依赖（换机/换人必读）

- Bash 默认 PATH 为空：每条命令前 `export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"`。
- Playwright 浏览器国内一律走镜像：`PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright npx playwright install chromium`（1.63.0 需 chromium-1243）。
- 隔离审核环境：`git worktree add <dir> --detach <sha>` + 用 Node `fs.symlinkSync(target, link, 'junction')` 链 `node_modules`（`cmd //c mklink` 经 Git Bash 不可靠）。**worktree 内 `git checkout --detach HEAD` 会解析到 worktree 自身 HEAD，须写显式 SHA。**
- 子代理模型限流（429）中途死亡会**留下未提交的脏工作树**；每轮开工前必须 `git status`，并让接续者**先审计再续做**。

---

## 4. 验证入口（任何人可复现）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集

npm run typecheck                       # 类型检查
npm test                                # 全量测试（370 项，含多次 headful，约 80s）
node scripts/crash-drill.js             # 崩溃安全网实测（含真 taskkill，单独跑）
npm run demo -- --out <临时目录>         # 端到端一次 run
npm run verify:archive -- <run 绝对路径>  # 档案完整性核验
```

`out/` 下存有历史 run（含原型期与本次各票真实 run）供人工比对；`profile/`、`out/`、`dist/`、`node_modules/` 均已 ignore。

---

## 5. 下一步

> **✅ 2026-09-13 恢复链已完成：`STABILIZATION GATE = PASS`。** 执行序与存证（权威版本见 [`STABILIZATION-AUDIT.md`](./STABILIZATION-AUDIT.md) §H.3）：
> `① Audit checkpoint（3e723a9）→ ② REOPEN 03（82f5689）→ ③ REOPEN 05（4e09c25）→ ④ RETEST 06（a97d18a，测试侧、src/ 零改动）→ ⑤ 受影响已完成票回归（198/198 · crash-drill ALL PASS · smoke · verify:archive PASS）→ ⑥ 新开干净验证子代理重跑完整 Gate → PASS`。
> **✅ 2026-09-13 主线连续推进：票 08 → 票 11 → 票 12 → 票 13/14（并行波①，worktree 分支 `ac6bd5d`/`1580c64`，审查 N1 补测 `62d48b3`、rebase 集成 `56d548a`）→ 票 15（波② `c9c106a`）**，五票均 PASS WITH NOTES。票 12 baseline 及票 13/14/15 提交已按用户「按进度推进」指令推送核实。
> **§3.1.2 消费口径的落点总结（12–17 六票，如实）**：整理侧 M1–M4 均无 `target.path` 消费点——身份分组由 struct 内容相似度承载、归属按 `page.url`、M3 动作归属按身份窗口、M4 归因按 `byActionSeq` 到达序 + URL 证据（均为既有正式语义，未新造 resolver）；**`target.path` 的真正消费落点 = 票 17（五级对齐链，`src/organize/path-normalize.ts` 实现侧唯一归一）与票 16（证据包对齐链，届时复用同一模块）**。票 17 已把 §3.1.2 口径落为回归锁：path 只是候选定位依据之一、未锚定视为待消歧、证据不足显式 unresolved 进 gaps（带原因码）。
> **✅ 2026-09-14 主线推进：票 16/17 开工前门 + 票 17 闭合**。开工前门 = POST-MERGE REVIEW CLOSURE PASS + PRODUCTION INTEGRATION SMOKE PASS + 依赖判定 B（§1.3）；随后票 17 单票推进（B 序第一票）`cb95e58` 实现 + 独立审查 PASS WITH NOTES + `6fbcffd` 补锁（M7/M8/M9 测试真空，三组变异自证）。
> **✅ 2026-09-17 票 16 闭合（含票 15 补复核）**。全过程见 §1.4：实现 `38ed555` → **五轮独立复审 BLOCK** → 六次修复/收口至 `a28d982` → 最终验收 **PASS WITH NOTES**（11/11 bullet、三接缝实测、独立解析器零悬空、ADR-0003 满足）。**根因归属**：连续 BLOCK 的共同根因是**票 15 产物**的两处欠账（JSON 感知递归缺失 + KR11/12/13 介质面窄，均为工单 10 HITL 定案「必带」而未兑现）→ 用户裁定回头补票 15 复核 → **票 15 补复核 PASS WITH NOTES（原 PASS 实质成立）**，其 N1–N4 已由 `a28d982` 收口。

1. **票 18（外发包装配）为当前前沿**（依赖 02✓ 07✓ 09✓ 10✓ 11✓ 16✓ 17✓ 全部就位）。**进入 18 前须先看 §1.4 的「待 HITL 决策的上位边界」**：三类编码变体（单引号伪 JSON / 无引号键 / URL 编码）与深度上限等如实登记项，是否在 18 的外发装配阶段补强，属 HITL 拍板范围。
2. 之后 19 是机器核验总入口（已吸收票 08/11/12/13/14/15/16/17 的 NOTE 去向），20 是 V1 端到端验收（含真人 run 与人工核验，**HITL 拍板归用户**）。

**实测吞吐**：前 17 票约 2.2 小时/票；**票 16 显著超支**（五轮 BLOCK + 票 15 补复核 + 双并行复核，单票耗时远超均值）——根因是脱敏边的形态空间远宽于票面验收面，且暴露了下游票为上游票欠账买单的模式（票 16 是第一个把 B 类全量文本喂给票 15 引擎的消费者）。此模式已作为经验登记，供 18/19/20 估算参考。

**所有工单均未标记 resolved**——按既定纪律，HITL 拍板权归用户。

---

## 6. T17 FINAL RELEASE CLOSURE（2026-09-18）

> 范围：**只收口 P4 / P2 / P1 + HITL 最终分类**。**不是**新一轮 Stabilization Audit。
> **未**重开票 15/16 · **未**重跑旧启发式对抗轮 · **未**改 `isOpaqueKey` · **未**造第 10/11 轮 token 形态 · **未**重构 suppress/redaction 引擎 · **未**启动票 17 · **未**修票 17/19 名下普通残留 · **未**再进 `/wayfinder` 或 `/to-spec`。
> 完整报告：**[`T17-FINAL-CLOSURE.md`](./T17-FINAL-CLOSURE.md)** · schema 登记：**CHANGELOG ⑱（纯追加，`git diff --numstat` = 28 insertions / 0 deletions）**

### 6.1 结论

```
T17 RELEASE GATE = PASS
```

| 类别 | 结果 |
|---|---|
| Architecture（ADR-0005 未回退到启发式授权） | PASS |
| Policy（`UNCLASSIFIED = 0`、`policy conflict = 0`） | PASS |
| Security（S0 回归 / B 类零明文 / raw 只读） | PASS |
| Dynamic maps（生产探针 / 结构容器 / 动态键代理 / 冲突 fail-closed） | PASS |
| Consumer（T15→T16 / evidence-bundle） | PASS |
| Target URL（旧 `manifest.targetUrl` 逃逸已闭环 + 回归） | PASS |
| Tests（normal + headful 串行，**不依赖重试取绿**） | PASS |
| HITL（R0 = 0） | PASS |

### 6.2 P4 —— 三字段 provenance 与最终 role

| 字段 | 产出点（已枚举，非按名猜） | 最终 role | 关键证据 |
|---|---|---|---|
| `pages[].title` | `src/capture/snapshot.ts:857` 读目标页 `<title>` → `evidence.ts:150-152` 转发 | **`USER_TEXT`**（FP14） | 38082 处扫描 / 7 值 88 次；**非** `STRUCTURAL`、**不降级** `USER_SAFE` |
| `endpoints[].triggeredBy[].action` | `endpoints.ts:148-150` `actionLabel()` = 固定 8 值枚举（`correlation.ts:38`）+ 目标页控件可见名 | **`USER_TEXT`**（FP15） | 16 值 / 156 次、15/16 为 `kind[...]`、8 个中文名；**明确不因样本安全设 `USER_SAFE`** |
| `index.overview.seal.note` | 仅 2 处写入：`capture-child.ts:657` / `repair.ts:180`，全为源码字面量无插值；`organize-cli.ts:715-721` 纯转发 | **`STRUCTURAL`**（登记 `structuralKeys`） | 穷尽核对 **1730/1730 解释、0 未解释**；713 可回放样本**字节级一致**。**无需拆分 ⇒ 无 schema contract change ⇒ 无需上报主会话** |

### 6.3 Policy 完备性

- 永久门禁 = **`tests/policy-completeness.test.ts`（10/10 PASS）**，从**真实产物重新推导**数据面（`docDict`/`scaffold`/`userData` 三分类），含**非真空反证**。
- **`UNCLASSIFIED production surface = 0`** · **`policy conflict = 0`** · `STRUCTURAL`×`USER_*` = 0。
- 新关闭 **5 个真实覆盖缺口**：**FP16** `href` · **FP17** `endpoint` · **FP18** `normPath` · **FP19** `paramKeys[].key` · **FP20** `pagePath`；另 **29 个程序生成键**登记 `STRUCTURAL`。`fieldPolicies` **20** 条 / `structuralKeys` **73** 项。

### 6.4 P1 —— 编排结果与根因更正

| 运行 | unit 车道 | headful 车道 | 总计 |
|---|---|---|---|
| run1 / run2 / run3 | **409/409** ×3 | **5/5** ×3 | **PASS ×3，零漂移** |

- 机制 = `scripts/run-tests.mjs` 双车道 + Node **原生** `--test-concurrency`（unit 8 / headful 1）；**非**重试、**非** skip、**非**放宽断言、`src/` 零改动。
- **根因更正**：先前「纯 runner flaky」**不完整**。碰撞实验（`crash-drill` × 全量测试并发）显示 `float-ui` 已稳，却打挂 `video-budget` 标准档：
  - 失败 = `video.seg.size` **40305（2.69×）** > 上界 37500（`SEG_UPPER_MARGIN`=2.5）
  - 因果探针：`tickMs=1000` → 最大 **3.59×**（2 段超界）/ `tickMs=50` → 最大 **1.23×**（0 段超界）
  - 机制 = 固定调度延迟（**~832ms**）在测试注入的极小 `segMaxBytes=15000`（预算仅 **129ms**）下被放大；**排除**码率跳升（`measuredBytesPerMs` 恒 = 116.25）、事件循环阻塞（`recv−ts` 最大 **2ms**）、产物截断（大小/哈希全一致）
  - ⇒ 属该文件头部**已登记的「环境级 flake」**，**非产品缺陷**；登记 **R1-4 / owner = 票 19**，**未**在轮内改产品代码或提高余量

### 6.5 HITL 最终分类（R0 = 0，不阻塞）

| 编号 | 事项 | 分类 | 依据 |
|---|---|---|---|
| H1 | `maxTextPerNode` 4000 vs 200 | **R2** | 两冻结来源口径差异，不涉 policy、不改完备性 |
| H2 | `suggestedFilenameRedacted` 落位 | **R2** | **已解**：`organize-cli.ts:926-930` 已登记 authoritative/consumer/capability；`evidence.ts:480` 权威覆盖生效 |
| H3 | storage password 键漏拦 | **R2** | **已解**：`KR20`（`storageKey` + `hash`，`mediums:[storage]`）+ `KR21` 在册 |
| H4 | console 裸随机串 | **R1** | policy 已显式、VR01–VR08 仍作用于 console、非静默放行 ⇒ 需知情接受的产品边界 |
| H5 | `--also-dom` 无 capture-time 阻断 | **R1** | `capture-child.ts:372` 默认**关**；启用须走 10/13 规则并回写 ADR-0002 |
| **R1-4** | `video-budget` 宿主负载敏感（见 6.4） | **R1** | **重派（2026-09-21）**：原 owner「票 19」，但票 19 已闭合且**未处理本项**（按纪律未为提高余量改产品代码或放宽断言）⇒ 改归 **测试 harness 后续票**；**残留仍 open** |

**R0 四类硬条件逐项判定**：B 类面无 policy = 否（`UNCLASSIFIED = 0`）· 可恢复秘密明文逃逸 = 否 · role 冲突致行为不确定 = 否（`conflict = 0`）· fail-closed 不成立 = 否。⇒ **R0 = 0，HITL 不阻塞 T17。未触发 `SPEC ESCALATION REQUIRED`。**

### 6.6 本轮踩坑（已固化）

| 陷阱 | 事实 |
|---|---|
| `path:` 选择器**不支持通配符** | `path:/pages/*/title` 永不匹配（判据 = `pointer === prefix \|\| startsWith(prefix + '/')`）→ 改用 `key:` |
| `path:` **尾斜杠产生 `//`** | `path:/endpoints/` 静默不匹配 |
| `path:` 前缀**过宽会吞子路径** | `path:/endpoints` 同时吞 `paramKeys`(FP09)/`actionName`(FP03) → 2 处真冲突 |
| 介质限定**不能用内联后缀** | `key:action:struct` 不匹配 → 用**独立 `medium` 字段** |
| `--test-skip-pattern` 匹配**测试名不是文件名** | 用它排除文件会静默无效、两车道重叠 |
| 否定 glob **被静默接受但不生效** | `node --test "a/*.js" "!a/b.js"` 仍执行 `b.js` → 排除逻辑放脚本内 |
| 全量扫 `out/` 的 `verify:archive` **不是**可用通过判据 | 173 run 仅 6 PASS —— 其余含历史 schema/崩溃构造档，**本就应 FAIL** |

### 6.7 下一步

**冻结当前脱敏基线**，直接进入 **票 17 `/implement`**：干净实现子代理 → `/tdd` → 独立 `/code-review` → 主会话验收。**不**重新审计票 15/16。
