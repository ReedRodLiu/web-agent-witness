# 03 视觉与视频记录方案调研

Type: research
Status: resolved
Blocked by:

## Question

在 headful 人工会话中，**持续视觉兜底记录与页面截图**选什么通道与策略：

1. 视频通道对比：
   - Playwright `context.recordVideo()`（headful 人工操作会话中是否可用、是否受窗口遮挡/最小化影响）；
   - CDP `Page.startScreencast` 自存帧（分辨率 / 帧率 / 编码方式）；
   - ffmpeg 窗口捕获（gdigrab 等，Windows 环境）——注意当前开发机为 Windows，本机无 ffmpeg 预装这一约束。
2. 视频的分辨率 / 帧率 / CPU / 时长 / 磁盘体积预算；内网离线环境是否可自包含（不依赖联网编码服务）；
3. 截图策略：viewport 截图与 fullPage 全页截图分别在什么时机拍、大页面（长表格 / 长列表）如何处理（分块拼接？）；
4. 与 06 状态快照的截图职责划分（哪些截图由快照触发拍、哪些由视频通道兜底）。

## 验证方式

在公开站点做一次持续人工浏览的录制实验，对比各通道的可用性与开销。

## 产出

- 研究报告：`.scratch/v1-roadmap/research/03-visual-video-research.md`；
- 视觉记录方案建议结论（写回本工单 Answer 并置 Status: resolved）。

## Answer

视频主通道定为 **Playwright `page.screencast`（v1.59+，底层 CDP screencast + 自带 ffmpeg 编 WebM/VP8）**：headful 真人会话可用、录制页面合成画面不受屏幕遮挡影响、编码不依赖系统 ffmpeg（本机未装也可用）。用 `stop()` 分段落盘规避 recordVideo 须 `context.close()` 才 flush、崩溃全丢的旧缺陷。不采用自研 raw CDP（编码链路自研成本高）与 gdigrab（抓屏幕像素、需自带 ffmpeg，留作最终降级）。推荐 1280×720 / quality 80，默认档约 ≤300 MB/30min 会话。截图与视频通道独立：viewport 快照由 06 快照触发拍，fullPage/分块全页（≥16384px 需分块）由快照策略低频补充，连续视觉由视频兜底，不设独立周期截图。详见 [research/03-visual-video-research.md](research/03-visual-video-research.md)。
