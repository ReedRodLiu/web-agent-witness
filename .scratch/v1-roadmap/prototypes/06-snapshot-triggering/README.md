# 06 状态快照触发与限流去重 · 原型脚手架

> throwaway：验证「什么时候建快照、什么时候不建」（§5.3 + §12），产出触发策略定案数据。
> 复用底座：01 `buildGlue`（第一段注入）+ 05 `buildFloatUi`（第二段）+ 06 `buildSnapGlue`（第三段，本目录新增）。

## 结构

| 文件 | 职责 |
|---|---|
| `src/snap-glue-injection.js` | 第三段注入：MutationObserver 聚合 + 重要状态信号（弹窗/菜单/展开/Tab/编辑态）+ `dom-change` 节流上报 + 静默状态/longtask 接口 |
| `src/start-capture.js` | Node 外壳：触发调度（nav/after-action/route 分类/suggest/submit-before/manual-save）、稳定判据轮询、结构指纹相似度去重、最小间隔限流、`snap.mark` 落盘、`raw/meta/snapshots.json` 校准数据 |
| `fixture.html` | 确定性自测页：异步渲染 20 行 / 重放同内容（去重）/ dialog hidden 切换 / aria-selected Tab / aria-expanded 折叠面板 / select / textarea / 表单提交 / pushState |
| `probe-snap-glue.js` | document-start 注入安全探针（模式同 05 `probe-float-init.js`） |

## 运行

```bash
# 依赖（口径同 01/05：每目录各装一次；本原型走 msedge 通道，无需下载浏览器）
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install

# 1. 注入层安全探针（期望 PASS：errors=[]、lastWhy=dialog-open）
npm run probe

# 2. fixture 确定性自测（触发/稳定/去重/重要旁路 全断言；--headless 可无头）
npm run selftest

# 3. 真实浏览（headful，人工或 Cua 子代理操作；结束=悬浮按钮/关窗/回车）
npm start -- --url https://example.org
```

## 输出

- `out/run-<UTC>-<4hex>/raw/timeline.ndjson`：统一时间线（04 布局；快照 = `snap.mark` 行，06 内容字段素材）
- `out/run-<UTC>-<4hex>/raw/blobs/shot/snap-<seq>.png`：快照截图（外置 ref）
- `out/run-<UTC>-<4hex>/raw/meta/snapshots.json`：**校准数据**（params / 逐次决策 keep-skip / 相似度分布 / 汇总）

## snap.mark 内容字段（06 定稿素材，挂 04 冻结骨架 additive）

```jsonc
{"kind":"snap.mark","snapshotId":"snap-00042","why":"dialog-open","important":1,
 "stable":{"waitMs":1240,"quietSig":810,"quietAny":310,"longQuiet":1300,"netInflight":0,"readyState":"complete"},
 "sim":{"score":0.61,"threshold":0.92,"decision":"keep|keep-important|bypass-manual","prevSeq":35},
 "routeInfo":{"type":"path|query|hash","from":"…","to":"…"},   // 仅 why=route
 "byActionSeq":41,                                              // 最近操作事件 seq（可得时）
 "shot":{"file":"raw/blobs/shot/snap-00042.png","size":123456}}
```

`why` 词汇表：`manual-save`（05 已定案）/ `submit-before` / `dialog-open` / `dialog-close` / `menu-open` / `menu-close` / `expand-open` / `expand-close` / `tab-switch` / `dropdown-change` / `edit-enter` / `edit-exit` / `route` / `nav` / `after-action` / `dom-change`。

## 参数与处置（2026-09-05 HITL 拍板）

| 参数 | 默认 | 语义 |
|---|---|---|
| `QUIET_SIG_MS` | 800 | 距上次显著/重要变化的静默窗口 |
| `QUIET_ANY_MS` | 300 | 距上次任意 mutation / longtask 的静默窗口 |
| `MAX_WAIT_MS` | 3000 | 稳定等待硬上限（超时也拍） |
| `NET_WAIT_CAP_MS` | 2000 | 网络在途等待上限 |
| `MIN_INTERVAL_MS` | 2000 | generic 自动快照最小间隔 |
| `SIM_THRESHOLD` | 0.92 | 相似度去重阈值（仅 generic；important 旁路） |

> 拍板（2026-09-05）：`SIM_THRESHOLD=0.92` **冻结**（n=38 分离干净、零误杀）；其余四参数维持默认值、标「待补样」（缺半渲染/漏拍反例数据，map 雾区登记）。

> 稳定判据勘误（2026-09-05）：rAF 帧数不可用作「页面忙碌」判据——页面注册 rAF 循环后浏览器即按刷新率持续产帧，帧数只度量刷新率（无头实测 65 帧/400ms）。改用 MutationObserver 双静默窗口 + PerformanceObserver longtask + 网络在途 + readyState。另：标准 MutationRecord 无 `newValue` 属性，属性变更判定必须 `attributeOldValue: true` + `oldValue`/`getAttribute` 对比（首跑探针实证）。

> 独立双轴审查修复（2026-09-05，结论 PASS WITH NON-BLOCKING NOTES）：S1 seal 末行契约（page-open/close/nav 加 finalizing 门禁）；S2 stable 哨兵污染（状态 0 → 记 null，判定侧按无穷静默）；P1 expand-open/close 补 fixture 用例与自测断言；P2 route path/query 补 http 同源用例（collector 增 GET /fixture）与断言；P4 manual-save 行补 important 字段。自测扩至 21 断言。
>
> P2 用例暴露新竞态（2026-09-05 实证）：framenavigated 对**同文档 pushState（含 path/query 变化）也触发**，原「按 URL pathname/search 对比重置 lastRouteUrl」会把基准提前刷成新 URL，随后到达的 route 记录被 classifyRoute 误判 `'same'` 静默丢弃（hash 用例不触发该条件，故此前未暴露）。修复：基准重置点移至 `domcontentloaded`（仅真实跨文档加载触发，pushState 不触发）。

## 已知边界（原型期接受）

- collector 事件按 URL 匹配 Page（05 同款 S3 类竞态，单人场景不触发）；
- 多标签页并行快照调度未实测（map 雾区既有项）；
- 单行 input 不作编辑态重要信号（HITL 已定案 2026-09-05：维持现状，由 change + after-action 兜底）；
- CSP `connect-src` 受限页 fetch collector 静默失败（01/05 既有雾区，V1 切 addBinding 解）；
- `submit-before` 跨文档提交时序滞后：提交即导航时截图可能落在 framenavigated 之后（S3 审查登记，R2 seq67 实证「提交前」拍到导航中状态；V1 方向 = 拦截时先同步 CDP 截图再放行，行内补 startedAt/ts 差值便于审计）；
- 内部浏览器页未过滤：`edge://permission-request-dialog` 等内部页的 dom-change 快照混入业务数据（S5 审查登记，R2 snap-00008/00050 实证；V1 过滤 `edge://` `chrome://` `devtools://` 并以 skip decision 留痕）。
