# ADR-0008: replica-probe sidecar 的边界与交付契约

> 2026-10-22 有限例外见 [ADR-0009](0009-replica-example-data.md)：批准的业务示例数据与原生预报网格可入库并运行时解码；这不放开 `replica-kit`、平台素材或整个 raw 档案的上传限制。

- 状态：Accepted（2026-10-20，Wayfinder #52 / #61 HITL 拍板；采集器与 sidecar 实现待后续票）
- 关联：#55（证据能力）、#56（壳层资源）、#62（正文应用）、#57 / ADR-0006（工程选型）、#58 / ADR-0007（视觉基线）、#54（基线 run）
- 影响面：采集器 additive（`raw/meta/assets.json`、`--also-dom-bundle`、raw DOM URL 脱敏）；新增 `tools/replica-probe/`；新增 `out/replica-kit/<runId>/`

## 1. 背景

#55 的能力盘点确认：现有 `analysis/` + `bundle/` 足以支撑行为骨架、接口面、粗布局与像素参照，但**样式层、静态资源 URL/字节、PAG/地图原始文件、ECharts option/地图状态**缺失。复刻侧必须补齐这些事实，同时：

- 不把复刻运行时依赖注入采集器；
- 不把受限素材（天地图瓦片、行政边界、PingFang、PAG、平台 bundle、背景图中的 3D 地图）提交进仓库；
- 不破坏 ADR-0005 的声明式脱敏边界；
- 不把原始 HTML/文本/凭据放进可外发证据包。

本 ADR 定三件事：**采集器改什么、sidecar 怎么采、产物如何交付给复刻工程**。完整字段/目录/命名契约见 `research/decisions-57-58-61/61-replica-probe-contract.md`。

## 2. 决策摘要

| # | 决策 | 结论 |
|---|---|---|
| 1 | 采集器改动 | 接受两项 additive：`raw/meta/assets.json` + `--also-dom-bundle`（DOM 骨架 JSON） |
| 2 | sidecar 落位 | `tools/replica-probe/` 独立 npm 包；Playwright 1.63.0；不共享采集器 node_modules |
| 3 | 登录态 | 复用采集器 profile（默认 `profile/<runId>`；支持 `profile/edge-shared`）；`--profile-dir` 覆盖 |
| 4 | 补采深度 | P0（DOM/CSS/计算样式/字体/资源/截图）+ P1（ECharts/Leaflet/mapconfig）+ P2（Vue/Pinia 浅快照 + 只读状态走查） |
| 5 | 产物位置 | `out/replica-kit/<runId>/`，与 run 目录并列；`link.json` 关联 runId 与哈希 |
| 6 | 受限素材 | `assets/index.json` 元数据 + `assets/blobs/` 本地受限字节；不进 bundle/仓库/公网 |
| 7 | 失败策略 | 逐项 `status` + `degradations[]`，继续；不自动重试 |
| 8 | 视觉口径 | 沿用 ADR-0007：抓完整界面与逻辑，不追求 100% 像素复刻 |

## 3. 采集器 additive 改动

### 3.1 `raw/meta/assets.json`（A 类，元数据）

- **目的**：补齐 `script/stylesheet/image/font/wasm` 等非网络白名单资源在现有产物中完全不可见的问题（#55 G2）。
- **落点**：`raw/meta/assets.json`（A 类，本地-only，不外发）。
- **内容**：`schema/runId/capturedAt/pages[].frames[].entries[]/counts/redactions/degradations`；每条含 `url/initiatorType/resourceType/transferSize/decodedBodySize/durationMs/startTime/sha256/status`。
- **规则**：
  - `performance.getEntriesByType('resource')`，主页面与可读 frame；跨域 frame 登记 `blocked`。
  - 只登记元数据，**不新增字节下载、不写 header/Cookie/body**。
  - `sha256` 仅当字节已由既有 xhr/fetch 通道落盘时填写，否则 `null`。
  - 上限 5,000 条 / 2 MB / 单 URL 64 KB；超限 `truncated` + degradation。
  - 时机：finalize 前；写盘顺序 `assets.json → manifest.capture.assets → seal`；跨域 `transferSize=0` 如实记录。
  - URL query 的 token-like 值按既有 `sanitizeUrl` 语义脱敏；`hwUserToken` → `<redacted>`。
  - 不进入 `analysis/` / `bundle/`；不改变时间线。
- **为什么进采集器而不是只靠 sidecar**：资源清单是通用能力，run 封存时即应存在；sidecar 可能晚于 run 或被跳过。它不触碰 B 类 policy。

### 3.2 `--also-dom-bundle`：DOM 骨架 JSON（B 类，additive）

- **目的**：让证据包自包含“结构/class/布局”事实，支撑外部复核与复刻；**不把原始 HTML、文本、脚本、输入值或 URL 凭据放进 B 类包**。
- **开关**：新增 `--also-dom-bundle`（默认关）；与既有 `--also-dom` 独立：
  - `--also-dom` → `raw/blobs/dom/*.html`（A 类原始 DOM，本地-only）；
  - `--also-dom-bundle` → `analysis/evidence/dom/<snapId>/<frameRef>.json`（B 类骨架），**不要求** `--also-dom`；骨架在页内克隆生成，不落原始 HTML。
- **骨架内容**：
  - 保留：`tag/id/class/role/type/rect/内联 style 白名单/attrs 仅 data-v-* 与 aria-hidden/children`。
  - 移除：文本节点、注释、`<script>/<style>` 内容、`value/checked/selected/disabled`、`on*`、`href/src/action/formaction` 的 query 值、`data-*`（除 `data-v-*`）、`aria-label/title/alt/placeholder`、`srcdoc/srcset/poster`。
  - 每 frame 一个文件 + `index.json`；2 MB/frame、10 MB/run；超限截断 + `truncated/droppedNodes`。
- **Policy**：新增 `domSkeleton` medium，role = `STRUCTURAL`（keep）；理由 = 只含结构/class/id/几何/内联样式，不含用户文本或值。`config/default-rules.json` 增加 `artifactPolicies` 条目（AP01），规则库 `v` 建议由 2 升 3，`tests/policy-completeness.test.ts` 必须覆盖；`docs/schema-v0.1.md` CHANGELOG 追记。具体 manifest/schema/policy 文本见研究文档 §2.5。
- **明确拒绝**：把原始 HTML 放进 B 类包。原始 HTML 含文本/输入值/内联脚本/`hwUserToken`，会绕过 ADR-0005 的 policy 完备性门禁；如未来确需，必须另立 ADR 并逐字段分类。
- **raw DOM 安全修正**：既有 `--also-dom` 写原始 HTML 时，iframe `src` 可能带 `hwUserToken`。实现票必须在写盘前对 `src/href/action/formaction/style url(...)` 做 URL 属性脱敏，并写 `raw/meta/dom-redactions.json` 计数。该修正属 ADR-0002 的 capture-time 高危秘密阻断，不是新功能。

### 3.3 采集器不改什么

- 不改时间线信封 `v/seq/kind/ts/recv/page`；
- 不改 F1–F7、`SIM_THRESHOLD`、稳定判据、四档脱敏；
- 不把计算样式/CSS 文本/图表 option/地图状态塞进 B 类包（由 sidecar 本地采集）；
- 不把复刻运行时依赖注入采集器；
- 不默认开启新开关；默认产物与现行一致。

## 4. replica-probe sidecar

### 4.1 落位与技术

- `tools/replica-probe/` 独立 npm 包，Node 20 + TypeScript + Playwright 1.63.0（与采集器同版本，复用浏览器缓存）。
- 不共享采集器 `node_modules`、不 import `src/**`；只读 `run-<id>/` 与 `profile/`。
- 输出 `out/replica-kit/<runId>/`；不写采集器 raw/analysis/bundle。

### 4.2 登录态与 profile

解析顺序：

1. `--profile-dir` 显式；
2. `profile/<runId>`（采集器默认 per-run profile；run 结束后仍存在，下一次 run 启动时被清）；
3. `profile/edge-shared`（`--edge-shared-profile` 持久 profile）；
4. 失败 `PROFILE_NOT_FOUND`。

- 若 profile 被采集器占用：`PROFILE_LOCKED`，不等待/不重试。
- 若无登录态：`--login` 打开 headed 页面等用户登录；否则 `AUTH_REQUIRED`。
- **操作纪律**：sidecar 必须在采集 run 结束后、下一次 run 启动前运行；文档与 CLI 明确提示。若使用 `--edge-shared-profile`，可随时运行。

### 4.3 补采深度

- **P0（必备）**：壳 + 正文 iframe 的 DOM（本地完整、脱敏）与 DOM 骨架；计算样式（可见节点子集，含 `::before/::after`）；CSS 规则/变量/`@font-face`；`document.fonts`；资源清单与可 fetch 字节；1920×1080/DPR1 与 800×655/DPR2 截图；viewport/screen/iframe bbox/freeze。
- **P1（必备，best-effort）**：ECharts option（init hook + `getInstanceByDom` 兜底）；Leaflet map center/zoom/bounds/layers/controls；`mapconfig.json`/`mapStyle_np.json`/GeoJSON/tile URL；canvas `toDataURL`（tainted 用截图）。
- **P2（必备，本地-only）**：Vue/Pinia 浅快照（深度 ≤4、数组 ≤5、字符串 ≤200、函数丢弃、token-like 脱敏、circular-safe）；按 `states/jcyb.json` 执行只读 click/scroll 状态走查；每个 state 从重新加载后的默认态开始，selector 候选 >1 即失败不猜；每态 DOM/样式/截图/charts/map。运行时不可访问则 `unavailable`，不失败整体。

### 4.4 产物契约

```text
out/replica-kit/<runId>/
├── manifest.json / link.json / viewport.json
├── shell/{dom.html,dom-skeleton.json,styles.json,css.json,css/,fonts.json}
├── tea-info/{dom.html,dom-skeleton.json,styles.json,css.json,css/,fonts.json}
├── assets/{index.json,blobs/}
├── charts/echarts.json
├── map/{leaflet.json,mapconfig.json,mapStyle_np.json}
├── state/{index.json,deep.json,<stateId>/...}
├── shots/{index.json,regions.json,masks.json,freeze.json,*.png}
└── logs/probe.log
```

- `manifest.json`：`schema: replica-kit/v1`、runId、pageIdentity、captureMode、profile、browser、viewports、counts、degradations、hashes。
- `link.json`：runId、runDir、analysis index 哈希、bundle manifest 哈希、probe manifest 哈希、pageIdentity。
- `assets/index.json`：URL/类型/尺寸/哈希/status/restricted/localPath；`assets/blobs/` 本地受限字节。
- `styles.json`：按节点 `path/selector/tag/id/classes/rect/styles/pseudo`；根字号；截断标志。
- `css.json`：每样式表 href/media/readable/ruleCount/file/error；`css/` 为序列化文本。
- `charts/echarts.json`：实例 id/selector/尺寸/capturedVia/optionShape/optionLocalOnly/error。
- `map/leaflet.json`：实例 center/zoom/bounds/capturedVia/layers；config 指针。
- `state/index.json`：state id/label/status/actions/doms/styles/charts/shots；`readOnly:true`。
- `shots/index.json`：scope/viewport/path/sha256/frozen/masks/regions。
- 命名：资源 `a-<4hex>.<ext>`；CSS `<scope>-<3digit>.css`；状态 `[a-z0-9-]+`；截图 `<scope>-<viewportId>.png`；哈希 `sha256:<64hex>`。
- 完整 schema 见研究文档 §3.5。

### 4.5 脱敏

- URL query 键命中 `token|auth|session|signature|sign|key|ticket|code|credential|jwt` → 值 `<redacted>` 或 `sha256:<16>`；`hwUserToken` 一律 `<redacted>`。
- 不记录 Cookie/Authorization/Set-Cookie。
- 本地 `dom.html`：移除 `<script>` 内容、`on*`、`value`、`srcdoc`；URL 属性脱敏；保留文本仅供本地复刻参考，不进入 B 类包。
- `dom-skeleton.json`：无文本/值/脚本/凭据。
- CSS `url(...)` 脱敏；ECharts `option` 与 Vue `deep.json` 本地-only；`optionShape` 折叠数组/长字符串。
- `assets/blobs/` 仅本地；`restricted:true` 的资源不得进入复刻构建产物或公网部署。
- **默认 `restricted:true`**：所有从目标站捕获的字节一律先视为受限，除非有明确的开源/自有授权证据；不为“看起来通用”的图标/字体/图片自动放行。
- **契约与缓存分离**：交付契约以 `assets/index.json` 的 URL/类型/尺寸/哈希/status 为准；`assets/blobs/` 只是本地分析缓存，不随 `replica-kit` 外发、不进入复刻构建、不提交仓库。

### 4.6 失败与降级

`status`：`captured | metadata-only | blocked | error | unavailable | skipped`。

常见 code：`PROFILE_NOT_FOUND` / `PROFILE_LOCKED` / `AUTH_REQUIRED` / `PAGE_NOT_FOUND` / `BODY_FRAME_NOT_FOUND` / `CSS_UNREADABLE` / `ASSET_BLOCKED` / `CANVAS_TAINTED` / `ECHARTS_UNAVAILABLE` / `MAP_UNAVAILABLE` / `STATE_ACTION_FAILED` / `DEEP_STATE_UNAVAILABLE` / `TRUNCATED`。

- 不自动重试；逐项记录；P0 全失败退出码 4；其他退出码 0（带 degradations）。

**替代路径**：

| 缺失项 | 替代 | 登记 |
|---|---|---|
| `nav_bg.pag` / libpag | CSS 扫光 + 自绘静态 poster | `PAG_UNAVAILABLE`（不阻塞） |
| 天地图/蓝灰底图瓦片 | 不使用；本地用户提供 GeoJSON 代替 | `TILES_RESTRICTED` |
| `mapconfig.json` / `mapStyle_np.json` | 从 DOM/公开配置推断；复刻用 Leaflet 样式令牌 | `MAP_CONFIG_UNAVAILABLE` |
| ECharts option | 截图 + DOM + fixture 数据，手写 option | `ECHARTS_UNAVAILABLE` |
| 茶园照片 | CSS 渐变占位；不伪造照片 | `PHOTO_UNAVAILABLE` |
| CSS 全文 | 计算样式 + 公开 CSS 种子令牌 | `CSS_UNREADABLE` |
| 正文 iframe | 壳层继续；正文区域标降级 | `BODY_FRAME_NOT_FOUND` |

**PAG / 地图不可复用的原则**：按 ADR-0007 直接走 CSS/SVG/本地 GeoJSON 降级，不为了“像”而引入受限原件或 libpag；降级必须在复刻 UI/报告中可见。
- 状态走查失败继续；不点保存/提交/删除/退出；若发现写操作立即停止该状态并记录。

## 5. 复刻工程如何消费

`replica/evidence/pointer.json` 增加 `probe: { path, manifestSha256 }`，与 `analysis`/`bundle` 并列。映射：

| 复刻模块 | 消费 |
|---|---|
| 设计令牌 | `styles.json` + `css.json` + `fonts.json` → 人工归一 |
| 壳背景 | `map/*` + 本地 GeoJSON；`assets/index.json` 参考 |
| 茶园图片 | `assets/index.json` 的 restricted 本地图；缺失渐变占位 |
| ECharts | `charts/echarts.json#optionShape` + fixture 数据 |
| Leaflet | `map/leaflet.json` + mapconfig/mapStyle |
| 状态/交互 | `state/index.json` + `state/<id>` |
| 视觉参考 | `shots/*` + regions/masks/freeze |
| DOM/class | `dom-skeleton.json`（B 类）与 `dom.html`（本地） |
| 逻辑补采 | `state/deep.json`（本地-only，不直接进组件） |

- 复刻运行时**不依赖** `tools/replica-probe/`；probe 只是开发期工具。
- `assets/blobs/` 不进入构建；受限素材不进入 `replica/public/` 或 `dist/` 公开部署。

## 6. 边界

1. `replica-kit/` 默认**本地-only**，不进入采集器 `bundle/`、不提交仓库、不外发外部 AI。
2. 采集器 B 类包只新增 **DOM 骨架**（无文本/值/凭据），不新增原始 HTML/计算样式/图表数据。
3. 不改 ADR-0005 的原则与六类 role；`domSkeleton` 作为 `STRUCTURAL` 的明确声明面，按 ADR-0005 §3.1 的有限 policy manifest 扩展流程落地，并走 policy completeness 测试。
4. 不把复刻依赖注入采集器；`tools/replica-probe/` 独立 lockfile。
5. `hwUserToken` 在所有产物中脱敏；raw DOM 写盘前也必须脱敏。
6. 不下载/提交天地图瓦片、行政边界、PingFang、PAG、平台 bundle；只登记 URL/尺寸/哈希。

## 7. 后果与风险

### 7.1 正面

- 采集器补上资源清单与结构骨架，证据包更自包含；sidecar 补齐样式/图表/地图/状态，复刻可“抓到界面与逻辑”。
- 两项采集器改动都是 additive，不改冻结语义；DOM 骨架走 `STRUCTURAL` policy，避免 ADR-0005 的开放集。
- sidecar 独立，不污染采集器；受限字节本地化，授权边界清晰。

### 7.2 风险

1. **profile 复用时机**：per-run profile 在下一次 run 启动时被清；sidecar 必须紧接着跑。文档/CLI 必须提示；否则用 `edge-shared` 或 `--login`。
2. **ECharts/Leaflet/Vue 运行时不可得**：生产 bundle 可能不暴露全局实例；P1/P2 只能 best-effort，复刻需用截图/配置/数据兜底。
3. **采集器 DOM skeleton policy 工作量**：比 assets.json 大；若阻塞，sidecar P0 可先解锁复刻，collector 票后补。
4. **raw DOM token**：现有 `--also-dom` 未脱敏；实现票必须先修，否则基线 run 可能把 `hwUserToken` 写进 raw。
5. **受限字节日志体积**：`assets/blobs/` 可能很大；建议 200MB/run 配额与清理策略。
6. **状态走查副作用**：click/scroll 仍可能触发请求；不点写操作；失败即停。
7. **跨域 iframe**：当前正文同源可读；未来跨域只能截图。
8. **采集器改动时序**：`assets.json`/DOM skeleton 实现票应先于/并行 #54；否则基线 run 缺资源清单。

## 8. 明确不做

1. 不把原始 HTML/文本/输入值/脚本/凭据放进 B 类包。
2. 不把计算样式/CSS 全文/图表 option/地图状态塞进采集器 B 类 schema。
3. 不改 ADR-0005 边界、不新增未声明 policy 的用户数据面。
4. 不把复刻运行时依赖注入采集器；不共享 lockfile/node_modules。
5. 不提交受限素材、参考截图、`assets/blobs/`、`replica-kit/`。
6. 不自动重试失败资源；不伪造缺失数据。
7. 不做真实雷达/网格二进制解码；P1 只采配置/状态，渲染由复刻侧降级。
8. 不把 sidecar 当采集器 V1 验收 run；它是复刻补采工具。

## 9. 实现后续（建议票）

- **#65 采集器 additive**：`raw/meta/assets.json` + `--also-dom-bundle` + raw DOM URL 脱敏 + policy/CHANGELOG/tests。
- **#66 replica-probe**：`tools/replica-probe/` P0/P1/P2 + schema/fixture/redaction tests。
- **#54 基线 run**：在 #65 后执行，确保 `assets.json` 与 DOM skeleton 进包；sidecar 在 run 结束后立即补采。
- **#58 阈值校准**：用 `replica-kit/shots` 生成 1920/800 参考，校准 ADR-0007 的 rubric/自身回归阈值。

## 10. 证据与 HITL

- 能力缺口：#55 §8 G1–G5。
- 资源清单：#56 §7、#62 §8。
- 采集器现状：`src/capture/network.ts` 的 `NET_CHANNEL_WHITELIST` 丢弃 script/stylesheet/image/font/wasm；`--also-dom` 默认关且不进 bundle。
- profile：`src/capture/capture-child.ts` 默认 `profile/<runId>`（run 启动时清），`--edge-shared-profile` 用 `profile/edge-shared`（不清）。
- policy：`config/default-rules.json` 的 `declarativeBoundary`（ADR-0005）。
- HITL：#61 七项选择见研究文档 §8。
