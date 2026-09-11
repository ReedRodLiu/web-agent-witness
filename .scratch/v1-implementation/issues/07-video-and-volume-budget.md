# 07: 视频与长图；体积预算与 degrade[]

**What to build:** 整段操作过程有一份连续录屏兜底，长页面有补充长图；业务人员可在标准档与轻量档之间选择；任何通道触达配额或超限时程序**提醒并记码**，而不是自动停掉或自动丢数据。

**Blocked by:** 05（快照触发、稳定判据与截图）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.7 / 2.12；工单 03（screencast / 档位 / 分段落盘）、18（配额、双档、degrade[] 14 码、提醒口径）。

- [ ] 视频主通道为 `page.screencast`（WebM/VP8），1280×720 / quality 80，**`stop()` 分段落盘**（不依赖 close 才 flush）
- [ ] `video.seg` 注册行入时间线（`seg` / `path` / `startMs` / `endMs` / `size`），`.webm` 外置 `blobs/video/`
- [ ] 相邻分段间隔 ≤1s；覆盖会话主体 ≥90%；每个 `path` 文件真实存在、可播放、时长非零
- [ ] 视频单段达 300MB 轮转；会话达 2GiB 软上限弹提醒但**不强制停**
- [ ] 长图（fullPage）分块低频补拍（≥16384px 需分块）；单张达提醒阈值 10MB 时**提醒不丢**、仍落盘
- [ ] 启动档位可用：标准档（视频开 + 全通道）与轻量档（视频关 / 长图关 / body 50MB）
- [ ] `manifest.degrade[]` 落地，命名空间 `capture.degrade`，**14 码**齐备，每条含 `{code, atSeq?, reason, recoveredAt?, action}`
- [ ] 降级动作一律「提醒 + 记码 + 人工决策」——**不出现自动停 / 自动丢**（`console.quota` 按 16 口径除外）
- [ ] `session.*` 两码记录 21 事件于 `degrade[]`，不重写 `capture.status` / `sealReason` 字段值
- [ ] 磁盘水位**不做**自动分级降级（写满风险由崩溃安全网兜底）
- [ ] 未启用某通道时必须核 manifest 降级声明；**不得以 `N/A` 逃逸**（堵 Ticket 22 审查 S-3 的逃逸口）
