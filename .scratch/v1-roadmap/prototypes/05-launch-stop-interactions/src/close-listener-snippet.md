# 关窗结束监听片段（草稿 · 接线说明）

> 对应 交互形态草案.md 子问题2「关窗捕获可靠性」。本片段是 `src/start-capture.js` 中实际使用的监听代码，
> 列出供审查子代理核对「headful 可靠性」与接线点。三入口（悬浮按钮 / 关窗 / 回车）统一走 `finalize()`。

## 接线位置
文件：`D:\development\网页采集\.scratch\v1-roadmap\prototypes\05-launch-stop-interactions\src\start-capture.js`
- 注入段：`await context.addInitScript(glueFloat)` 之后（同文件 main 内）。
- 监听段：main 内 `wirePage` 之后。

## 片段（已落地代码摘录）
```js
// 结束入口②：关窗（context close 在 headful 可靠触发）
context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

// 结束入口③：终端回车 / Ctrl+C
if (process.stdin.isTTY) process.stdin.setRawMode(false);
process.stdin.resume();
process.stdin.on('line', () => requestFinalize('stdin-enter'));
process.stdin.on('data', (b) => { if (b[0] === 3) requestFinalize('Ctrl+C'); });

process.on('SIGINT', () => requestFinalize('SIGINT'));
process.on('SIGTERM', () => requestFinalize('SIGTERM'));
```

## 可靠性要点（与草案结论一致）
- `browserContext.on('close')`：headful 下用户关闭窗口必触发，是主兜底（比单页 `page.on('close')` 更稳，因多标签/多窗统一归 context）。
- `disconnected`：覆盖浏览器进程崩溃/被强杀等 context 事件来不及发的情况，二次兜底 flush。
- `stdin` 回车 + `SIGINT`：完全不依赖浏览器，作为硬兜底（终端在前台时）。
- 三者共享 `finalizing` 布尔锁，避免重复收尾。
- 卸载前业务数据丢失防护：01 注入侧已有 `pagehide`/`visibilitychange` 的 `sendNow()` 兜底（见 01 `capture.js` 注入段），确保关窗前未发队列先 flush 再触发 finalize。
