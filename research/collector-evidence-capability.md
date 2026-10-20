# 采集器证据包对「Vue 3 + PAG + 地图 + ECharts 高保真复刻」的支撑能力

> 票：#55（Wayfinder 地图 #52 的 research 子票，AFK）
> 目标页：`https://npqx.fjqx121.com/nanping/head/?page=JCYB#/`（Vue 3 SPA，CSS 视口约 800×655，DPR=2）
> 性质：**本地能力盘点**。未登录目标站、未使用任何凭据、未产生新的目标站 run。
> 结论口径：只区分三种证据等级——`[代码]` 实现可验证、`[产物]` 本机真实 run 产物观察、`[背景]` 主会话已确认事实。

---

## 0. 一句话结论

**现有 `analysis/` + `bundle/` 足以支撑「行为骨架 + 接口面 + 粗布局 + 像素参照」的复刻，但不足以支撑高保真 UI 复刻**：
结构产物 `struct-v0.1` **完全不记录任何样式事实**（无计算样式、无 CSS 变量、无字体、无颜色、无间距属性，连 class 名都被裁掉），
静态资源只在「由 xhr/fetch/eventsource 发起」时才留下 URL 与字节，
动画/图表/地图都是 canvas，语义上只剩 `w/h/fallback`。
因此：**布局与交互可直接复用；视觉层（样式 + 字体 + 图标 + PAG/地图原始文件）必须补采，且补采应以「独立 sidecar 提取器」为主、采集器只做极小的 additive 增补。**

---

## 1. 能力矩阵（复刻维度 × 证据源）

图例：✅ 直接可用 ｜ ◐ 部分可用 / 需推断 ｜ ✗ 缺失

| 复刻维度 | `analysis/`（外发） | `bundle/`（外发，含证据包） | `raw/`（仅内网） | 说明 |
|---|---|---|---|---|
| 页面清单与路由关系 | ✅ | ✅ | ✅ | `pages.json` 身份 + 前进/返回边 `[代码 organize-cli.ts:404-415, page-classify.ts:33-58]`；⚠️ hash 路由见 §8-G9 |
| 交互流程（点/填/提交顺序） | ✅ | ✅ | ✅ | `flows.json` 步骤 + `actions.ndjson` `[代码 flows.ts:96, evidence.ts:332-363]` |
| 控件清单（菜单/按钮/输入） | ✅ | ✅ | ✅ | `coverage.reportView` + `discovery[]`（path/name/href）`[产物]` |
| 接口面（method/host/path/参数键） | ✅ | ✅ | ✅ | `endpoints.json` 只记 query **键名**，不记值/响应形状 `[代码 endpoints.ts:76-100]` |
| 接口数据形状（字段树） | ◐ | ◐ | ✅ | 仅 xhr/fetch/eventsource；`analysis` 侧被截断为 40 键 / 3 元素 / 128 字符 `[代码 evidence.ts:175-200]`；完整 body 只在 `raw/blobs/body-*` `[代码 network.ts:74-79]` |
| 操作→接口因果 | ✅ | ✅ | ✅ | `correlation.json` 候选因果（无确认级）`[代码 correlation.ts:15-32]` |
| 语义 DOM 结构 | ◐ | ◐ | ◐ | 只有「语义节点」，通用容器被压平；无 class；文本总预算 4000 字符静默截断 `[代码 struct.ts:620-621, 461-465]` |
| 几何（位置/尺寸） | ◐ | ◐ | ◐ | 每个**保留节点**有 `bbox`（视口坐标）`[代码 struct.ts:398-417]`；被压平的包装层没有几何 |
| 视觉基线（像素） | ◐ | ◐ | ✅ | 视口 PNG（物理像素 = CSS×宿主 DPR）+ 长图 JPEG；数量 = kept 快照数 `[代码 snapshot.ts:1433, longshot.ts:203-225]` |
| 时间轴（动画过程） | ✗ | ✗ | ◐ | 只有 `raw/blobs/video/*.webm`（1280×720 q80）；**bundle 只登记段引用，不含文件** `[代码 evidence.ts:85-90, 667-670]` |
| 样式 / CSS 变量 / 字体 | ✗ | ✗ | ✗ | 全文无 CSS 采集（`getComputedStyle` 只用于可见性判定）`[代码 struct.ts:278-287]` |
| 静态资源 URL（css/js/font/img/wasm） | ✗ | ✗ | ✗ | 资源类型 `script`/`stylesheet`/`image`/`font`/`wasm` 在入口即被丢弃 `[代码 network.ts:679]` |
| 静态资源字节（PAG/GeoJSON/mapconfig） | ✗ | ✗ | ◐ | 仅当该资源由 **xhr/fetch** 拉取且 ≤10MB 时落 `raw/blobs/body-*` `[代码 network.ts:74-79, 870-890]` |
| PAG 播放参数（loop/帧率/时长） | ✗ | ✗ | ✗ | 播放参数在 JS 运行期，产物中无任何痕迹 |
| 图表配置（ECharts option） | ✗ | ✗ | ✗ | 同上；canvas 节点只有 `w/h/fallback` `[代码 struct.ts:515-525]` |
| 地图配置/投影 | ✗ | ◐ | ◐ | `mapconfig.json` 若是 xhr 拉取可拿到 body；投影/样式参数在 JS/CSS 中，可能缺失 |

**一句话读法**：外发包能回答「有哪些页面、点了什么、调了哪些接口、长什么样（截图）」；不能回答「为什么长这样（样式）、动画怎么动、图表/地图用什么数据渲染」。

---

## 2. `struct-v0.1` 到底记录什么

### 2.1 字段全集（节点级）

`[代码 src/capture/struct.ts:398-417]`（`mkNode`）+ 特殊分支：

| 字段 | 语义 | 对复刻的用處 |
|---|---|---|
| `ref` | 树内短 id（e0/e1…） | 仅树内引用 |
| `tag` | 小写标签名 | 组件语义 |
| `path` | CSS 路径，**父先子后 `>`**，段=`tag`/`tag#id`/`tag:nth-of-type(N)` | 可 `querySelector` 回环 `[struct.ts:293-318]` |
| `bbox` | `[x,y,w,h]` 视口坐标整数 | **唯一的几何事实**，可反推栅格与间距（仅保留节点） |
| `role` | ARIA 角色（显式优先，隐式补齐） `[struct.ts:362-396]` | 区域/控件分类 |
| `name` | 可访问名，截断 80 `[struct.ts:321-359]` | 文案 |
| `value` | 控件值，截断 120；密码落 `<password>` | 表单初值 |
| `options` | select 前 6 项 | 枚举候选 |
| `href`/`expanded`/`haspopup`/`required`/`disabled`/`checked` | 交互属性 | 状态 |
| `level` | h1–h6 级别 | — |
| `count` | 列表项总数 | — |
| `table{rows,cols,header,sample}` | 总量 + 表头≤6 列 + **前 3 行×6 列**（单元格 30 字符） | 表结构（严重采样） |
| `text`（heading/svg） | 文本块 | — |
| `w`/`h`/`fallback`/`note`（canvas/svg） | 画布尺寸与「有无回退内容」 | **PAG/地图/ECharts 只有这一层** |
| `kids` | 文档序混排 `{t}` 文本块与元素 | 顺序/相邻关系 |

顶层：`format/v/capturedAt/url/title/viewport/guardrails/legend/tree/landmarks/dialogOpen/frames/meta` `[代码 struct.ts:794-808]`。
`legend` 是**随格式交付的释义**，读档方无需外部文档 `[代码 struct.ts:88-121]`。

### 2.2 明确**没有**的东西（逐条否定，避免误读）

| 期望 | 实际 | 证据 |
|---|---|---|
| 计算样式 | 无。`getComputedStyle` 只取 `display/visibility/opacity` 做可见性判定，结果**不落盘** | `struct.ts:278-287`、`488-493` |
| CSS 变量 / `style` 属性 | 无 | 全文无相关写入（`rg getPropertyValue` 0 命中） |
| class 名 | **无**。`struct.path` 的 id 段不带 class；非 id 段只有 `:nth-of-type` | `struct.ts:301-308`（对比 `action.target.path` 带 `firstClass`：`inject-script.ts:219-233`） |
| 字体 / 颜色 / 边框 / 圆角 / 阴影 / 渐变 | 无 | 同上 |
| 间距 / padding / margin / flex/grid | 无（只能从 `bbox` 反推像素位置） | `struct.ts:404-410` |
| 文本全量 | 截断：单块 4000、**全页 4000**、表格 3×6、列表 5 项、name 80 | `struct.ts:68-80`、`455-465` |
| 不可见/屏外标记 | 只有 `display:none` 整树剪枝；屏外元素照常落树且**无 offscreen 标记** | `struct.ts:484-493`、legend `offscreen` `:120` |
| 通用容器节点 | **压平（FLATTEN）**，容器本身不落节点 | `struct.ts:620-621` |
| HTML / DOM | 默认不落盘，仅 `--also-dom` 时落 `blobs/dom/snap-<id>.html` | `struct.ts:828-838`、`snapshot.ts:1396-1412` |

### 2.3 一个真实的静默截断陷阱（对数据看板影响很大）

文本总预算耗尽后是**静默丢弃**（`continue`），**不会**置 `meta.budgetHit`——`hitBudget()` 只服务 `maxNodes`/`maxDepth` `[struct.ts:400-402, 480, 461-464]`。
含义：一个有几十个 KPI 数字 + 图例的业务大屏，**后面的文本块会无声消失，读档方无法从 `budgetHit` 看出来**（只能靠 `meta.textChars == 4000` 自行推断）。
`legend` 里写明了「用尽后其余文本块不再落树」，但没有任何机器可读的「已截断」标记 `[struct.ts:92]`。

### 2.4 结构路径方言（易踩）

- `struct.path`：父先子后、`>`、`tag#id` 或 `tag:nth-of-type(N)`，可回环 `[struct.ts:293-318]`；
- `action.target.path`：**方向相反**，子先父后、` < `、`id 带 class`，且**最多 5 段** `[inject-script.ts:219-233]`；
- 归一化（用于覆盖对齐）另有第三套规则 `[path-normalize.ts]`；`schema-v0.1.md:303` 有专条点名。

---

## 3. 截图 / 长图 / 视频：能不能当视觉基线？

### 3.1 视口截图

- 每次 **kept 快照** 一张，PNG，`fullPage:false`，文件名 `snap-00001-v.png` `[snapshot.ts:1085-1095, 1433]`。
- **没有** `deviceScaleFactor` / `clip` / `scale` 参数；浏览器以 `viewport:null` + `--start-maximized` 启动 `[capture-child.ts:1019-1036]`。
  因此：
  - **CSS 视口 = 宿主窗口内尺寸**，不由采集器控制。本机产物实测 `struct.viewport = 2560×1305` `[产物 run-2026-09-17T032610-6876]`，而目标设计视口是 800×655 `[背景]` → **采集 run 的布局断点很可能与设计稿不同**。
  - **截图物理像素 = CSS 像素 × 宿主 DPR**。同一产物里 PNG 是 `3840×1958`，3840/2560 = 1.5 → 宿主缩放 150% `[产物 sips]`；目标机 DPR=2 时会得到 1600×1310。
  - **DPR 没有被显式记录**：`manifest.capture` 无 viewport/DPR 字段（`grep viewport` 在 capture-child 只有启动参数），只能由 `struct.viewport` 与 PNG 像素宽高相除反推；而 struct 可能失败（本机样本 4 快照里 1 个 `structFailed`）。
- 结论：**可用作像素参照，但不是「可复现的基准」**——分辨率随机器变、视口随窗口变、DPR 无字段。复刻要「对齐 800×655/DPR2」，必须补一个可控视口 + 显式 DPR 的采集。

### 3.2 长图

- 只有页面高度 ≥ **16384px** 才补拍，且同页两次补拍最小间隔 30s；单块 JPEG q 可配，命名 `-full.jpg` / `-full-NN.jpg` `[longshot.ts:203-225, 328-329(schema)]`。
- 对 800×655 的单屏大屏**不会触发**（页面高度远小于阈值）→ 长图对本案基本无用。

### 3.3 视频（动画的唯一连续证据）

- 标准档开启：`page.screencast` WebM/VP8，**1280×720 q80**，按段落盘 `raw/blobs/video/seg-000NN.webm` `[video.ts:47, 389-422]`。
- **不在外发包里**：证据包只登记 `{seg,startMs,endMs,size}` 引用，明确「视频为视觉介质，外传前人工复核」`[evidence.ts:85-90, 667-670]`。
- 对 PAG 动画：720p/80 质量对 800×655 的 CSS 视口尚可接受，但仍是有损编码；且**帧率由 screencast 决定**，不能当逐帧真值。可用作「时序/节奏」参照，不能当像素真值。

### 3.4 时间点与命名

- 快照是**事件驱动**（nav / dom-change / submit-before / route / dialog… / manual-save），不是周期采样 `[snapshot.ts:12-34, 928-934]`。
- 对**纯 canvas 动画**：DOM 不变 → 不触发 `dom-change`，`valueFp` 也不变 → **很可能全程只有进入时 1 张截图**。`PAG` 的中间态没有任何静态采样点。

---

## 4. 网络通道：URL / 参数 / body 的保留策略

### 4.1 通道白名单（这是最容易被忽略的硬边界）

```ts
NET_CHANNEL_WHITELIST = ['xhr', 'fetch', 'document', 'eventsource']   // network.ts:74
NET_BODY_WHITELIST    = ['xhr', 'fetch', 'eventsource']                // network.ts:76（document 只记元数据）
```
入口处 `if (!NET_CHANNEL_WHITELIST.includes(resourceType)) return;` `[network.ts:679]`。

**后果**：`script` / `stylesheet` / `image` / `font` / `media` / `wasm` / `manifest` / `other` **完全不进时间线**——连 URL 都没有。
本机 51 个历史 run 汇总里唯一出现过 `stylesheet` 的是 `.scratch/t16-omit/legacy/`（早于该过滤的遗留档），现行产物 0 条。

### 4.2 body 策略 `[代码 network.ts:66-120, 870-890, 1156]`

| 项 | 值 |
|---|---|
| 白名单 | xhr / fetch / eventsource（`document` 只记元数据） |
| 逐请求上限 | 10MB（超限 `cap-10mb`，落截断行 + degrade 码） |
| 可靠读取上界 | 5MB（超限 `body.evicted`） |
| 行内内联 | ≤256KB 内联；实际实现一律外置 `raw/blobs/body-*`（F7） |
| 会话软配额 | 200MB（提醒不丢） |
| 落盘时机 | `requestfinished` 后异步读；下载/SSE 无 `requestfinished` → `noRequestFinished:true` |
| 读失败 | 如实标 `body 内容不可读`，不伪造（本机产物里确实出现过） |

### 4.3 脱敏边界（决定「资产字节是否还能直接用」）

- **URL 型字段**：鉴权类 query 键名命中 → 值改 `sha256:前8`（`token/auth/signature/...`）`[schema:317]`；URL 结构保留，值不可逆。复刻时「原 URL 不可还原」，但 `raw/blobs` 里的字节仍可用。
- **header / Cookie / body 文本**：写盘前抑制 `[suppress.ts:212-250, 478-500]`。
  - body 扫描上限 **128KB**；超限跳过（高危 MIME 仍扫）；
  - **二进制守卫**：头 8KB 含 NUL → 不扫；`TEXTUAL_EXT = txt/json/xml/csv/html/js/md/text/log/webvtt` 之外的扩展不扫 `[suppress.ts:53, 57]`；
  - 含义：`.pag`/`.bin`/图片等**字节不动**；≤128KB 的 GeoJSON/mapconfig.json 会走文本改写（正常情况只改敏感键值，JSON 仍有效，但**不保证与原文件字节一致**）。
- **截图/视频/DOM 对比件不适用 capture-time**，走人工复核 `[suppress.ts:478-483, schema:308]`。

### 4.4 能否还原数据形状

- **raw/（内网）**：可以。body 原样（除上述抑制），足够反序列化出 schema 与样本。
- **bundle/（外发）**：只有 `evidence/body-digests.ndjson`，且压缩得很厉害：
  - `keys`：深度 3、最多 40 条、数组只取第 0 个 `[evidence.ts:175-190]`；
  - `sample`：数组只留前 3 项、字符串 >128 字符截断 `[evidence.ts:192-200]`；
  - 非 JSON：只留前 2048 字符。
  → 足够「知道字段名和一行样例」，**不足以**还原完整接口契约（尤其分页、枚举全集、嵌套集合）。
- **WS/SSE**：帧级记录（含 payload），但只做并列、不做语义关联 `[schema:275]`。

---

## 5. 静态资源：URL 是否出现在时间线/结构里？有没有可访问副本？

| 资源 | URL 是否可见 | 字节是否可得 | 说明 |
|---|---|---|---|
| `.pag`（PAG 动画文件） | **仅当**由 xhr/fetch 拉取 | 同左 | `resourceType` 为 fetch/xhr 时进 `net.request` + `net.body`；二进制不受文本抑制 |
| `libpag.wasm` | ✗ | ✗ | `wasm` 不在通道白名单 `[network.ts:74,679]` |
| PAG 的 JS 运行时（UMD/chunk） | ✗ | ✗ | `script` 不在白名单 |
| GeoJSON（`/Files/MapFile/...`） | 若 xhr/fetch ✓ | ✓（≤10MB） | JSON 可能被文本抑制改写（≤128KB 时） |
| `mapconfig.json` | 若 xhr/fetch ✓ | ✓ | 同上 |
| CSS 文件（含 `@font-face`） | ✗ | ✗ | `stylesheet` 被丢弃 |
| 字体文件（woff/ttf） | ✗ | ✗ | `font` 被丢弃 |
| 图标 / 背景图（png/svg/webp） | ✗ | ✗ | `image` 被丢弃（SVG inline 例外：`svg` 节点会落 `text`/尺寸 `[struct.ts:504-514]`） |
| 接口数据（:50003） | ✓ | ✓ | 主用例，最完整的一条链 |

**结论**：资源 URL 清单**在现有产物里基本不存在**。唯一的间接来源是 `--also-dom` 的 `documentElement.outerHTML`——它包含 `<head>` 里的 `<link href>` / `<script src>` / 内联 `<style>` `[struct.ts:828-838]`，但**不含外链 CSS 的内容**，也不含运行期注入的字体/图片。

---

## 6. `--also-dom` 的实际能力与默认关闭的影响

| 项 | 事实 | 证据 |
|---|---|---|
| 开关 | `--also-dom`，默认 **false** | `capture-child.ts:374`、`struct.ts:170-171` |
| 产出 | `raw/blobs/dom/snap-<id>.html`（`documentElement.outerHTML`），行内 `struct.domRef{file,sha256,size}` | `snapshot.ts:1396-1412` |
| 能拿到 | 完整 post-render DOM、**class 名**、内联 `style`、`<style>` 块、`<link>`/`<script>` 的 URL、Vue 生成的组件 DOM | — |
| 拿不到 | 外链 CSS 内容、计算样式、CSS 变量求值、字体文件、图片字节、canvas 内容 | — |
| 脱敏 | **不做 capture-time 阻断**（属 A 类原始材料） | `schema:308`、`suppress.ts:478-483`（`prefix==='dom'` 直接返回） |
| 外发 | **不进 bundle**（证据包只拷 struct/shot，不拷 dom） | `evidence.ts:508-575` 无 dom 分支 |
| 成本 | 每快照一份全 HTML（大页面可达 MB 级），无 gzip | `schema:302` |

**默认关闭的实际影响**：外部 AI/复刻方看到的结构里**没有 class，也没有 CSS/JS 的 URL**。这是「高保真复刻」链条上最便宜、最直接的一块补丁——无需改代码，只需在复刻用的 run 上加 `--also-dom`（但要注意它是未脱敏 A 类，只内网使用）。

---

## 7. organize 五清单对复刻的直接可用性

| 清单 | 复刻直接用途 | 局限 |
|---|---|---|
| `pages.json` | 页面身份、`category`、`urlPattern{host,path,queryKeys}`、`occurrences/returns`、进出边、`evidence` | `path` = **pathname**，hash 路由会塌成同一 path `[identity-groups.ts:108-115]`；无布局/组件信息 |
| `flows.json` | 交互剧本：步骤序列、每步动作计数、`submit`、`enterVia`、`resultUnobserved` + `resultEvidence` `[flows.ts:96, 336]` | 无输入值（脱敏 + 截断），不能还原真实业务参数 |
| `endpoints.json` | 接口清单：method/host/pathPattern、`resourceTypes`、calls/responses、statusDist、**query 键名频次**、触发操作 `[endpoints.ts:76-100]` | **无响应形状、无 body 样本、无分页/枚举**；值一律不展开 |
| `correlation.json` | 操作→请求候选因果（basis 三档 + Δ≤300ms），用于把「点哪个按钮会拉哪个接口」接起来 `[correlation.ts:15-32]` | 只有候选级，无确认级（设计红线，不要指望） |
| `coverage.json` | **UI 元素清册**：`discovery[]{kind,zone,name,path,href,status}` + 七类视图（菜单/按钮/链接/表单/页面/弹窗）`[coverage.ts:663, 728, schema:234]` | 只有 name/path，没有样式；`pagePath` 同样受 hash 路由影响 |
| `snapshots.json` | 快照身份分组、`slimmed` 瘦身映射、代表快照指针 | 瘦身会丢中间态（但 raw 不删） |
| `evidence/` | 截图 + 结构树 + 操作/网络/页面态副本 + body 摘要；**自包含**（无 raw 也可复核）`[evidence.ts:17-45]` | 截图只含代表 + important；视频只有引用；body 只有摘要；整包 **50MB 软上限**（超限只提示切裁剪档，不静默截断）`[evidence.ts:47, 719, 782]` |

> 校验入口：`npm run verify:evidence` 断言七清单证据两跳可达、悬空 0（README:224）。

---

## 8. 缺口清单（按对「高保真」的杀伤力排序）

**G1 · 样式层整体缺失（致命）**
无计算样式、无 CSS 变量、无 `@font-face`、无外链 CSS 内容、无颜色/字号/圆角/阴影/间距属性。
后果：颜色、字体、圆角、渐变、层级只能靠肉眼从截图取样，无法「按值复刻」。

**G2 · 静态资源 URL 清单缺失（致命）**
`script/stylesheet/image/font/wasm` 在 `network.ts:679` 被丢弃；bundle 里查不到 CSS/字体/图片/wasm 的地址。
后果：连「去下载哪些文件」都无从得知；`libpag.wasm` 与 PAG 运行时完全不可见。

**G3 · 资源字节只覆盖「xhr/fetch 拉取」的那一部分**
`.pag` / GeoJSON / `mapconfig.json` **可能**拿到（取决于站点用什么 API 拉取），但 CSS/字体/图片/JS 一定拿不到。
后果：能否复用原始 PAG 与地图数据，取决于目标站的加载方式——需要一次实测确认，不能假设。

**G4 · 动画与图表无结构语义**
canvas/svg 只有 `w/h/fallback`；PAG 播放参数（loop/帧率/时长/缩放模式）、ECharts option、地图投影都在运行期 JS 里。
后果：动画只能「照着视频重做」，图表只能「照着截图重画」，地图只能「照着截图重绘」。

**G5 · 视觉基线不可复现**
视口由窗口最大化决定、DPR 由宿主缩放决定且**不落字段**、快照只由事件触发。
后果：同一目标页在不同机器上产出不同分辨率与不同布局断点；纯 canvas 动画页可能全程只有 1 张截图。

**G6 · 文本/表格采样过窄且静默**
全页文本 4000 字符、表格 3×6×30、列表 5、name 80；文本预算耗尽**不置 budgetHit**。
后果：数据看板里的 KPI 数字、图例、表头后半段会无声消失。

**G7 · 语义树丢掉包装层**
通用 `div` 被 FLATTEN，没有 bbox、没有 class。
后果：栅格/容器/间距只能从子节点的 bbox 反推，遇到嵌套布局会失真。

**G8 · 外发包对数据形状有损**
`body-digests` 截断到 40 键 / 3 元素 / 128 字符；视频不在包内；DOM 不在包内。
后果：**只拿 bundle 的复刻方拿不到完整接口契约**，必须回 `raw/`（内网）或重新采集。

**G9 · hash 路由在 `pages.json` / `coverage.pagePath` 中塌陷**
`pathOfUrl` 只取 `pathname` `[identity-groups.ts:108-115]`；`#/` 型 SPA 的所有路由共享 `/nanping/head/`。
后果：页面清单可能把多个视图合并成一个身份（结构指纹相似时），覆盖统计跨路由混算。`action.route` 的 `page.url` 仍保留 hash，可作为补救。

**G10 · 无 JS/业务逻辑**
组件源码、ECharts 配置组装、PAG 初始化参数都不在证据面内（且**明确属非目标**：采集器不重建前端）。

---

## 9. 建议：复用 / 开关 / sidecar / 扩展

### 9.1 直接复用（零改动，优先）

1. **行为与接口**：`flows.json` + `endpoints.json` + `correlation.json` + `coverage.discovery` 足够写出交互剧本与 API 桩。
2. **数据形状**：从 `raw/blobs/body-*` 反序列化（不是从 bundle 的 digest）；GeoJSON/mapconfig 若在 xhr/fetch 里，直接复用原文件。
3. **像素参照**：视口 PNG（kept 快照）+ 视频（时序）。建议复刻侧固定「同一 DPR + 同一 CSS 视口」后再对比。
4. **几何**：`struct.bbox` 可作为布局栅格的第一近似（注意只有保留节点）。

### 9.2 只开开关（零代码）

**跑一次带 `--also-dom` 的复刻专用 run**——拿到 class 名、内联样式、`<link>/<script>` URL 清单。
限制：无外链 CSS 内容、无脱敏、不进 bundle、体积大。适合内网一次性使用。

### 9.3 推荐：独立 sidecar 提取器（`replica-probe`）

**理由**：采集器的「不重建前端」是非目标；样式/资源提取是**另一个消费者**的需求，塞进采集器会污染冻结契约、触发 ADR-0005 的 policy 完备性门禁（每个新字段都要分类，`README:68`、`tests/policy-completeness.test.ts`）。

建议产物 `replica-kit/`（与 run 目录并列，不写进 `raw/`）：

| 文件 | 内容 | 获取方式 | 风险 |
|---|---|---|---|
| `assets.json` | **全部**资源条目：`name/initiatorType/transferSize/decodedBodySize/startTime` | `performance.getEntriesByType('resource')` | 零（只读，含全部 css/js/font/img/wasm/pag） |
| `css/*.css` | 每个同源样式表的 `cssRules` 文本（含 `@font-face`、变量定义） | `document.styleSheets` + `cssRules` | 跨域样式表读不到（`SecurityError`），需如实标注 |
| `styles.json` | 按 `struct.path` 索引的计算样式子集：`color/background(-color|-image)/font-family|size|weight/line-height/letter-spacing/border*/border-radius/box-shadow/opacity/transform/position/display/flex|grid/gap/padding/margin/z-index` | `getComputedStyle` 逐节点 | 体积（1200 节点 × ~20 属性 ≈ 数百 KB/快照），需限流 |
| `fonts.json` | `document.fonts` 的 family/weight/style/status | FontFaceSet | 零 |
| `canvas/` | 每个 canvas 在 t0/t+300ms/t+1000ms 的 `toDataURL` | `canvas.toDataURL` | **跨域污染会抛错**，需 try/catch 并标注 |
| `pag.json` | PAG 文件 URL、duration、frameRate、loop、scaleMode | hook `PAGFile.load` / `PAG.Init`（可选、fail-open） | 依赖库内部 API，版本敏感 |
| `echarts.json` | `chart.getOption()` | hook `echarts.init`（可选、fail-open） | 同上；站点可能用压缩后的实例引用 |
| `viewport.json` | `innerWidth/innerHeight/devicePixelRatio` | 直接读 | 零 |

接缝建议：**复用采集器的持久化 profile / CDP attach**，在同一浏览器会话里跑 sidecar，避免二次登录；或让 sidecar 作为「采集结束后的一次性 evaluate 批」在同一 page 上执行。

### 9.4 若必须进采集器：最小改动面（additive）

按「性价比 / 侵入性」排序，**只做前两项也够用**：

| 优先级 | 改动 | 落点 | 契约影响 | 规模 |
|---|---|---|---|---|
| P0 | **资源清单**：快照时顺手 `performance.getEntriesByType('resource')` → 写 `raw/meta/assets.json`（或每快照一份） | `src/capture/snapshot.ts` 快照流程 + 新增一个小模块 | 新增文件，不动时间线字段；URL 需过 `sanitizeUrl` | S（~100 行 + 1 测试） |
| P0 | **`--also-dom` 进 bundle 的白名单拷贝**（可选开关） | `src/organize/evidence.ts` 增加 dom 分支 | 证据包体积涨，需裁剪策略 | S |
| P1 | **CSS 文本**：`--also-css` → `raw/blobs/css/snap-<id>.css` + `snap.mark.struct.cssRef` | `struct.ts` + `snapshot.ts` | 新 blob + 1 个 additive 字段；需登记 CHANGELOG | M |
| P2 | **计算样式摘要**：`--style-digest` → `raw/blobs/style/snap-<id>.json` | 新模块 + snapshot 接线 | 新 blob 类型；**每个字段都要过 ADR-0005 policy 分类**，否则门禁红 | L（含 policy 注册 + 测试） |
| P3 | **固定节拍采样**：`--sample-every 1000ms`（有上限、记 degrade） | `snapshot.ts` 触发面 | 改「事件驱动」语义，需 HITL | M |

**不建议进采集器**：PAG 播放参数、ECharts option、JS bundle 反编译——站点/库特定，违反「通用框架不得有靶场特判」纪律（README:322）。

### 9.5 取舍结论

- **要「能跑起来」**：现有 bundle 够。
- **要「长得一样」**：必须补 `--also-dom` + sidecar 的 `css/` + `styles.json` + `assets.json`。
- **要「动得一样」**：必须拿到 `.pag` 原始文件（若 xhr/fetch 可拿）或直接向目标方索取；否则只能按视频重做。
- **要「数据真」**：必须用 `raw/` 的完整 body，bundle 的 digest 不够。

---

## 10. 复刻工程的推荐读档顺序（事实源优先级）

1. `analysis/index.json` → 概览 + 指针；
2. `analysis/pages.json` + `analysis/coverage.json` → 页面/控件清册（配合 `repUrl` 的 hash 还原路由）；
3. `analysis/flows.json` + `analysis/correlation.json` → 交互剧本与接口触发关系；
4. `analysis/endpoints.json` → 接口面；需要形状时回 `raw/blobs/body-*`（内网）；
5. `analysis/evidence/screenshots/` → 像素参照；`raw/blobs/video/` → 时序参照；
6. `analysis/evidence/structs/*.json` → 语义 + bbox；
7. （补采后）`--also-dom` 的 HTML → class/内联样式/资源 URL；
8. （补采后）sidecar `replica-kit/` → CSS/计算样式/资源字节/PAG 参数。

---

## 附录 A · 关键常量速查（改动需走 ADR / CHANGELOG）

| 常量 | 值 | 出处 |
|---|---|---|
| `maxNodes` / `maxDepth` | 1200 / 24 | `struct.ts:68-80` |
| `maxName` / `maxAttrValue` | 80 / 120 | 同上 |
| `maxTextPerNode` / `maxTextTotal` | 4000 / 4000 | 同上 |
| 表格采样 / 列表项 | 3 行 × 6 列 / 5 | 同上 |
| 视频档位 | 1280×720 / q80 | `video.ts:47` |
| 长图阈值 | 页面高 ≥16384px 才拍 | `schema:328` |
| body 逐请求 / 可靠 / 会话 | 10MB / 5MB / 200MB | `network.ts:72-80` |
| body 扫描上限 | 128KB | `suppress.ts:53` |
| 快照最小间隔 / 相似度阈值 | 2000ms / 0.92 | `snapshot.ts:114, 928-934` |
| evidence 键深度 / 数组 / 字符串 | 3 / 3 / 128 字符 | `evidence.ts:175-200` |

## 附录 B · 本机产物观察（fixture，不是目标站）

`[产物]` `.scratch/t16-final/out/run-2026-09-17T032610-6876`：

- `manifest.capture`：`profile=standard`、video 1 段 124862B、快照 4 kept / 1 skipped(dup)、`structs=3`、`structFailed=1`；
- 截图 `3840×1958` PNG ×4；`struct.viewport = 2560×1305` → DPR 1.5（宿主缩放，**非采集器设置**）；
- `struct` 树示例：`body>div:nth-of-type(1)>aside:nth-of-type(1)`（**无 class**），节点含 `bbox/role/name`；
- `bundle/` 524K（含 5 张图：4 视口 PNG + 1 长图 JPEG，3 棵结构树 + digest），`raw/` 564K（含 body 原文件与视频）；
- `body-digests` 响应样例：`keys: ["ok","rows","rows[].no",...]`，`sample.rows` 只 3 行 → 形状可读、集合不全。

## 附录 C · 未验证项（不得当成已证实）

1. **目标站用什么方式加载 `.pag` 与 GeoJSON**——若走 xhr/fetch 则可复用，若走 `<script>`/`fetch` 之外的通道或内联则未必。需一次实测（看 `net.request.resourceType`）。
2. **`libpag.wasm` 是否会在别处以 xhr 形态出现**——当前白名单下 `wasm` 一律丢弃，未实测该站。
3. **目标站在窗口最大化下的布局断点**是否仍为 800×655 设计——未实测；可能响应式变化。
4. **hash 路由在身份分组中的实际合并程度**——取决于各视图结构指纹相似度，未实测目标站。
5. **canvas 跨域污染**（sidecar 取 `toDataURL` 是否抛错）——取决于图片来源与 `crossOrigin` 设置。
