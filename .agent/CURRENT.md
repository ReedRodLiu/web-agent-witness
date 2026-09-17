# Current

Protocol: Repo Relay v0.2
State: ACTIVE
Base commit: (docs 收口提交后见 git log；实现头 = a28d982 票 16 收口)
Branch: master
Working tree: docs 收口提交后 CLEAN（已知未跟踪：`.scratch/smoke-16-17/`、`.scratch/t16-*`、`.scratch/t17-*`、`.scratch/rev15b/`、`.scratch/v1-roadmap/prototypes/17-.../run.log`，均可再生 scratch、不入库）
Environment: Windows-Public-Machevo
Sync: OK（收口 docs 提交后见 git log 与远端核实；推送按用户「按进度推进」口径）
Last updated: 2026-09-17 (票 16 闭合 + 票 15 补复核会话)

## Current

内网业务平台完整信息采集器——V1 implementation 主线进行中：**17 / 20 票已闭合**（票 01–17 全部闭合；剩余 18/19/20）。2026-09-17 完成**票 16（证据包与 evidence 双写）闭合**，全过程见 PROGRESS §1.4：`38ed555` 实现 → **五轮独立复审 BLOCK** → 七次修复/收口至 `d5ae1cd` → 最终验收 **PASS WITH NOTES**（11/11 bullet、三条强制接缝实测通过、自建独立解析器零悬空 136/136+210/210、ADR-0003 三判据满足、`src/capture/**` 零触碰、信封 v 维持 1、schema 纯 additive）。**本轮最重要的发现是归属**：连续五次 BLOCK 的共同根因**不在票 16，而在已闭合的票 15 产物**——① JSON 感知递归完全缺失（工单 10 明列「V1 实现必带」+ 原型已实现，V1 引擎未做）；② KR11/12/13 凭证键名规则介质面窄（与工单 10 矩阵 action 行「submit.fields 走具名键名规则」不符）。二者叠加使证据包内的会话/凭证键值明文穿透。按用户裁定**回头补票 15 干净复核 → PASS WITH NOTES，原 PASS 实质成立**（授权范围、规则来源、介质矩阵逐行、票 15 原有断言无放水、确定性均核实），其 N1–N4 已由 `a28d982` 收口（四把补锁 + KR03 偏差登记）；同时修票 16 验收 NOTE 1（`omittedInBundle` 误标裁剪档 → 三分类如实披露原因）。**待 HITL 决策的上位边界**已如实登记（单引号伪 JSON / 无引号键 / URL 编码变体 / >6 层序列化 / 量词上限等，均不在工单 10 授权矩阵内，未擅自扩张匹配器）。门禁：typecheck PASS · `npm test` **370/370** · 端到端 demo 全链 + A–H 断言全 PASS。

## Resume

Canonical artifact: `.scratch/v1-implementation/PROGRESS.md`（实现进度、隐患登记 §3.1–§3.1.6、收口 §1.3/§1.4、下一步 §5）

- **前沿 = 票 18（外发包装配）**（依赖 02✓07✓09✓10✓11✓16✓17✓ 全部就位）。进入 18 前须先看 PROGRESS §1.4 的「待 HITL 决策的上位边界」——是否在外发装配阶段补强编码变体等登记项，属 HITL 拍板范围。
- 之后 19 = 机器核验总入口（已吸收票 08–17 的 NOTE 去向）；20 = V1 端到端验收（真人 run + 人工核验，HITL 归用户）。
- 稳定化审计全文：`.scratch/v1-implementation/STABILIZATION-AUDIT.md`。

## Resume

Canonical artifact: `.scratch/v1-implementation/PROGRESS.md`（实现进度、隐患登记 §3.1–§3.1.6、收口 §1.3、下一步 §5）

- **前沿 = 票 16（证据包）**（B 序第二票）。必读工单 14 八条定案 + ADR-0003 三判据 + 50MB 软上限 + `assertEvidenceReachable` 反向用例。**三条强制接缝**：§3.1.5 NOTE 1（submit.fields pair-aware，`redaction.ts:259` 预留注释）+ NOTE 2（fixture 必含预指纹值）+ `suggestedFilenameRedacted` 权威覆盖（preview 在 `download.ts:709`，落点 `organize-cli.ts:808` 附近）+ rulesFingerprint 同源兑现。**零悬空引用是硬判据**。
- 之后 18 ← 16 17；19 = 机器核验总入口；20 = V1 端到端验收（HITL 归用户）。
- 稳定化审计全文：`.scratch/v1-implementation/STABILIZATION-AUDIT.md`。

## Blocker

None.
