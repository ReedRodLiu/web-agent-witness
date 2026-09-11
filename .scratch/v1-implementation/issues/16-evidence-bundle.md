# 16: 证据包与 evidence 双写

**What to build:** 把 `analysis/` 单独拷到一台没有 raw 的机器上，外部 AI 仍能逐条打开每条结论背后的证据原文——不是一串它打不开的指针。

**Blocked by:** 15（B 类脱敏）、13（M3 流程与结果态判据）、14（M4 接口与关联模型）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3（证据包）；**ADR-0003**（B 类自包含，Accepted）；工单 14（内容清单 / 组织方式 / 体积 / 断言）。

- [ ] `analysis/evidence/` 按类型分文件 + seq 索引：`actions` / `network` / `page-states` / `structs` / `screenshots` 必选；body 摘要 / WS / 下载 / 视频引用按需
- [ ] `evidence` 字段**双写**：保留 `evidence:[seq]`（内网溯源）+ 新增 `evidencePack:["evidence/<file>#<seq>",…]`（外发必达）
- [ ] 每条证据**两跳以内**可读到；悬空指针 = **0**
- [ ] 顶层 `index.json` 加 `selfContained:true` + `entries.evidence`，并以 `redaction.sourceNote` 保留上游来源标注（**禁止静默覆盖**）
- [ ] 证据包内全部文本介质已过脱敏规则；六清单 URL 类字段补过 netUrl 通道
- [ ] 证据包内每个视觉（截图 / 视频）引用都能在 `review-checklist.md` 中被定位到
- [ ] **raw kind → 包内覆盖**系统性守卫：契约必发 kind 不得缺失；数字 seq 引用必须包内可解析（防"再丢一个 kind"）
- [ ] 整包软上限 **50MB**；超出提示切裁剪档
- [ ] `assertEvidenceReachable(analysisDir)` 七类检查（A–H）全 PASS，且配**反向用例**证明断言非真空
- [ ] **落位遵循已裁决口径**：`evidence/` 落在 `<runId>/analysis/` 下
- [ ] 覆盖报告与 flows 中引用的 `action.*` 种类在包内齐全（`change` / `submit` / `note` 不得缺，防悬空引用复发）
