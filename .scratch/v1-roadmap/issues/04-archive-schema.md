# 04 档案 Schema 与统一时间线

Type: grilling
Status: resolved
Blocked by:

## Question

一次采集 Session 的**输出数据契约（Schema V0.1）**长什么样？这是全项目的数据骨架，01/02/05-11 的记录结构都要挂到它上面，需与用户对齐可读性偏好后定案。

需要定案的子问题：

1. Session 目录布局：原始采集档案（A 类）与 AI 分析版档案（B 类）如何分离？目录/文件命名、元数据（runId、时间、采集对象、工具版本）放哪？
2. 事件时间线主文件：操作事件 / 状态快照 / 网络记录是否都进一条统一时间线？文件格式（NDJSON？）与字段骨架（时间、来源、类型、负载引用）？
3. 统一时钟：注入脚本时间（`performance.timeOrigin` 偏移）、CDP 时间戳、DOM 事件时间如何对齐到同一条时间轴（跨 01/02/06/08 一致使用）？
4. 冻结边界：哪些字段现在冻结（难改、多方引用）、哪些允许后续工单追加？Schema 文档落在仓库哪个位置？
5. 消费方确认：最终要"可直接丢给外部 AI"，时间线文件的组织是否便于 AI 读取（索引文件 vs 单文件 vs 分片目录）？

## 参与方式

本工单为 HITL grilling：Agent 先给出 Schema V0.1 草案与目录布局样例，与用户逐项确认；确认后按 domain-modeling 纪律回写 `CONTEXT.md` 术语增补（如需新词：如"时间线 / 操作事件 / checkpoint"）并评估是否落 ADR。

## 产出

- 档案 Schema V0.1 文档（含目录布局样例 + 时间线字段骨架）；
- CONTEXT.md 术语增补（如有新词定案）；
- 必要时 ADR-0001（数据契约）。

## Comments

- 2026-09-03 起草阶段（AFK prep）认领：本工单进入起草，Agent 产出草案资产（**未定案、未写 Answer、未改 map.md**），五个子问题已逐一给出「推荐 + 备选 + 理由 + 开放点」，待用户在会话中按《决策问题清单》Q1–Q9 逐项拍板后方可定稿。资产路径：
  - `prototypes/04-archive-schema/schema-v0.1-draft.md`（主草案：§1 目录布局 R1 / §2 统一时间线 R2 / §3 统一时钟 / §4 冻结边界 / §5 消费方可读性；含目录树样例、信封字段表、kind 表、NDJSON 样例、"与 NN 结论的差异"清单 D1–D5、glossary 候选词条 §7）
  - `prototypes/04-archive-schema/决策问题清单.md`（开放点 Q1–Q9，每题含推荐项与备选项，供会话逐项确认）

## Answer

**定案记录（2026-09-04）**：HITL grilling 完成。用户 2026-09-03 经 ask-matt 规范授权，**全部采纳《决策问题清单》Q1–Q9 推荐项**，无逐项偏差；按 domain-modeling 纪律完成落盘：

1. Schema V0.1 定稿正文 → `docs/schema-v0.1.md`（目录布局 + timeline 信封/kind/负载规则 + 统一时钟 + F1–F7 冻结边界 + 附录 D1–D5）
2. CONTEXT.md glossary 增补 5 词：runId / 时间线 timeline / 负载外置 blobs+ref / 快照注册行 snap.mark / 操作事件（与 01"操作事件流"合并定案）
3. ADR-0001（Accepted）→ `docs/adr/0001-data-contract.md`（数据契约难逆决策备忘）
4. 草案资产 `prototypes/04-archive-schema/` 作为 primary source 保留未动

关键结论（速览）：

- **目录**：每 run 一个 runId 目录（`run-<UTC>-<4hex>`）；`raw/`（A 原始未脱敏）+ `analysis/`（B 脱敏）+ 根 `manifest.json`；补漏=新 run 新目录，合并语义交 09/11。
- **时间线**：操作/网络/快照/视频注册/meta 汇入单条 `raw/timeline.ndjson`；单 writer 全序 seq；大负载一律 blobs 外置 ref；超 128MB 滚动续号。
- **时钟**：信封 `ts`=裸 epoch ms；原始刻度平铺 `tCDP`/`tPerf`；页面级 timeOrigin 校准 V1 必做，样本写 `raw/meta/clock.json`。
- **kind 前缀化**：`action.*` / `net.*` / `snap.mark` / `video.seg` / `meta.session`（内容字段完整继承 01/02）。
- **冻结**：F1–F7 语义冻结、仅 additive；05–12 允许的追加通道见 schema §4。
- **交付**：最小交付物 = `analysis/` 整目录（`index.json` 入口 + 指向 raw 的证据 seq）；A 类不外发（B+A 脱敏副本边界交 10）。
