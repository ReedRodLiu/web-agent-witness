# 20: V1 端到端验收与人工核验

**What to build:** 拿一次真人操作的真实 run，把《开发计划》§14 十一条逐条打勾，给出 V1 是否达到可用状态的结论。

**Blocked by:** 19（验收 harness）

**Status:** complete

**来源:** Spec §Testing Decisions；`docs/v1-acceptance-checklist.md`（十一条 + T1–T6 + 通过线）；Ticket 22（放行闸经验与 carry-over）。

- [x] **一次真人操作 run**（本地最小靶场）：用户本人启动、人工走完整流程（含一次下载、一次手动保存、一条业务备注）、悬浮「结束采集」收尾；全程不重来、不补录
- [x] **一次公开站点辅靶场 run**（沿用表格 + 弹窗 + 多页面形态），用于证明框架未过拟合本地靶场
- [x] A1–A12 硬断言在核验中全部跑通；**A10 崩溃恢复在同批核验内完成**（不再跨引独立 run）
- [x] `manifest.params` 与 `manifest.degrade[]` 存在且与实际配置、降级事件一致
- [x] 人工四项判断完成：截图目视 ≥3 张（含起始页 / 一个重要态 / 结束前最后一屏）、struct 盲读 3 张零实质偏差、关联链路抽验 ≥3 条、覆盖「发现未交互」抽验 ≥3 项
- [x] `review-checklist.md` 由人回填（截图 / 视频外传前复核）
- [x] 对**公开站辅靶场完成盲读**（补上此前未做的 P2 证据）
- [x] 十一条逐条勾选 PASS / DEGRADED / FAIL；每条 DEGRADED 写明缺口与去向
- [x] 通过线：**0 条 FAIL；DEGRADED ≤3 条**
- [x] 结论写入核验报告并随 run 归档
- [x] 四项附带复核（跨域 iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签归属）各自取得专用 run 证据；无法取得时按"未验证"如实登记，不阻塞放行。四项均已如实登记为未验证且非阻塞，详见 `COMPLETION-AUDIT.md`。

## 完成记录

- 正式本地 Run A：`run-2026-10-06T000407-fb24`，§14 11/11 PASS；A1–A12 硬断言及同批 A10 崩溃恢复通过。真人 CSV 下载一次成功（HTTP 200、建议文件名 `demo-orders.csv`、263 字节），并完成手动保存、业务备注与悬浮结束采集。
- 公开站点 Run B：`run-2026-09-27T060534-89c3`，§14 为 10 PASS、1 DEGRADED、0 FAIL；仅 §14-⑧ 因客户端交互没有前向业务请求链而降级。合并结果为 0 FAIL、1 DEGRADED，达到通过线。
- 用户已核看 A 的 6 段及 B 的 4 段视频，确认无问题；图片、struct、关联链路、覆盖抽验及外传复核记录见各 run `review-checklist.md` 与 `.scratch/t20-edge-shared/COMPLETION-AUDIT.md`。
- 四项附带复核均按要求登记为未验证、非阻塞。完成导出清洁修复后 A/B 的路径扫描均为 0 命中；bundle/zip 保留本地，尚未发布。
- 汇总与证据索引：`.scratch/t20-edge-shared/ACCEPTANCE-RESULTS.md`、`.scratch/t20-edge-shared/RUN-A-20261006-FACTS.md`、`.scratch/t20-edge-shared/COMPLETION-AUDIT.md`。
