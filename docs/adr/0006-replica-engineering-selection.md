# ADR-0006: JCYB 复刻工程的落位与技术栈选型

> 2026-10-22 局部修订见 [ADR-0009](0009-replica-example-data.md)：示例数据允许真实历史值入库，网格允许原生样本与运行时解码；原文的“必须合成/不得解码”不再生效。其余依赖隔离、地图与部署限制不变。

- 状态：Accepted（2026-10-20，Wayfinder #52 / #57 HITL 拍板）
- 关联：#52（地图）、#55（证据能力）、#56（壳层资源）、#62（正文应用）、#53（走查）、#58（视觉基线）、#61（补采契约）
- 影响面：新增 `replica/` 复刻工程；**不修改采集器运行时语义与依赖链**；仅接受 ADR-0008 的两项 additive 证据改动

## 1. 背景

Wayfinder #52 的交付物是「以采集器封存的基线 run 为唯一事实源」的 JCYB 监测预报页高保真复刻。已确认的事实：

- 目标页 = `head` 导航壳 + 同源 iframe 正文（JCYB → `/nanping/teaInfo/`）。
- 壳：Vue 3 + Ant Design Vue；1920×1080 背景图内烘焙 3D 福建地图；1 个 PAG 光效（`nav_bg.pag` 97,835 B + `libpag.wasm` 3.07 MB）；PingFang Medium 约 11 MB（Apple 私有）；本页不初始化地图/图表库。
- 正文：独立 Vue 3 应用；Leaflet 1.0.2 + mapbox-gl 1.13 + ECharts + vxe-table + Ant Design Vue；10 个 canvas；显示视口 800×655 / DPR=2，地图 canvas 为 1920×1572 等更大画布。
- 证据能力（#55）：`analysis/` + `bundle/` 足以复刻行为骨架、接口面、粗布局与像素参照；样式层、资源 URL/字节、PAG/地图原始文件缺失，需 #61 的 sidecar 补采。
- 授权红线：天地图瓦片、行政边界、PingFang、PAG、背景图中的 3D 地图、平台 bundle 只登记 URL/尺寸/哈希，不提交受限素材。
- 采集器非目标包含「自动重建前端」；复刻是下游独立工程，不得把复刻运行时依赖注入采集器。

本 ADR 只回答「工程放在哪、用什么、怎么隔离、不做什么」。视觉基线与令牌由 ADR-0007 承接，补采契约由 ADR-0008 承接。

## 2. 决策

### 2.1 落位：本仓库 `replica/` 子目录，独立 npm 工程

- 复刻工程位于 `replica/`，拥有**独立的 `package.json`、`package-lock.json`、`tsconfig.json`、构建配置与 CI 路径过滤**。
- **不加入根 npm workspaces**；根 `package.json` 不新增任何复刻依赖，根 `npm test` / `npm run build` 不遍历 `replica/`。
- 选择同仓库子目录而非独立仓库的理由：
  1. 证据指针、ADR、验收脚本与 Wayfinder 决策同仓，引用与评审成本最低；
  2. 依赖隔离可以通过「嵌套 package.json + 独立 lockfile + CI 路径过滤」实现，不需要第二个仓库；
  3. 若未来复刻工程独立演进，可整体拆出，迁移成本仅为一次目录移动 + 证据指针改路径。
- 目录一旦拆出，`replica/` 不得反向 import 采集器 `src/`；只允许把采集器产物当**只读数据**消费。

### 2.2 证据包引用：runId + manifest 哈希，不复制证据进仓库

- `replica/evidence/pointer.json` 是唯一入口，提交进仓库；它只含指针与哈希，不含证据内容：

```json
{
  "schema": "replica-evidence-pointer/v1",
  "runId": "run-<UTC>-<4hex>",
  "analysis": { "path": "<local>", "indexSha256": "<sha256>" },
  "bundle": { "path": "<local>", "manifestSha256": "<sha256>" },
  "probe": { "path": "<local>", "manifestSha256": "<sha256>" },
  "pageIdentity": { "shell": "/nanping/head/", "body": "/nanping/teaInfo/" },
  "capturedAt": "<ISO-8601>"
}
```

- `scripts/resolve-evidence.mjs` 按 `JCYB_EVIDENCE_ROOT`（默认 `../out/`）解析路径并校验 SHA-256；哈希不符即失败，不静默降级。
- 证据包（`out/run-*/analysis|bundle|replica-kit`）继续由采集器侧封存，**不复制进 `replica/`**，也不入库。
- 复刻正常开发只读 `analysis/` 与 `replica-kit/`；确需 `raw/` 时，由本地脚本一次性导出**脱敏 fixture** 到 `.local/fixtures/`，不得把 raw 路径写进提交物。

### 2.3 框架：Vue 3 + Vite + TypeScript + Ant Design Vue 4

| 层 | 选型 | 理由 |
|---|---|---|
| 框架 | Vue 3（Composition API）+ Vite + TypeScript strict | 与原站同栈；组件语义、响应式模型、模板结构最接近 |
| 路由 | vue-router 4，**hash history** | 与原站 `#/` 一致；静态托管无需 fallback rewrite |
| UI | Ant Design Vue 4 | 原站同库；按钮/表单/弹层/日期行为可直接对齐 |
| 状态 | Pinia | 茶园、区域、图层、时间轴、场景（normal/empty/error）跨区域共享 |
| 表格 | vxe-table 4 | 逐小时长表的横向滚动、固定列、表头行为与原站最接近 |
| 图表 | ECharts 5 | 曲线/柱状/风险图；按需引入，避免整包 |
| 地图 | Leaflet 1.9 | 保留交互式地图与茶园标记；GeoJSON 直接渲染，无需 token |
| 样式 | CSS 变量 + 原生 CSS/SCSS，AntDV 走 ConfigProvider token | 设计令牌集中，避免引入第二套 UI 框架 |
| 测试 | Vitest + Vue Test Utils（单测）；Playwright（本地视觉/交互） | Playwright 只作为 replica 的 devDependency，与采集器隔离 |

版本策略：锁**主版本 + 提交 lockfile**；具体 minor/patch 在实现首日锁定并记录。Node 使用 **20 LTS**（`.nvmrc`），与根仓库 `engines.node >= 20` 一致；包管理器使用 **npm 10**，与根仓库现状一致。

### 2.4 运行时拓扑：单应用，不保留 iframe

- 壳层与正文做成同一 Vue 应用的两个布局层：`ShellLayout`（顶部导航/时钟/天气/背景）与 `TeaInfoLayout`（800×655 正文视口）。
- 不保留 `<iframe>`：
  - 复刻版不接登录、不解析 `getPermissionsByRoleId`、不携带 `hwUserToken`；iframe 的平台集成语义已消失；
  - 单应用避免 postMessage/跨文档尺寸同步/截图上下文切换；
  - 视觉验收仍按「壳层 / 正文层」分别截图，避免把两层混成一张图而掩盖差异。
- 正文层用固定尺寸容器复现 800×655 CSS 视口；缩放模型、设计画布与 DPR 由 ADR-0007 定，不在本 ADR 预设。

### 2.5 地图：Leaflet + 本地 GeoJSON，去掉 mapbox-gl

- 保留 **Leaflet 1.9** 作为地图底座；**不引入 mapbox-gl / mapbox-gl-leaflet**：
  - 原站用 mapbox-gl 1.13 渲染矢量瓦片，但复刻不接天地图/平台瓦片，底图与边界改为本地 GeoJSON；
  - Leaflet 可直接渲染 WGS84 GeoJSON，无需 Mapbox token、无需私有 style DSL 转译；
  - 去掉 mapbox-gl 可显著降低包体与授权面。
- 地图数据**强依赖本地数据，不做合成降级**（用户 2026-10-20 拍板）：
  - 数据源为项目所有者提供的 `福建乡镇区划与站点归属_20260928.zip`；
  - 该 zip **不入库**，放在 `replica/.local/map/source/` 或由 `JCYB_MAP_ZIP` 指定；
  - `scripts/provision-map-data.mjs` 校验 zip 与包内 `SHA256SUMS`，抽取并过滤为运行时图层；
  - 缺少数据时 `npm run dev` / `preview` / `test:visual` **明确失败并给出 provisioning 指引**，不绘制假轮廓。
- 已核验的数据事实（只登记元数据，不提交几何）：

| 项 | 值 |
|---|---|
| zip SHA-256 | `e6c435703b13d89fb871cf6f20868c2b283ccf56f314078c45d8197a4035a04b` |
| zip 字节 | 8,375,273 |
| 解压后 | 40 个文件，17,931,815 字节 |
| 坐标系 | WGS84 / EPSG:4326（`福建省_乡镇.prj` 已核验） |
| 行政层级 | 省 1 / 市 9 / 县 85 / 乡镇 1117（南平市 142） |
| 乡镇 GeoJSON | 10,404,348 B；字段 `PAC/NAME/省代码/省/市代码/市/类型/县代码/县/ZNO/备注` |
| 站点归属 | 2,921 行 × 31 列（含区站号/经纬度/市县乡镇/代码） |

- 运行时图层按页面范围过滤，不做视觉简化：
  - `fujian.province.geojson`（1 面，省界）
  - `fujian.city.geojson`（9 面，市界）
  - `fujian.county.geojson`（85 面，县界）
  - `nanping.town.geojson`（142 面，南平乡镇；服务 `南平市` / `武夷山` 视图）
  - 全省 1117 乡镇面不进入首屏；如后续需要 zoom-out 细节，再按需加载。
- 地图初始化参数（中心、zoom、fitBounds）与图层样式由 ADR-0007 的视觉令牌与 #61 补采的 `mapconfig.json` / `mapStyle_np.json` 共同决定；本 ADR 只锁定引擎与数据边界。
- 若 #58 证明矢量瓦片不可替代，需回到本 ADR 修订；不得在实现中私自引入 mapbox-gl。

### 2.6 8 个茶园的坐标：基线 run 优先，站点 CSV 兜底，不猜

- 页面上的 8 个茶园/站点（武夷山国家气候观象台茶园、南源岭仙茗茶园、九龙窠茶园、武夷学院实验茶园、母树大红袍、燕子窠生态茶园、武夷星后山茶园、大安监测站）以基线 run 的 `analysis/` / 证据包为第一事实源。
- 本地 `福建站点_乡镇归属.csv` 作为第二来源：只接受**站名精确匹配**；匹配不到即登记 unresolved，不做模糊匹配、不按坐标猜测。
- 已核验：该 CSV 的 2,921 条站点中**没有**这 8 个茶园名称（仅“大安”命中寿宁/武夷山其他站点，非目标茶园）。因此：
  - 基线 run 若未提供 8 个茶园的坐标/站点编码，复刻不得自行编造；
  - #61 的 sidecar 必须把「正文地图标记/站点列表/`getPointData` 站点参数」列为补采对象；
  - 在证据到位前，`tea-gardens.json` 只允许包含 `unresolved` 占位与 `source` 说明，地图标记不得渲染假点。
- `tea-gardens.json` 契约（草稿）：

```json
{
  "schema": "tea-gardens/v1",
  "source": "baseline-run | station-csv | unresolved",
  "runId": "run-...",
  "items": [
    { "id": "<stable>", "name": "<页面文案>", "lon": 0, "lat": 0,
      "stationCode": "<if any>", "county": "<if any>", "status": "resolved | unresolved" }
  ]
}
```

### 2.7 数据层：Pinia + 本地静态 fixture 适配器，不用 MSW

- Pinia 管理页面状态：`stationId`、`region`（南平市/武夷山）、`layer`（雷达/网格子项/影像/地形）、`timeCursor`、`scenario`。
- 数据层是**类型化 fixture + 适配器**，不是网络拦截：

```ts
interface TeaInfoGateway {
  listStations(): Promise<Station[]>;
  getObservation(stationId: string, at: string): Promise<Observation>;
  getTeaCalendar(): Promise<TeaCalendarRow[]>;
  getPointForecast(stationId: string, range: ForecastRange): Promise<PointForecast>;
  getGridLayer(layer: GridLayerId, at: string): Promise<GridLayerMeta>;
}
```

- fixture 放在 `src/data/fixtures/`，用**与原接口同形的字段名 + 合成值**；不复制真实业务响应。场景 `normal / empty / error / timeout` 由 `scenario` 显式切换，供 #64 的异常态验收复用。
- 不使用 MSW：静态构建零 Service Worker、零 fetch 拦截，确定性更强；若后续需要「按真实接口回放」，另开票，不在 V1 引入。
- 网格二进制（`getGridData`）不尝试解码；`getGridLayer` 返回预渲染图层元数据（本地图片/色块），并在 UI 标注为降级（具体资产策略见 ADR-0007）。

### 2.8 构建、运行与部署

| 项 | 决策 |
|---|---|
| Node | 20 LTS（`.nvmrc`），npm 10 |
| 安装 | `npm ci`（提交 `replica/package-lock.json`） |
| 开发 | `npm run dev`（Vite；启动前 `check:local` 校验地图数据） |
| 类型检查 | `npm run typecheck` |
| 单测 | `npm run test`（Vitest；不依赖地图数据） |
| 构建 | `npm run build` → `replica/dist/`；`base: './'` |
| 预览 | `npm run preview`（启动前 `check:local`） |
| 视觉/交互 | `npm run test:visual`（Playwright，仅本地；需要地图数据与基线证据） |
| 部署 | 纯静态 `dist/`；hash 路由，无需 rewrite；**仅本地/内网演示** |

**部署红线**：由于运行时强依赖含行政边界的本地 GeoJSON，`dist/` 不得发布到公网、不得提交到公开仓库或公开 Pages。若未来需要公网演示，必须另行决定「合成底图/授权素材」方案，不能直接把当前 `dist/` 外发。

### 2.9 目录骨架

```text
replica/
├── package.json                 # 独立依赖；不加入根 workspace
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── .nvmrc                       # 20
├── .env.example                 # JCYB_EVIDENCE_ROOT / JCYB_MAP_ZIP
├── README.md                    # 启动、provisioning、证据指针说明
├── evidence/
│   └── pointer.json             # 只含 runId + 哈希，不含证据
├── map-data.contract.json       # 数据源哈希/层级/要素数；不含几何
├── public/
│   └── map/                     # gitignored；provision 后生成
├── scripts/
│   ├── resolve-evidence.mjs
│   ├── provision-map-data.mjs
│   └── check-local-data.mjs
├── src/
│   ├── main.ts
│   ├── App.vue
│   ├── router/
│   ├── shell/                   # 顶部导航、时钟、天气、背景、PAG 替代
│   │   ├── ShellLayout.vue
│   │   └── components/
│   ├── tea-info/                # 正文仪表盘
│   │   ├── TeaInfoLayout.vue
│   │   ├── views/
│   │   ├── components/          # 茶园列表、实况、茶事、5 天预报、风险/指数
│   │   ├── map/                 # Leaflet 封装、图层、图例、标记
│   │   ├── charts/              # ECharts 封装与 option 工厂
│   │   └── table/               # vxe-table 逐小时长表
│   ├── stores/                  # Pinia：station/region/layer/time/scenario
│   ├── data/
│   │   ├── types/               # 领域类型 + 接口包络
│   │   ├── fixtures/            # 合成 JSON（入库）
│   │   └── adapters/            # fixture → 领域模型
│   ├── styles/
│   │   ├── tokens.css           # ADR-0007 的令牌落点
│   │   ├── base.css
│   │   └── shell.css / tea-info.css
│   ├── assets/                  # 只放自绘 SVG/低风险素材
│   └── lib/                     # 纯函数：坐标、格式化、时间轴
├── tests/
│   ├── unit/
│   └── visual/
│       ├── specs/
│       └── baseline/            # gitignored；本地基线截图
└── .local/                      # gitignored：证据、地图源、截图、导出 fixture
```

### 2.10 与采集器的依赖隔离

- 根 `package.json`、根 `tsconfig.json`、根测试脚本**零改动**（ADR 本身除外）；采集器的两项 additive（ADR-0008）由独立实现票修改采集器源码/测试/证据契约，不引入复刻依赖。
- `replica/` 不 import `../../src/**`；不读取采集器 TypeScript 源码；只读取 `out/run-*/` 下的数据文件。
- 不共享 `node_modules`、不共享 lockfile、不共享 Playwright 浏览器实例。
- 根 `.gitignore` 追加：`replica/node_modules/`、`replica/dist/`、`replica/.local/`、`replica/public/map/`、`replica/tests/visual/baseline/`。
- CI 以路径过滤隔离：根采集器流水线忽略 `replica/**`；复刻流水线只跑 `typecheck` + 单测 + 构建（不跑需要本地证据/地图的视觉测试）。
- 复刻工程不得把 Vue/Leaflet/ECharts 等依赖写进采集器 `package.json`；采集器也不得为复刻新增运行时依赖。

## 3. 后果

### 3.1 正面

- 同栈（Vue 3 + AntDV）最大化组件行为与视觉对齐，减少「用 React 重写 Vue 组件语义」的隐性成本。
- 去掉 mapbox-gl、PAG 运行时与私有字体后，首屏体积与授权面显著下降；地图数据本地挂载，保真度由真实边界保证。
- 单应用省掉 iframe/token/跨文档同步；视觉验收仍保留两层口径，不牺牲可观测性。
- 静态 fixture 适配器让空态/错误态/超时可复现，不依赖网络。

### 3.2 代价与风险

1. **地图数据强依赖**：新环境必须 provisioning 才能启动；缺少数据时开发/预览/视觉测试会失败（这是用户明确选择的，不是缺陷）。
2. **部署受限**：含边界的 `dist/` 只能本地/内网演示；公网发布需另立决策。
3. **8 个茶园坐标未在本地 CSV 中命中**：在基线 run 或 #61 sidecar 补齐前，地图标记只能是 unresolved；不得用假点通过验收。
4. **版本漂移**：Leaflet 1.0.2 → 1.9、AntDV 4.x 次版本、vxe-table 4.x 可能与原站行为有差异；需 ADR-0007 的截图对比与交互测试兜底。
5. **vxe-table 体积**：按需引入 + 锁定版本；若包体超标，回到本 ADR 评估轻量表格，不得静默替换。
6. **ECharts 与原站 option 的差异**：原站 option 需 #61 补采；在补采前只能按截图重画，视觉验收会标为已知差距。

## 4. 明确不做（Non-goals）

1. 不接真实后端、不登录、不调用写接口、不实现权限/角色/菜单体系。
2. 不复用平台 bundle、CSS、PAG、PingFang、图标字体、背景图、天地图瓦片、行政边界原件；只登记元数据。
3. 不把地图/站点/证据/基线截图提交进仓库；`replica/.local/` 与 `public/map/` 全部 gitignored。
4. 不做移动端与响应式；只面向目标桌面视口（具体分辨率由 ADR-0007 定）。
5. 不在代码里重建壳层背景中的 3D 福建地图；按 ADR-0007 的重绘/替换方案处理。
6. 不实现其余 6 个顶级菜单与其他门户模块。
7. 不实现真实雷达/网格二进制解码；网格图层按预渲染降级，并在界面标注。
8. 不修改采集器核心语义；仅接受 ADR-0008 的两项 additive 证据改动（`raw/meta/assets.json`、DOM 骨架进包），不把复刻逻辑塞进采集器。
9. 不把复刻运行时依赖注入采集器；不共享 lockfile/node_modules。
10. 不追求与原站逐字节一致；验收口径是「视觉基线 + 关键交互 + 主流程」，不是二进制复刻。

## 5. 待后续票收口

- **#58（ADR-0007）**：基准视口/设计画布/缩放模型、设计令牌、背景与 PAG 降级、截图对比口径、字体替换。
- **#61（ADR-0008）**：replica-probe 的补采范围、实现位置、交付契约、脱敏边界、失败降级；需把「8 个茶园坐标/地图标记来源」列为必采项。
- **#54（基线 run）**：产出真实 `analysis/`、`bundle/` 与 8 个茶园坐标；`pointer.json` 在 run 封存后填写。
- **#59（数据契约）**：三类数据形状与网格降级的具体契约；本 ADR 只定适配器接口，不抢 #59 的字段决策。
- **#60/#64（异常态）**：`scenario` 的 empty/error/timeout 具体形态；本 ADR 只保留切换点。

## 6. 证据

- 选型事实：`research/target-site-resources.md`（#56）、`research/tea-info-app.md`（#62）、`research/collector-evidence-capability.md`（#55）。
- 地图数据核验：zip SHA-256 `e6c43570…a04b`；`福建省_乡镇.prj` = WGS84；乡镇 GeoJSON 1,117 面（南平 142）；站点 CSV 2,921 行 × 31 列；8 个茶园名称未命中。
- HITL 记录：#57 评论（待回填）与本 ADR 同日拍板。

## 7. 修订注记（2026-10-20，ADR-0008）

#61 HITL 接受了 ADR-0008 的两项 additive 采集器改动：`raw/meta/assets.json` 与 `--also-dom-bundle`（DOM 骨架 JSON）。它们属于**证据能力增补**，不是复刻运行时依赖：

- 采集器仍不引入 Vue/Leaflet/ECharts/vxe-table 等复刻依赖；
- `replica/` 仍不 import 采集器 `src/`、不共享 lockfile/node_modules；
- 两项改动不改变本 ADR 的落位、框架、地图、数据层与部署决策；
- 原始 HTML 不进 B 类包；新增的只是无文本/值的 DOM 骨架（见 ADR-0008）。
