# 04: 网络采集通道（含 WS/SSE 帧级）

**What to build:** 业务人员在页面上做"要问后台要数据"的动作时，网络记录完整跟得上：什么方法、什么地址、什么状态码、花了多久；请求体按白名单采集并受配额约束；如果平台使用 WebSocket 或 SSE，帧级时间线也与操作、快照并列在同一条线上。

**Blocked by:** 01（工程骨架与最小端到端闭环）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.3；工单 02（F5 冻结）、08（F7 additive 澄清：`net.response` 在 requestfinished 落行含完整 timing）。

- [ ] 白名单（`xhr` / `fetch` / `document` / `eventsource`）内每次交互都有 `net.request` + `net.response` 行
- [ ] `net.response` 在 `requestfinished` 时落行并含完整 `timing{start, requestStart, responseStart, responseEnd}`（epoch 毫秒）
- [ ] body 采集遵循白名单 + 逐请求上限 10MB + 会话软配额 200MB；`requestfinished` 后异步读盘；超限走 `blobs/body/` 外置并记降级
- [ ] `net.request` 行带 `byActionSeq`（到达序"最近操作"标注，**非因果断言**）
- [ ] WebSocket 走 CDP `webSocket*` 事件，产出 `net.ws.open` / `net.ws.frame` / `net.ws.close`，帧级时间戳并列且带 `src` 标注，不做 payload 语义关联
- [ ] SSE 产出 `net.sse.msg` 帧级记录（02/08 冻结 kind 表已含该 kind，此前未实现）
- [ ] 请求 / 响应元数据带 CDP 原始刻度 `tCDP{mono,wall}`，可折算到统一 epoch 主轴
- [ ] body 可靠读取边界被登记（≤5MB 可靠、≥10MB 可能被 inspector 逐出），越界走降级码而非静默失败
- [ ] 采集**不改动浏览器实际网络行为**：不以注入 patch 作主通道、不重放、不修改请求
- [ ] 无 WS / SSE 的真实样本时，该通道按"未验证"如实标注，不声称已验证
