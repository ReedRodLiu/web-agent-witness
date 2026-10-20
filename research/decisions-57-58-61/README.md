# Wayfinder #52 决策包：复刻落位、视觉基线与补采契约

- 地图：[#52](https://github.com/ReedRodLiu/intranet-business-collector/issues/52)
- 分支：`research/decisions-57-58-61`
- 日期：2026-10-20
- 性质：**规划/决策**，不含复刻业务代码，不改采集器核心。

## 1. 三票状态

| 票 | 主题 | 状态 | 正式 ADR | 决策记录 |
|---|---|---|---|---|
| [#57](https://github.com/ReedRodLiu/intranet-business-collector/issues/57) | 复刻工程落位与技术栈选型 | **closed** | [ADR-0006](../../docs/adr/0006-replica-engineering-selection.md) | [57-replica-stack.md](57-replica-stack.md) |
| [#58](https://github.com/ReedRodLiu/intranet-business-collector/issues/58) | 视觉基线：分辨率、缩放、令牌与资产 | **closed** | [ADR-0007](../../docs/adr/0007-replica-visual-baseline.md) | [58-visual-baseline.md](58-visual-baseline.md) |
| [#61](https://github.com/ReedRodLiu/intranet-business-collector/issues/61) | replica-probe sidecar 边界与交付契约 | **closed** | [ADR-0008](../../docs/adr/0008-replica-probe-contract.md) | [61-replica-probe-contract.md](61-replica-probe-contract.md) |

## 2. 总体口径（2026-10-20 修订）

**不是 100% 像素级复刻目标网页。** 目标是：

1. 完整抓取界面：所有区域、控件、信息层级、视觉语言；
2. 完整抓取逻辑：交互路径、状态联动、数据形状、主流程；
3. 允许更好的界面：布局/间距/字号/图标/动画/响应式可优化；
4. 允许修原站 bug：rem 溢出、404、不可读字号、层级冲突、缺失状态。

视觉基线因此是**参考 + rubric**，不是像素门禁；像素阈值只用于复刻自身回归。

## 3. 三个最关键决策

### 3.1 落位：本仓库 `replica/` 独立 Vue 3 工程

- Vue 3 + Vite + TS + Ant Design Vue 4 + Pinia + vxe-table 4。
- 地图 Leaflet 1.9；图表 ECharts 5；**去掉 mapbox-gl**。
- 单应用，不保留 iframe；Node 20 LTS + npm + hash 路由 + 静态 `dist/`。
- 地图数据用项目所有者提供的福建乡镇区划包，**本地挂载、不入库、强依赖、不做合成降级**。
- 8 个茶园坐标：基线 run 优先，站点 CSV 精确匹配兜底；本地 CSV 未命中，故 #61 必采。
- 证据以 `runId + manifest/index 哈希` 引用，不复制进 `replica/`。
- 复刻依赖与采集器完全隔离；含边界的 `dist/` 仅本地/内网演示。

### 3.2 视觉：1920 主验收 + 800 自适应，不追求像素复刻

- 1920×1080 主验收；800×655 为自适应次验收（重排/折叠/滚动，最小字号 12px）。
- 原站正文 rem 用 `screen.availWidth`，窗口小于屏幕时溢出；复刻改用容器宽度并修 bug。
- 令牌从原站公开 CSS + #61 计算样式提取，人工归一；已提取种子色板/字号/圆角/阴影/层级/渐变。
- 背景用本地 GeoJSON 构建期自绘；标题/菜单/图标/边框 CSS/SVG 自绘；PingFang/D-DIN-PRO/numtea 用系统字体栈；PAG 用 CSS 扫光 + 静态降级。
- 与原站对比用覆盖清单 + 风格 rubric + 诊断性像素差；复刻自身回归用严格阈值。

### 3.3 补采：两项 additive + 独立 sidecar

- 采集器新增 `raw/meta/assets.json`（只元数据）与 `--also-dom-bundle`（DOM 骨架 JSON，无文本/值/凭据）。
- 独立 `tools/replica-probe/`：复用采集器 profile，P0（DOM/CSS/计算样式/字体/资源/截图）+ P1（ECharts/Leaflet/mapconfig）+ P2（Vue/Pinia 浅快照 + 只读状态走查）。
- 产物 `out/replica-kit/<runId>/`；受限字节只进本地 `assets/blobs/`，不进 bundle/仓库/公网。
- `hwUserToken` 在所有产物中脱敏；raw DOM 写盘前也必须修。
- 失败逐项记录 `status`/`degradations`，不自动重试。

## 4. 产物路径

```text
docs/adr/
├── 0006-replica-engineering-selection.md
├── 0007-replica-visual-baseline.md
└── 0008-replica-probe-contract.md

research/decisions-57-58-61/
├── README.md
├── 57-replica-stack.md
├── 58-visual-baseline.md
└── 61-replica-probe-contract.md
```

## 5. 依赖与执行顺序

1. **#65（建议）采集器 additive**：`assets.json` + `--also-dom-bundle` + raw DOM URL 脱敏；先于/并行 #54。
2. **#54 基线 run**：在 #65 后执行，确保资源清单与 DOM 骨架进包；封存 `analysis/`、`bundle/`。
3. **#66（建议）replica-probe**：run 结束后立即用 `profile/<runId>` 补采；产出 `out/replica-kit/<runId>/`。
4. **#57 复刻工程初始化**：`replica/` 骨架、`pointer.json`、地图 provisioning。
5. **#58 视觉基线校准**：用 `replica-kit/shots` 生成 1920/800 参考；校准 rubric/自身回归阈值。
6. **#59 数据契约 / #60 异常态 / #63/#64**：与上述并行，但不得改本决策包的边界。

## 6. 仍留在 #52 “Not yet specified” 的雾项

- 茶园切换后的数据差异、状态保持与默认选中规则（等 Run A）。
- 空态/错误态是否进入复刻 V1（等 #64 与 #60）。
- 逐小时/实况的刷新节奏（等 #59）。
- 受限素材的替换与授权边界（#58/#61 已收口大方向，仍需逐资产确认）。
- 目标分辨率之外的适配（#58 已定 1920 主 + 800 次；移动端仍 out of scope）。
- 新增：8 个茶园坐标/地图标记来源（#61 必采，等 #54/#66）。
- 新增：原站 1920 参考截图是否可稳定取得（#66 固定视口；若不可得，rubric 主观性上升）。
- 新增：采集器 #65 的实现与 policy 工作量（DOM skeleton 可能比 assets.json 大）。

## 7. 下一张建议票

**#65（建议）采集器 additive：`raw/meta/assets.json` + DOM skeleton 进包 + raw DOM URL 脱敏。**

理由：它是 #54 基线 run 的前置；不做，基线 run 仍缺资源清单与结构骨架，复刻只能靠 sidecar 单腿走路。完成后再开 #66 replica-probe。
