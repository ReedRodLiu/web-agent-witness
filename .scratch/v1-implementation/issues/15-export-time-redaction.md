# 15: B 类脱敏（export-time redaction）

**What to build:** 拿去外发的那份档案里扫不出任何原始敏感值——Cookie、Token、手机号、身份证、内网 IP 要么被替换、要么被打码、要么被哈希成指纹；同时有一本脱敏台账可查"哪条被处理了、按哪条规则、在哪儿"。截图与视频不自动打码，改为给出外传前人工复核清单。

**Blocked by:** 12（整理骨架与 M1/M2）、11（采集期高危秘密源头阻断）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3（脱敏）；工单 10（四档 / 介质矩阵 / 规则三件套 / 日志三方对应）；**ADR-0002**（与 capture-time 分离，两词不得混用）。

- [ ] 四档动作生效：`drop` / `placeholder` / `hash` / `mask`；`mask` 保留类型形状（`138****0000` / `192.168.*.*` / `张*丰`）
- [ ] 介质矩阵生效：文本类介质（net header/url/body、struct、action、console、storage、`--also-dom` 的 HTML）**全部自动脱敏**
- [ ] **截图 / 视频不做自动模糊**，生成 `review-checklist.md`（含敏感证据的 ref + 命中上下文时间线行）
- [ ] 规则三件套：内置默认库 + 用户覆盖文件 + run 规则快照**必落盘**
- [ ] 脱敏日志三方对应：A 原文 seq ↔ B 脱敏值 ↔ 日志 `where` + 指纹；**日志不含原值**
- [ ] `index.json.redaction` 声明完整 `{profile, rulesFile, log, mediaCoverage{textAuto[], manualReview[]}, stats}`；`manualReview` 覆盖截图与视频
- [ ] 对 B 类全量文本按规则快照扫描，原始敏感值命中 = **0**（已被处理的形态不算命中）
- [ ] `action.input.value` / `submit.fields` 在 B 类全量过规则（具名控件按键名、匿名控件按值形态兜底）
- [ ] A 类不外发（外发纪律）
- [ ] **落位遵循已裁决口径**：`redaction/` 三件落在 `<runId>/analysis/` 下（外发包为其等价物）
- [ ] 术语纪律：本票实现中不得把 capture-time 与 export-time 混用（评审视为缺陷）
