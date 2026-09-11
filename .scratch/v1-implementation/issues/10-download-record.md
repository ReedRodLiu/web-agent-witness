# 10: 下载行为记录

**What to build:** 业务人员点「导出」触发下载时，档案里留下一条独立记录：文件名、大小、来源、触发它的那次点击、对应的请求、成功还是失败；默认**不把下载文件内容放进外发包**，只留元数据。

**Blocked by:** 04（网络采集通道）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.9；工单 15（Q1/Q2/Q5 定案）；Ticket 22 carry-over「已配对 download 的 `ERR_ABORTED` 语义标注」。

- [ ] 新增 `download.record` kind，`state` 承载生命周期（`started` / `finished` / `canceled` / `failed` / `interrupted`）
- [ ] 必记字段齐备：`downloadId` / `url`（已 capture-time 阻断）/ `suggestedFilename` + `suggestedFilenameRedacted` / `sourceType`（`content-disposition` / `a-download-blob` / `form-submit` / `token-url`）/ `triggerSeq` / `requestSeq` / `size` / `sha256` / `magicBytes` / `textHeadSample` / `savedPath` / `error` / `stage`
- [ ] `triggerSeq` 回指最近 `action.*`（byActionSeq 到达序，**非因果**）；`requestSeq` 与对应 `net.request` 配对；blob 下载 `requestSeq = null`
- [ ] 可观测性走 page/context 的 `on('download')`；「另存为」系统对话框无法捕获这一固有限制被如实记录
- [ ] 文件保存策略生效：默认「校验和 + 嗅探」（不存完整文件）；≤5MB 文本白名单完整落盘（会话聚合 ≤50MB）；≥50MB 采样截断 ≤1MB
- [ ] 下载 URL 的鉴权参数按 capture-time 阻断（零明文）
- [ ] 外发默认：下载文件**内容**不进证据包，只留元数据
- [ ] 下载请求「有 `net.request` + `net.response`、无 `net.requestfinished`」这一形态被正确体现，**不误报为网络异常**
- [ ] 已配对 download 的 `ERR_ABORTED` 带 `expectedDownload` 语义标注，不再当作普通失败
- [ ] 失败态（`canceled` / `interrupted` / `failed(stage=archival|browser)` / 浏览器拦截无 download 事件）如实记录，不吞
