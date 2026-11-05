# ADR-0007: JCYB 复刻的视觉基线、设计令牌与资产策略

> 2026-10-23 验收规格修订见 [正式复刻规格](https://github.com/ReedRodLiu/intranet-business-collector/issues/71) 与 [验收决议](https://github.com/ReedRodLiu/intranet-business-collector/issues/60#issuecomment-6347597581)：当前监测预报壳层与正文采用已观察到的绿色主题；旧深蓝底及门户菜单/天气清单为历史参考。当前模块范围、61项验收及双视口覆盖以正式规格为准。


> 2026-10-22 数据口径修订见 [ADR-0009](0009-replica-example-data.md)：真实历史样本可作固定填充；不要求造数或平移原始时间戳；测试冻结的页面时间不等于数据时次。原文“必须合成”的限制被替代，素材与视觉验收要求不变。

- 状态：Accepted（2026-10-20，Wayfinder #52 / #58 HITL 拍板；2026-10-20 口径修订）
- 关联：#57 / ADR-0006（工程选型）、#55（证据能力）、#56（壳层资源）、#62（正文应用）、#54（基线 run）、#61（补采契约 / ADR-0008）
- 影响面：`replica/src/styles/`、`replica/src/shell/`、`replica/src/tea-info/`、`replica/tests/visual/`、背景渲染与字体/PAG 降级

## 0. 目标口径（2026-10-20 修订）

本项目的目标**不是 100% 像素级复刻目标网页**，而是：

1. **完整抓取界面**：所有区域、控件、信息层级、视觉语言都要在复刻版中存在且可用；
2. **完整抓取逻辑**：交互路径、状态联动、数据形状、主流程要能走通；
3. **允许更好的界面**：在不丢失信息与语义的前提下，可以改布局、间距、字号、图标、动画与响应式行为；
4. **允许修原站 bug**：rem 溢出、404 资源、不可读字号、层级冲突、缺失空态/错误态等，不应为了“像”而保留。

本 ADR 的“视觉基线”因此是**参考基线 + 验收 rubric**，不是像素门禁。任何与目标站的差异，只要落在“允许改进”范围内并在报告中登记，就不算失败。

## 1. 关键测量与原站缺陷

### 1.1 两套 rem 基准（实测）

| 层 | HTML 内联脚本 | 基准 | 1920 宽时 | 800 宽时 |
|---|---|---|---|---|
| 壳 `head` | `docEle.style.fontSize = document.body.clientWidth / (1920 / 10) + 'px'` | **窗口宽度** | 10px | 4.1667px |
| 正文 `teaInfo` | `docEle.style.fontSize = screen.availWidth / (1920 / 10) + 'px'` | **屏幕宽度** | 10px | 10px（若屏幕 1920） |

正文基准不是 iframe 宽度。若屏幕 1920、窗口 800：壳 root=4.1667px，正文 root=10px → 正文按 1920 设计尺寸渲染，在 800 视口内裁切/溢出。这解释了 #62 测到的：

- 地图 canvas `1920×1572`、client `960×786`（root=10 时的 96rem × 78.6rem）；
- 其余 canvas `1600×1310` / `800×655`（root=10 时的 80rem × 65.5rem，DPR2）。

### 1.2 原站已知缺陷（复刻不保留）

| 缺陷 | 证据 | 复刻处理 |
|---|---|---|
| 正文 rem 用 `screen.availWidth`，窗口小于屏幕时溢出/裁切 | 正文 HTML 内联脚本；#62 的 960×786 client | 改用容器宽度 + 自适应布局 |
| 800 视口下正文 1.4rem ≈ 5.8px，不可读 | 正文 CSS `font-size:1.4rem` × root 4.17 | 800 紧凑模式最小字号 12px |
| D-DIN-PRO 字体 404 | #56 资源清单 | 系统等宽 + tabular-nums |
| `marker.png`、天气图标、favicon 等 404 | #56 资源清单 | 自绘 SVG，不引用缺失资源 |
| PAG 1 个动画拖 3.07 MB wasm | #56 | CSS 扫光 + 静态降级 |
| PingFang 11 MB 私有字体 | #56 | 系统字体栈 |
| 缺失空态/错误态/加载态（部分） | #53/#62 走查 | 显式补齐，作为加分项 |

## 2. 验收模型：1920 主验收 + 800 自适应

### 2.1 主验收：1920×1080

| 项目 | 值 |
|---|---|
| CSS 视口 | 1920×1080 |
| DPR | 1（对比用）；可选 2 做高清评审 |
| 设计画布 | 壳 1920×1080；正文 1920×1080 |
| 字号 | 设计态：1.2 / 1.4 / 1.6 / 1.8 / 2 / 2.2 / 2.4 / 3rem（1rem = 10px） |
| 布局 | 按原站信息架构与比例；允许间距/对齐/面板尺寸优化 |
| 地图面板 | 设计 960×786；可按布局优化调整，但必须保留地图、图例、图层控制、茶园标记 |
| 图表/表格 | 保留全部系列/列；允许尺寸与交互优化 |

### 2.2 次验收：800×655 自适应

| 项目 | 值 |
|---|---|
| CSS 视口 | 800×655 |
| DPR | 2（截图 1600×1310） |
| 布局 | **紧凑模式**：允许重排、折叠、堆叠、滚动；不要求与 1920 版等比缩小 |
| 最小字号 | 正文 ≥12px，标签 ≥12px，标题 ≥16px；不得出现 5.8px 文本 |
| 横向滚动 | 仅逐小时长表允许横向滚动；页面其他区域不得横向溢出 |
| 区域可达 | 所有区域/控件必须可达（可折叠/可滚动），不得因空间不足删除 |
| 地图 | 可用全宽或折叠面板；必须保留标记、图例、图层入口 |
| 壳层 | 导航可压缩为图标+短标签；时钟/天气保留；菜单可折叠 |

### 2.3 缩放与布局实现

- 1920 设计态：`1rem = 10px`（`font-size: 62.5%` 或容器宽度/192）。
- 800 紧凑态：**不使用 0.4167 等比缩放**；使用媒体查询/容器查询切换到紧凑令牌与布局。
- 允许 `clamp()` / `min()` 控制字号；但必须以“可读性优先”而不是“缩放比例优先”。
- 不做移动端；800 是桌面小窗口下限，不是手机布局。

### 2.4 验收矩阵

| 维度 | 方法 | 门禁 |
|---|---|---|
| 区域覆盖 | 对照 #54/#61 的区域/控件清单 | 全部存在；缺一即失败 |
| 控件/交互 | Playwright + 人工 | 8 茶园、区域 tab、雷达、网格子项、影像/地形、图例、表格滚动、壳层菜单/时钟 |
| 主流程 | 脚本走查 | 进入 → 切换茶园 → 查看风险/指数 → 逐小时 → 返回默认 |
| 数据形状 | schema/单测 | 字段名/类型/嵌套与接口一致；fixture 合成值 |
| 状态 | 场景切换 | normal / empty / error / timeout 可复现 |
| 视觉风格 | rubric | 4/5 通过（见 §4.4） |
| 1920 布局 | 参考叠加 + 人工 | 无缺失区域、无严重错位（>20% 区域偏移需修） |
| 800 紧凑 | 截图 + DOM 检查 | 无裁切/溢出；最小字号达标；所有区域可达 |
| 复刻自身回归 | 基线截图 diff | 静态区 ≤0.2%；动态区遮罩（严格，仅对复刻自身） |
| 与原站像素差 | 诊断 | **不作门禁**；报告 SSIM/差异，人工判断是否属于允许改进 |

## 3. 设计令牌

### 3.1 来源与流程

1. **主来源**：原站公开 CSS + #61 的计算样式 / CSS 变量 / `@font-face`。
2. **人工归一**：把原始值映射为语义令牌；保留 raw 别名与 provenance。
3. **可读性修正**：1920 用原站值；800 用紧凑令牌覆盖，保证最小字号与触达尺寸。
4. **冲突处理**：计算样式 > 原始 CSS > 截图取样；同一令牌多值时按页面/组件作用域拆分，不取平均。
5. **禁止**：凭肉眼编造 hex/字号；没有 provenance 的令牌不得进入 `tokens.*.css`。

### 3.2 令牌文件

```text
src/styles/
├── tokens.base.css        # 原始色板、字号阶、间距阶、圆角、阴影、层级、动效
├── tokens.shell.css       # 壳层语义别名（导航/菜单/时钟/背景）
├── tokens.tea-info.css    # 正文语义别名（卡片/风险/地图/表格）
├── tokens.compact.css     # 800 紧凑覆盖（最小字号/间距/折叠）
├── tokens.provenance.json # 每个令牌 → 来源 URL/选择器/属性/置信度
└── base.css               # reset、字体栈、滚动条、焦点态、reduced-motion
```

命名：`--color-*`、`--font-*`、`--space-*`、`--radius-*`、`--shadow-*`、`--z-*`、`--motion-*`、`--gradient-*`。语义名优先；组件别名必须指向 base token。

Ant Design Vue 通过 `ConfigProvider` 映射：`colorPrimary`、`colorSuccess`、`colorWarning`、`colorError`、`borderRadius`、`fontFamily`、`controlHeight`。

### 3.3 种子令牌（1920 参考值，待 #61 计算样式复核）

> 来源：`/nanping/head/static/css/index-82b8251f.css`、`/nanping/teaInfo/static/css/index-BMXOKCxr.css`（公开 GET，未使用凭据）。值均为设计态 `rem`；1rem = 10 设计 px。

#### 色板

| 令牌 | 值 | 来源 / 用途 |
|---|---|---|
| `--color-text-primary` | `#fff` | 壳+正文主文字 |
| `--color-text-muted` | `#c0c4cc` | 壳禁用/次级文字 |
| `--color-text-secondary` | `#586172` | 壳二级菜单文字 |
| `--color-accent-gold` | `#fd0` | 正文强调、风险标题、地图选中点 |
| `--color-accent-gold-strong` | `#ffd800` | 壳高亮 |
| `--color-accent-cyan` | `#0ff` | 壳时钟小时 |
| `--color-accent-mint` | `#45f7fe` | 壳角色/在线态 |
| `--color-accent-lime` | `#eaff00` | 壳激活菜单四边流光 |
| `--color-accent-emerald` | `#00bf8e` | 正文标题辉光 |
| `--color-glow-cyan` | `#00ffbe` | 壳/正文内发光 |
| `--color-status-green` | `#52c41a` | 风险/指数（绿） |
| `--color-status-green-light` | `#95de64` | 风险浅绿 |
| `--color-status-orange` | `#faad14` | 风险（橙） |
| `--color-status-orange-light` | `#ffd666` | 风险浅橙 |
| `--color-status-red` | `#ff4d4f` | 风险（红） |
| `--color-status-red-light` | `#ff7875` | 风险浅红 |
| `--color-status-blue` | `#1677ff` | AntDV 主色/正文蓝 |
| `--color-status-blue-light` | `#4096ff` | 正文浅蓝 |
| `--color-surface-light` | `#e3f1ff` | 壳浅色面板 |
| `--color-surface-light-2` | `#eaf0fb` | 壳二级菜单底 |
| `--color-surface-light-3` | `#f4f9ff` | 壳菜单控制区 |
| `--color-shell-glass` | `rgba(22,119,255,.8)` | 壳登录输入底 |
| `--color-text-mint` | `#a5ffe8` | 正文实况说明 |
| `--color-risk-yellow-bg` | `rgba(250,219,20,.5)` | 风险 chip（黄） |
| `--color-risk-green-bg` | `rgba(0,191,142,.5)` | 风险 chip（绿） |
| `--color-risk-blue-bg` | `rgba(22,119,255,.5)` | 风险 chip（蓝） |
| `--color-risk-brown-bg` | `rgba(250,140,22,.5)` | 风险 chip（棕） |
| `--color-risk-red-bg` | `rgba(255,77,79,.5)` | 风险 chip（红） |
| `--color-scrollbar-thumb` | `rgba(0,255,189,.6)` | 正文横向滚动条 |

#### 字体

| 令牌 | 1920 参考 | 800 紧凑 |
|---|---|---|
| `--font-ui` | `PingFangSC, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif` | 同左 |
| `--font-num` | 系统等宽 + `tabular-nums` | 同左 |
| `--font-size-caption` | 1.2rem（12px） | 12px（下限） |
| `--font-size-body` | 1.4rem（14px） | 13px |
| `--font-size-label` | 1.6rem（16px） | 14px |
| `--font-size-subtitle` | 1.8rem（18px） | 16px |
| `--font-size-title` | 2rem（20px） | 18px |
| `--font-size-value` | 2.2rem（22px） | 22px |
| `--font-size-menu` | 2.4rem（24px） | 16px |
| `--font-size-hero` | 3rem（30px） | 24px |
| `--font-weight-regular` | 400 | 400 |
| `--font-weight-medium` | 600 | 600 |
| `--font-weight-bold` | 700/800 | 700 |

- 不打包 PingFang / D-DIN-PRO / numtea / iconfont。
- 800 下任何文本不得小于 12px；数值可保持 22px 以保可读性。

#### 间距、圆角、阴影、层级

| 令牌 | 1920 参考 | 800 紧凑 |
|---|---|---|
| `--space-1..8` | 0.4 / 0.5 / 0.6 / 0.8 / 1 / 1.6 / 2 / 2.4rem | 4 / 6 / 8 / 10 / 12 / 16 / 20 / 24px |
| `--radius-xs` | .3rem | 4px |
| `--radius-sm` | .4rem | 4px |
| `--radius-md` | .6rem | 6px |
| `--radius-lg` | .8rem | 8px |
| `--radius-xl` | 1.5rem | 12px |
| `--radius-card` | 2.4rem | 16px |
| `--radius-circle` | 50% | 50% |
| `--shadow-glow-cyan` | `inset 0 0 .4rem #00ffbe` | 同左（可减弱） |
| `--shadow-glow-cyan-strong` | `inset 0 0 .8rem .2rem #00ffbe` | 同左（可减弱） |
| `--shadow-glow-gold` | `inset 0 0 .8rem .2rem #fd0` | 同左（可减弱） |
| `--shadow-card` | `0 .3rem 1.3rem #0000003b` | 同左 |
| `--shadow-panel` | `0 .3rem 2rem #a9c4e140` | 同左 |
| `--shadow-menu` | `-.2rem -.6rem 1rem #0b020538` | 同左 |
| `--z-map` | 1 | 1 |
| `--z-overlay` | 10 | 10 |
| `--z-menu` | 99 | 99 |
| `--z-nav` | 99999 | 1000（收敛） |
| `--z-clock` | 99999999 | 1001（收敛） |

#### 渐变与动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--gradient-login` | `linear-gradient(270deg,#16d0ff 0%,#31eaff 100%)` | 壳登录按钮（复刻可保留视觉，不实现登录） |
| `--gradient-nav-active` | `linear-gradient(90deg,rgba(255,255,255,0) 0%,#eaff00 50%,rgba(255,255,255,0) 100%)` | 壳激活菜单横线 |
| `--gradient-nav-active-v` | `linear-gradient(180deg,rgba(255,255,255,0) 0%,#eaff00 50%,rgba(255,255,255,0) 100%)` | 壳激活菜单竖线 |
| `--gradient-clock` | `linear-gradient(180deg,#fff 0%,#fff 50%,#94ffe4 50%,#94ffe4 100%)` | 壳时钟数字 |
| `--gradient-title-text` | `linear-gradient(90deg,#fff 0%,#deecff 100%)` | 壳标题文字 |
| `--gradient-icon` | `linear-gradient(180deg,#fff 0%,#c0ffef 100%)` | 正文天气图标 |
| `--duration-fast` | `150ms` | hover |
| `--duration-nav` | `6000ms` | PAG 替代扫光 |
| `--ease-standard` | `cubic-bezier(.4,0,.2,1)` | — |

> 种子值用于实现起步与 schema 验证；#61 计算样式复核后以 `tokens.provenance.json` 为准。未列出的值标 `unresolved`，不猜。

### 3.4 令牌覆盖清单（必须全部有来源）

- 颜色：背景、表面、文字、强调、状态、边框、风险 chip、发光、滚动条。
- 字体：family、size、weight、line-height、letter-spacing、数字等宽。
- 间距：padding/margin/gap 的归并阶 + 800 紧凑覆盖。
- 圆角：xs/sm/md/lg/xl/card/circle。
- 阴影：内发光、外发光、卡片、面板、菜单。
- 层级：地图/标注/菜单/导航/时钟/弹层（复刻可收敛 z-index）。
- 渐变：登录、激活边框、时钟、标题、图标。
- 动效：hover、扫光、加载、图表过渡（视觉模式全部禁用）。

## 4. 资产策略

### 4.1 总原则

1. **不复用平台位图/字体/动画**；能用 CSS/SVG 重绘的，不提交原素材。
2. **受限数据只本地挂载**：福建边界、底图、站点、茶园照片、参考截图均不进仓库。
3. **可提交的只有自绘资产**：SVG 图标、CSS 渐变、自绘静态 poster、代码化 ECharts option。
4. **允许更好看**：图标、间距、背景风格可以优化；但不得丢失区域/控件/信息。
5. **每个资产有决策与来源**；不确定的标 `unresolved`，不猜。

### 4.2 资产矩阵

| 资产 | 原站事实 | 决策 | 入库 | 备注 |
|---|---|---|---|---|
| 壳背景 `bg-74676544.jpg` | 1920×1080，214,181 B，烘焙 3D 福建地图 | **本地 GeoJSON 构建期自绘** | 否 | 输出 `.local/assets/shell-bg@1920x1080.webp`；风格可优化 |
| 标题 `title.png` | 267×56，6,417 B | **CSS 文字 + 渐变 + 外发光** | 是（代码） | 文案「南平·茶叶气象」；可加自绘叶片图标 |
| 菜单底板 `menu-451fe061.png` | 120×42，49,176 B | **CSS 渐变/边框** | 是（代码） | 激活态四边流光 |
| 一级菜单图标 ×8 | 144×160 PNG | **自绘 SVG**（常态/激活各 4） | 是 | 允许更统一的线性风格 |
| 侧边底/下拉底 | 336×173 / 400×342–486 | **CSS 渐变/圆角/阴影** | 是（代码） | 不提交 PNG |
| `loading.gif` | 117×120 | **CSS spinner** | 是（代码） | 可加骨架屏 |
| PingFang Medium | 10,968,356 B，Apple 私有 | **系统字体栈** | 否 | 允许 800 紧凑字号 |
| D-DIN-PRO-900-Heavy | CSS 声明但 404 | **系统等宽/表格数字** | 否 | 不新增字体 |
| `numtea` OTF | 正文数值字体 | **系统 tabular-nums** | 否 | 不提交 OTF |
| 3 套 iconfont | 最大 326 KB | **自绘 SVG sprite** | 是 | 只画实际用到的图标 |
| `nav_bg.pag` + `libpag.wasm` | 97,835 B + 3,072,160 B | **CSS 扫光 + 自绘静态 poster** | 否 | 允许换更轻的动效 |
| 天地图/蓝灰底图 | 第三方瓦片 | **不使用** | 否 | 本地 GeoJSON 代替 |
| 福建行政边界/乡镇 GeoJSON | 用户提供 zip，WGS84 | **本地挂载** | 否 | `.local/map/`；`public/map/` gitignored |
| `mapStyle_np.json` | 9,481 B 私有 DSL | **参考重写为 Leaflet 样式令牌** | 否 | 不提交原件 |
| 正文背景 `bg-Dlfy2WCR.jpg` | 正文底图 | **CSS 渐变/星云/网格自绘** | 是（代码） | 可优化对比度 |
| 正文框架图 `tit_bg/frame3/frame4/tool1` | PNG 边框/卡片 | **CSS/SVG 边框** | 是（代码） | 保留信息层级 |
| 8 个茶园照片 | 正文简介卡图片 | **基线 run 本地图优先；否则 CSS 渐变占位** | 否 | 照片属业务/平台素材 |
| 天气图标 day/night | 原站命名未证实 | **自绘 SVG 天气图标** | 是 | 允许统一图标语言 |
| Leaflet `marker.png` | 404 | **自绘 SVG marker** | 是 | 茶园点/选中态 |
| `toggle.svg` | 展开/收起箭头 | **自绘 SVG chevron** | 是 | — |
| ECharts option | 运行期 JS，未采集 | **代码化 option + 合成数据** | 是（代码） | #61 补采后对齐；允许优化配色/交互 |

### 4.3 背景自绘规格

- 输入：`public/map/fujian.province.geojson` + `fujian.city.geojson`（本地）。
- 输出：`shell-bg@1920x1080.webp`（q=90）+ `shell-bg@800x655.webp`（q=85）+ `shell-bg.manifest.json`（源哈希/渲染参数/输出哈希）。
- 层次：深蓝径向渐变 + 星点 → 地球弧线/光晕 → 福建省面 → 市/县界线 → 市县标注 → 8 个定位针（坐标 resolved 时才画）。
- 投影：为观感服务，允许斜视/等距；省域轮廓必须与 GeoJSON 同形，不手绘变形。
- 验收：**风格 rubric**（见 §5.4），不做像素 diff。

### 4.4 PAG 替代规格

```css
.nav-glow::before {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg,
    transparent 0%, rgba(0,255,190,0) 35%,
    rgba(69,247,254,.35) 50%, rgba(0,255,190,0) 65%, transparent 100%);
  background-size: 200% 100%;
  animation: nav-sweep 6s linear infinite;
  mix-blend-mode: screen;
  pointer-events: none;
}
@keyframes nav-sweep {
  from { background-position: 200% 0; }
  to   { background-position: -100% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .nav-glow::before { animation: none; background-position: 50% 0; }
}
```

- 静态 poster 自绘，不使用原 PAG 首帧。
- `?visual=1` 或 reduced-motion 固定 50% 相位。
- 不引入 libpag，不提交 nav_bg.pag / libpag.wasm。

### 4.5 字体与跨平台

- 字体栈：`"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`。
- 数字：`font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;`。
- 验收平台：**macOS（PingFang SC）**；Windows 允许字体度量差异，不因字体回退判失败，但需在报告中标注平台。
- 不打包 PingFang；不把 11 MB 字体带回复刻工程。
- 若未来要求跨平台逐像素一致，另立决策（Noto Sans SC 子集）。

## 5. 视觉对比与验收

### 5.1 两类对比，不要混用

| 类型 | 目的 | 门禁 |
|---|---|---|
| **与原站对比** | 确认区域/控件/风格覆盖，发现遗漏 | **诊断 + 人工判断**；不用全局像素阈值 |
| **复刻自身回归** | 防止后续改动破坏已通过的界面 | **严格阈值**；静态区 ≤0.2%，动态遮罩 |

### 5.2 与原站对比：覆盖 + rubric

#### 覆盖清单（必须全过）

- 壳：顶部导航、4 个一级菜单、时钟/日期/星期、天气小组件、登录/退出占位（不实现登录）、背景、PAG 替代光效。
- 正文：茶园列表（8 个）、茶园简介卡、天气实况、茶事信息、5 天预报、风险/采摘/制茶指数、逐小时长表、地图、图例、区域 tab（南平市/武夷山）、雷达、网格子项（累计降水/高温/低温/风/湿度）、影像/地形、表格横向滚动。
- 状态：normal / empty / error / timeout（允许在复刻版补齐）。
- 交互：点击茶园/标记、区域切换、图层开关、图例展开、表格滚动、壳层菜单（仅监测预报可进入，其余占位）。

#### 风格 rubric（4/5 通过）

1. **色板**：深蓝底 + 青/金强调 + 状态色（绿/橙/红/蓝）可辨识；与原站取样 ΔE ≤ 8。
2. **字体层级**：标题/标签/数值/说明的层级清晰；1920 下与参考字号差 ≤2px，800 下满足最小字号。
3. **发光/渐变语言**：导航激活边框、时钟、卡片内发光、风险 chip 保留；强度可优化。
4. **布局密度**：仪表盘信息密度与分区关系可识别；允许间距/面板尺寸优化。
5. **图标语言**：菜单/天气/地图/表格图标风格统一；允许自绘替代。

#### 像素 diff（诊断）

- 1920×1080 复刻图 vs 原站 1920 参考图：输出 SSIM、差异比例、diff 图；**不设全局通过线**。
- 发现以下情况必须修：区域缺失、控件缺失、严重错位（>20% 区域偏移）、文字不可读、颜色语义错误（如风险红/绿颠倒）。
- 其余差异（间距、圆角、图标形状、背景艺术）记录为“允许改进”，不阻塞。

### 5.3 复刻自身回归：分区 + 遮罩 + 阈值

- 首次通过后冻结复刻自身基线；后续改动对比自身基线。
- 项目：
  - `display-1920`：1920×1080 / DPR1（主）。
  - `display-800`：800×655 / DPR2（紧凑）。
- 冻结 `?visual=1`：
  1. 固定时钟/日期（`2026-10-20 10:00:00`，Asia/Shanghai）。
  2. 固定 fixture 数据；禁随机。
  3. 禁 CSS animation/transition；扫光固定 50% 相位。
  4. ECharts `animation:false`；tooltip 关闭；DPR 固定。
  5. Leaflet 禁 zoom/fade/inertia；固定 center/zoom；雷达/网格固定或关闭。
  6. 等 `document.fonts.ready`、图片 `decode()`；根节点 `data-visual-ready=1`；等两帧 rAF。
- 区域：`shell.nav` / `shell.menu` / `shell.clock` / `shell.background` / `body.header` / `body.tea-list` / `body.weather` / `body.tea-info` / `body.forecast` / `body.risk` / `body.map` / `body.table`。
- 遮罩：`clock` / `date` / `weather-value` / `timestamp` / `tooltip` / `chart-canvas` / `map-dynamic` / `animation` / `photo`。
- 阈值（仅复刻自身回归）：
  - 静态 chrome：pixelmatch threshold 0.1，不一致 ≤0.2%。
  - 文本面板：≤0.5%。
  - 地图/图表：SSIM ≥0.98（动态层遮罩后）。
  - 全页：SSIM ≥0.99；不一致 ≤1%。
- 单区失败即失败；报告列失败区域 + diff 图路径（本地）。

### 5.4 800 紧凑验收

- 无横向溢出（表格除外）；无裁切；无文本 <12px。
- 所有区域可达（折叠/滚动算可达）；地图/图例/图层入口存在。
- 壳层导航可压缩，但时钟/天气/当前模块可见。
- 交互可完成：8 茶园切换、区域 tab、图层开关、表格滚动。
- 对比对象是**复刻自身 1920 版的信息完整性**，不是原站 800 截图。

### 5.5 基线存储

```text
replica/.local/
├── reference/                 # 原站参考图 + masks/regions/freeze/manifest（#61）
├── baseline/1920/             # 复刻自身基线
├── baseline/800/              # 复刻自身紧凑基线
└── diffs/<timestamp>/         # diff 图 + report.json
```

全部 gitignored；仓库只提交 specs、rubric 与阈值配置。

### 5.6 与 #61 的接口

#61 必须交付：

- `reference/design-1920/*.png`：1920×1080 / DPR1（主参考）。
- `reference/display-800/*.png`：800×655 / DPR2（仅用于壳层/风格参考；正文 800 原站有溢出 bug，不作门禁）。
- `reference/masks.json` / `regions.json`：选择器 → bbox。
- `reference/freeze.json`：时钟、数据时次、动画相位、图层开关。
- `reference/manifest.json`：runId、页面身份、哈希。

若无法取得 1920 参考：用 800 参考 + `analysis/` 覆盖清单 + 截图取样做 rubric；不得用 800 原站图直接判复刻失败。

## 6. 允许的改进与必须保留

### 6.1 必须保留（缺一即失败）

1. 全部区域与控件（§5.2 覆盖清单）。
2. 交互语义与主流程（点击茶园/标记、区域切换、图层、图例、表格滚动）。
3. 数据字段、类型、嵌套与接口包络（字段名不改；合成值可不同）。
4. 术语与文案含义（可润色，不可改变业务含义）。
5. 视觉识别：深蓝底、青/金强调、发光/渐变、仪表盘密度、导航风格。
6. 8 个茶园的名称与身份；坐标 unresolved 时不得造假点。
7. 风险/指数/预报/实况/茶事的信息对应关系。

### 6.2 允许改进（登记后不算失败）

1. 修 rem 溢出、裁切、不可读字号、404 资源、层级冲突。
2. 调整间距、对齐、面板尺寸、滚动行为。
3. 800 紧凑布局：折叠、堆叠、重排、最小字号。
4. 图标/背景/动画风格优化；用 CSS/SVG 替代位图/PAG。
5. 补齐 loading / empty / error / timeout 状态。
6. 增加键盘可达性、焦点态、对比度、`prefers-reduced-motion`。
7. 优化图表配色/图例/提示，但不改变数据语义。
8. 收敛 z-index、去除登录/权限死代码、减少包体。

### 6.3 不允许

1. 删除区域/控件/数据字段来“简化”。
2. 用假数据冒充真实数据；fixture 必须可识别。
3. 为了通过截图而遮罩静态文案/布局。
4. 提交受限素材或参考图。
5. 引入真实后端/登录/权限/写操作。

## 7. 后果与风险

### 7.1 正面

- 目标从“像素对齐”转为“完整界面 + 逻辑 + 可用性”，避免为原站 bug 付出复刻成本。
- 1920 主验收保证信息完整与可读；800 紧凑模式避免 5.8px 文本。
- 令牌有真实来源，视觉风格可复用；允许优化，不被单像素差异阻塞。
- 复刻自身回归仍有严格阈值，防止后续改动破坏已通过界面。

### 7.2 风险

1. **“改进”边界模糊**：需要逐项登记；否则容易滑向重新设计。以 §6.1 必须保留清单为锚。
2. **与原站差异变大**：像素 diff 只作诊断；评审需看覆盖/rubric，不看单一数值。
3. **800 紧凑布局工作量大**：折叠/滚动/重排需要单独设计；不能只缩小字号。
4. **背景自绘风格差异**：原站是烘焙 3D 美术；rubric 而非像素。
5. **茶园坐标/照片缺失**：基线 run/#61 补齐前，地图不画假点，简介卡用占位。
6. **字体跨平台**：macOS PingFang SC vs Windows Microsoft YaHei；验收平台固定 macOS。
7. **参考图不足**：若 #61 拿不到 1920 参考，rubric 依赖 800 图 + analysis，主观性上升。
8. **AntDV 次版本差异**：令牌只能覆盖一部分；用自身回归兜底。

## 8. 明确不做

1. 不做 100% 像素级复刻；不以全局像素阈值作为验收门禁。
2. 不复用原站背景/标题/菜单底板/图标 PNG/sidebg/menu_bg/loading.gif。
3. 不打包 PingFang / D-DIN-PRO / numtea / iconfont。
4. 不引入 libpag / nav_bg.pag / libpag.wasm。
5. 不使用天地图/蓝灰底图/卫星影像；不提交边界/GeoJSON。
6. 不做移动端/手机布局；800 是桌面小窗口下限。
7. 不保留原站 rem 溢出、404、不可读字号等 bug。
8. 不删除区域/控件/字段来简化。
9. 不提交参考图/diff/基线图。
10. 不把背景自绘说成原站 3D 地图的逐像素复刻。

## 9. 待 #61 / #54 收口

- #61 1920/800 参考截图、mask/region bbox、freeze 参数。
- #61 计算样式/CSS 变量/@font-face 全量，替换 §3.3 种子值。
- #61 正文地图标记/站点列表，补 8 个茶园坐标。
- #54 基线 run 产出真实 `analysis/`、`bundle/` 与茶园照片（若可）。
- 首次封存 run 后校准复刻自身回归阈值；校准结果回写本 ADR 或 #58 修订评论。

## 10. 证据

- 壳 CSS：`https://npqx.fjqx121.com/nanping/head/static/css/index-82b8251f.css`（公开 GET；24,402 B）。
- 正文 CSS：`https://npqx.fjqx121.com/nanping/teaInfo/static/css/index-BMXOKCxr.css`（公开 GET；86,075 B）。
- 正文 HTML rem 脚本：`https://npqx.fjqx121.com/nanping/teaInfo/`（`screen.availWidth / 192`）。
- 壳 HTML rem 脚本：`/nanping/head/`（`document.body.clientWidth / 192`）。
- 原始 CSS 文件未提交；只提取令牌值与选择器/属性 provenance。
