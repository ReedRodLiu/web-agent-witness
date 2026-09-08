# ADR-0001: 档案数据契约（Schema V0.1）定案

- 状态：Accepted（2026-09-04）｜**Amended 2026-09-06**（Post-Wayfinder Roadmap Audit）：F1 中「A 类 = 未脱敏原始」的语义被 **ADR-0002** 收窄（高危秘密在 A 类中也只落指纹）；第 6 条交付约定被 **ADR-0003** 补充（B 类必须自包含可访问证据，evidence 不得悬空指向 A 类）。其余部分不变。
- 背景：工单「04 档案 Schema 与统一时间线」是 v1-roadmap 地图的数据骨架，01/02/05–11 的记录结构均挂靠其上。该契约难逆（F1–F7 冻结、多方写入器/读取器共用），故以 ADR 备忘。
- 决策：用户经 ask-matt 规范授权，全部采纳《决策问题清单》Q1–Q9 推荐项。契约正文落 `docs/schema-v0.1.md`，要点：
  1. **目录**：每 run 一个 runId 目录（`run-<UTC>-<4hex>`），`raw/`（A 原始未脱敏、不外发）+ `analysis/`（B 脱敏交付）+ 根 `manifest.json`。
  2. **时间线**：操作/网络/快照/视频注册/meta 汇入单条 `raw/timeline.ndjson`（单 writer 全序 seq、大负载 blobs 外置 ref、超 128MB 滚动续号）。
  3. **时钟**：信封 `ts`=裸 epoch ms + 原始刻度平铺 `tCDP`/`tPerf`；页面级 timeOrigin 校准 V1 必做，样本写 `raw/meta/clock.json`。
  4. **kind**：前缀化 `action.*`/`net.*`/`snap.*`/`video.*`/`meta.*`，内容字段完整继承 01/02。
  5. **冻结边界**：F1–F7 语义冻结、仅 additive；05–12 的允许追加通道见 schema §4。
  6. **交付**：最小交付物 = `analysis/`（`index.json` 入口 + 指向 raw 的证据 seq）；A 类不外发（B+A 脱敏副本边界由工单 10 裁定）。
- 后果：后续工单（05–12）只能在 frozen 骨架上 additive 追加；09 organize / 08 关联以 timeline seq 为共同锚点；任何违背 F1–F7 的方案须先走本 ADR 修订。Schema 变更须在 `docs/schema-v0.1.md` CHANGELOG 登记并 bump `v`。

## 修订记录（Amended）

| 日期 | 修订 ADR | 修订内容 | 触发来源 |
|---|---|---|---|
| 2026-09-06 | [ADR-0002](0002-capture-time-secret-suppression.md) | F1「A 类 = 原始未脱敏」收窄：**高危秘密类目在 A 类中也只落不可逆指纹**，原值永不写盘；视觉介质（截图/视频）不适用 capture-time，走人工复核清单 | 用户明确的安全边界（优先级高于既有技术定案） |
| 2026-09-06 | [ADR-0003](0003-exportable-evidence-bundle.md) | 第 6 条交付约定补充：**B 类必须自包含**，`evidence` 需同时指向 B 类可访问证据与 A 类 seq（后者仅内网溯源） | 用户明确的交付要求（摘要 + 可独立复核的脱敏证据） |

> 修订原则：冲突时**正式修订 ADR/Schema**，不为维持 Frozen 状态而绕过产品要求；修订一律走 additive（收窄语义 + 声明边界），不推翻 F1–F7 的其余部分。
