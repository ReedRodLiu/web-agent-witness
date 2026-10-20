# 目标站资源清单：JCYB（南平·茶叶气象）

- 票：#56（Wayfinder 地图 #52 的 research 子票）
- 目标 URL：`https://npqx.fjqx121.com/nanping/head/?page=JCYB#/`
- 观测日期：2026-10-20
- 观测方式：**未登录、只读 GET**（curl + HEAD/Range）；未使用任何账号凭据，未调用写接口，未做目录扫描
- 结论口径：只登记 URL / 尺寸 / 类型 / 哈希，**不下载、不提交**任何受限素材到仓库

---

## 0. 一句话结论

目标页是一个 **Vue 3 导航壳（`/nanping/head/`）**：视觉主体由一张 **1920×1080 背景图内烘焙的 3D 福建地图** + **1 个 PAG 导航底纹（97,835 B，PAG 4.3.6.102）** + **11 MB 私有字体** 构成；正文（监测预报）是 **登录后才解析出 URL 的同源 iframe 子系统**，其前端资源与图表无法在未登录状态枚举。地图引擎（Leaflet 1.0.2 + mapbox-gl 1.13.0）虽在共享 bundle 里，但本页并未初始化地图渲染——地图是"画"出来的，不是"渲"出来的。

---

## 1. 观测边界（先读这一节，避免把推断当事实）

已公开可验证：

- 壳应用的全部静态入口、JS/CSS 产物、PAG 文件、wasm、字体与图片（均可无凭据 GET）。
- 地图服务端的瓦片 / GeoJSON / 样式 / 元数据（`:50003` 上的 `/Files/MapFile/...` 无鉴权）。
- 壳应用调用的接口名、请求方式、URL 形状与统一响应包络（无 token 时返回固定错误体）。

**无法**在未登录状态确认：

1. iframe 正文（监测预报）的 `menuUrl`、bundle、图表库与资源清单——该 URL 由 `permissionsHandler/getPermissionsByRoleId` 返回的角色菜单决定，请求需 token。
2. 任何业务接口的真实响应体（鉴权在路由之前拦截，见 §9）。
3. Vue / ant-design-vue 的精确次版本、libpag 的 JS 版本（构建产物已剥离版本串）。
4. 天气图标目录（`resources/images/day|night/*.png`）的命名规则：按代码推测的 `00..04.png` 全部 404，但未做目录枚举。

---

## 2. 页面结构与缩放模型

HTML 入口只有 2,713 B，`<div id="app">` + 一个 runtime 注入的 rem 脚本：

```js
// index.html 内联：根字号随视口宽度线性缩放，设计稿宽度 1920
docEle.style.fontSize = document.body.clientWidth / (1920 / 10) + 'px'
```

- 设计基准 **1920×1080**，全部尺寸用 `rem`；`html` 根字号 = `clientWidth / 192`。
- 实测 `800×655` 视口 → 根字号 ≈ `4.17px`，等价缩放 ≈ **0.4167**；`devicePixelRatio=2` 只影响位图清晰度，不改变布局。
- 这是 **rem 缩放**，不是 CSS `transform: scale()`；复刻时不要照抄"body 被缩放"的结论去写 transform。
- 壳页面结构（`chunk` 内 `theHead` / `theContent` 组件）：
  - 顶部：PAG 导航底纹 + 标题图 + 4 个一级菜单（图标+文字）+ 时钟/日期 + 天气小组件 + 登录/退出。
  - 主体：`<iframe class="myIframe" :src="P">`，仅当当前菜单不是占位页 `buildImages` 时渲染。
  - iframe src 拼接规则（`chunk` 内 `X` 函数）：
    `menuUrl + (?|&) + hwUserToken=<token>&pageKey=npyth&version=<ts>&platform=npyth + #hash`
- 未登录时页面呈现的是 **导航壳 + 登录条**，所以"静态图片只有标题 png 与 loading.gif"是预期现象，不是资源缺失。

---

## 3. 框架与依赖

从 `vendor-42aa0335.js` / `index-003e51c2.js` / `index-cf0eb3b9.js` 的模块特征判断（构建已压缩，无 package.json）：

| 类别 | 依赖 | 证据 | 版本 |
|---|---|---|---|
| 框架 | Vue 3 | `createSSRApp` / `Teleport` / `Suspense` / `__vccOpts` / Composition API | 3.x（次版本不可判） |
| 路由 | vue-router | `index.js` 导入 `createRouter` / `createWebHashHistory` | 4.x（hash 模式） |
| 状态 | Pinia + 持久化插件 | `createPinia`、`$id`、`$state`、`persist` | Pinia 2.x |
| UI | Ant Design Vue | `[ant-design-vue: ...]` 警告前缀、`ant-input`、ConfigProvider theme token | 4.x |
| 校验 | vue-types | `[VueTypes error]` | 1.x |
| 地图 | Leaflet | `_leaflet_id`、`leaflet-pane`、`L.Map` | **1.0.2** |
| 地图 | mapbox-gl-js | `sdkIdentifier:"mapbox-gl-js"`,`sdkVersion:"1.13.0"` | **1.13.0** |
| 地图 | mapbox-gl-leaflet | `leaflet-gl-layer` + `new mapboxgl.Map(...)` 嵌入 L.Layer | 0.x |
| 地图 | turf（函数子集） | `turf.area` / `turf.bearing` / `turf.booleanContains` | 5.x |
| 地图 | RBush | 空间索引（标注抽稀） | 2.x/3.x |
| 动画 | libpag（WASM） | `libpag.wasm` + `PAGPlayer` / `PAGSurface` / `vc-pagImage` | 4.x（见 §5） |
| 图表 | **无** | 无 echarts / zrender / Chart.js / Highcharts / D3 / Three.js 任何特征串 | — |
| 表格导出 | SheetJS (xlsx) | `../xlsx/xlsx`、`../csv/csv`、`worksheet`、`defined-names` | 0.18.x |
| 时间 | dayjs | `import { dayjs }` | 1.x |
| 工具 | lodash、crypto-js、uuid、elliptic/bn/des、sortablejs | 模块串 | — |
| 实时 | socket.io-client、stomp | `socket.io-client:url`、`stomp` | — |

要点：

- **没有 ECharts**。若后续正文页出现图表，它属于 iframe 子系统自己的 bundle，不在本页产物内；本页的"图表"是不可见的（无 canvas 图表、无 SVG 图表）。
- 地图是 **Leaflet 主控 + mapbox-gl 作为 GL 图层**（mapbox-gl-leaflet 模式），不是纯 Mapbox 或纯 Leaflet。
- 运行时 `index.js` 会按需拉取 CSS 分片 `index-82b8251f.css`（首屏 HTML 只声明 `index-f03a5c6e.css`）。

---

## 4. 构建产物与首屏体积

| 文件 | 字节 | 说明 |
|---|---:|---|
| `/nanping/head/` (index.html) | 2,713 | 入口，内联 rem 脚本 |
| `config/config.js` | 1,269 | 同步 XHR 读 `_config/service.json`，暴露 `service_4_0` 等 |
| `static/js/index-003e51c2.js` | 2,308,305 | 应用主包（含 Leaflet、turf、API SDK、埋点） |
| `static/js/vendor-42aa0335.js` | 2,936,452 | Vue、AntDV、mapbox-gl、SheetJS 等 |
| `static/js/index-cf0eb3b9.js` | 233,492 | 导航页懒加载 chunk（PAG 组件 + 壳 UI） |
| `static/css/index-f03a5c6e.css` | 496,640 | 基础 + Leaflet/Mapbox + 组件样式 |
| `static/css/index-82b8251f.css` | 24,402 | 导航页样式（背景图、导航、登录条、PingFang） |
| `libpag.wasm` | 3,072,160 | PAG 运行时（按需） |
| `resources/images/head/nav_bg.pag` | 97,835 | 唯一 PAG 素材 |
| 图片合计（§7） | ≈ 420 KB | 背景、标题、图标、菜单底板、loading |
| `static/ttf/PingFang Medium-ddf051a9.ttf` | **10,968,356** | 私有字体，被导航标题使用 |

- 首屏（不含 wasm/字体）：约 **6.0 MB** JS/CSS + 0.42 MB 图片。
- 触发 PAG 后再加 **3.07 MB** wasm + **97.8 KB** pag。
- 若字体真正下载：再 **11.0 MB**（单文件最大项）。
- 压缩情况：入口 HTML / `config.js` 的响应头未见 `Content-Encoding`；JS/CSS 未逐一验证，按 nginx 直出估算，体积基本等于上表。

---

## 5. PAG 动画

| 项 | 值 |
|---|---|
| 文件 | `/nanping/head/resources/images/head/nav_bg.pag` |
| 字节 | 97,835 |
| 魔数 | `50 41 47 01` = `PAG` + version 1 |
| 文件头内版本串 | `4.3.6.102`（`xxd` 可见），制作环境 `Mac15.6.1` / `Mac` / `General` |
| 运行时 | `/nanping/head/libpag.wasm`，3,072,160 B；wasm 内可见 `libpag` 构建路径（`/Users/libpag/Documents/libpag/build/...`）与 `_SDKVersion` 符号；另有 `4.2.17` 字符串（可能属 tgfx 子模块，未证实） |
| 页面中数量 | **1 个**（全 bundle 搜索 `.pag` 仅此一处引用） |
| 用途 | 顶部导航条底部的循环光效/流光底纹（组件 `vc-pagImage`，class `nav-bg`，`z-index:0`，`pointer-events:none`，`height:100%`） |
| 离线复用 | 可以：`libpag` 为 Apache-2.0 开源运行时，`npm i libpag` 即可加载同一 `.pag`；但**素材本身**是平台方作品，随仓库分发有版权风险 |
| 降级方案 | ①静态首帧导出为 WebP/PNG（无损观感，0 运行时）；②纯 CSS 渐变+动画重绘（体积极小，动态感不同）；③Lottie 重制（需重画） |

实现细节：`vc-pagImage` 优先走 WebGL（`useCanvas2D:false`），失败回退 Canvas2D；`useScale:true`、`firstFrame:true`，即首帧即绘制，不会白屏。复刻时若只需要"看起来在动"，CSS 方案性价比最高（省 3.17 MB）。

---

## 6. 地图栈与数据

### 6.1 配置链路

- `config.js` 定义 `map.tileKey:'light'`、`tiles:['none','light','XZ','DX','WX']`、`fitBounds`（福建全省：`[28.320807,120.85569]` ~ `[23.561249,115.84518]`）、`styleType:'zoom'`。
- 运行时读取 `/nanping/_config/mapconfig.json`（3,150 B）：栅格瓦片源、矢量瓦片源、四级 GeoJSON、行政区关系、线划样式。
- 引擎为 **Leaflet + mapbox-gl 图层**；矢量瓦片路径含 `Mercator`，即 **EPSG:3857（Web Mercator）**；GeoJSON 为 **WGS84 经纬度**（`[lon,lat]`，bounds 与福建一致）。

### 6.2 栅格底图

| key | 用途 | URL 模板 | 实测 |
|---|---|---|---|
| `light` | 蓝灰底图（默认） | `:50003/Files/MapFile/HW/quanguo_blue_gray_name/Mercator/{z}/{y}/{x}.png` | `6/26/53` → 25,096 B PNG 256×256；`6/53/26` → 404，**确认是 `{z}/{y}/{x}`** |
| `XZ` | 天地图·行政 | `:50003/Files/MapFile/TIANDITU/XINGZHENG/Mercator/{z}/{x}/{y}.png` | `6/53/26` → 24,653 B；反序 404，**`{z}/{x}/{y}`** |
| `DX` | 天地图·地形 | `.../TIANDITU/DIXING/Mercator/{z}/{x}/{y}.png` | 两种顺序在 z6 均 404（该层疑似未部署或缺瓦） |
| `WX` | 天地图·卫星 | `.../TIANDITU/WEIXING/Mercator/{z}/{x}/{y}.png` | `6/53/26` → 140,791 B |

> 注意：两个源的正交顺序不同（`light` 是 y/x，天地图是 x/y）。这是复刻时最容易踩的坑之一。

### 6.3 矢量瓦片

- 模板：`:50003/Files/MapFile/HW/fujian_pbf/ProCityCountyTown/Mercator/{z}/{x}/{y}.pbf`，**`{z}/{x}/{y}`**（`6/53/26`、`8/212/106`、`10/845/431` 均 200；反序 404）。
- 元数据：`metadata.json` 21,258 B，`bounds=115.845177,23.561249,120.855690,28.320806`，`minzoom 0 / maxzoom 14`，`generator: tippecanoe v1.36.0`，图层 `province/city/county/town`，字段含 `areacode/arealevel/name/parentCode/radius`。
- 未压缩 protobuf（非 gzip），单瓦片实测：z0 44,938；z1 90,224；z2 114,010；z3 140,279；z4 187,418；z5 269,949；z6 66,439；z9 11,664–17,258；z10 6,432–7,414；z11 2,710。
- 低 zoom 瓦片很大（全省要素一次性打包），高 zoom 迅速变小。

### 6.4 边界 GeoJSON 与关系表

| 资源 | 字节 |
|---|---:|
| `fujian_prov_line.json`（省界） | 958,134 |
| `fujian_city_line.json`（市界） | 1,471,370 |
| `fujian_county_line.json`（县界） | 2,837,854 |
| `fujian_town_line.json`（镇界） | 5,029,582 |
| 南平市单市市界 `fujian_city_line/350700_city_line.json` | 88,196 |
| 南平市镇级关系树 `relation/350700_town.json` | 14,879 |
| 全省行政区关系 `ProCityCountyTownRelevation.json` | 492,552 |

`relation/350700_town.json` 结构：`{fields:[areacode,lat,lon,name,bounds,children], arealevels:[city,county,town], relation:[...]}`——南平市 1 市 + 10 县市区 + 街道/乡镇，含中心点与 bounds。**这是做 Mock 与下钻最划算的一份数据**（14.9 KB）。

### 6.5 样式

| 文件 | 字节 | 性质 |
|---|---:|---|
| `mapStyle.json` | 30,703 | 平台通用线划/名称样式 |
| `mapStyle_np.json` | 9,481 | 南平专用：`nameZoom` / `lineZoom` / `schemes` / `tileScheme` |

`mapStyle_np.json` **不是 Mapbox Style Spec**：没有 `sources/layers/glyphs/sprite`，而是平台自定义的"按 zoom 分级 + 按方案（亮色等）"的线宽/字号/描边配置。复刻时不能直接喂给 mapbox-gl，需要转译成 paint/layout 表达式。

### 6.6 离线打包估算

按福建 bbox 计算瓦片数：

| zoom | 瓦片数 | 备注 |
|---|---:|---|
| 6 | 4 | ≈264 KB |
| 7 | 6 | — |
| 8 | 20 | — |
| 9 | 72 | — |
| 10 | 255 | — |
| 11 | 928 | — |
| 12 | 3,596 | 不建议全量 |
| 13 | ≈14,400 | 不建议 |
| 14 | ≈57,600 | 不建议 |

- **推荐**：z6–z10（约 357 张）+ `350700_city_line.json` + `relation/350700_town.json` + `mapStyle_np.json`，估算 **3–6 MB**，足够 800×655 视口的高保真复刻。
- 全省 GeoJSON 全量（10.3 MB）与 z11+ 瓦片不建议进仓库。

---

## 7. 静态资产清单

路径前缀：`https://npqx.fjqx121.com/nanping/head/`

| 资产 | 尺寸 | 字节 | SHA-256(前16) | 用途 | 判定 |
|---|---|---:|---|---|---|
| `static/jpg/bg-74676544.jpg` | 1920×1080 | 214,181 | `746765443458e312` | **页面主背景**：深蓝光柱 + 地球弧线 + **烘焙的 3D 福建地图（含市县名标注、发光描边、定位针）** | **不可复用 → 必须重绘/替换** |
| `resources/images/head/title.png` | 267×56 | 6,417 | `cb1b1b99a138df05` | 标题字「南平·茶叶气象」，黄绿渐变+外发光 | 需重绘（或替换为文字+CSS 光效） |
| `static/png/menu-451fe061.png` | 120×42 | 49,176 | `451fe06127d1bbaa` | 金色菜单底板/牌匾 | 需重绘 |
| `static/png/icon1-1-461c2553.png` | 144×160 | 7,086 | `461c2553a9b5c562` | 菜单图标 1（常态） | 需重绘 |
| `static/png/icon1-2-c8e3c8d3.png` | 144×160 | 7,230 | `c8e3c8d309442c18` | 菜单图标 1（选中） | 需重绘 |
| `static/png/icon2-1-ccf884fc.png` | 144×160 | 7,428 | `ccf884fc07eb0550` | 菜单图标 2（常态） | 需重绘 |
| `static/png/icon2-2-8e716616.png` | 144×160 | 7,585 | `8e71661617e199d4` | 菜单图标 2（选中） | 需重绘 |
| `static/png/icon3-1-1de71194.png` | 144×160 | 6,877 | `1de71194e921f931` | 菜单图标 3（常态） | 需重绘 |
| `static/png/icon3-2-53c9e339.png` | 144×160 | 7,128 | `53c9e339138eca13` | 菜单图标 3（选中） | 需重绘 |
| `static/png/icon4-1-6e973af8.png` | 144×160 | 6,699 | `6e973af8880328b8` | 菜单图标 4（常态） | 需重绘 |
| `static/png/icon4-2-522dcde7.png` | 144×160 | 6,641 | `522dcde7f042ac7d` | 菜单图标 4（选中） | 需重绘 |
| `static/png/sidebg-606d44e4.png` | 336×173 | 16,188 | `606d44e43d9e2420` | 侧边/浮层底图 | 需重绘 |
| `static/png/menu_bg1-79a0b2e8.png` | 400×486 | 5,375 | `79a0b2e86567f3d2` | 下拉菜单底（高） | 需重绘 |
| `static/png/menu_bg2-4f67cd82.png` | 400×342 | 4,145 | `4f67cd82096ad686` | 下拉菜单底（矮） | 需重绘 |
| `static/png/menu_bg3-6fbc0103.png` | 400×342 | 4,352 | `6fbc0103be46e363` | 下拉菜单底（矮） | 需重绘 |
| `static/png/menu_bg4-23780916.png` | 400×486 | 5,781 | `237809165695a456` | 下拉菜单底（高） | 需重绘 |
| `resources/images/loading.gif` | 117×120 | 39,244 | `a436d08207fd22fc` | iframe 加载动画 | 可复用（低风险）或替换为 CSS |

其他：

- `favicon.ico`：**404**（HTML 声明了，但服务器没有）。
- `resources/images/childrenbg.png`、`resources/images/page/{ebg,left0..2,leftActive,right0..2}.png`：CSS 引用但服务器 **404**（疑似未部署的旧皮肤）。
- `static/png/...` 中 `leaflet` 默认 `images/marker.png`：CSS 引用，**404**。
- 天气图标 `resources/images/day/<wp1>.png`、`night/<wp2>.png`：由 `gridData/getPointData` 的 `weatherdesc_max_12h_value` 驱动；按代码推测的 `00..04.png` 均 404，命名规则未证实（未做目录枚举）。
- SVG：页面运行时有 4 个内联 `<svg>`（时钟/箭头类小图标，推断来自 Ant Design Vue Icons），**无独立 SVG 文件请求**。

---

## 8. 字体与图标字体

| 文件 | 字节 | 许可判断 |
|---|---:|---|
| `static/ttf/PingFang Medium-ddf051a9.ttf` | **10,968,356** | **Apple 私有字体，禁止再分发**；CSS `@font-face{font-family:PingFangSC}`，被 `.headList span`、`.menu-item .label` 等导航文字实际使用 |
| `static/woff2/iconfont-92565f65.woff2` | 33,240 | iconfont.cn 生成，41 个图标类；许可随项目，**建议自建图标替换** |
| `static/woff/iconfont-fc842e62.woff` | 39,816 | 同上（woff 回退） |
| `static/ttf/iconfont-81fa3ef7.ttf` | 71,184 | 同上（ttf 回退） |
| `static/svg/iconfont-58f88a2a.svg` | 325,983 | 同上（symbol 源，最大单项图标资产） |
| `static/woff2/iconfont-4dcdeec8.woff2` | 5,284 | 第二套图标（较小） |
| `static/woff/iconfont-9d2a939a.woff` | 6,264 | 同上 |
| `static/ttf/iconfont-c73bd6b6.ttf` | 9,980 | 同上 |
| `static/woff/iconfont.1722574905814-3ebee112.woff` | 26,344 | 第三套（含登录/退出/风向杆等业务图标） |
| `static/ttf/iconfont.1722574905814-9d634917.ttf` | 46,932 | 同上 |
| `static/svg/toggle-a05c24ea.svg` | 7,833 | 展开/收起箭头 |
| `static/css/D-DIN-PRO-900-Heavy.otf` | **404** | CSS 声明了时钟数字字体，但文件缺失 → 实际回退到系统字体 |

图标类名示例（共 41 个）：`icon-gongjuanniu-yujing2`、`icon-duotucengfenxi`、`icon-fengxianggan`、`icon-denglu-tuichu`、`icon-arrow-top/bottom/left/right`、`icon-comOtr-set`。

复刻建议：**不要**打包 PingFang；用 `PingFang SC`（macOS 系统）/`Noto Sans SC` 子集，或仅标题用图片。图标用 `@ant-design/icons` 或自绘 SVG sprite，省掉 326 KB 的 symbol 文件。

---

## 9. 接口面

### 9.1 调用协议（已实测）

- Base：`https://npqx.fjqx121.com:50003/32_31003/`（`service_4_0` 与 `service_auth_4_0` 同值）。
- 实际路径：`{base}prod/managesystem/api/{funname}`。
- 方法：GET（字典）或 POST（其余）；SDK 为自研 `SU.Http`，参数含 `funname/funversion/wsType/token`，可由 `config.base.u/p` 注入固定账号。
- 统一响应包络：

```json
{"code":"...","msg":"...","requestTime":"","responseTime":"","costTime":"","data":{}}
```

- **未带 token 时 HTTP 仍是 200**，body 为 108 B：

```json
{"code":"ms_101002","msg":"用户Token已失效","requestTime":"","responseTime":"","costTime":"","data":{}}
```

> 采集/回放注意：鉴权在路由之前执行，任何 funname（含不存在的）都返回同一错误体。**不能**用 HTTP 状态码判断成功，必须看 `code`；也不能用未登录响应反证接口是否存在。

### 9.2 壳页面自身调用（bundle 内可直接读到）

| funname | 方法 | 参数 | 用途 | mock 策略 |
|---|---|---|---|---|
| `dictManage/getDictDataByNodeNameOrId` | GET | `nodeNameOrId`（壳传 `子系统`） | 取子系统字典；`keyName` 会写 `document.title` | **可回放**（静态字典，录一次即可） |
| `permissionsHandler/getRoleListByToken` | POST | `token` | 角色列表 → 登录后选角色 | **必须 mock**（无凭据不可得） |
| `permissionsHandler/getPermissionsByRoleId` | POST | `token, roleId, otherParam` | 角色菜单树 → 决定 iframe URL | **必须 mock**（复刻版直接进目标页，不需要真菜单） |
| `permissionsHandler/refreshTokenTime` | POST | `token` | 续期 | 忽略/mock |
| `securityHandler/logoutUser` | POST | `token` | 退出 | 忽略 |
| `onDuty/getRoleList` | — | — | 值班角色 | 忽略（非本页主流程） |
| `onDuty/getCommonConfig` | — | — | 值班公共配置 | 忽略 |
| `onDuty/saveOnDutyRecord` | — | — | **写操作** | 复刻不实现 |
| `dailyForecast/addLog` | — | — | **写操作**（埋点） | 复刻不实现 |
| `gridData/getPointData` | POST | `beginTime` 等 | 顶部天气小组件：`weatherdesc_max_12h_value` / `min` / `max` | **可回放**（单点、体小） |

### 9.3 正文（iframe）调用（主会话实测，响应体未取到）

| funname | 业务域 | 判断 |
|---|---|---|
| `surf/atmoComplexService/getDataByStationCodesAndQueryTime` | **实况/观测**（按站点+时次取地面气象） | **必须 mock**：站点编码 + 时次驱动的数值，随日期变化 |
| `nafp gridData/getPredictionTimes` | **预报**（可取预报时次列表） | **可回放**：时次列表结构稳定 |
| `nafp gridData/getGridData` | **预报**（格点场，可能二进制/大数组） | **必须 mock**：体积大、依赖时间 |
| `nafp gridData/getPointData` | **预报**（点预报/要素序列） | 可回放（小）或 mock |
| `formManage/tableDataListCommon` | **茶事/业务表格**（通用表格数据） | **可回放**：录一次响应即可，结构稳定 |
| `dictManage/*` | **字典** | 可回放 |
| `permissionsHandler/*` | **权限** | 必须 mock |

未直接观测到、但按业务域应存在的：**风险/预警**（warning/alert 类）与**地图图层**（雷达/格点渲染）接口。iframe 正文未公开枚举，这两类暂时只能等登录后补采。

### 9.4 静态配置接口（无鉴权，可直接打包）

- `/_config/service.json`（323 B）：服务地址表。
- `/_config/mapconfig.json`（3,150 B）：瓦片/GeoJSON/样式地址。
- `/_resources/index.json`（1,875 B）：省/市/县/镇 GeoJSON 与 zip/nc 样例地址（注意其中 `wysly.fjqx121.com` 是另一台文件服务器）。
- 以上三者都可原样作为复刻版的本地 JSON。

---

## 10. 复用 / 替换建议

| 资源 | 建议 | 理由 |
|---|---|---|
| Vue 3 + vue-router + Pinia + Ant Design Vue | **复用（npm 重装）** | MIT/Apache，版本可控；不要提交原 bundle |
| Leaflet 1.0.2 + mapbox-gl 1.13.0 + mapbox-gl-leaflet | **复用但升级** | 1.0.2/1.13.0 分别停在 2016/2020，已知问题多；升级到 Leaflet 1.9 + maplibre-gl 或 mapbox-gl 3.x 需改少量 API |
| libpag 运行时 | **复用（npm）** | Apache-2.0；但 3.07 MB wasm 对单页偏重 |
| `nav_bg.pag` | **不复用** | 版权归属平台方；且 1 个 97 KB 动画不值得背 3 MB 运行时 |
| 背景 `bg-74676544.jpg` | **必须替换** | 3D 地图与地名已烘焙在图里，既不可代码复用，也不宜再分发 |
| 标题 `title.png`、菜单图标、菜单底板、侧边底 | **重绘** | 强品牌视觉，且是位图；用 SVG/CSS 重绘更清晰、体积更小 |
| `loading.gif` | 可复用或换 CSS | 通用 loading，风险低 |
| PingFang Medium (11 MB) | **禁止分发，替换** | Apple 私有字体；用系统字体或 Noto Sans SC 子集 |
| iconfont 三套 | **替换** | 许可证随项目、且 326 KB symbol 过重；用 Ant Design Icons 或自绘 |
| 地图瓦片（light/天地图） | **不复用** | 天地图需 key 且 TOS 禁止批量下载/再分发；蓝灰底图来源不明但同属第三方底图 |
| 福建 GeoJSON / PBF / 关系树 | **仅本地 Mock，不进仓库** | 行政区划与测绘数据受《测绘法》约束；只登记来源与体积 |
| `mapStyle_np.json` | **可参考重写** | 9.5 KB 纯样式参数，不含版权素材；转译成目标引擎配置 |
| API 响应 | **只回放，不提交** | 含业务数据；用 fixtures 存"形状"而非真实值 |

---

## 11. 授权与体积风险

| 风险项 | 等级 | 说明 |
|---|---|---|
| 天地图瓦片（XZ/DX/WX） | **高** | 国家地理信息公共服务平台，正常接入需 key；此站为免 key 代理直出。批量抓取/再分发违反其服务条款 |
| 福建行政边界 GeoJSON + PBF | **高** | 含精确行政界线；国内测绘成果的采集、存储、分发受《测绘法》及地图审核制度约束。只可本地验证，不可进公开仓库 |
| PingFang Medium 字体 10.97 MB | **高** | Apple 私有许可，明确禁止再分发 |
| `bg-74676544.jpg` 内的 3D 地图与地名 | **高** | 既含地图数据，又是平台方美术作品 |
| `nav_bg.pag` / 平台 JS/CSS bundle | **中高** | 平台方（"数字智能预报预警一体化业务平台"）著作权；反编译再发布风险 |
| iconfont 图标 | **中** | iconfont.cn 项目许可未标注；商用/再分发需确认 |
| Ant Design Vue / Leaflet / libpag / SheetJS 等 | **低** | MIT / BSD / Apache-2.0，正常依赖声明即可 |
| 体积 | **中** | 单页首屏 6 MB JS/CSS + 3.17 MB PAG + 11 MB 字体；复刻版目标控制在 **< 2 MB**（去掉 PAG、字体、原始 bundle 后可行） |

**入库红线**：以下内容一律只登记 URL/尺寸/哈希，不提交文件——

1. 任何 `.pag`、`libpag.wasm`、平台 `*.js`/`*.css` bundle；
2. 任何字体文件（尤其 PingFang）；
3. 任何地图瓦片、GeoJSON、PBF、`mapStyle*.json` 原件；
4. 任何 API 响应原文（fixtures 只保留字段形状与脱敏值）。

---

## 12. 复刻难点（按投入排序）

1. **背景里的 3D 地图是"画"出来的，不是"渲"出来的**（最大难点）
   `bg-74676544.jpg` 已把福建地形、市县标注、发光描边、定位针、地球弧线全部烘焙进 1920×1080 位图；页面运行时**没有**地图 canvas/WebGL 上下文。要复刻只有三条路：
   - 重绘一张同风格背景（美术成本最高，保真度最高）；
   - 用真实底图 + fill-extrusion + 标注重建（工程量大，且需地图数据授权）；
   - 用简化矢量轮廓 + CSS 发光近似（成本最低，观感差距明显）。
   这条直接决定"高保真"能到什么程度，建议在实现前先做视觉方案选型。

2. **正文 iframe 不可公开枚举**
   `menuUrl` 来自 `permissionsHandler/getPermissionsByRoleId`（需 token），正文自己的 bundle、图表库、接口参数都无法在未登录状态盘清。结果是：正文的图表/交互只能以登录后的采集 run 为事实源，所有数值必须 mock。

3. **PAG 与字体的"重资产"依赖**
   1 个 97.8 KB 动画要拖 3.07 MB wasm；导航文字又要 11 MB 私有字体。两者都不适合进复刻仓库，必须做降级（CSS 光效 + 系统字体），否则首屏体积会失控。

次要难点：两套地图库（Leaflet + mapbox-gl）的版本过旧；`mapStyle_np.json` 是私有 DSL 需转译；瓦片路径 x/y 顺序不统一。

---

## 13. 待解问题（交给后续票）

1. 登录后抓 `getPermissionsByRoleId` 的 `menuUrl`，确认正文子系统入口与其 bundle 清单（这是唯一能补齐图表/正文资源的路径）。
2. 确认正文是否真的使用地图引擎（若是，需决定复刻用 Leaflet 还是 maplibre）。
3. 视觉方案选型：重绘背景 vs 真实地图重建（影响整个实现工期）。
4. PAG 降级方案定稿（静态首帧 vs CSS 重绘）。
5. 字体替换清单（标题、时钟数字、正文）。

---

## 14. 证据与复验

所有 URL 均为只读 GET，可直接复验：

```bash
# 入口与产物
curl -sI https://npqx.fjqx121.com/nanping/head/
curl -sI https://npqx.fjqx121.com/nanping/head/static/js/vendor-42aa0335.js
curl -sI https://npqx.fjqx121.com/nanping/head/libpag.wasm
curl -sI https://npqx.fjqx121.com/nanping/head/resources/images/head/nav_bg.pag

# PAG 版本（文件头含 4.3.6.102）
curl -s -r 0-63 https://npqx.fjqx121.com/nanping/head/resources/images/head/nav_bg.pag | xxd

# 地图元数据
curl -s https://npqx.fjqx121.com:50003/Files/MapFile/HW/fujian_pbf/ProCityCountyTown/Mercator/metadata.json

# 未登录接口形状（HTTP 200 + code=ms_101002）
curl -s https://npqx.fjqx121.com:50003/32_31003/prod/managesystem/api/dictManage/getDictDataByNodeNameOrId
```

签名（SHA-256 前 16 位）：`index.html 2c0513ee0b32f323`、`config.js 43791a24cbd95f24`、`index.js 7414e9780e6bd9d5`、`vendor.js d9fdb57e8a114f28`、`chunk1.js 690b50c189c4187d`、`index.css 8c783b64ef50a5df`、`index2.css 82b8251f6695162b`、`libpag.wasm e5ec486f641ff87d`。
