# V1 实现进度与隐患交接（/implement 流水线）

> 生成于 2026-09-13。来源：`.scratch/v1-implementation/tickets.md`（20 张 tracer-bullet 票）+ `spec.md`。
> 纪律：每票「子代理 /implement → **新**子代理独立双轴审核」；审核三档 PASS / PASS WITH NOTES / BLOCK；**BLOCK 后修复必须新开干净子代理复审**。全部提交**仅本地**，本次为止未推送。
>
> **⚠️ 2026-09-13 稳定化恢复记录：`STABILIZATION GATE` 由 FAIL 转 **PASS**。** 三票已按最小重开集收口（03 `82f5689` / 05 `4e09c25` / 06 `a97d18a`），详见 [`STABILIZATION-AUDIT.md`](./STABILIZATION-AUDIT.md)。该轮已就地更正本文件 §1 的「领先提交数」与 §3.1 的三处归因。

---

## 1. 进度总览

| 指标 | 值 |
|---|---|
| 已闭合票（实现 + 独立审核通过） | **16 / 20** |
| 未开工票 | 4（16、18、19、20） |
| 本地领先 `origin/master` | 收口时点见 git log（票 17 `cb95e58`+`6fbcffd`、closure docs `e793af2`；推送按用户「按进度推进」口径另行核实） |
| 当前门禁 | `npm run typecheck` PASS · `npm test` **333/333**（票 17 补锁后主会话独立复跑实测）· `node scripts/crash-drill.js` ALL PASS（票 11 后未触及崩溃安全网，沿用票 11 结论） |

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
| 15 B 类脱敏（export-time redaction） | `c9c106a` | PASS WITH NOTES（波②；独立审查 5 组变异命中；介质矩阵诚实性经逐字段审计核实） |
| 17 覆盖报告与补漏合并 | `cb95e58` → `6fbcffd` | PASS WITH NOTES（独立审查 12/12 bullet 全映射、5 项「定案 vs 原型」裁定逐句核实为真、9 组变异＝6 杀 + 3 真空；3 处测试真空由 `6fbcffd` 就地补锁并三组变异自证；**B 序先于 16**，见 §1.3） |

### 1.2 未开工票及其依赖

```
16 证据包 ← 15✓ 13✓ 14✓ 17✓        （可立即开工；对完整七清单做 assertEvidenceReachable）
17 覆盖报告 ← 12✓ 13✓              （已闭合 `cb95e58`+`6fbcffd`）
18 外发包装配 ← 02✓ 07✓ 09✓ 10✓ 11✓ 16 17✓
19 验收 harness verify:v1 ← 18
20 V1 端到端验收与人工核验 ← 19
```

**前沿**：16（唯一）。**收敛点**：19（机器核验总入口）、20（端到端验收 + 人工核验）。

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
| console「裸随机串」 | 无键名锚定的随机串（`console.log('REALSECRET')`）不被识别为秘密 | **已收口为边界（票 11 `106cc09`）**：工单 13 Answer ② 的高置信值形态**不含**裸随机串（强拦必误伤订单号/UUID/时间戳，票面误伤率约束优先）→ 统一引擎**刻意不拦**，登记为既有边界而非缺口（suppress.ts 头注释 + console.ts + schema 追记 ⑤ 三处如实）。原「票 11 完整规则引擎收口」措辞与实现口径的张力已按独立审查 C4 裁定改写本行 |
| `suggestedFilenameRedacted` 产出时机 | 票 10 在 **capture 期**产出预览，而 schema/CONTEXT 明写 **organize 期为权威产出点**；原型 `build-evidence.js` 会**优先取 raw 值**，弱掩码可能直达 B 类 | **票 15/16 必须权威覆盖** |
| 票 05 N1/N2 | 收尾抢占时挂起快照候选**零留痕**（复现 3/3）；`decisions.length === kept+skipped+failed` 不成立（两条 fail 路径未 `this.failed++`） | **审计改判（2026-09-13）**：**05 REOPEN**（先修 owner）；08 在 05 修复版之上实现，完成后 RETEST。N1 精确定位 = `snapshot.ts:346-349`（`page.on('close')` 丢弃 `ps.pending` 且不写决策）；N2 = `:435` / `:453` 两处 `recordDecision` 未配套计数 |
| `verify:archive --out` | 参数被**静默忽略**（只取首个非 `--` 参数） | 票 19 |
| 收尾接线缺自动化回归 | `capture-child` 的门序/丢弃计数仅由**手工** `crash-drill` 覆盖，未进 `npm test` | 票 19 |
| degrade 码双份来源 | `src/timeline/repair.ts` 与 `src/capture/degrade.ts` 各有一份 `session.*` 码字符串 | 票 19（集中化） |
| 测试探针盲区 | 删掉 `display:none` 剪枝**不会**让测试失败（探针只查带 name 的控件、不查文本块） | **审计已实证（2026-09-13）**：变异注入后结构树确实漏出隐藏区（控件+文本），但测试**仍 13/13 全过**。性质 = **测试缺陷**（生产剪枝本身正确），owner = **票 06 RETEST**（补文本块反向 fixture + 变异自检）→ **已收口（2026-09-13 票 06 测试补强）**：fixture 加纯文本哨兵 `ST-HIDDEN-TEXT-SENTINEL-DO-NOT-LEAK`（`#st-hidden-zone` 内、无控件包裹），判据改整文档字节级泄漏检查 + 阳性对照；**独立复核自跑变异三态**（正常 13/13 → 剪枝失效 11 pass/2 fail 且失败点即新哨兵 → 复原 13/13），PASS WITH NON-BLOCKING NOTES |
| `path` 唯一性 | `target.path` 对无 id 的多同类兄弟**不保证唯一**，反转后 `querySelector` 可能命中错误元素 | **审计改判（2026-09-13）**：owner = **票 03**（`inject-script.ts pathOf` 不产出 `:nth-of-type(N)`），非票 11 —— 对齐链在消费期才需要消歧，而消歧信息在采集期就未被记录，**11 无法补救**。已实测复现 → **03 REOPEN** |
| `target.path` 深链未锚定（**独立审核新发现，2026-09-13**） | 链在触及 `id`/`body`/`html` 锚点**之前**已达 `≤5 层` 封顶 → path 不锚定文档根，跨子树同形链仍可能命中同名同类的**另一个**元素（实测：两棵同形深链各含 `span.leaf`，点第二个命中第一个） | **本票不修，如实登记**：属 `≤5 层` 冻结方言的既有边界，修法须动冻结方言（提层数上限 / 引入 `pathTrunc` 式不可回环标注）→ 需 HITL 走 ADR。已登记于 schema CHANGELOG 2026-09-13 追记 ②；票 11 对齐链消费 path 时须把「未锚定」视为可空/待消歧信号 |
| `void this.fireNow(...)` 无 rejection 处理（**05 独立复核新发现**） | `snapshot.ts` 手动保存 / submit-before 经 `fireNow` 进入 `fireSnapshot`；若 `sink.emit` → `writer.append`（appendFileSync）抛错（时间线 I/O 失败），该次手动保存既无终局留痕，又可能产生 unhandled rejection（复核实测：`decisions=0 / unhandledRejections=1`） | ~~归票 08 收口~~ → **已收口（票 08 `015a801`）**：`fireSnapshot` 内 `sink.emit` try/catch → fail 终局 + 孤儿文件清理；`fireNow` 整体 try/catch + `settled` 守卫兜底。回归：`snapshot-result-protection.test.ts` 残留①/①b（恰一条 fail、无 unhandledRejection、台账对账）；审查变异 M4 证伪成功 |
| `handleManualSave` 兜底静默返回（**05 独立复核新发现**） | 仅剩的 state 已关闭时（`:433-440`）静默 return；`fireNow` 的 `ps.closed` 早期返回（`:561-565`）同理 → 手动保存可无留痕丢弃 | ~~归票 08 收口~~ → **已收口（票 08 `015a801`）**：两处均改如实记 fail 决策（既有词汇，不新增状态种类）；回归：残留②/②b/②c。`fireNow` 的 `!isActivePage` 早期返回是**17 定案的有意行为**（快照/截图只拍活动页），**非缺陷**，保持未动（removed-lines 核对） |
| 真实 run 对账断言的敏感面（**05 独立复核新发现**） | ①⑬ 对账断言（`decisions.length === kept+skipped+failed`）本身是**无条件检查**，但若样本 run 的 `failed=0`，则「丢弃 `failed++`」这类变异在该样本上不可观测（聚焦用例仍可捕获，复核实测：变异下聚焦件 10/1 pass-fail、触发件 18/18 未失败） | 归**票 19**（断言强度）：补一条含 `fail` 的真实 run 样本或合成夹具，使对账断言对计数漂移敏感 |
| 环境 flake | 密集 headful 后 `crash-drill` Part C 偶发失败、随机端口撞 Chromium 禁端口、偶见 `exit=3221226505` | **首次失败先重跑确认**，勿当缺陷 |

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
| 1 | 抑制器抛错 = 该行/该 blob 不落盘（**fail-closed**，「原值永不落盘」红线在结构上成立、无 fail-open 路径），但异常沿 emit 链上抛可能击穿采集会话、无测试覆盖、无 degrade 码 | **票 19**：补失败语义测试 + 登记口径（如需 degrade 码须走 14 码表语义，不得擅自加码） |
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
npm test                                # 全量测试（333 项，含多次 headful，约 80s）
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
> **✅ 2026-09-14 主线推进：票 16/17 开工前门 + 票 17 闭合**。开工前门 = POST-MERGE REVIEW CLOSURE PASS + PRODUCTION INTEGRATION SMOKE PASS + 依赖判定 B（§1.3）；随后票 17 单票推进（B 序第一票）`cb95e58` 实现 + 独立审查 PASS WITH NOTES + `6fbcffd` 补锁（M7/M8/M9 测试真空，三组变异自证）→ **16 / 20 票闭合**。

1. **票 16（证据包）为当前唯一前沿**（B 序第二票，§1.3）。必读：工单 14 八条定案 + ADR-0003 三判据（自包含 / `evidence` 双写 / 两跳可达）+ 50MB 软上限 + `assertEvidenceReachable` 七类检查配反向用例。**三条强制接缝**：§3.1.5 NOTE 1（`submit.fields` pair-aware 键名规则，`redaction.ts:259` 已预留接缝注释）+ NOTE 2（fixture 必含 capture 期预指纹值）+ `suggestedFilenameRedacted` 权威覆盖（capture 期 preview 在 `download.ts:709`，organize 期权威产出须覆盖之，`organize-cli.ts:808` 附近为落点）+ rulesFingerprint 同源兑现。零悬空引用是硬判据（**不得再现 Audit 已发现的「analysis 说有证据 → ref 指向不能外发的 raw」回归**）。
2. 之后 18 ← 16 17；票 19 是机器核验总入口（已吸收票 08/11/12/13/14/15 的 NOTE 去向，票 17 §3.1.6 新增 M7/M8/M9 已就地收口、注 6/7/8 待评估），票 20 是 V1 端到端验收（含真人 run 与人工核验，**HITL 拍板归用户**）。

**实测吞吐 ≈ 2.2 小时/票**（17 票 / 约 37 小时，含每票独立审核与 BLOCK 修复回合；13/14 并行波实际节省约 1 个票时）。余 4 票按此速率约需 9 小时（票 16 因证据包面宽可能略高）。

**所有工单均未标记 resolved**——按既定纪律，HITL 拍板权归用户。
