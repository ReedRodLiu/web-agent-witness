# V1 Release Candidate Closure（RC closure）· 权威记录

> **本文件是本轮 RC closure 的唯一权威记录**（`.agent/CURRENT.md` 的 `Resume` 指向此处）。
> 日期：2026-10-06 · 分支：`master` · 本轮起点 HEAD：`680dab4`（= GitHub `origin/master`，已对齐）。
> 纪律：只做 **factual sync**，不重写历史；不创建新 feature ticket；不自动打 tag/release。

---

## 0. 结论速览（给只想要结论的人）

| 项 | 结论 |
|---|---|
| 当前 HEAD | `680dab43bba902b85cfa04122d1a26af14929b40`（= `origin/master`，ahead/behind = 0/0） |
| native release gate | `npm ci` / `typecheck` / `build` **全 PASS**；`npm test` **EXIT=1**（unit 485/487、headful 5/5），2 处失败**均经基线对照证伪为非本轮引入**，且根因已定位到宿主级 `spawnSync` 管道 EBUSY |
| crash-drill Part C | **结论 A：harness fixed, product PASS** —— 修harness 后非沙箱前台连跑 3 轮，**Part C 12/12 全绿 ×3**；历史 `STARTUP/PRE-SESSION HANG` 作为产品 defect 的定性**撤销**（改为 `misdiagnosed due to crash-drill state reuse`） |
| A/B reverify | **机器侧全绿**：A/B 的 archive / sensitive / evidence / sample / report / v1 **全部 exit=0**；raw 逐文件哈希不变、`analysis/` 未被重写、人工区（含 `- [x] PASS` / `- [x] DEGRADED`）逐字保留、TEMP `ac-*` 增量 = 0 |
| Known Limitations | **RC-KL-1已 CLOSED**（Option B 三态契约修复，§5.1）· 余 RC-KL-2/3/4 三项 open+ 4 项 ancillary 保持 `unverified / nonblocking` |
| 是否推荐 `v1.0.0-rc1` | ✅ **推荐**（RC-KL-1 已按 Option B 修复并收口，§5.1；本轮新增 FAIL=0）。**仍未打 tag**，等主会话拍板 |

---

## 1. Repository truth 恢复（指令 1）

### 1.1 实测真相

```
$ git rev-parse HEAD                → 680dab43bba902b85cfa04122d1a26af14929b40
$ git ls-remote origin refs/heads/master → 680dab43bba902b85cfa04122d1a26af14929b40
$ git rev-list --left-right --count origin/master...HEAD → 0   0
$ git log --oneline -3
  680dab4 fix(t25): 产品侧临时副本显式所有权（方案 A）+ N4 修复（12 → 0）
  85462a5 fix(t24): 测试夹具 TEMP 泄漏治本 —— 接缝+ 30 文件迁移（530 → 12）
  65d7b62 docs(v1): 票 20 收口 —— 记录表作废 + 台账同步 20/20 + T17 复跑 PASS
```

**纠正**：`.agent/CURRENT.md` 原写`Integrated HEAD: 8338c2c` —— 那是**票 20 收口时**的 HEAD，
已被 T24/T25 两个 hardening 提交超越。本轮已按实测真相改写（见 §7）。
**票 20 的历史 acceptance evidence 一律未删未改**（`.scratch/t20-edge-shared/**` 原样保留）。

### 1.2 T24 / T25 的身份（指令 3）

**正式 V1 implementation ticket 集仍是 20/20 complete。** T24 / T25 **不重新编号进入原20 张功能票**，
不得改写成 "22/22 implementation tickets"。

| 编号 | 身份 | 提交 | 范围 | 审查结论 |
|---|---|---|---|---|
| **T24** | **post-V1 acceptance hardening defect** —— 测试 TEMP fixture ownership | `85462a5` | 测试侧：新增 `tests/temp-dir.ts` 接缝 + 30 个测试文件迁移 | PASS WITH NON-BLOCKING NOTES |
| **T25** | **post-V1 acceptance hardening defect** —— `verifyEvidence` 产品侧临时副本 ownership | `680dab4` | 产品侧：`src/verify/verify-evidence.ts` 的 `mkdtempSync` 副本显式所有权（`dispose()`/`disposed()`） | **PASS WITH NON-BLOCKING NOTES**（0 BLOCK） |

- 两者**均不改变 V1 feature scope**：T24 只动测试夹具生命周期；T25 只给既有临时副本补「谁负责删」的契约，未改验证语义、未改 schema。
- 独立审核：`.scratch/v1-implementation/temp-leak-review-2026-10-06.md`（结论 PASS WITH NON-BLOCKING NOTES，0 BLOCK）。
- TEMP `ac-*` 泄漏：本轮实测**全量门禁增量 = 0**（native gate `npm test` 前后 `63879 → 63879`；A/B 复核 `63886 → 63886`）。
  宿主 TEMP 的**历史存量63,879 个 `ac-*` 是RC closure 之前的历史遗留**，本轮**未清理也未新增**
  （清理属破坏性操作，须用户显式授权 —— 见 §6 待拍板项）。

---

## 2. GitHub repository metadata（指令 2）

GitHub repository description 当前仍是 **「仅完成仓库初始化与技能配置」**，与事实严重不符
（实际已完成 V1 实现 20/20 + 正式端到端验收）。

**本轮未自行修改 GitHub repository settings**（无明确工具授权 + 主会话未指令）。
建议主会话改为类似：

```
V1 内网业务平台信息采集框架：实现 20/20 完成，正式端到端验收通过（0 FAIL + 1 DEGRADED）；当前阶段 V1 Release Candidate。
```

---

## 3. crash-drill Part C harness 缺陷修复（指令 4）

### 3.1 缺陷（先修harness，不是产品）

`scripts/crash-drill.js` 的 Part C 曾硬编码 `runDir = ROOT/boot-race`。因果链：

1. `src/capture/capture-child.ts:390-396` 按 **`path.basename(runDir)`** 派生 profile 目录
   ⇒ 固定 run 名 ⇒ 每轮复用同一个 `profile/boot-race`；
2. capture-child 启动第一步就是 `fs.rmSync(profileDir, { recursive:true, force:true })`
   ⇒ **每轮都要递归删除一整个 Chromium profile**；
3. 在注入 `node-brokered-fs-shim` 的宿主上，该批量删除触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`
   ⇒ 子进程在**采集代码一行未跑之前**退出（`rows:0, exitCode:1`）；
4. 该现象被读成「产品 `capture-child` 启动期挂起」⇒ **误诊**。

### 3.2 修法（保留「启动窗口竞态」原语义）

新增 `scripts/crash-drill-paths.js`（一次性命名接缝，纯脚手架）：

- `uniqueRunName(kind)` → `<用途>-<UTC紧凑>-<4~8位随机>`，同毫秒内多次调用亦互不相同；
- `partA/B/C RunDir()`：**每次调用都是全新目录**，**不存在任何固定 run 名常量**；
- `profileDirFor(repoRoot, runDir)`：与 `capture-child.ts` 派生式**逐字一致**（防两处分叉）；
- `readDirEntryCount()` / `bestEffortRemove()`：如实观测、失败计数不抛。

`crash-drill.js` 相应改动：Part A/B/C 全部改用唯一 run 目录；Part C 记录
`profileEntriesBefore/After` 与 `profileCleanup` 到 evidence；新增 3 条 harness 自检断言；
`main()` 不再整目录 `rmSync(ROOT)`。

**为什么这就修好了**：唯一 run 名 ⇒ profile 目录全新 ⇒ capture-child 的 `rmSync` 作用在
**不存在的路径**上（`force:true` ⇒ 零文件删除）⇒ 既不复用历史状态，也不触发任何批量删除闸门。
**产品代码 `src/**` 零改动**（本轮唯一的产品侧改动是 T25，属上一提交）。

### 3.3 回归锁

新增 `tests/crash-drill-harness.test.ts`（**7/7 PASS**，已进 `test:unit` 清单与 unit 车道）：

| # | 用例 | 作用 |
|---|---|---|
| ① | 连续 50 次调用互不相同（固定 `now`） | 唯一性只能来自随机后缀；若退化为「只用时间戳」则红 |
| ② | 三段各自唯一、且不再是任何固定名 | 直接锁「无固定 run 名」 |
| ③ | `profileDirFor` 与 `capture-child.ts` 派生式**逐字一致** | 防两处分叉（drill 以为干净、产品其实复用旧 profile） |
| ④ | 静态锁：`crash-drill.js` **可执行代码**中不再硬编码固定 run 名 | 剥注释后再扫 —— 否则缺陷说明文字会被误判，**逼实现者把注释改含混是用判据压制诚实记录** |
| ⑤ | **非真空性**：把命名退化回固定名的复制品**必须**被同一判据抓住 | ① ② ③ ④ 任一写成恒真，只有 ⑤ 会红 |
| ⑥⑦ | `readDirEntryCount` / `bestEffortRemove` 契约（0/实数、幂等、失败不抛且不谎报） | 辅助接缝自身可证伪 |

**变异自证（已执行、已字节级复原）**：把 `crash-drill.js` 的 `partCRunDir()` 改回
`path.join(ROOT, 'boot-race')` ⇒ **仅 ④ 转红（`not ok 4`），其余 6 条仍绿** ⇒ 判据精准非恒真；
`diff` 确认复原后文件与变异前**逐字节一致**。

### 3.4 非沙箱多轮实测（指令 4 要求：原生 Windows / 非 WorkBuddy 文件沙箱）

环境自证（每轮都打印）：`shim_in_env=false` · `fs_rmSync_wrapped=false` · `NODE_OPTIONS=[]`。

| 轮 | exit | Part C 断言 | runDir | profileEntriesBefore | exitCode | rows | 首行/末行 | seq 连续 | seal/organize 降级 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1（仅 Part A） | **12/12 全绿** | `boot-race-20261006T091844-0dde` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |
| 2 | 1（仅 Part A） | **12/12 全绿** | `boot-race-20261006T091923-0135` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |
| 3 | 1（仅 Part A） | **12/12 全绿** | `boot-race-20261006T092002-caa2` | **0** | 0 | 7 | meta.session / meta.seal | true | true / true |

- `profile_entries` 前后均 = **6654**（**零净增**）⇒连续多轮不因自身状态累积而改变被测条件。
- `legacy_boot_race_still_exists=yes` ⇒ **未依赖人工清空旧目录**即可全绿（硬要求直接满足）。
- **未复用旧 boot-race 证据**；每轮都是干净复现。

### 3.5 定性：结论 A（Harness fixed, product PASS）

按指令给定的两种口径，实测落在 **A**：

- 修harness 后 Part C **不再复现**（3/3 轮 12/12）；
- 且**基线对照**：在 pristine HEAD `680dab4`（缺陷原貌）上另跑一轮，Part C 也是 9/9 全绿
  ⇒ 更强的结论：**Part C 在本环境从未是产品缺陷**；历史 2/18 挂起只出现在带 fs-shim 的宿主上，
  且直接诱因是 harness 的批量 profile 删除。

⇒ **撤销 `STARTUP/PRE-SESSION HANG` 作为产品 defect 的定性。**
历史 2/18 记录**保留**，但标记为：`misdiagnosed due to crash-drill state reuse`。
**不重新登记 `PRODUCT STARTUP RELIABILITY DEFECT`**（结论 B 的前提不成立）。

---

## 4. Native Windows Release Gate（指令 5）

### 4.1 环境（硬断言：不得用 shim 环境做最终判定）

驱动脚本启动即断言；检测到 shim 会**拒绝继续**（exit 2），本轮实测：

```
node=v22.22.2 / npm=10.9.7
NODE_OPTIONS=[]            shim_injected=false
fs.rmSync_wrapped=false（"wrappedRmSync|toAbsPath" 探测）
```

> 落地踩坑（如实登记）：第一版驱动用 Node `spawnSync`，结果 **6 步全部 `exit=null`** ——
> 本机 `spawnSync`/`execFileSync` **带管道**时返回 `EBUSY`（pid=0/status=null/stdout=undefined），
> **静默失败**。若只看 `r.status` 会把「一步都没跑」读成「全 FAIL」；
> 它的 A/B 复核首版更糟：`rawUnchanged=true` 是**空断言**（没进程运行 ⇒ 什么都没变）。
> **对策**：改用 shell 重定向落盘再读文件（项目记忆已登记此坑，此处为第二次踩中）。
> 另：`.cmd` 驱动会被本机代码页破坏含中文的仓库路径（命令被拆成碎片），故一律用 Node/bash。

### 4.2 逐步结果（`D:/wb-gate3/`）

| 步骤 | exit | 耗时 | TEMP `ac-*` 前→后 |
|---|---|---|---|
| `npm ci`（按 lockfile） | **0** | 9s | 63879 → 63879 |
| `npm run typecheck` | **0** | 10s | 63879 → 63879 |
| `npm run build` | **0** | 11s | 63879 → 63879 |
| `npm test`（双车道） | **1** | **339s** | 63879 → **63879（增量 0）** |

- unit 车道：**45 文件 / 487 tests / 485 pass / 2 fail**
- headful 串行车道（`float-ui`）：**5/5 PASS**
- `npm test` 合计耗时 339s；四步合计约 369s
- **TEMP `ac-*` 全程增量 = 0** ⇒ T24/T25 的治本结论在当前 HEAD 成立

**收尾复跑（同环境，后跑）**：改动全部落盘后再独立复跑一次 unit 车道 = **484/487（3 fail）**
—— 比 `npm test` 多出一条 `票 07 · 轻量档`（见 §4.4 RC-KL-4）。
两次数字不同**不是**记录不一致，而是第三次失败本身是间歇性的；如实并列登记，不取更好看的那个。

### 4.4 收尾复跑新增的第三处 FAIL：`票 07 · 轻量档`（间歇，机制已定位）

改动全部落盘后**独立复跑一次 unit 车道**，得到 **484/487（3 fail）** —— 比 `npm test` 多一条：

```
not ok 票07 · 轻量档：视频关 / 长图关 / body 50MB + 降级声明（真实 run）
  error: 轻量档：采集子进程应正常退出，实际 exit=1
         [采集] 启动失败：page.goto: net::ERR_UNSAFE_PORT at http://127.0.0.1:5061/long-lab
```

- **机制已定位**：`fixture/server.js:1274` 用 `server.listen(0, '127.0.0.1')` 取**操作系统分配的临时端口**；
  本轮 OS恰好分配到 **5061**，而 **5060/5061 在 Chromium 受限端口表内**（SIP 端口）
  ⇒ 浏览器直接拒绝导航，`page.goto` 抛 `ERR_UNSAFE_PORT` ⇒ 子进程启动失败。
  实测对照：`5060 BLOCKED / 5061 BLOCKED / 5062 ok / 5100 ok / 5200 ok`。
- **属间歇性、且与本轮改动无关**：独占单跑 `video-budget` **连 4 轮，全部只失败标准档（403）**，
  轻量档（404）**4/4 未复现** ⇒ 取决于当轮 OS 分配到哪个端口。
- **不是**本轮引入：改动只涉及 `scripts/crash-drill*` 与 `package.json` 的 `test:unit` 清单，
  不触碰 `fixture/server.js` / `video-budget.test.ts` / 任何端口分配逻辑。
- **登记为 RC-KL-4**（见 §5），修法归属：让 `listen(0)` 之后**校验端口不在受限表内**，
  命中则重取 —— 属测试靶场健壮性，不涉产品。

### 4.5 三处 FAIL 的定性汇总（不因「历史上也是 flaky」自动豁免）

**FAIL-1：`verify-archive.test.ts` —「票19 增强（P1#1）：--out 把事实汇总写到指定路径」**

- 报错：`spawnSync C:\...\node.exe EBUSY`，栈在 `execFileSync`（`dist/tests/verify-archive.test.js:190`）。
- **最小复现（与本仓代码无关的裸探针，`node -e 'spawnSync(process.execPath, ["-e","1"])'`）**：
  连跑 3 次 **3/3 全部 `status=null, error=EBUSY, stdoutLen=0`** ⇒ **宿主级，非项目缺陷**。
- **进一步定位到具体变量**：`spawnSync(nodeExe, …)` 的 stdio 模式决定成败 ——
  `pipes ⇒ EBUSY`；`ignore ⇒ status=0`；`inherit ⇒ status=0`；
  `execFileSync(nodeExe) ⇒ EBUSY`。
  而 `taskkill.exe` 用 `spawnSync stdio:'pipe'` **可正常返回 0** ⇒ 结论精确到
  **「本机对 `node.exe` 的同步管道 spawn 失败」**，不是「所有 spawn 都失败」。

**FAIL-2：`video-budget.test.ts` — 标准档视频覆盖率 88.x% < 90%**

- **本工作树（已修harness）连跑 3 次：87.90% / 88.41% / 88.41%**（3/3 FAIL，**单独跑也不转绿**）。
- **pristine HEAD `680dab4` 基线（`git worktree` 另建 + 字节级同一 `node_modules` junction）连跑 3 次：
  88.20% / 88.73% / 88.70%（3/3 FAIL）**。
- 两组分布重合 ⇒ **既存缺陷，非本轮引入**（单变量对照：唯一变量 = 我的 harness 改动，不涉及 `video-budget`）。
- 与 PROGRESS §3.1 登记的 **R1-4 族**（宿主负载敏感）一致：本轮实测把它从「负载敏感 flake」
  **收紧为「在任何时序下都低于阈值」** —— 因为它连独占单跑都不过。这是**登记口径的更正**，见 §5 RC-KL-3。

**结论：三处 FAIL 均非本轮引入，且根因均已定位到具体变量，不是「历史上也是 flaky」的自动豁免。**
但它们**确实是 RC 上的未解释面** —— 故按诚实原则列为 `RC-KL-2` / `RC-KL-3` / `RC-KL-4`，不藏进「已知 flake」。

| 编号 | 判据 | 根因 | 本轮引入？ | 基线证据 |
|---|---|---|---|---|
| FAIL-1 | `verify-archive` P1#1 | 宿主级 `spawnSync(node.exe)` **管道** EBUSY | **否** | 裸 3 行探针 3/3 复现（不含本仓代码）；`stdio:'ignore'/'inherit'` 可通 |
| FAIL-2 | `video-budget` 标准档覆盖率 88.x% | 视频覆盖率稳定低于阈值 | **否** | 本工作树 3/3（87.90–88.41%）vs pristine `680dab4` 3/3（88.20–88.73%），分布重合 |
| FAIL-3 | `video-budget` 轻量档 `ERR_UNSAFE_PORT` | `listen(0)` 分配的临时端口命中 Chromium 受限端口表（5060/5061） | **否** | 独占单跑 4/4 只失败标准档，轻量档 4/4 未复现 ⇒ 间歇；改动不涉端口分配 |

---

## 5. Remaining Known Limitations（全部有 owner，无「无主缺陷」）

> **2026-10-06 晚间更新：RC-KL-1 已按用户裁定 Option B 修复并收口 ⇒ `RC-KL-1 = CLOSED`。**
> 详见 §5.1。其余三项分类**未变**（不得趁本轮顺手改分类）。

### 5.0 当前状态

| 编号 | 状态 | 依据 |
|---|---|---|
| **RC-KL-1** | ✅ **CLOSED** | 三态契约 + 四类回归 + 4/4 mutation + 独立审查 PASS WITH NON-BLOCKING NOTES + native gate新增 FAIL=0 + A/B 复核全绿。§5.1 |
| RC-KL-2 | open（环境级） | 宿主级 `spawnSync(node.exe)` 管道 EBUSY |
| RC-KL-3 | open（R1-4 族） | `video-budget` 覆盖率 |
| RC-KL-4 | open（间歇） | 靶场端口命中 Chromium 受限表 |
| ancillary ×4 | `unverified / nonblocking` | V1.1 coverage backlog，本轮不重开 |

### 5.1 RC-KL-1 修复（P-1 · 20s cap fail-open · Option B）

**根因**：`SessionBoot.emitRow` 返回 `boolean`，「已入缓冲（行必写、seq 待定）」与「被丢弃（永不写）」**都返回 true**；
`capture-child.emitRowWithSeq` 再压成 `number | null`。于是 `SnapshotCapture` 眼里的 `written == null`
同时意味着两件**语义相反**的事，而它只能**一律删 blob**。20s 首行门 cap 超时恰好制造前一种情形：
行进了 buffer ⇒ 截图被删 ⇒ 随后 `ensureSessionRow` 补写该行 ⇒ **dangling ref**。
与 `snapshot.ts` 旧注释「档案仍自洽，不会产生断链引用」**相反**。

**契约改动**（`emit` 三态，**由拥有 writer 状态知识的层给出**）：

| state | 语义 | seq | blob | 台账 |
|---|---|---|---|---|
| `written` | 已定序 | 必有 | 保留 | keep |
| `buffered` | **所有权已转给 writer** | **不携带**（不伪造） | **保留** | **keep**（不记 fail） |
| `dropped` | writer 明确未接受、无未来写入义务 | — | 可删 | fail（含 `reason`） |

- 落点：`src/timeline/session-boot.ts` 新增 `RowSubmitResult` + `submitRow()`；`emitRow()` **保留原 `boolean` 形状不动**（避免既有 consumer silent change）。
- `src/capture/snapshot.ts`：`SnapshotSink.emit` 返回类型改三态；**只有 `dropped` 才删 blob / 记 fail**；台账 `seq: written ?? undefined`（不伪造 0）。
- `src/capture/capture-child.ts`：新增 `emitRowWithOutcome`（快照通道用）；`emitRowWithSeq` 保留给 download/net/console/storage。
- **schema / 时间线行结构 / blob 命名 / `src/organize/**` / `docs/` 全部零改动**（实测 `git status` 核对）。
- **cap 本身未放松**：仍 20s（`FIRST_ROW_GATE_WAIT_CAP_MS = 20_000` 未改）；新增 `firstRowGateWaitCapMs` **仅作内部构造注入点**供回归在秒级复现该路径。

**回归** `tests/p1-emit-contract.test.ts`（5/5）：A immediate written · B buffered then flushed · **C 20s cap 超时（杀死旧实现的那一条）** · D true dropped（防「一律保留blob」）· ★ 自证「旧语义确实产生 dangling」。
**4/4 mutation 全杀**：M1 buffered→dropped 谎报（杀 B、C）· M2 snapshot 恢复 `非written即删图`（杀 B、C、自证）· M3 dropped→buffered 谎报（杀 D）· M4 禁用 buffer flush（杀 B、C、自证）。每组均逐字节复原并 `diff` 确认。

**独立审查**：`.scratch/v1-implementation/p1-option-b-review-2026-10-06.md` = **PASS WITH NON-BLOCKING NOTES**（0 BLOCK / 4 NOTE）。
采纳的 NOTE：① 注释原把「buffered 后必写」写成绝对化断言，**漏了 P1 例外**（writer 先被封口 ⇒ 丢整个 buffer）⇒ 已改为**明示两条例外 + 限定「本契约只保证不得删 blob」**；② `download.record` 注释原写「不带 blob 引用」**对 net 不成立**（`net.body` 带 ref）⇒ 已改为精确理由（两个通道都不删 blob，故无需区分；并写明「若将来加删 blob 逻辑必须同步切三态」）；③ `snapshot-settlement` 的 stub 仍在自拼三态、绕过生产 `submitRow` ⇒ 已改为直接调用 `submitRow`（此前 M1 变异杀不掉正是此因，已实测验证）。
未采纳：④ 2 个 pre-existing 失败（RC-KL-2 / RC-KL-3）—— 已用基线对照证伪与本轮无关，**分类不得偷改**。

**生产路径直接复验**（`.scratch/probe-p1-fixed.cjs`）：同一「cap 超时 + 迟到首行门」场景，
`rows = 1:meta.session, 2:snap.mark, 3:meta.seal`、`emit outcomes = [{"state":"buffered"}]`、**`dangling = 0`**、`kept=1 / fail=0`
⇒ 修复前该场景实测 `dangling=1` + 误记 fail。

**修复后 native gate**（`D:/wb-gate3/p1-gate/`）：`typecheck` EXIT=0 · `build` EXIT=0 · `npm test` EXIT=1（**unit 492 tests / 490 pass / 2 fail**+ headful **5/5**，302s）· `crash-drill` EXIT=1（**仅 Part A taskkill = RC-KL-2**；Part C **12/12 全绿**）。TEMP `ac-*` 全程增量 **0**（63887 → 63887）。
⇒ **本轮新增 FAIL = 0**（2 处 unit 失败与 RC closure 记录的 RC-KL-2 / RC-KL-3 **完全同一**，分类未动）。

**A/B 机器侧复核**（不重做真人操作、不改历史 run）：两 run 六项 verifier **全 exit 0**、机器 FAIL=0、双轨明文命中 0、**悬空 = 0**；
raw 聚合哈希前后一致（A 52 文件 `54c38b71…`、B 25 文件 `3561f23c…`）；`analysis/` 未被重写；**人工区逐字保留**（A `- [x] PASS`、B `- [x] DEGRADED` 含写明去向）；TEMP `ac-*` 增量 **0**。

### RC 判据逐条核对

| 判据 | 状态 | 证据 |
|---|---|---|
| 20/20 V1 acceptance 状态保持 | ✅ | §1.2；A/B 复核未改任何 PASS/DEGRADED |
| T24/T25 post-acceptance hardening 审查成立 | ✅ | PASS WITH NON-BLOCKING NOTES，0 BLOCK |
| Repo Relay 与 GitHub HEAD 同步 | ✅ | `680dab4` == `origin/master`，0/0 |
| native Windows release gate 无未解释 FAIL | ⚠️ **有条件** | 2 处 FAIL 均已定位根因 + 基线对照证伪非本轮引入；仍作为 KL 公开登记 |
| crash-drill Part C harness 缺陷关闭并重新定性 | ✅ | §3，结论 A |
| current HEAD 对正式 A/B 的机器复核 PASS | ✅ | §6 |
| TEMP 泄漏 = 0 | ✅ | 增量 0（存量未清，见 §6待拍板） |
| 没有新的安全明文逃逸 | ✅ | A/B 双轨命中 0；evidence `E.no-raw-pointers` / `G.redaction-completeness` 全 PASS |
| 所有剩余事项均归为 Known Limitation / V1.1 | ✅ | 见下|

### RC Known Limitations

| 编号 | 内容 | owner / 去向 |
|---|---|---|
| **RC-KL-1** | **P-1 20s cap fail-open**：cap 超时 → writer 未封口 → 行入缓冲 → `sink.emit` 得 `seq=null` → 删图记 fail → 缓冲行随后被补写 ⇒ **断链引用被重建**（探针实证 `dangling=[{seq:2,file:'blobs/shot/snap-00001-v.png'}]`）。与 `snapshot.ts:236-241` 注释「不会产生断链引用」**相反**。**正式 run 从未触发**（首行 1–2s 内落盘）。**不允许**用「20s 改 60s」掩盖 | **HITL 待拍板**：Option A（RC 接受，v1.0 前修）/ Option B（RC 前修 `SnapshotSink.emit` 三态语义）。详见 §7 |
| **RC-KL-2** | **宿主级 `spawnSync(node.exe)` 管道 EBUSY**：连带 `verify-archive` 1 条 FAIL + `crash-drill` Part A 的 `taskkill` 调用退回 fallback。裸探针 3/3 复现；`stdio:'ignore'/'inherit'` 可绕过 | **环境级**，非产品缺陷。产品侧零改动可绕（改stdio 模式即可），但属测试基础设施改造，另开小票 |
| **RC-KL-3** | **`video-budget` 标准档覆盖率 88.x%（阈值 90%）**：本轮实测**独占单跑亦3/3 FAIL**（87.90–88.41%），基线同 ⇒ 口径由「负载敏感 flake」**收紧**为「稳定低于阈值」 | **R1-4 族**，owner = 票 19 线。待决：要么补真实余量（重标阈值走 ADR / 改编码参数），要么如实下调阈值。**不得**继续记为 flake |
| **RC-KL-4** | **靶场端口命中 Chromium 受限端口表**：`fixture/server.js:1274` 用 `listen(0)` 取 OS 临时端口；本轮分配到 **5061**（5060/5061 在受限表内）⇒ `page.goto` 抛 `ERR_UNSAFE_PORT` ⇒ 采集子进程启动失败、`票 07 · 轻量档` FAIL。独占单跑 4/4 未复现 ⇒ **间歇** | **测试靶场健壮性**，不涉产品。修法 = `listen(0)` 之后校验端口不在受限表内、命中则重取 |
| **ancillary ×4** | cross-domain iframe · WS/SSE 帧级 · multi-run 补漏 · 多标签归属 —— 票 20 已正式登记 `unverified / nonblocking` | **V1.1 coverage backlog**，本轮**不重开**（指令 8） |

**A2-NOTE-1 / N-3** 两项票 20 遗留 HITL 契约议题**保持原状**，本轮未扩大处理。

---

## 6. A / B reverify（指令 6）

复用既有正式 run，**不重做真人操作、不修改历史 run**。全部在非沙箱原生环境执行。

| 硬要求 | Run A `run-2026-10-06T000407-fb24` | Run B `run-2026-09-27T060534-89c3` |
|---|---|---|
| `verify:archive` | **exit 0 · PASS**（10/10；seq 自 1 连续至 **145**） | **exit 0 · PASS** |
| `verify:sensitive` | **exit 0 · PASS**（① B 类 34 文件命中 **0**；② raw 26 文件命中 **0**） | **exit 0 · PASS**（① 21 文件 **0**；② 11 文件 **0**） |
| `verify:evidence` | **exit 0 · PASS**（七清单可达，**悬空 = 0**） | **exit 0 · PASS**（**悬空 = 0**） |
| `verify:sample` | **exit 0** | **exit 0** |
| `verify:report` | **exit 0** | **exit 0** |
| `verify:v1` | **exit 0 · 机器 FAIL 计数 = 0** | **exit 0 · 机器 FAIL 计数 = 0** |
| **raw 不改** | 52 文件，聚合 sha256 `54c38b71…` 前后**完全一致** | 25 文件，`3561f23c…` **完全一致** |
| `analysis/` 未被重写 | 54 文件 `c0e1586d…` **一致** | 31 文件 `765735e3…` **一致** |
| TEMP `ac-*` 增量 | **0**（63886 → 63886） | **0**（63886 → 63886） |
| 既有人工 section 未被覆盖 | **保留**（含 `- [x] PASS`、`11/11 项人工标准 PASS，0 FAIL，0 DEGRADED`） | **保留**（含 `- [x] DEGRADED`、`10 项 PASS、1 项 DEGRADED（§14-⑧）、0 FAIL`） |
| 原 PASS/DEGRADED 事实未被伪改 | **PASS 保持** | **DEGRADED 保持** |

⇒ **当前 HEAD 的 verifier / ownership / temp 生命周期修改没有使正式 acceptance evidence 失效。**

**如实附注**：A 的 `report.md` 页脚仍写着
`STARTUP/PRE-SESSION HANG owner = 恢复半边票 02 / 根因半边NO EXISTING OWNER`。
本轮已把该定性的**产品侧**撤销（§3.5），但**刻意不回改历史 run 内的文字** ——
改它就等于篡改验收档案。页脚文字与本记录的差异**在此显式声明**，由读者以本记录为准。

---

## 7. 待主会话拍板事项（不自行决定）

| # | 事项 | 选项 |
|---|---|---|
| 1 | **RC-KL-1（P-1 20s cap fail-open）** | **Option A** —— 先打 `v1.0.0-rc1`，v1.0 前做最小契约修复（已知限制随包发布）<br>**Option B** —— RC 前修：把 `SnapshotSink.emit` 结果语义改为可区分「已写盘/ 已缓冲且保证写盘 / 已丢弃」，消除「buffered but treated as failed」⇒ 删除 blob + 后续 dangling ref。**改契约须主会话批准** |
| 2 | **GitHub repository description** | 改为与当前事实一致的简短描述（§2建议文案）。本轮**未自行修改** |
| 3 | **宿主 TEMP 63,879 个 `ac-*` 历史存量** | 是否清理（破坏性操作，须显式授权）。本轮**只测增量 = 0，未动存量** |
| 4 | **是否打 `v1.0.0-rc1`** | 本轮**不自动创建 tag/release**，等最终拍板 |
| 5 | **RC-KL-3（video-budget）** | 补余量（改编码/重标阈值走 ADR）vs 如实下调阈值 —— 需明确授权 |

---

## 8. 本轮改动清单（未提交 / 未推送）

| 文件 | 性质 | 说明 |
|---|---|---|
| `scripts/crash-drill-paths.js` | **新增** | 一次性 run/profile 命名接缝（纯脚手架） |
| `scripts/crash-drill.js` | 修改 | Part A/B/C 改唯一 run 名；Part C 记录 profile 隔离事实 + 3 条 harness 自检；不再整目录 `rmSync(ROOT)`。**产品代码零改动** |
| `tests/crash-drill-harness.test.ts` | **新增** | harness 隔离性回归锁（7 用例，含非真空性反例） |
| `package.json` | 修改 | `test:unit` 清单补`temp-dir.test.js`（T24 漏登记）+ `crash-drill-harness.test.js` |
| `.agent/CURRENT.md` | 修改 | State → `V1_RC_CLOSURE`、HEAD 纠正、Resume 指向本文件 |
| `README.md` / `PROGRESS.md` | 修改 | factual sync：HEAD、测试数字、T24/T25 身份、Part C 重新定性 |

**Git 状态**：本地 `HEAD` 仍 = `680dab4`，**本轮改动全部未提交、未推送**（按纪律：commit 可做，push 须用户显式授权）。

**实测数字备查**：unit **485/487**（45 文件）· headful **5/5** · crash-drill PartC **12/12 ×3** ·
Part A/B **15/15 · 16/16** · harness 回归 **7/7** · TEMP `ac-*` 增量 **0** · profile 净增 **0**。