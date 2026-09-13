# V1 实现进度与隐患交接（/implement 流水线）

> 生成于 2026-09-13。来源：`.scratch/v1-implementation/tickets.md`（20 张 tracer-bullet 票）+ `spec.md`。
> 纪律：每票「子代理 /implement → **新**子代理独立双轴审核」；审核三档 PASS / PASS WITH NOTES / BLOCK；**BLOCK 后修复必须新开干净子代理复审**。全部提交**仅本地**，本次为止未推送。
>
> **⚠️ 2026-09-13 稳定化恢复记录：`STABILIZATION GATE` 由 FAIL 转 **PASS**。** 三票已按最小重开集收口（03 `82f5689` / 05 `4e09c25` / 06 `a97d18a`），详见 [`STABILIZATION-AUDIT.md`](./STABILIZATION-AUDIT.md)。该轮已就地更正本文件 §1 的「领先提交数」与 §3.1 的三处归因。

---

## 1. 进度总览

| 指标 | 值 |
|---|---|
| 已闭合票（实现 + 独立审核通过） | **9 / 20** |
| 未开工票 | 11（08、11–20） |
| 本地领先 `origin/master` | 1 个提交（`origin/master = ca00781`，本地 `HEAD = 8c24696`；审计时实测，取代原文的「16 个提交」） |
| 当前门禁 | `npm run typecheck` PASS · `npm test` **198/198** · `node scripts/crash-drill.js` ALL PASS（恢复链落地后实测） |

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
| 09 Console 与 Storage 通道 | `76af73b` → `1cb72ec` | **BLOCK** → 修复 → **PASS** |
| 10 下载行为记录 | `b76334a` | PASS WITH NOTES |

### 1.2 未开工票及其依赖

```
08 结果态快照保护 ← 05✓ 04✓        （可立即开工）
11 capture-time 阻断 ← 04✓ 09✓ 10✓ （可立即开工）
12 整理骨架与 M1/M2 ← 03✓ 06✓
13 M3 流程 ← 12 08
14 M4 接口 ← 12 04✓
15 B 类脱敏 ← 12 11
16 证据包 ← 15 13 14
17 覆盖报告 ← 12 13
18 外发包装配 ← 02✓ 07✓ 09✓ 10✓ 11 16 17
19 验收 harness verify:v1 ← 18
20 V1 端到端验收与人工核验 ← 19
```

**前沿**：08、11（均无阻塞）。**收敛点**：19（机器核验总入口）、20（端到端验收 + 人工核验）。

---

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

**共同点**：7 项全部是「子代理自评 PASS、独立审核挖出」。**审核方改 `dist/` 编译产物做变异测试、确认断言真的会 FAIL，是本流水线唯一持续有效的护栏。**

---

## 3. 隐患与遗留风险（**尚未消除**）

### 3.1 已登记的口径缺口（不影响当前判据，但须后续票收口）

| 项 | 内容 | 去向 |
|---|---|---|
| 真实站点未取证 | 视频/长图/WS/SSE/多标签/跨域 iframe 等样本**全部来自本地靶场**，未在真实公网或内网业务站点验证 | 内网适配（独立后续 effort）；spec §8 已登记 |
| `video.seg-full` 2.5× 余量 | 上界断言按**当前靶场标定**，注入小阈值下"码率跳变"实测 **8.6×**；生产受 60s 硬上限保护，但余量非普适不变量 | 补一条"低码率→高码率跳变"合成用例 |
| `net.quota` | 曾无产出方，票 07 修复已补；`disk.low-water` 是 14 码中**唯一有意不产出**者（判据⑩） | 已闭环 / 无需处理 |
| console「裸随机串」 | 无键名锚定的随机串（`console.log('REALSECRET')`）不被识别为秘密 | 票 11 完整规则引擎（已双处登记） |
| `suggestedFilenameRedacted` 产出时机 | 票 10 在 **capture 期**产出预览，而 schema/CONTEXT 明写 **organize 期为权威产出点**；原型 `build-evidence.js` 会**优先取 raw 值**，弱掩码可能直达 B 类 | **票 15/16 必须权威覆盖** |
| 票 05 N1/N2 | 收尾抢占时挂起快照候选**零留痕**（复现 3/3）；`decisions.length === kept+skipped+failed` 不成立（两条 fail 路径未 `this.failed++`） | **审计改判（2026-09-13）**：**05 REOPEN**（先修 owner）；08 在 05 修复版之上实现，完成后 RETEST。N1 精确定位 = `snapshot.ts:346-349`（`page.on('close')` 丢弃 `ps.pending` 且不写决策）；N2 = `:435` / `:453` 两处 `recordDecision` 未配套计数 |
| `verify:archive --out` | 参数被**静默忽略**（只取首个非 `--` 参数） | 票 19 |
| 收尾接线缺自动化回归 | `capture-child` 的门序/丢弃计数仅由**手工** `crash-drill` 覆盖，未进 `npm test` | 票 19 |
| degrade 码双份来源 | `src/timeline/repair.ts` 与 `src/capture/degrade.ts` 各有一份 `session.*` 码字符串 | 票 19（集中化） |
| 测试探针盲区 | 删掉 `display:none` 剪枝**不会**让测试失败（探针只查带 name 的控件、不查文本块） | **审计已实证（2026-09-13）**：变异注入后结构树确实漏出隐藏区（控件+文本），但测试**仍 13/13 全过**。性质 = **测试缺陷**（生产剪枝本身正确），owner = **票 06 RETEST**（补文本块反向 fixture + 变异自检）→ **已收口（2026-09-13 票 06 测试补强）**：fixture 加纯文本哨兵 `ST-HIDDEN-TEXT-SENTINEL-DO-NOT-LEAK`（`#st-hidden-zone` 内、无控件包裹），判据改整文档字节级泄漏检查 + 阳性对照；**独立复核自跑变异三态**（正常 13/13 → 剪枝失效 11 pass/2 fail 且失败点即新哨兵 → 复原 13/13），PASS WITH NON-BLOCKING NOTES |
| `path` 唯一性 | `target.path` 对无 id 的多同类兄弟**不保证唯一**，反转后 `querySelector` 可能命中错误元素 | **审计改判（2026-09-13）**：owner = **票 03**（`inject-script.ts pathOf` 不产出 `:nth-of-type(N)`），非票 11 —— 对齐链在消费期才需要消歧，而消歧信息在采集期就未被记录，**11 无法补救**。已实测复现 → **03 REOPEN** |
| `target.path` 深链未锚定（**独立审核新发现，2026-09-13**） | 链在触及 `id`/`body`/`html` 锚点**之前**已达 `≤5 层` 封顶 → path 不锚定文档根，跨子树同形链仍可能命中同名同类的**另一个**元素（实测：两棵同形深链各含 `span.leaf`，点第二个命中第一个） | **本票不修，如实登记**：属 `≤5 层` 冻结方言的既有边界，修法须动冻结方言（提层数上限 / 引入 `pathTrunc` 式不可回环标注）→ 需 HITL 走 ADR。已登记于 schema CHANGELOG 2026-09-13 追记 ②；票 11 对齐链消费 path 时须把「未锚定」视为可空/待消歧信号 |
| `void this.fireNow(...)` 无 rejection 处理（**05 独立复核新发现**） | `snapshot.ts` 手动保存 / submit-before 经 `fireNow` 进入 `fireSnapshot`；若 `sink.emit` → `writer.append`（appendFileSync）抛错（时间线 I/O 失败），该次手动保存既无终局留痕，又可能产生 unhandled rejection（复核实测：`decisions=0 / unhandledRejections=1`） | **不在本轮 05 修复范围**（非 `ps.pending` 台账候选）。归**票 08**（同源 `snapshot.ts`）收口：给 `fireNow` 调用点补 rejection 处理 + 终局留痕；低级严重度（需时间线 I/O 失败） |
| `handleManualSave` 兜底静默返回（**05 独立复核新发现**） | 仅剩的 state 已关闭时（`:433-440`）静默 return；`fireNow` 的 `ps.closed` 早期返回（`:561-565`）同理 → 手动保存可无留痕丢弃 | **不在本轮 05 修复范围**，归**票 08**。**注意**：`fireNow` 的 `!isActivePage` 早期返回是**17 定案的有意行为**（快照/截图只拍活动页），**非缺陷**，勿误判 |
| 真实 run 对账断言的敏感面（**05 独立复核新发现**） | ①⑬ 对账断言（`decisions.length === kept+skipped+failed`）本身是**无条件检查**，但若样本 run 的 `failed=0`，则「丢弃 `failed++`」这类变异在该样本上不可观测（聚焦用例仍可捕获，复核实测：变异下聚焦件 10/1 pass-fail、触发件 18/18 未失败） | 归**票 19**（断言强度）：补一条含 `fail` 的真实 run 样本或合成夹具，使对账断言对计数漂移敏感 |
| 环境 flake | 密集 headful 后 `crash-drill` Part C 偶发失败、随机端口撞 Chromium 禁端口、偶见 `exit=3221226505` | **首次失败先重跑确认**，勿当缺陷 |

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
npm test                                # 全量测试（186 项，含多次 headful，约 80s）
node scripts/crash-drill.js             # 崩溃安全网实测（含真 taskkill，单独跑）
npm run demo -- --out <临时目录>         # 端到端一次 run
npm run verify:archive -- <run 绝对路径>  # 档案完整性核验
```

`out/` 下存有历史 run（含原型期与本次各票真实 run）供人工比对；`profile/`、`out/`、`dist/`、`node_modules/` 均已 ignore。

---

## 5. 下一步

> **✅ 2026-09-13 恢复链已完成：`STABILIZATION GATE = PASS`。** 执行序与存证（权威版本见 [`STABILIZATION-AUDIT.md`](./STABILIZATION-AUDIT.md) §H.3）：
> `① Audit checkpoint（3e723a9）→ ② REOPEN 03（82f5689）→ ③ REOPEN 05（4e09c25）→ ④ RETEST 06（a97d18a，测试侧、src/ 零改动）→ ⑤ 受影响已完成票回归（198/198 · crash-drill ALL PASS · smoke · verify:archive PASS）→ ⑥ 新开干净验证子代理重跑完整 Gate → PASS`。
> 每票修复均由**未参与修复的独立子代理**审核，三票结论均 PASS WITH NON-BLOCKING NOTES；各票审核新发现已登记去向（owner=08 / 11 / 19），未混入本轮范围。
> 未 implementation 的 **08 / 11 / 12 / 14 = `dependency-sensitive future ticket`**（不是 RETEST）：实现时须消费修复后的 03/05 语义并补相应 regression coverage。
> **下一张 = 08**（结果态快照保护），须在 05 修复后的账本语义之上实现。

1. **票 08**（结果态快照保护）+ 折入票 05 的 N1/N2 —— 前沿无阻塞。
2. **票 11**（capture-time 完整规则引擎）—— 前沿无阻塞；须吸收票 09/10 的窄规则最小实现。
3. 之后按 §1.2 依赖图推进；票 19 是机器核验总入口，票 20 是 V1 端到端验收（含真人 run 与人工核验，**HITL 拍板归用户**）。

**实测吞吐 ≈ 2.2 小时/票**（9 票 / 20 小时，含每票独立审核与 BLOCK 修复回合）。余 11 票按此速率约需 24 小时。

**所有工单均未标记 resolved**——按既定纪律，HITL 拍板权归用户。
