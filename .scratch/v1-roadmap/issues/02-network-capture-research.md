# 02 网络层采集方案调研

Type: research
Status: resolved
Blocked by:

## Question

Node.js + TS + Playwright 底座下，**全量记录 HTTP / XHR / Fetch 与 WebSocket 帧**，选哪条通道：

- Playwright `page.on('request'/'response')`（含 `response.body()` 读取）；
- raw CDP `Network` domain 会话；
- 页面注入 patch（改写 `fetch` / `XMLHttpRequest` / `WebSocket`）；
- 或组合方案？

需要调研并定案：

1. 各通道对请求方法 / URL / 时间 / 状态 / 请求体 / 响应体的覆盖度与可靠性边界（重定向、预检、流式响应、大 body、压缩）；
2. WebSocket 帧（upgrade、收发消息、二进制）在三条通道下的可记录性（Playwright 无原生 WS API，需确认 raw CDP 或注入 patch 的路径）；
3. 记录过程对页面性能与网络行为的影响（应满足"不影响原业务系统"原则）；
4. 推荐通道组合 + 最小记录格式建议（字段草案，供 04 Schema / 08 关联模型使用）。

## 验证方式

对公开站点（含至少一个使用 WebSocket 的站点）做受控采集实验，输出覆盖度对照。

## 产出

- 研究报告：`.scratch/v1-roadmap/research/02-network-capture-research.md`；
- 选型建议结论（写回本工单 Answer 并置 Status: resolved）。

## Answer

推荐组合：Playwright 高层事件（request/response/requestfinished/requestfailed）为主通道 + 每页一个 raw CDP Network 会话作增强（抬 body 缓存上限、WS 帧级时间、SSE 逐条消息、Preflight/原始头），注入 patch 不做主通道（与"不影响原业务系统"冲突，仅作按需应用层增强）。前提修正：Playwright 原生已有 WS 帧 API（page.on('websocket') + framesent/framereceived，payload 为 string|Buffer），但缺帧级时间戳，故 WS 帧记录推荐走 CDP webSocket* 事件。body 保留策略：元数据全量、body 仅对 xhr/fetch/eventsource 白名单按"逐请求 10MB + 会话配额"保留，在 requestfinished 后异步读盘并加超时（response.body() 依赖 inspector cache，>~10MB 会被逐出）。时间戳统一到 epoch ms，靠 requestWillBeSent 的 wallTime/timestamp 校准单调钟。报告见 research/02-network-capture-research.md。
