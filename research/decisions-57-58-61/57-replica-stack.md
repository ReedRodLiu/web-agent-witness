# #57 决策记录：复刻工程落位与技术栈选型

- 票：[#57](https://github.com/ReedRodLiu/intranet-business-collector/issues/57)
- 地图：[#52](https://github.com/ReedRodLiu/intranet-business-collector/issues/52)
- 状态：**closed（决策完成）**
- 日期：2026-10-20
- 正式决策：[ADR-0006](../../docs/adr/0006-replica-engineering-selection.md)

## 1. 拍板结果

| # | 决策点 | 结论 |
|---|---|---|
| 1 | 落位 | 本仓库 `replica/` 子目录；独立 `package.json` + lockfile；**不加入根 workspace** |
| 2 | 框架 | Vue 3 + Vite + TypeScript strict |
| 3 | UI | Ant Design Vue 4 |
| 4 | 状态 | Pinia |
| 5 | 表格 | vxe-table 4（按需引入、锁版本） |
| 6 | 图表 | ECharts 5（按需引入） |
| 7 | 地图 | Leaflet 1.9；**去掉 mapbox-gl** |
| 8 | 地图数据 | 本地挂载项目所有者提供的福建乡镇区划包；**强依赖，不做合成降级** |
| 9 | 8 个茶园坐标 | 基线 run 优先；本地站点 CSV 精确匹配兜底；匹配不到标 unresolved，不猜 |
| 10 | 数据层 | Pinia + 本地静态 fixture 适配器；**不用 MSW** |
| 11 | 运行时拓扑 | 单应用，**不保留 iframe** |
| 12 | 工具链 | Node 20 LTS + npm 10 + hash 路由 + 静态 `dist/` |
| 13 | 部署 | 仅本地/内网演示；含边界的 `dist/` 不得公网发布 |

## 2. 关键理由

### 2.1 为什么是 `replica/` 而不是独立仓库

- 证据指针、ADR、验收脚本与 Wayfinder 决策同仓，减少跨仓同步；
- 依赖隔离靠「嵌套 package.json + 独立 lockfile + CI 路径过滤」即可实现，不需要第二个仓库；
- 未来要独立时，整体移动目录 + 改证据指针路径即可，迁移成本低。

### 2.2 为什么是 Vue 3 + Ant Design Vue 4

- 原站就是 Vue 3 + AntDV 4；组件 DOM、弹层、表单、日期行为最接近；
- 用 React 会引入「重写 Vue 组件语义」的隐性成本，视觉对齐反而更贵；
- vxe-table 4 与原站同库，逐小时长表的横向滚动/固定列行为最接近。

### 2.3 为什么去掉 mapbox-gl

- 原站用 mapbox-gl 1.13 渲染矢量瓦片，但复刻不接天地图/平台瓦片；
- 地图数据改为本地 WGS84 GeoJSON，Leaflet 1.9 可直接渲染；
- 省掉 Mapbox token、私有 style DSL 转译与旧版 mapbox-gl 的授权/维护风险；
- 若 #58 证明矢量瓦片不可替代，回到 ADR-0006 修订，不在实现中私自引入。

### 2.4 为什么单应用、不保留 iframe

- 复刻不接登录、不解析 `getPermissionsByRoleId`、不携带 `hwUserToken`；iframe 的平台集成语义已消失；
- 单应用省掉 postMessage/跨文档尺寸同步/截图上下文切换；
- 视觉验收仍按壳层/正文层分别截图，不牺牲可观测性；
- 正文区用固定尺寸容器复现 800×655 视口，具体缩放模型交给 #58。

## 3. 工程骨架清单（实现阶段按此落地）

### P0：工程初始化

- [ ] `replica/package.json`：`private: true`，独立依赖；根 package.json 零改动
- [ ] `replica/package-lock.json`：npm ci 可复现
- [ ] `replica/.nvmrc`：`20`
- [ ] `replica/tsconfig.json`：strict；路径别名 `@/`
- [ ] `replica/vite.config.ts`：`base: './'`；按需引入 AntDV/ECharts/vxe-table
- [ ] `replica/index.html` + `src/main.ts` + `App.vue` + hash router
- [ ] 根 `.gitignore` 追加：`replica/node_modules/`、`replica/dist/`、`replica/.local/`、`replica/public/map/`、`replica/tests/visual/baseline/`
- [ ] CI 路径过滤：采集器流水线忽略 `replica/**`

### P0：证据与本地数据

- [ ] `replica/evidence/pointer.json`（只含 runId/路径/哈希）
- [ ] `scripts/resolve-evidence.mjs`：解析 `JCYB_EVIDENCE_ROOT`，校验 SHA-256，失败即退出
- [ ] `scripts/provision-map-data.mjs`：
  - 校验 zip SHA-256 = `e6c435703b13d89fb871cf6f20868c2b283ccf56f314078c45d8197a4035a04b`
  - 校验包内 `SHA256SUMS`
  - 抽取省/市/县/南平乡镇四层 GeoJSON 到 `public/map/`
  - 写 `public/map/manifest.json`（层 id/要素数/文件哈希/源哈希）
- [ ] `scripts/check-local-data.mjs`：`dev` / `preview` / `test:visual` 前检查；缺数据时打印 provisioning 指引并退出
- [ ] `map-data.contract.json`：只登记源哈希、层级、要素数、坐标系；不含几何

### P1：页面骨架

- [ ] `shell/ShellLayout.vue`：顶部导航、菜单、时钟、天气、登录/退出占位、背景层
- [ ] `tea-info/TeaInfoLayout.vue`：800×655 正文容器
- [ ] `tea-info/components/`：茶园列表、茶园简介、天气实况、茶事信息、5 天预报、风险/指数
- [ ] `tea-info/map/`：Leaflet 封装、GeoJSON 图层、茶园标记、图例、区域切换、图层开关
- [ ] `tea-info/charts/`：ECharts 封装与 option 工厂
- [ ] `tea-info/table/`：vxe-table 逐小时长表
- [ ] `stores/`：station / region / layer / time / scenario
- [ ] `data/fixtures/`：合成 normal 数据；empty/error/timeout 场景
- [ ] `data/adapters/`：`TeaInfoGateway` 的静态实现
- [ ] `styles/tokens.css`：接入 ADR-0007 的令牌
- [ ] `styles/base.css` + `shell.css` + `tea-info.css`

### P1：验收

- [ ] `tests/unit/`：适配器、store、格式化、坐标
- [ ] `tests/visual/specs/`：壳层/正文层分区截图、动态内容遮罩、阈值
- [ ] `tests/visual/baseline/`：本地生成、gitignored
- [ ] `npm run typecheck` / `test` / `build` 在无地图数据时也能通过（只有 dev/preview/visual 强依赖）
- [ ] `npm run test:visual` 在缺少证据/地图时明确失败，不跳过、不静默

## 4. 证据指针契约（草稿）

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

规则：

1. 指针文件入库；证据内容不入库。
2. 路径允许被 `JCYB_EVIDENCE_ROOT` 覆盖；默认 `../out/`。
3. 哈希不符 → 退出码非 0，不自动重算、不自动降级。
4. 复刻只读 `analysis/` 与 `replica-kit/`；raw 只经脱敏 fixture 导出脚本进入 `.local/`。

## 5. 地图数据 provisioning（本地）

```bash
# 1) 放置源包（不入库）
mkdir -p replica/.local/map/source
cp "<项目所有者提供的 zip>" replica/.local/map/source/fujian-townships.zip

# 2) 校验并生成运行时图层
cd replica
npm run provision:map

# 3) 启动
npm run dev
```

产物：

```text
replica/public/map/
├── manifest.json
├── fujian.province.geojson   # 1 面
├── fujian.city.geojson       # 9 面
├── fujian.county.geojson     # 85 面
└── nanping.town.geojson      # 142 面
```

约束：

- 不做视觉简化；只按页面范围过滤。
- 全省 1117 乡镇面不进入首屏；需要时再按需加载。
- 数据缺失时 `dev` / `preview` / `test:visual` 失败；不做合成轮廓。
- `public/map/` 与 `.local/` 均 gitignored；含边界的 `dist/` 只能本地/内网使用。

## 6. 8 个茶园坐标的已知缺口

- 目标名称：武夷山国家气候观象台茶园、南源岭仙茗茶园、九龙窠茶园、武夷学院实验茶园、母树大红袍、燕子窠生态茶园、武夷星后山茶园、大安监测站。
- 本地 `福建站点_乡镇归属.csv` 2,921 条中**没有**这些茶园名；仅“大安”命中其他站点（寿宁大安、武夷山大安源/大安村）。
- 因此：
  - 基线 run 是唯一可靠来源；
  - #61 sidecar 必须补采正文地图标记/站点列表/`getPointData` 站点参数；
  - 证据到位前，`tea-gardens.json` 只允许 `unresolved`，地图不渲染假点。

## 7. 与采集器的隔离检查表

- [ ] 根 `package.json` 未新增复刻依赖
- [ ] 根 `package-lock.json` 未变化
- [ ] 根 `tsconfig.json` / 测试脚本未变化
- [ ] `replica/` 无 `import '../../src/**'`
- [ ] 不共享 `node_modules` / Playwright 浏览器
- [ ] 采集器 CI 忽略 `replica/**`
- [ ] 复刻不修改 ADR-0001–0005 的契约

## 8. 不做什么（与 ADR-0006 §4 一致）

1. 不接真实后端、不登录、不写业务数据。
2. 不复用平台 bundle/CSS/PAG/PingFang/图标/背景图/瓦片/边界原件。
3. 不提交地图、站点、证据、基线截图。
4. 不做移动端/响应式。
5. 不在代码里重建壳层背景的 3D 地图。
6. 不实现其余菜单与模块。
7. 不实现真实雷达/网格二进制解码。
8. 不修改采集器核心；缺口走 #61。
9. 不把复刻依赖注入采集器。
10. 不追求逐字节一致。

## 9. 交给 #58 / #61 的输入

### #58 视觉基线

- 单应用双布局层：壳层 + 正文层；截图必须分层。
- 正文容器固定 800×655 CSS 视口；设计画布与缩放模型待定。
- 地图引擎 Leaflet 1.9；图层数据已定，视觉样式/中心/zoom 待定。
- PAG/PingFang/背景图/图标的资产策略待定。
- 8 个茶园坐标缺口会影响地图标记的视觉基线。

### #61 补采

- 计算样式/CSS 变量/@font-face、图标、背景/装饰、PAG、地图配置/GeoJSON/样式、ECharts option、固定视口+DPR 基准截图。
- 正文地图标记/站点列表/`getPointData` 站点参数（补 8 个茶园坐标）。
- sidecar 如何进入 iframe 上下文、如何处理 `hwUserToken`。
- 产物契约与 `replica/evidence/pointer.json` 的对接。

## 10. HITL 记录

| 问题 | 用户选择 |
|---|---|
| 落位 | 本仓库 `replica/` 子目录 |
| 框架/UI | Vue 3 + Vite + TS + Ant Design Vue 4 |
| 地图/图表 | 接受项目所有者提供的福建乡镇区划包；Leaflet + ECharts，去掉 mapbox-gl |
| 地图数据用法 | 强依赖本地数据，不做合成降级 |
| 茶园坐标 | 基线 run 优先，CSV 兜底 |
| 表格 | vxe-table 4 |
| 数据层 | Pinia + 本地静态 fixture 适配器 |
| 工具链 | Node 20 LTS + npm + hash 路由 + 静态 dist |
| iframe | 单应用，不保留 iframe |
