# 02 网络层采集方案调研报告

> 对应工单：`.scratch/v1-roadmap/issues/02-network-capture-research.md`
> 调研方式：一手资料文档比对（Playwright 官方文档 / Chrome DevTools Protocol 文档 / Playwright 源码与官方 issue），未做浏览器实测（按工单约定"文档对比足够时以文档为准"）。
> 结论性质：技术路线建议，供 04（档案 Schema）/ 08（关联模型）采纳。

---

## 1. 结论摘要（推荐通道组合）

**推荐组合：以 Playwright 高层事件为主通道 + 每页一个 raw CDP `Network` 会话为增强通道，不把"页面注入 patch"作为主通道。**

| 角色 | 通道 | 承担内容 |
|---|---|---|
| 主通道（元数据 + body） | Playwright `page.on('request'/'response'/'requestfinished'/'requestfailed')`，在 `requestfinished` 按保留策略读 `response.body()` | 全部 HTTP 资源的 方法/URL/状态/请求体/响应体/资源类型/所属 frame，`redirectedFrom/To` 链 |
| 增强通道（每页一开） | `page.context().newCDPSession(page)` + `Network.enable`（带 `maxTotalBufferSize`/`maxResourceBufferSize`/`maxPostDataSize`） | ① 抬高 inspector-cache 上限，缓解大 body 被逐出（issue #13449）；② WS 帧级单调时钟与 `opcode`/`mask`；③ SSE 逐条消息 `eventSourceMessageReceived`；④ 预检 / `*ExtraInfo` 原始头 / 缓存 304 等 Playwright 层被折叠的信息 |
| 按需增强（默认关） | 页面注入 patch（`fetch`/`XMLHttpRequest`/`WebSocket`） | 仅当后续要"应用层调用语义 / 同步调用栈 / 页面视角参数"时才启用；与"不影响原业务系统"原则相抵，维护脆弱 |

两条调研中必须修正工单前提的事实：

1. **Playwright 原生已有 WebSocket 帧 API**：`page.on('websocket')` 会得到 `WebSocket` 实例，其 `framesent` / `framereceived` 事件给出 `{ payload: string | Buffer }`（文本帧为 string，二进制帧为 Buffer）。"Playwright 无原生 WS API"的前提不成立。其缺陷是没有帧级时间戳（见 §3）。
2. **`response.body()` 不是"想要就一定有"**：它走 Chromium inspector cache（`Network.getResponseBody`），约 >10MB 级 body 会被逐出并抛 `Request content was evicted from inspector cache`（microsoft/playwright#13449，24.9MB JSON 复现）。"全量保留 body"有硬边界，必须配容量预算（见 §4）。

---

## 2. 三条通道能力对照表

覆盖度逐维度对照（"✓"=可靠覆盖，"△"=有条件/需注意，"✗"=基本不可见）：

| 维度 | ① Playwright 事件 | ② raw CDP `Network` | ③ 页面注入 patch |
|---|---|---|---|
| 资源范围 | ✓ document/stylesheet/image/media/font/script/xhr/fetch/eventsource/manifest/other 全部 HTTP 资源，含 404/5xx（仍走 `requestfinished`），失败走 `requestfailed` + `failure().errorText` | ✓ 同左（`ResourceType` 枚举另含 `Preflight`/`Ping`/`SignedExchange`/`Prefetch` 等更细类型） | ✗ 只覆盖被 patch 的 `fetch`/`XHR` 出口；**看不到** 导航、img/script/css/link、`sendBeacon`、manifest 等不经它们的请求 |
| 方法 / URL / 状态 | ✓ `method()`/`url()`/`status()`；重定向链用 `redirectedFrom()/redirectedTo()` 串联 | ✓ `request.url/method`、`response.status`，重定向经 `requestWillBeSent.redirectResponse` + 新 `requestWillBeSent` | △ 只看到应用传入的 URL 与方法；真实上线的最终 URL/重定向不可见（除非 `redirect:'manual'` 场景由应用自己处理） |
| 请求头 | △ `headers()` **不含 cookie 等安全头**；`allHeaders()`/`headersArray()` 才含，但属额外调用 | ✓ `requestWillBeSentExtraInfo.headers` 为**真正上线**的原始头（含 cookie/UA/自动头）；注意与 `requestWillBeSent` **顺序不保证**、非每个请求都有 ExtraInfo | ✗ 只见页面自行设置的头；浏览器自动补充与 CORS 过滤后不可见 |
| 请求体 | ✓ `postData()` / `postDataBuffer()`（字符串/二进制）；`postDataJSON()` 提供解析便利 | △ `request.postData`（超长会被省略，用 `hasPostData` 标记）、`postDataEntries`；multipart 含文件时 `getRequestPostData` "omitting files"，二进制标 `base64Encoded`；`maxPostDataSize` 可配 | △ 能拿到 app 传入的 `RequestInit.body`（FormData/Blob 等原始形态），但流式 body 只可读一次、需小心消费；语义最贴近调用点 |
| 响应头 | △ `headers()` 不含安全相关头；需 `allHeaders()` | ✓ `response.headers` + `mimeType`/`charset`/`timing`；`responseReceivedExtraInfo.headers`（wire 原始头），且 CORS 失败时无 `responseReceived` 但有 ExtraInfo `statusCode` | ✗ 只能看到 CORS 暴露给页面的**头子集** |
| 响应体 | ✓ `body()`/`text()`/`json()`（浏览器已解码）；△ 受 inspector-cache 容量约束，未下载完会挂起（流式/SSE 危险） | △ `getResponseBody(requestId)` 同受 cache 约束；`dataReceived.data` 为实验性、通常需 `streamResourceContent` 才逐步填充 | △ 需先 `clone()` 再读，代价是整体进内存；页面若自己消费过 body 则拿不到；**不适用永不结束的流** |
| 时间 | △ 事件到 Node 的时间是"到达时刻"；`request.timing()`：`startTime` 为 **epoch 毫秒**，其余阶段相对 `startTime`（即 Resource Timing），`responseEnd` 于请求结束时可用 | ✓ 每个事件带 `timestamp`（monotonic 秒），`requestWillBeSent` 另有 `wallTime`（epoch），`response.timing` 同源 ResourceTiming；校准双时钟天然成对 | ✓ `performance.now()` 与页面同钟（最易对齐应用事件），但无网络栈精确时刻 |
| 重定向 | ✓ 显式链；每个中间 hop 是独立 Request | ✓ `redirectHasExtraInfo` + 连续事件；中间响应无 body | ✗ 浏览器自动跟随，中间 3xx 对应用不可见 |
| CORS 预检 | △ 非拦截下 Preflight 被映射为 `resourceType='other'`（易被漏记/难识别）；**拦截（route）开启时 Playwright 自动代答 204 并吞掉**，用户 handler 看不到（源码确认） | ✓ 独立事件：`type=Preflight`、`initiator.type='preflight'`、`initiator.requestId` 指向触发请求 | ✗ 预检由浏览器网络栈完成，应用层看不到 |
| WebSocket | ✓ `page.on('websocket')` + `framesent`/`framereceived`（`payload: string\|Buffer`）；**context 级无 websocket 事件**，需逐 page 订阅 | ✓ `webSocketCreated/WillSendHandshake/HandshakeResponseReceived/FrameSent/FrameReceived/FrameError/Closed`，帧带 `timestamp` + `WebSocketFrame{opcode,mask,payloadData}` | △ 自包一层 `send`/`onmessage` 记录应用层消息；能加关闭码/原因/事件回调上下文，但改动全局构造器风险最高 |
| 大 body / 流式 | △ 在 `'response'` 回调里 `await body()` 对媒体/SSE 等永不结束的流会**一直挂起**；应在 `requestfinished` 之后读并加超时 | △ 同一约束；cache 上限见 §4 | △ 同理需整体缓冲，且二次读取成本 |
| 缓存命中 | ✓ 缓存命中仍有 response 事件（`fromDiskCache`/`fromServiceWorker()` 等方法可查来源）；`fromServiceWorker` 场景有独立字段 | ✓ `requestServedFromCache` 单独事件；`response` 对象标 `fromDiskCache/fromServiceWorker/fromPrefetchCache` | △ 页面无感知，缓存与否取决于应用调用，非网络事实 |
| SSE | △ EventSource 连接表现为一个**永不 finished** 的普通请求；**逐条消息不可见** | ✓ `eventSourceMessageReceived`：每事件 `eventName`/`eventId`/`data` + 单调时钟 | ✗ 见"响应体"（流式不可读）；除非另包 EventSource |
| 页面关闭瞬间 | △ 关闭/崩溃瞬间 in-flight 请求收 `requestfailed`（`net::ERR_ABORTED`）；但**已发生未投递**的事件会丢 | △ 会话 detach，同丢；需尽早建会话 + 失败事件兜底 + close 时 flush | ✗ JS 上下文销毁即断，最后微任务间隙的帧易丢 |
| 对原系统影响 | ✓ 纯观察（不 route 就不拦截） | ✓ 纯观察 | ✗ 改写全局原型，页面可检测（原型指纹）、可能改变被 patch 对象行为与错误时序 |
| 实现/维护成本 | 低（高层封装，事件/对象语义成熟） | 中（要自建 requestId 状态机、匹配 ExtraInfo、双时钟校准） | 高（需保全 API 面：属性描述符、异步次序、子类化、页面自身再包装） |

**结论**：覆盖度上 CDP 最全、最"无歧义"；Playwright 高层事件覆盖了业务留痕 90% 需求且成本最低；patch 在"范围"上最窄（缺全部子资源请求与真实网络事实），在"应用语义"上最深，但代价是侵入原页面——与仓库 CONTEXT 的"不影响原业务系统：只观察和记录"原则直接冲突，故不作主通道。

---

## 3. WebSocket 结论

**事实修正**：Playwright 原生支持 WS 帧检查（自 v1.9 起）：

```js
page.on('websocket', ws => {
  ws.on('framesent',     e => /* e.payload: string | Buffer */);
  ws.on('framereceived', e => /* e.payload: string | Buffer */);
  ws.on('close', () => {});
});
```

（[docs/network#websockets](https://playwright.dev/docs/network#websockets)、[class-websocket](https://playwright.dev/docs/api/class-websocket)）

三通道对 WS 的可用性：

- **Playwright 原生**：能拿到打开 URL、收发帧内容（自动区分文本/二进制），语义最省事。**缺陷：帧事件无时间戳**（`framereceived` 事件数据只有 `payload`），只靠 Node 侧到达序 → 帧与"操作→页面更新"的关联只能到"序"级。
- **raw CDP**：`webSocketCreated`（requestId/url/initiator）→ `webSocketWillSendHandshakeRequest`/`webSocketHandshakeResponseReceived`（可记握手真实请求/响应头与状态）→ `webSocketFrameSent`/`webSocketFrameReceived`（每帧带 **monotonic `timestamp`** 与 `WebSocketFrame{opcode, mask, payloadData}`）→ `webSocketFrameError`/`webSocketClosed`。CDP 类型定义明确：**该帧表示"整条消息"而非分片**；`opcode==1` 时 `payloadData` 为 UTF-8 文本，否则为 base64 二进制。缺点是要自行处理 requestId 分组。
- **注入 patch（patch `WebSocket`）**：能记录应用层语义（`send()` 调用参数、`onmessage` 回调消息、`close` 的 code/reason、调用时同步栈），是唯一能在**发送瞬间**同步抓应用层对象（Blob/ArrayBuffer 等）与调用栈的路径；但需保留原生行为全貌，且无法提供真实握手响应头等网络层事实。

**推荐**：V1 使用 **raw CDP `webSocket*` 事件作为 WS 主记录通道**——在已推荐的每页增强 CDP 会话里统一收（时间戳、opcode、mask 一次到位）；若后续为简化放弃增强会话，则退化为 Playwright `page.on('websocket')`（够留痕，只是帧时间靠到达序）。**注入 patch WebSocket 默认不启用**，保留为"需要应用层调用上下文做关联（08）"时的按需选项，且应与整体 patch 开关一致。

（另注意：WS 只在 page 上发事件，context 级无对应事件；多页/弹窗需在 context 的 `page` 事件里逐页订阅，或对每页开 CDP 会话。）

---

## 4. 响应体（body）保留策略

结论一句话：**元数据全量、body 按"资源类型白名单 + 逐请求/全局容量预算"按需保留，读取一律排到 `requestfinished` 之后的受限队列并带超时，先写盘后释放。**

依据与要点：

1. **硬边界**：`response.body()` 依赖 Chromium inspector cache，过大响应会被逐出（`Network.getResponseBody: ...evicted from inspector cache`，microsoft/playwright#13449，24.9MB JSON 可稳定复现）。缓解：在增强 CDP 会话对 `Network.enable` 传 `maxTotalBufferSize`/`maxResourceBufferSize`（issue 内确认可缓解）；但**不建议依赖"无限放大缓存"实现全量**——缓存与 Node 内存都会随保留量线性膨胀。
2. **默认白名单**：仅对 `resourceType ∈ {xhr, fetch, eventsource}` 保留响应体（业务平台接口基本全部经由此类）；`document` 只记元数据（HTML 内容由快照体系/04 承担，避免与 DOM 快照重复）；`stylesheet/script/image/media/font` 等一律只记元数据。请求体（postData）对 `xhr/fetch` 默认保留。
3. **容量预算**：逐请求上限（建议默认 10MB，与 inspector-cache 边界对齐；超限标 `bodyTruncated: true` 且不调用 `body()`）；全局会话预算（如 200–500MB 或磁盘额度），超限后降级为"只记元数据"并在会话末尾打一个 `meta.policy` 记录说明。
4. **读取时机与防挂**：**绝不在 `'response'` 事件回调里 `await body()`**——对媒体/SSE/永不结束的流会挂起。正确姿势：`response` 事件只记录元数据与 `requestId`；待 `requestfinished`（或 `await response.finished()` resolve）后把 `(requestId, url, resourceType)` 推入**有界并发队列**（如 4–8 路），读 body 用 `Promise.race` 加超时（如 30s），写盘后立即释放引用。对 `eventsource`/`media` 等不触发 `requestfinished` 的流式连接，直接跳过 body。
5. **编码/体积口径**：`body()`/`getResponseBody` 返回的是浏览器**解码后**内容（gzip/brotli 已解）；"线上字节数"另取 `request.sizes()`/CDP `encodedDataLength`。记录时应同时存 `sizeDecoded`（内容长度）与 `encodedDataLength`（线上长度），避免压缩响应造成体积口径混乱。
6. **性能影响表述**：元数据路径（事件流本身）开销可忽略；body 保留的成本是 浏览器侧缓冲 + Node 侧拷贝/写盘，随保留总量线性增长。配额制是"原始采集优先完整"与"不影响原业务系统"两条原则的交点——完整靠**覆盖面**（所有请求的头与结构），不靠**无限体积**。

---

## 5. 时间戳对齐要点（供 08 关联模型复用）

存在三类时钟，先统一坐标系再记录：

1. **CDP monotonic**：CDP 网络事件自带 `timestamp`（秒，单调递增、基于浏览器内部时钟），与页面 `wallTime`（epoch 秒）在 `requestWillBeSent` 上成对出现 → **每请求天然给出一组校准样本**：`offsetMs = wallTime×1000 − timestamp×1000`，会话内取中位数得到该会话的"monotonic → epoch"换算常数（不同 target 应各自校准）。
2. **页面 performance**：`performance.timeOrigin`（epoch）+ `performance.now()`（ms，相对 timeOrigin）。Resource Timing（`PerformanceResourceTiming`）的 `startTime/responseEnd` 即基于页面 timeOrigin；而 Playwright `request.timing().startTime` 文档明确为 **epoch 毫秒**、其余阶段相对它 → HTTP 阶段时刻无需换算即可与墙钟对齐，并与页面自己的 `performance.getEntriesByType('resource')` 同源可比。
3. **Node / 事件到达时刻**：Playwright 回调里拿 `Date.now()` 只是"投递时刻"，与真实网络事件差 ms 级且带抖动，**只能做粗粒度时间轴**。

记录要点建议：

- **统一坐标系用 epoch ms（`tEpochMs`）**，NDJSON 每行同时保留原始刻度字段供后期复核（CDP 的 `tMonotonic`、需要时 `wallMs`），避免早期换算损失精度。
- 会话开头写一条 `meta.clock` 记录：`timeOrigin`（页面 epoch）、会话的 monotonic→epoch offset 样本、Node↔页面单次同步样本（`evaluate(() => ({nodeNow: Date.now(), perfNow: performance.now(), timeOrigin: performance.timeOrigin}))`）。
- **WS 帧时刻**：Playwright 帧事件无时间戳，只有到达序；要帧级对齐必须用 CDP `webSocketFrameReceived/Sent.timestamp`（这是推荐 WS 走 CDP 的直接理由）。
- **跨 frame**：跨域 iframe 有各自的 `timeOrigin`；HTTP 请求要记 `frameId`（Playwright `request.frame()`），避免把不同页面时钟混算。V1 以同源平台为主，此风险低但字段要留。
- **操作→请求→页面变化**（08）：用户操作在 Node 侧记 epoch；HTTP 用 `timing().startTime/responseEnd`（已 epoch 对齐）；DOM/视觉快照在页面内记 `performance.now()` + 回传 timeOrigin → 全部折算到同一 epoch 轴即可 join。**不要用"事件回调到达时刻"代替"事件自带时钟"。**

---

## 6. 最小网络记录字段草案（NDJSON 时间线分片）

建议载体：**追加写 NDJSON**（每行一个 JSON 对象，天然支持崩溃恢复、顺序磁盘 IO、流式消费；后续 04 Schema 可直接吸收）。分片：单一文件或按大小/时间滚动（如 `network-000001.ndjson`…），行内 `seq` 全局递增，便于整理阶段重排与校验；大 body 不内联时引用 `blobs/` 目录外部文件。

通用字段（每行都有）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `seq` | number | 会话内单调递增序号（整理阶段据此重排/去重） |
| `kind` | string | 事件类型，见下 |
| `ts` | object | `{ epochMs: number, monoSec?: number, wallMs?: number }`——统一墙钟 + 原始 CDP 刻度（见 §5） |
| `pageId`/`frameId` | string | 归属页面/框架（多标签与 iframe 归属用） |
| `url` | string | 事件关联 URL（诊断用，冗余存） |

各 `kind` 字段草案：

**HTTP 请求元数据 `net.request`**（在 `request` 事件写）
- `method`、`url`、`resourceType`（Playwright 枚举）
- `headers`：普通头用 `request.headers()`；**cookie/安全头**若要完整再取 `allHeaders()`（成本：多一次协议调用，V1 可按需）或改从增强会话的 `*ExtraInfo` 补
- `postData`: `{ text?: string, base64?: { data, flag } , size, truncated: bool }`（`postData()` / `postDataBuffer()`）
- `redirect`: `{ redirectedFromSeq?, redirectedToSeq? }`（指向链上相邻请求的 seq）或 `isRedirect`
- `initiator`: `{ type, url?, stack? }`（CDP `initiator`；Playwright 未直接暴露则留空）
- `isNavigationRequest`

**HTTP 响应元数据 `net.response`**（在 `response` 事件写）
- `status`、`statusText`、`headers`（同上去安全头与否的取舍）、`mimeType`、`charset`
- `cache`: `{ fromDiskCache, fromServiceWorker, fromPrefetchCache }`（CDP `response` 或 Playwright 对应标记）
- `sizes`: `{ requestBody, requestHeaders, responseBody, responseHeaders }`（`request.sizes()`）与 `encodedDataLength`
- `timing`: Resource Timing 快照 `{ startTime, requestStart, responseStart, responseEnd, … }`（epoch 基；供 08 join）

**body 载荷 `net.body`**（独立行，避免与元数据行争带宽；只对白名单资源产生）
- `for`: 关联的 `net.request` 的 `requestId`/`seq`；`kind` 载荷：`'request' | 'response'`
- `encoding`: `'utf8' | 'base64'`
- `size`: `{ decoded, onWire? }`；`sha256`（内容寻址/去重）
- `body`（内联，小 body）**或** `ref`: `{ file: string, offset, length }`（外置 `blobs/`，大 body）
- `truncated`: bool（超预算放弃时为 true 且无 body）

**失败 `net.failed`**
- `requestId`、`errorText`（如 `net::ERR_ABORTED`）、`canceled?`/`blockedReason?`（CDP `loadingFailed`）

**WebSocket `net.ws.open` / `net.ws.frame` / `net.ws.close`**
- `open`: `url`、`handshakeStatus?`、`requestId`
- `frame`: `requestId`、`direction: 'sent'|'received'`、`opcode`、`payload: { text? } | { base64? }`、`size`、`truncated?`
- `close`: `code?`、`reason?`（若走 patch 增强才有 code/reason；CDP 只给 closed 时刻）

**SSE `net.sse.msg`**（增强会话 `eventSourceMessageReceived`）
- `requestId`、`eventName`、`eventId`、`data`

**会话级 `meta.clock` / `meta.policy` / `meta.session`**
- 时钟校准样本、policy 生效状态（何时开始降级 body）、浏览器/上下文标识、启动与结束时刻——供整理阶段与 04 档案归一。

建议默认值：单请求 body 上限 10MB、单 WS 文本帧上限 1MB（二进制帧另行配额）、SSE 每条消息自带配额、全局滚动配额、并发读 body 4–8。这些默认值属"策略参数"，最终由 04 档案/12 验收核对清单敲定，此处只定结构。

---

## 7. 参考来源

- Playwright — Network（事件时序 / body / WebSocket 概述）：https://playwright.dev/docs/network
- Playwright — class Request（postData / redirectedFrom|To / resourceType / timing / failure）：https://playwright.dev/docs/api/class-request
- Playwright — class Response（body / finished / headers / allHeaders / serverAddr…）：https://playwright.dev/docs/api/class-response
- Playwright — class WebSocket（framesent / framereceived，payload: string|Buffer）：https://playwright.dev/docs/api/class-websocket
- Playwright — class Page（request / response / websocket 等事件声明）：https://playwright.dev/docs/api/class-page
- Playwright — class BrowserContext（事件清单；确认 context 级**无** websocket 事件）：https://playwright.dev/docs/api/class-browsercontext
- Chrome DevTools Protocol — Network domain（requestWillBeSent + wallTime / *ExtraInfo / responseReceived / loadingFinished / dataReceived / webSocket* / eventSourceMessageReceived / getResponseBody / Network.enable 缓冲参数）：https://chromedevtools.github.io/devtools-protocol/tot/Network/
- microsoft/playwright#13449（>10MB response.body() → "evicted from inspector cache"，及以 Network.enable maxResourceBufferSize/maxTotalBufferSize 缓解）：https://github.com/microsoft/playwright/issues/13449
- microsoft/playwright#37245（拦截模式下 CORS 预检 OPTIONS 不被 route/request 捕获的用户报告）：https://github.com/microsoft/playwright/issues/37245
- Playwright 源码 crNetworkManager.ts（非拦截下 Preflight→resourceType 'other'；拦截下 OPTIONS 预检自动 204 放行且不进用户流程；WS 走独立 webSocket* 事件分发；ResponseExtraInfoTracker 依 requestId 对齐）：https://github.com/microsoft/playwright/blob/main/packages/playwright-core/src/server/chromium/crNetworkManager.ts
