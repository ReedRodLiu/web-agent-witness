# 08: 结果态快照保护

**What to build:** 业务人员点「查询」→ 请求返回 → 表格刷新，这个**结果态一定被拍到**；不会出现"提交后页面明明变了，但档案里只剩提交前的状态"。同时不会因为结果态来得太密而把档案灌爆。

**Blocked by:** 05（快照触发、稳定判据与截图）、04（网络采集通道）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.5；工单 19（三层 additive 定案）；Ticket 22 carry-over「`document` 提交白名单」「snapshotId 错位」。

- [ ] `snap.mark.why` 新增 `after-response`：白名单响应结束点挂"待观察"，页面稳定后经 no-change 前置门才建快照
- [ ] `submit-before` 后 `SUBMIT_GRACE_MS=5000` 宽限内免 min-interval（修"快返回结果被 min-interval 吞掉"）
- [ ] 值指纹 `valueFp` 任何值变化即 bypass 06 的 dup 判定（修"值变化型更新 sim 0.92–0.96 被判重丢弃"）；决策留痕含 `valueFp` / `valueChanged` / `vSim`
- [ ] 兜底三件套生效：`same-value` 同值合并 / `result-merge`（`RESULT_MIN_GAP_MS=1000`）/ `result-cap`（`RESULT_CAP_PER_MIN=15`）
- [ ] 新快照行携带 `bySubmitSeq`（submit 到达序标注，additive，供 M3 判据消费）
- [ ] 结果态白名单**纳入 `document` 型提交**（覆盖"表单提交整页刷新"路径）
- [ ] `snapshotId` 与落盘文件编号口径统一（不再出现 ±1 错位）
- [ ] 机制为 **additive**：`SIM_THRESHOLD=0.92`、min-interval 等 06 冻结值零改动
- [ ] 连续刷新型页面实测：结果态不丢的同时快照数量被有效压制（同一分钟内不超过 `result-cap`）
- [ ] 与 05 的 important 旁路互不冲突（两条机制叠加后 important 仍不参与去重与限流）
