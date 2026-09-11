# 05: 快照触发、稳定判据与截图；手动保存与备注

**What to build:** 业务人员页面上的重要状态变化被自动拍成快照（截图 + 结构引用 + 触发原因），他也可以自己点「手动保存」强制留一屏、并写一句业务备注。快照不会因为页面还在渲染而拍到半截，也不会因为相似度高或来得太密而被悄悄吞掉重要状态。

**Blocked by:** 03（操作捕获全通道与悬浮控件完整交互）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.4 / 2.12；工单 06（Q1/Q2，SIM_THRESHOLD 冻结）、05（手动保存必截图 / `action.note`）、20（参数可配置化）、ADR-0004（`MAX_WAIT_MS` 3000 → 8000）。

- [ ] 四触发机制落线：`nav` / `dom-change`（含 dialog / menu / expand / tab / dropdown / edit 开合语义）/ `submit-before` / `route`
- [ ] SPA 路由：path 变化按重要态、query 记录、hash 不触发；路由基准重置点在 `domcontentloaded`（不出现同文档 pushState 被误判 same 而丢 route）
- [ ] 稳定判据 = 双静默窗口（`QUIET_SIG_MS=800` + `QUIET_ANY_MS=300`）+ longtask + 网络在途 + readyState + `MAX_WAIT_MS=8000` 硬上限兜底；`stable 0 = 从未发生` 记 null；rAF 帧数**不**作忙碌判据
- [ ] 结构指纹相似度去重按 `SIM_THRESHOLD=0.92`（冻结值）；`MIN_INTERVAL_MS=2000` 仅约束 generic 自动快照
- [ ] **important 旁路**生效：manual-save / submit-before / menu-open / dialog-open / expand-* / route path 变化等带 `important` 标志，且**不受**去重与限流约束
- [ ] 每个 kept 快照的视口截图为真实文件（非空、可打开、非黑屏、内容与当时页面一致），外置 `blobs/shot/` 并以 `ref` 回填 `snap.mark`
- [ ] `snap.mark` 决策留痕完整：keep / skip 与 skipReason 可查（含被去重、被限流两类）
- [ ] 手动保存：发 `snap.mark`（`why:'manual-save'`）并**必截图**
- [ ] 业务备注落 `action.note`，复用信封与全局 seq，与操作流同线
- [ ] 参数可配置化：11 个参数集中配置，run 实际生效值 + `source: default/override` + `schemaVersion` 落 `manifest.params`
- [ ] 长渲染 / 重 SPA 页面不出现"仍在渲染中"被当作稳定态拍下（骨架屏、懒加载长列表、分块渲染三类形态各有一例实证）
