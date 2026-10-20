# 正文应用清单：`teaInfo` 监测预报页

- 日期：2026-10-20
- 解决：Wayfinder 地图 #52 的研究票 #62
- 方法：登录后只读观察 + 公开静态资源 GET + 已捕获 XHR 形状归纳；未提交任何受限素材，未写入会话 token。
- 关联：`research/target-site-resources.md`（#56，壳层）、`research/collector-evidence-capability.md`（#55，证据能力）

## 0. 一句话结论

目标页是 **`head` 导航壳 + 同源 iframe 正文** 两层结构。正文 `teaInfo` 是一个独立的 Vue 3 应用：Leaflet + mapbox-gl 地图、ECharts 图表、vxe-table 表格、Ant Design Vue 组件，至少 10 个 canvas；数据来自实况、表格、网格三族接口。复刻必须按“壳 + 正文”两层分别建基线，不能只抓 `head`。

## 1. 拓扑与边界

| 层 | URL（去掉 token） | 作用 | 备注 |
|---|---|---|---|
| 壳 | `/nanping/head/?page=JCYB#/` | 顶部导航、日期时间、背景、PAG 光效、iframe 容器 | #56 已盘清 |
| 正文 | `/nanping/teaInfo/` | 监测预报仪表盘 | 本票对象 |

- iframe 由壳在登录后创建，`src` 带 **`hwUserToken` 查询参数**（会话级 bearer 凭据，值不在此记录）与 `pageKey=npyth`。
- iframe 与壳同源，可直接读取 `contentDocument`；复刻时可以选择保留 iframe 结构，也可以合并成单应用，但视觉基线必须按两层分别截。
- 正文在未登录/无 token 时会走登录跳转，不能当公开页面爬。

## 2. 入口与构建产物

| 资源 | 实测 |
|---|---|
| HTML | `/nanping/teaInfo/`（Vite 风格 hash 资源） |
| polyfills | `/nanping/teaInfo/static/js/polyfills-DjwT0Ju5.js` |
| 主 bundle | `/nanping/teaInfo/static/js/index-BhHxhoIq.js`，**5,800,000+ B**（约 5.8 MB） |
| 配置 | `/nanping/teaInfo/config/config.js` |
| CSS | `index-BszyX1on.css` 约 **554,399 B**；`index-BMXOKCxr.css` 约 **86,075 B** |
| 共享配置 | `/nanping/_config/service.json`、`/nanping/_resources/index.json`、`/nanping/_config/mapconfig.json` |

## 3. 框架与依赖（bundle 字符串证据）

| 库 | 判断 | 复刻含义 |
|---|---|---|
| Vue 3 | 是（`#app.__vue_app__`，hash 路由 `#/`） | 可同栈重写 |
| Ant Design Vue 4.x | 是（`ant-btn` 等类名） | 组件风格可直接对齐 |
| vxe-table | 是（bundle 中 260 处） | 逐小时表格可同栈实现 |
| Leaflet 1.0.2 | 是（`leaflet-pane` / marker） | 地图交互底座 |
| mapbox-gl 1.13.0 | 是（bundle 中 420 处，mapbox-gl-leaflet 模式） | 矢量底图/图层 |
| ECharts + zrender | 是（bundle 中 25 / 4 处） | 曲线、柱状、风险图 |
| turf / d3 / RBush | 是（几何与比例尺） | 地图计算 |
| PAG | **否**（`libpag` 0 处；PAG 只在壳层） | 正文不需要 libpag |

> 结论：正文比壳层重得多；#56 的“无 ECharts/图表库”只对壳层成立，不能套到正文。

## 4. 布局与视觉测量

- iframe 的 CSS 视口：**800 × 655**（与壳一致），DPR = 2。
- canvas 实测：
  - 4 个 **1920 × 1572**，client **960 × 786**（地图/图层合成）；
  - 2 个 **800 × 655**（client 同尺寸）；
  - 1 个 **1600 × 1310**，client **800 × 655**；
  - 1 个 **686 × 176**，client 343 × 88；
  - 1 个 **2316 × 36**，client 1158 × 18。
- 8 个 `svg`（图标/装饰/图表）。
- 说明：**页面的设计尺寸不是 800×655**；它更像是把一个更大的设计画布缩放到 800×655。视觉基线票必须先确定“设计画布尺寸 + 缩放模型”，否则截图对比会漂移。

## 5. 页面区域

1. **茶园列表**：8 个茶园/站点（武夷山国家气候观象台茶园、南源岭仙茗茶园、九龙窠茶园、武夷学院实验茶园、母树大红袍、燕子窠生态茶园、武夷星后山茶园、大安监测站）。
2. **茶园简介卡**：照片、名称、简介。
3. **天气实况**：气温、风向风速、小时降水、相对湿度；带更新时间。
4. **茶事信息**：当前阶段、天气特征、茶事重点。
5. **5 天天气预报**：昨天/今天/明天/周四/周五，最高/最低温、天气、风、风险。
6. **气象风险 / 采摘指数 / 制茶指数**：寒冻害、干旱等分级。
7. **逐小时预报**：时间、天气、最高/最低温、降水、风力、湿度、低空风险；横向长表。
8. **地图**：茶园标记、行政区/地形/影像底图、雷达、网格预报图层（累计降水/高温/低温/风/湿度）、图例、时间条。
9. **区域切换**：`南平市` / `武夷山` 两个 tab。

## 6. 交互面（首轮走查的候选）

- 点击茶园标记或列表项 → 切换站点数据（实况、茶事、预报、风险应联动）。
- `南平市` / `武夷山` tab → 地图范围与站点集合变化。
- `雷达` 开关 → 雷达图层。
- `网格预报` 展开 → `累计降水` / `高温` / `低温` / `风` / `湿度` 子项切换。
- `影像图` / `地形图` 切换。
- 图例展开/收起（`例` 按钮）。
- 逐小时表格横向滚动。
- 图层菜单折叠（`foldBtnBox`）。
- 壳层：顶部导航、日期/时间、首页、退出。

## 7. 接口面

所有业务接口走 `https://npqx.fjqx121.com:50003/32_31003/`，统一包络 `{code,msg,requestTime,responseTime,costTime,data}`。未登录时 HTTP 仍可能是 200，body 为 `ms_101002`，**不能用状态码判断成功**。

| funname | host/path | 业务域 | 复刻策略 |
|---|---|---|---|
| `complexService/getDataByStationCodesAndQueryTime` | `/surf/atmo/api` | 实况（气温/湿度/风/降水） | 可回放/ mock |
| `formManage/tableDataListCommon` | `/prod/managesystem/api` | 茶事期表（`ms_fm_chashixinxi`）等静态表 | 可回放 |
| `gridData/getPredictionTimes` | `/nafp/common/api` | 预报时间轴 | mock |
| `gridData/getPointData` | `/nafp/common/api` | 5 天/逐小时点预报、风险 | mock/回放 |
| `gridData/getGridData` | `/nafp/common/api` | 地图网格图层（**二进制**） | 预计算/降级 |
| `dictManage/getDictDataByNodeNameOrId` | `/prod/managesystem/api` | 字典 | 回放 |
| `permissionsHandler/getRoleListByToken` | `/prod/managesystem/api` | 权限 | mock |
| `permissionsHandler/getPermissionsByRoleId` | `/prod/managesystem/api` | 权限 | mock |
| `onDuty/saveOnDutyRecord`、`dailyForecast/addLog` | `/prod/managesystem/api` | 写操作 | **不复刻** |

### 7.1 实况响应形状（仅字段，不含值）

`data.fieldNames[]` + `data.fieldTypes[]` + `data.fieldValues[][]` + `rowCount` + `attrs`。已见字段：`stationCode`、`airtemp_current_*`、`rh_current_*`、`vis_min_1h_*`、`wind_current_*`、`rain_sum_1h_*`；`attrs` 带各要素的 `_percent` / `_count`。

### 7.2 茶事表形状

`data.Rows[]`，字段：`TeaGrowingPeriod`、`BeginTime`、`EndTime`、`Period`、`SolarTerms`、`WeatherCharacteristics`、`TeaAffair`、`id`。这是全年 14 段的静态参照表，适合直接作为 Mock 数据。

### 7.3 点预报形状

`data.datas[]`，每条含 `lon`、`lat`、`dataCode`、`levels`、`timeSplit`，以及 5 元素数组：`airtemp_max_24h_value`、`airtemp_min_24h_value`、`10uv24_dir_value`、`10uv24_dir_desc_value`、`10uv24_power_value`、`10uv24_speed_value`、`tea_rainy24_value`、`tea_hightemp24_value`、`tea_drought24_value`、`tea_freeze24_value`；`attrs` 带 `predictionTime`、`timeInterval`、`beginTime`、`endTime`。

### 7.4 网格图层

`getGridData` 返回二进制（`responseBody` 为 binary）。复刻不应尝试解码原格式；优先用预渲染瓦片/静态图层或 Mock 栅格替代，并在验收中标注为降级。

## 8. 静态资源

- 图标字体：`iconfont`、`vcIconfont`、`numtea`、`vxetableiconfont`（`@font-face`）。
- 字体文件：`woff2` / `woff` / `ttf` / `otf` 共 10+ 个引用。
- 图片：CSS 中 `png` 14 处、`svg` 164 处、`webp` 3 处；另有内联 base64 图标。
- 地图：Leaflet 底图与 mapbox 矢量瓦片、`mapconfig.json`、`mapStyle_np.json`；具体清单见 #56。
- 授权红线：底图/边界/字体/平台 bundle 只登记 URL、尺寸、SHA-256 前 16 位，**不提交进仓库**。

## 9. 安全与脱敏

1. **iframe URL 带 `hwUserToken`**：这是会话级 bearer 凭据，出现在 URL 查询参数里。采集器的 ADR-0002 主要覆盖 Authorization/Cookie；**查询参数型 token 是新增缺口**，与开放中的 #50（hash 片段参数与 camelCase 秘密键）同族。复刻的基线 run 必须确认该参数在 raw 与 bundle 中都被替换。
2. `teaInfo/config/config.js` 里有硬编码的演示 token 字面量（公开源码），不得当真实凭据使用；复刻时替换为明显的 `DEMO_TOKEN`。
3. iframe 同源可读，意味着复刻可以单页合并；但采集/验收仍应按两层分别取证。

## 10. 对下游票的输入

- **#57 技术栈**：正文同栈候选 = Vue 3 + Vite + TS + Pinia + Ant Design Vue + vxe-table + Leaflet + mapbox-gl + ECharts。若以“高保真 + 可维护”为先，建议保留 Leaflet/ECharts，mapbox-gl 视底图方案再定。
- **#58 视觉基线**：必须分别截壳层与正文；先定设计画布与缩放模型（当前 800×655 只是显示视口，画布是 1920×1572 等）；动态内容（时钟、雷达、图层）需要冻结或遮罩。
- **#59 数据契约**：三类形状（实况矩阵、茶事表、点预报数组）+ 网格二进制；建议 Mock 以“域名模型 + 固定演示时刻”为主，网格图层用预渲染降级。
- **#61 补采契约**：sidecar 必须能进入 iframe 上下文抓取 CSS/计算样式/字体/图标/地图配置；同时处理 `hwUserToken` 查询参数的脱敏。

## 11. 未决与风险

- 正文的精确框架版本（Vue 3.x、Vite 版本）未从 bundle 头部确认；不影响选型，但影响“同栈”程度。
- `getGridData` 的二进制格式未解码；地图网格图层能否高保真复刻取决于是否接受预渲染降级。
- 壳层背景图与正文地图的视觉叠加关系需要一次分层截图确认（当前截图是合成结果）。
- `南平市` / `武夷山` 切换是否改变接口参数（区域码）尚未实测；走查脚本要覆盖。
- 8 个茶园的站点编码、坐标、简介来源尚未逐一对应；数据契约票需要补齐。
