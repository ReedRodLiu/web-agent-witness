# 08 操作-网络-页面变化关联模型

Type: grilling
Status: resolved
Blocked by: 01, 02, 04

## Question

如何让外部 AI 能从档案中重放出"**用户点击查询 → 发起请求 → 返回结果 → 表格变化**"这样的因果链（§5.7、§7.5），同时**不臆测业务含义**？

需要定案的子问题：

1. 关联模型：时间线统一时钟下，如何把网络请求**归因**到触发它的用户操作（时间窗启发式？操作上下文？）——归因粒度与可靠性边界？
2. 反向关联：一次 DOM / 页面变化能否归因到刚返回的某条请求（响应到达 → 变化窗口）？不可靠时如何降级（只并列时间线、不做因果断言）？
3. 数据落地：关联关系写在哪个文件 / 字段（时间线索引？独立关联表？），Schema 层面如何表达"候选因果"与"已确认因果"的区分（§7.5 不得臆测接口用途的约束）？
4. WebSocket 推送引起的页面变化（若有）与用户操作无关，如何标注以免误归因。

## 参与方式

本工单为 HITL grilling：Agent 先在 01/02/04 定案产物上构建关联模型草案，用公开站点采集的真实样本演示归因效果，与用户对齐"关联到什么置信度就写什么"的边界。

## 产出

- 关联模型设计定案（归因规则 + 落地方案）；
- 真实样本上的归因效果样例与准确率观察。

## Comments

- 2026-09-06 (WorkBuddy): 认领本工单。前置 01/02/04 均已 resolve，处于 frontier。计划：先读 01/02/04/06/07 定案产物与《开发计划》§5.7/§7.5，构建关联模型草案 → 公开站点真实样本演示归因 → grilling 与用户逐项拍板四子问题 → 回写 Answer/map/雾区。
- 2026-09-06 (WorkBuddy) 演示完成，进入 HITL：① throwaway 原型 `prototypes/08-correlation-model/`（07 底座 + 02 高层事件网络 tap + 离线归因分析器）；② fixture selftest **15/15 PASS**（全链×2 / url-evidence / WS 无操作推送 / timing 证据，`out/run-2026-09-06T00-19-54-be09/`）；③ baidu 真实样本（Cua 实操 float-stop，2611 行，`out/run-2026-09-06T00-20-57-211e/`）：白名单 54/1067、正向归因 20（window 16 / last-of-many 4）、反向 single 4 / multi 14 / other 4、到达序 vs 离线一致 18/20；④ 误归因实锤 3 类（周期埋点吸窗 / 前序漏拍传染 / 幽灵 byActionSeq 378s）。8 条发现（F1–F8）与草案详见 [演示报告.md](../../prototypes/08-correlation-model/演示报告.md)。待用户拍板 Q1–Q5。
- 2026-09-06 验收会话（trust-but-verify，结论 **PASS**）：map 08 行 / 雾区两闭两增（WebSocket 深度、手动备注关闭；F4+F5、归因参数补样登记）/ CONTEXT.md 4 术语 / schema additive 登记 / 原型目录与两个证据 run 均核验在位；baidu run 实测 2611 行与记录相符。**独立复跑 selftest**：第 1 次 14/15（W 断言「dom-change 反归因 ws」失败）、第 2 次 **15/15 PASS**——该断言时序敏感属 flaky（WS 反归因机制本身两次实证有效），非阻塞；建议 V1 将该断言改为确定性构造（窗口显式清空）。验收通过，不重开工单。

## Answer

**关联模型定案**（2026-09-06，用户 HITL 拍板「全按推荐」，Q1–Q5 无逐项偏差）。演示证据：[演示报告.md](../../prototypes/08-correlation-model/演示报告.md)。

### Q1–Q5 定案表

| 子问题 | 定案 |
|---|---|
| ① 正向归因（Q1） | 白名单 `xhr/fetch/document`（其余资源只留时间线并列）；窗口 `[请求起点−PRE, +POST]` 取最近动作，basis 三档：**url-evidence**（submit.action / click.href 与请求 URL 同路，确定性观察）＞ **window**（唯一候选）＞ **last-of-many**（多候选取最近 + `alts` 留痕）；窗内无动作 = 不归因。**时间邻近分档**：Δ≤300ms 记「候选因果」，Δ>300ms 只标「时间邻近」（并列不断言）——误归因实锤全是 Δ>900ms 的周期埋点请求。参数 **PRE_MS=150 / POST_MS=1500 / 邻近分界 300ms 标「待补样」**（处置同 06 参数包）。input 缓冲粒度错位（F2）认账：归因粒度受 01 操作流粒度约束，不改 01 |
| ② 反向关联（Q2） | 窗口 =（前一 kept 快照 ts，本快照 ts]，候选 = 白名单响应（nav 快照只看 document）：恰一 = **single**；多条 = **multi:N 列全部候选 seq**（不选主，数据留痕由分析方判断）；零条 → 窗内有 WS 收帧 = **ws**，否则 **other**（纯焦点态等无信号源变化照实标注）。manual-save（用户主动）与 submit-before（前置态快照）不参与反向 |
| ③ 落地与因果分级（Q3） | **两层落点**：A 类 capture 期只写到达序 `byActionSeq`（`net.request` / `snap.mark` 上，语义 =「最近操作」**非因果**——F1 幽灵归属实证 capture 期不做因果判断）；B 类 organize/analysis 侧承载全部因果关联（basis / 候选列表 / 完整链 / src 标注），文件布局归 09 定。**词表：因果标注只有「候选因果」强度分级（url-evidence / window≤300ms / 时间邻近 / multi 并列），不设「已确认因果」级**——V1 无业务确认通道，§7.5 不臆测 |
| ④ WS 标注（Q4） | `src` 信号源分类 = ws / other / single / multi（分析侧按反向窗口推导）；WS 帧记录按 02（V1 走 CDP 帧级时间戳，帧级精确归因才可能）。**关联深度定案：帧级时间线并列 + src 标注，不做 WS payload 内容语义关联**（不臆测推送含义）——雾区「WebSocket 业务推送与页面更新的关联深度」据此定案关闭，不开新工单 |
| ⑤ 跨工单处置（Q5） | **F7**：对 02 的 additive 澄清——`net.response` 在 `requestfinished` 时落行并含完整 timing（`request` 事件时刻 `timing().startTime=−1` 探针实证不可得；请求起点 epoch 由响应行 `timing.start` 权威承载，正向归以其为 join 口径）。**F4/F5**：登记遗留（见下），V1 实现期毕业，06 已 resolve 不重开 |

### 证据锚点

- 原型（throwaway）：`prototypes/08-correlation-model/`（src/start-capture.js 网络挂接 + src/analyze-attribution.js 离线分析器 + fixture-net.html + probe-net-events.js）
- 确定性 fixture selftest **15/15 PASS**：`out/run-2026-09-06T00-19-54-be09/`（全链×2、url-evidence、WS 无操作推送 → src:ws、慢查询 timing 1204ms、到达序一致 3/3）
- baidu 真实样本（Cua 实操，float-stop，2611 行）：`out/run-2026-09-06T00-20-57-211e/`——白名单 54/1067、正向归因 20（window 16 / last-of-many 4）、反向 single 4 / multi 14 / other 4、到达序 vs 离线一致 18/20（2 不一致样本含 378s 幽灵 byActionSeq）
- 误归因实锤：周期埋点（ug.baidu.com）吸窗 ×3、Δ941–1479ms 建议请求吸窗 ×4、前序漏拍传染 ×1（fixture）
- 发现清单 F1–F8 与草案推导：[演示报告.md](../../prototypes/08-correlation-model/演示报告.md) §2–§4

### 遗留登记（不阻塞 resolve）

1. **F4+F5（06 交互副作用，V1 实现期毕业）**：submit-before 重置 min-interval 吞掉提交结果快照；值变化型更新（表格数值刷新）sim 0.92–0.96 被 06 相似度去重判重 → §5.7「返回结果 → 页面变化」链路的**变化端快照可能缺失**。已登记 map 雾区条目，V1 实现期按需毕业为精确工单。
2. **F2**：input 600ms 缓冲提交导致的归因粒度错位——01 定案推论，接受为边界（B 类关联按 basis/Δ 分级天然容忍）。
3. **F8**：WS 帧 Node 到达序口径（Playwright 原生无帧时间戳）——02 已定 V1 走 CDP `webSocket*`，演示用 recv 属原型口径。
4. 参数补样：PRE_MS / POST_MS / 邻近分界三参数缺反例数据，处置同 06「待补样」包。

### 雾区毕业

- 「WebSocket 业务推送与页面更新的关联深度」→ **定案关闭**（Q4：并列 + src 标注，无新工单）。
- 「手动业务备注的语义建模」→ **定案关闭**（08 定案推论：`action.note` 绑定 = capture 期 `byActionSeq`（最近操作语义复用），与状态快照的关联复用 B 类候选因果分级体系；备注与手动保存为独立入口（05 定案），无新增开放决策）。
- 新增雾区：F4+F5（快照去重/限流与结果态快照冲突）。

### 术语回写

归因（正向归因 / 反向关联）、候选因果、信号源分类 src、最近操作标注 byActionSeq → 已回写 `CONTEXT.md` glossary；schema additive 登记 → `docs/schema-v0.1.md` CHANGELOG v0.1 追记。
