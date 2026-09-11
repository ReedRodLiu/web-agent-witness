# 13: M3 流程与结果态判据（含 23 反证）

**What to build:** 整理结果里能读出"业务人员从哪进入、走了几步、每步做了什么、哪一步提交后有结果态"；在确实拍到了结果态时不再误报"未见结果态"，真的没拍到时仍如实标注。

**Blocked by:** 12（整理骨架与 M1/M2）、08（结果态快照保护）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3（M3）；工单 09（M3 定案）、23（additive 反证扩展，口径 B 步级）；Ticket 22 carry-over「flows 步骤-动作归属错位」。

- [ ] M3 流程切片：`page-open ∪ gap` 切片、身份变化 = 步；每步带 `enterVia` / `returnTo` 与 `evidence`
- [ ] 提交后身份未变时按冻结判据标 `resultUnobserved`
- [ ] **23 反证输入生效（additive）**：仅对已标 1 的 submit 步评估证据，命中置 0 并附 `step.resultEvidence = {snapSeq, why, submitSeq, via, bySubmitSeq?, valueChanged?}`
- [ ] **主证据** = `snap.result.bySubmitSeq === 本 submit.seq`（结果态锚点自归因，无窗全段搜索，延迟到达也认）
- [ ] **辅证据** = `why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0`；上界 = 下一 submit.ts；**显式排除 `submit-before`**（绕开残差误清陷阱）
- [ ] 只信时间线实际证据，不信 run 标记自报；真漏拍（确无结果态快照）仍如实报缺口
- [ ] 老数据（无证据字段）行为与冻结版**逐字节一致**（不产生 `resultEvidence` 字段）
- [ ] 产出 `flows.json`，含片段与步骤序列
- [ ] **flows 步骤-动作归属修复**：`STEP_ACTION_BACK_MS=60000` 动作窗不再把上一步动作罩进下一步（如登录动作串到下一页面步骤、起始步 `actions={}`）
- [ ] `IDENT_TH=0.92`、身份分组与 slimmed 语义**零改动**（断言不得回归）
- [ ] 辅证据路径（`dom-change` + `valueFp.changed>0` 无锚点）补一条合成 fixture 固化（该路径本地数据集 0 触发，用户拍板 V1 补）
