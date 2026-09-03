# 03 视觉与视频记录方案调研报告

> 工单：[issues/03-visual-video-research.md](../issues/03-visual-video-research.md)
> 范围：为「headful 受控 Chromium + 真人人工操作、程序只观察不接管」的采集框架确定"持续视觉兜底视频 + 页面截图"的通道与策略。
> 调研日期：2026-09-03　·　运行环境：Windows 11 / Node v22.22.2
> 前置事实：本机未预装 ffmpeg（`where ffmpeg` 无结果，exit=1）。下述方案均按"不依赖系统 ffmpeg"评估。

---

## 1. 结论摘要（推荐方案）

**主通道：Playwright 官方 `page.screencast` API（v1.59+，底层即 CDP `Page.startScreencast` + Playwright 自带 ffmpeg 编码 WebM）。**

- 它以官方 API 形式同时提供了我们需要的两样东西：**持续视频录制**（`start({path})` / `stop()`，输出 `.webm`）和 **JPEG 实时帧回调**（`start({onFrame})`）。相比自研 raw CDP 收帧 + 自己拼编码器，它已把"帧采集 + ffmpeg 编码 + 分段落盘"做进库内，是我们这个底座最省力、最不易错的选择。
- 相比旧 API `context.recordVideo()`（只在 `context.close()` 才 flush），新 `screencast.stop()` 能把视频**保存到 `start` 时指定的路径**（文档原文 "If a video was being recorded, saves it to the path specified in start()"），意味着可以**在会话中途分段 stop→start 逐段落盘**，把"进程崩溃全丢"缩成"最多丢最后一段"。这是它取代 recordVideo 作为主通道的决定性理由。
- **编码依赖已内建**：Playwright 自带（随 `playwright install` 安装到其 browsers 缓存目录，不读系统 PATH）一个 ffmpeg binary，内部把 JPEG 帧解码后实时喂给该 ffmpeg 编码 VP8/WebM（源码 `videoRecorder.ts`：ffmpeg stdin + jpegjs 解码 + VP8 @25fps）。**本机没装 ffmpeg 不影响此通道**。
- 截图通道与视频通道相互独立（`page.screenshot()` 走 CDP `Page.captureScreenshot`，不占用 screencast 通道），因此**快照截图永远可用**，视频只作兜底与连续上下文，符合开发计划 §5.4"视频是补充和兜底、不成为唯一信息来源"。

**不推荐自研 raw CDP 或 gdigrab 作为主通道**，理由见 §2 对照表与 §3 编码依赖评估。gdigrab 仅保留为"浏览器侧全部不可用时"的最终降级。

---

## 2. 三通道能力对照表

| 维度 | A. Playwright `page.screencast`（推荐） | B. `context.recordVideo()`（Playwright 旧通道） | C. 自研 raw CDP `Page.startScreencast` | D. ffmpeg `gdigrab`（窗口/桌面捕获） |
|---|---|---|---|---|
| 底层实现 | CDP `Page.startScreencast`（JPEG 帧）→ 库内自带 ffmpeg 编码 WebM | 同左，同一 screencast 通道 | 裸 CDP：`startScreencast` 收 JPEG 帧 + 自行 `screencastFrameAck` | Win32 GDI 截屏 → ffmpeg 编码 |
| headful / 真人会话可用性 | ✅ 可用；录的是**页面合成画面（viewport 内容）**，与 headless/headed 无关，**与屏幕像素无关**（遮挡录制内容不脏） | ✅ 可用（同左）；但语义上要求 `context.close()` 才产出 | ✅ 可用（等价能力，只是要自己写 ack/背压/编码全链路） | ✅ 可用，但抓的是**屏幕像素**：窗口被其它应用遮挡会录到遮挡物；捕获的是桌面/窗口，不是页面 |
| 分辨率/尺寸 | `size:{w,h}` 指定帧最大尺寸（等比缩放）；`quality` 0–100；未指定默认 viewport 缩到 800×800 内 | 无 quality/fps 参数；`recordVideo.size` 指定，默认 fit 800×800（viewport 缺省时 800×450） | `maxWidth/maxHeight/everyNthFrame/quality(0-100)/format=jpeg\|png` | `-video_size`、`-framerate`（默认 ntsc 29.97）、`-offset_x/y`、`-draw_mouse` |
| 帧率控制 | **无显式 fps 参数**；库内目标 25fps（用户操作附近自动 burst，空闲收敛）；真实帧率还受 Chromium 合成节流影响 | 同左（25fps 目标，内部帧节流） | `everyNthFrame` 是"每 n 帧发一帧"，不是显式 fps；实际帧率由浏览器合成节奏决定 | 显式 `-framerate` 可控（GDI 抓屏本身到不了很高且耗 CPU） |
| **flush 时机 / 中途崩溃丢失** | `stop()` 即保存到 `start({path})` 指定的文件 → **可分段落盘**，崩溃最多丢未 stop 的最后一段（见 §5 降级） | **只在 `context.close()` 后写盘**；进程崩溃/未 close → 文件缺失或 0 字节（社区高频坑） | 自己掌控：帧即来即写临时 JPEG / 实时喂编码器，任何时刻可落盘 | ffmpeg 编码中崩溃 → 输出不完整；gdigrab 下通常需正常结束/`q` |
| 编码依赖 | **Playwright 自带 ffmpeg**（装浏览器时安装到缓存目录），不依赖系统 PATH，可随包离线预置 | 同左 | **需要自己提供编码器**：把 JPEG 帧合成 WebM/MP4（见 §3 库评估） | **必须有 ffmpeg**：本机未装 → 需携带静态 binary |
| 产出格式 | `.webm`（VP8） | `.webm`（VP8） | 取决于你的封装层 | 任意 ffmpeg 支持的容器（webm/mp4/...） |
| 实现复杂度 / 维护成本 | 低（库维护） | 低 | **高**（ack 背压、帧率/时间戳、编码、分段全自研） | 中（额外进程 + 本机依赖管理 + 窗口坐标对位） |
| 最小化 / 遮挡停帧风险 | 录页面合成内容，被遮挡不影响；**浏览器窗口最小化 / 页面切到后台 tab** 时 Chromium 合成节流可能让帧显著变稀或暂停——本项目真人操作时窗口必在前台，影响可忽略；此项建议原型期复核 | 同左 | 同左（同一通道） | **最小化后 GDI 无内容**、被遮挡录遮挡物——是常态风险而非边缘情况 |
| 结论 | **✅ 主通道** | 备选（若只想要"一条录制到底"）；局限是必须 context.close 才出片 | ❌ 不推荐主用（能力已被 A 官方化），仅作为无 Playwright 时的理论备选 | ❌ 不推荐；仅作浏览器侧全挂时的最终兜底 |

> 注：A 与 B 走**同一条** screencast 通道（Playwright 文档："If a screencast is already active … the existing configuration takes precedence"），不能同时开；同会话内应统一用 A（可分段）或统一用 B（整段），不要混用。`page.screenshot()` 截图不占用该通道。

---

## 3. 参数与磁盘预算

### 3.1 推荐参数档（默认档，兼顾可读性与体积）

| 项 | 推荐值 | 说明 |
|---|---|---|
| 分辨率 | 1280×720（上限） | 业务平台多为宽屏数据表格，720p 足够 AI 辨读文字；**与用户实际窗口无关**——screencast 把页面缩放到该尺寸，成本可控。若后续确认文字过小，可提到 1600×900 |
| 质量 | `quality: 80` | screencast 的 JPEG 源帧质量 0–100；80 在文字清晰度与编码开销间平衡 |
| 帧率 | 不设（库内 ~25fps 目标 + 空闲节流） | 无显式参数；真人会话低动态，实际码率会远低于"恒定 25fps"的直觉估算 |
| 编码 | VP8 / `.webm`（Playwright 内建） | 若外部 AI 消费端不接受 webm，organize 阶段再转 mp4（此时才需要转码 ffmpeg，见 §3.3） |

### 3.2 磁盘体积估算（低动态业务页面为主）

经验区间（VP8 @ 720p、低~中动态网页，真人阅读/点击节奏）：

| 动态度 | 估算码率 | 1 小时体积 |
|---|---|---|
| 低（长停留阅读、表格翻页） | 0.3–0.8 Mbps | ≈ 140–360 MB |
| 中（表单填写、弹窗、SPA 切换） | 0.8–2 Mbps | ≈ 360–900 MB |
| 高（动画/滚动大量内容） | 2–4 Mbps | ≈ 900 MB–1.8 GB |

- 设计会话上限：若单次采集 ≤ 30 分钟（人工完整操作一个平台通常在此量级），默认档产物大致 **≤ 300 MB/会话**，可接受。长会话建议**按 5 分钟分段**（§5），既控单文件体积又控崩溃丢失窗口。
- **CPU 占用量级**：screencast 的 JPEG 截帧在浏览器内进行；主进程侧 Playwright 自带 ffmpeg 做软编（VP8 720p@25fps 约 1–2 个核）。总计预计 **≤ 2 个逻辑核**的常驻开销（未计浏览器本身）。精确值需原型期一次公开站点实测校准（见 §6）。
- 截图侧：单张 viewport PNG ≈ 0.3–2 MB（720p 表格页），JPEG 会小一个量级但快照要"所见即所得"，建议 **viewport 快照用 PNG**、**长 fullPage 用 JPEG 分块**（§4）。

### 3.3 内网离线自包含性

- **视频通道（A/B）：自包含**。Playwright 的 ffmpeg 随浏览器安装到本机缓存（Windows 上为 `%USERPROFILE%\AppData\Local\ms-playwright\` 之类，取决于安装方式），**不读系统 PATH**；存在 `PLAYWRIGHT_SKIP_FFMPEG_INSTALL=1` 环境变量可跳过自带 ffmpeg 而回退系统 PATH——反向证明默认自带。离线部署只需在联网机把 `node_modules` + browsers 缓存（含 ffmpeg）整体拷贝到内网机并设好 `PLAYWRIGHT_BROWSERS_PATH`。**不需要任何联网编码服务**。
- **转码兜底（webm→mp4 等）：**仅当外部消费端需要时执行。本机无 ffmpeg → 二选一：
  1. **直接复用 Playwright 自带 ffmpeg binary**（最省：已在盘上，`require('playwright-core')` 不便暴露路径时，从 browsers 缓存目录按版本定位即可）；
  2. 或安装 `ffmpeg-static`（npm，成熟/周下载量大；Windows x64 静态 binary 解压约 **70–100 MB**，`postinstall` 联网下载——内网安装需预置，可设 `FFMPEG_BINARIES_URL` 指向内网镜像）。
- **纯 JS 封装替代评估（Node 主进程内把 JPEG 帧流做成视频）**：
  - `mp4-muxer` / **`mediabunny`**（其后续版本）：纯 TS 的多媒体**封装/转封装/转换**工具，本身**不含 JPEG→视频轨编码链**；内置编解码依赖 **WebCodecs API**（浏览器能力），Node 侧 `@mediabunny/server` 主要用于容器读写/转封装，**不能凭空把 JPEG 序列编码成 WebM/MP4**。要让它工作需先在页面内（受控 Chromium 里用 WebCodecs 硬编）产出码流——架构上绕远、收益低。
  - 结论：**Node 主进程侧把 JPEG 帧流封装成视频，没有成熟、开箱即用的纯 JS 编码方案**；ffmpeg（Playwright 自带或 ffmpeg-static）是唯一现实路径。这不构成选择 raw CDP 的障碍——因为选 A 已把 ffmpeg 一并解决。

---

## 4. 截图策略与分工建议

### 4.1 通道能力边界

- **viewport 截图**（`page.screenshot({clip: viewport})`，即 `fullPage:false`）：体积小、语义 = "用户此刻看到的画面"，是状态快照的视觉字段的首选形态。
- **fullPage 全页截图**（`page.screenshot({fullPage:true})`）：
  - 受 Chromium 软件合成**最大纹理尺寸**限制，社区普遍经验上限为**单张高度 16384 px**（部分 GPU 后端 32768），超过会裁切/重复/或渲染进程 OOM 崩溃；
  - 内存成本与页面像素成正比（如 1280 宽 × 3 万高裸位图 ≈ 150 MB+，叠加合成可到 0.5 GB+，曾导致真实生产崩溃）；
  - 固定/粘性元素（表头、导航）会在全页图里逐屏重复。
  - **结论：fullPage 只适合 ≤ ~1.5–2 万 px 的中等页面，且建议优先 JPEG**；业务平台常见的"超长表格/列表"（几万行）应走**分块截屏**：先测 `scrollHeight`，若超阈值则按 viewport 高度分段 `clip` 截取 + 逐块滚动触发懒加载，最后拼图；分块时注意 sticky 表头只应保留首块（或裁剪重复）。**分块拼接属于 06/07 快照取图侧的实现职责**，本工单只确认它"必要且可行"。
- 视频通道**不**负责精确保住"整页内容"（连续滚动过程中 720p 视频里的远处文字不可辨读）；**完整页面内容主要由 fullPage/分块截图 + 07 DOM/语义结构**共同承载。

### 4.2 与 06 状态快照的职责分工（建议口径，供 06 与 04 Schema 参考）

- **视频 = 连续兜底层**：单一、持续、被动、低开销，覆盖"两次快照之间的过渡与操作过程"，**不承担精确业务状态责任**；由采集框架启动/停止/分段（本工单），不由快照触发拍。
- **viewport 截图 = 状态快照的视觉字段**：**由 06 的快照触发策略驱动**（"该记新状态了"才拍），保证每份快照都有一张"用户当时所见"，且与 DOM/语义结构同帧——这是快照正确性的一部分，不应外包给视频抽帧。
- **fullPage / 分块全页截图 = 快照内的低频补充**：只在**关键页面状态切换**（进入新业务页面、大列表首屏、提交后结果页等）由快照策略额外触发一次，属"按需长视图"，不是每拍都有。
- **独立周期节拍截图（不绑快照）**：默认**不需要**——视频已覆盖连续视觉，独立周期截图与快照内容重叠、白白耗盘。**唯一例外是视频通道整体降级不可用**时，降级为低频节拍截图兜底（§5）。

---

## 5. 兜底降级策略

| 层级 | 措施 |
|---|---|
| 0（常态） | `page.screencast.start({path, size:{1280,720}, quality:80})`；**每 5 分钟 `stop()`→`start()` 分段落盘**（新 API 语义：stop 即保存到该段 path），把"崩溃全丢"缩为"最多丢最后一段 ≤5min" |
| 1（进程退出保护） | 外层 `try/finally`：收到 SIGINT/SIGTERM/用户点停止时，先 `screencast.stop()` 再 `context.close()`；录制循环内任何异常都走 finally 触发 stop+close，避免 0 字节文件 |
| 2（screencast API 不可用/异常，如 Playwright <1.59） | 回退 `context.recordVideo({dir, size})` 整段录制（接受"必须 context.close 才出片"的约束），视频路径等 close 后统一收集进档案 |
| 3（视频整体不可用：screencast/recordVideo 均失败） | 降级为**低频节拍截图**（建议每 15–30 s 一张 viewport JPEG）作为伪连续视觉；同时正常快照截图不受影响（截图通道独立）。organize 阶段可选地把节拍 JPEG 序列经 ffmpeg 合成低帧率视频 |
| 4（浏览器侧全部不可用，理论上限） | 最终才考虑 `ffmpeg gdigrab` 桌面/窗口捕获（需携带静态 ffmpeg + 依赖 Chromium 窗口不被遮挡/最小化）；通常不触发 |
| 自包含兜底 | 视频编码所需 ffmpeg 一律用 Playwright 自带 binary；内网离线 = 预置 browsers 缓存（含 ffmpeg），无联网编码服务 |

---

## 6. 待原型校准点（供实现/06 阶段验证，不阻塞本决策）

- Playwright 自带 ffmpeg 在当前版本的确切缓存路径与跨机拷贝方式（离线部署清单）；
- headful + 真人操作 30 分钟会话：实测 CPU 峰值/常驻、实际 webm 体积（校准 §3.2 表格）、文字在 720p 下的可辨读性、quality 80 vs 90 的体积差；
- 最小化/后台 tab 对 screencast 帧率的实际影响（验证 §2 标注的风险点，正常操作下应为低风险）；
- 超长表格页分块截图在 sticky 表头场景下的拼图效果。

---

## 7. 参考来源

**Playwright（官方）**
- Videos 指南（视频仅在 context 关闭时保存）：https://playwright.dev/docs/videos
- BrowserContext `recordVideo` 选项（dir/size、关闭才保存、默认 fit 800×800）：https://playwright.dev/docs/api/class-browser#browser-new-context-option-record-video
- `Screencast` 类 API（start path/onFrame JPEG/quality/size、stop 即保存）：https://playwright.dev/docs/api/class-screencast
- v1.59 Release Notes（Screencast 新 API 发布说明）：https://playwright.dev/python/docs/release-notes
- 源码语义佐证（Screencast/VideoRecorder：ffmpeg stdin + jpegjs + VP8 WebM、25fps 目标、操作处 burst 节流）：https://leeroopedia.com/index.php/Implementation:Microsoft_Playwright_Screencast
- ffmpeg 缺失提示与 `npx playwright install ffmpeg`（证明自带管理）：https://github.com/microsoft/playwright/commit/13b45cbd78a1d884cfe0a1fa2a79369d564dff6d

**Chrome DevTools Protocol（官方）**
- `Page.startScreencast` / `screencastFrame` / `screencastFrameAck` / `Page.stopScreencast`（format jpeg/png、quality 0–100、maxWidth/maxHeight、everyNthFrame、maxFramesInFlight=3）：https://chromedevtools.github.io/devtools-protocol/tot/Page/

**ffmpeg（官方）**
- gdigrab 设备（desktop / title= / hwnd=、video_size、framerate、offset_x/y、draw_mouse、show_region 与窗口捕获不兼容）：https://ffmpeg.org/ffmpeg-devices.html#gdigrab

**编码/库能力**
- mediabunny（纯 TS、编解码依赖 WebCodecs、Node 侧 @mediabunny/server 用于读写/转封装）：https://github.com/Vanilagy/mediabunny
- ffmpeg-static（npm，静态 win64 binary、postinstall 联网下载、支持镜像 URL）：https://www.npmjs.com/package/ffmpeg-static
- Playwright ffmpeg 自带/跳过机制（PLAYWRIGHT_SKIP_FFMPEG_INSTALL 回退系统 PATH）：https://www.technetexperts.com/playwright-ffmpeg-installation-exclude

**fullPage 截图限制（社区实践，Chromium 纹理上限非官方硬文档）**
- 16384px 上限与分块/JPEG 建议：https://screenshotapi.net/blog/how-do-you-take-a-full-page-screenshot-in-playwright
- 内存成本与 16k/32k 高度限制：https://snap-render.com/blog/full-page-screenshot-nodejs
- 超长页 OOM/崩溃实例（raw bitmap 内存计算）：https://nuxttitle.vercel.app/erik_df43be0db3da3f32f636/3153099
