# V1 验收核验清单（定案）

> 状态：**定案**（2026-09-06 起草，用户 HITL 逐条确认后定案；来源工单：v1-roadmap 12）
> 拍板记录（2026-09-06，用户 HITL 逐条过）：① **十一条判据逐条通过、无修改**；② **新定阈值 T1–T6 全部按推荐值定案**；③ 落点 = `docs/v1-acceptance-checklist.md` + 核验报告随 run 归档；④ 回指粒度 = 工单 + 定案部位（Q 编号/冻结值）+ Phase 参考列；⑤ 内网预留条目 = 草案版措辞。
> 来源：《内网业务平台完整信息采集器_开发计划》**§14「V1 验收方式」十一条** + 本地图（v1-roadmap）工单 01–11 定案
> 性质：**收口判据**——本清单只判断 V1 达不达标，**不新增任何功能需求**
> 范围：**公开站点核验**。内网真实业务流程的最终验证属 Out of scope（见 §6，只留条目不展开）
> 关联：`docs/schema-v0.1.md`（数据契约 V0.1）｜`CONTEXT.md`（术语口径）｜工单 12 Answer

---

## 0. 一句话说明（先说人话）

V1 做完以后，找一个人**在公开网站上像真实业务人员那样完整操作一遍**（只操作一次），采集器在后台自动留痕。

操作结束后，打开产出的档案，按本清单**十一条逐条打勾**：

- 每一条都先说清楚「**怎么算过**」——不看代码、不看开发过程，只看档案本身能不能回答那个问题；
- 打勾 = 通过；打叉 = 不过，按清单里写好的「**失败回指**」退回对应工单的定案去修，修完再跑一遍；
- 有些条目的答案是「**降级通过**」——缺口被如实标注出来了（比如「提交后没拍到结果页」），但没有假装链路完整——这算过，前提是缺口写清楚、去向写明。

十一条全部判完，就得到 V1 是否达到可用状态的结论。

---

## 1. 怎么用这份清单

### 1.1 前置：先有「一次标准核验 run」

| 项 | 要求 |
|---|---|
| 启动 | V1 一键启动入口（`npm start` / `start.cmd`，05 定案），`--url` 传入目标公开站点 |
| 操作 | **人工操作一次**完整业务流程（多页面 / 表单提交 / 至少一个弹窗或菜单展开 / 一次查询），操作过程不重来、不补录 |
| 结束 | 悬浮控件「结束采集」正常收尾（float-stop；关窗与终端回车为兜底入口，05 定案），收尾后自动进入整理阶段 |
| 产出 | 一个 runId 目录：`raw/`（A 类）+ `analysis/`（B 类）+ 根 `manifest.json`（04 定案目录布局） |
| 站点选择 | 建议选带**表格 + 弹窗 + 多页面**的公开站点（原型期 saucedemo / jqueryui 一类形态即可）；**本清单不指定站点**，也不要求为验收新采站点 |

> 说明：清单里的「人工操作一次」是《开发计划》§14 的原文要求（"测试人员只人工操作平台一次"），核验成本刻意压到一次。

### 1.2 三步走完一轮核验

1. **机器自动检查**（§3 脚本入口）：档案完整性、敏感字段扫描、抽样清单导出——先把「体力活」跑完，输出可勾选的事实；
2. **人工抽样判断**：截图目视、结构树盲读、关联链路抽验、覆盖清单抽验——这部分**必须由人判断，脚本不能代答**；
3. **汇总判定**：按 §5 的通过线给出结论（PASS / DEGRADED / FAIL），写入核验报告。

### 1.3 勾选格式

每条核验条目下统一三个勾选项（只允许勾一个）：

```markdown
- [ ] PASS   通过
- [ ] DEGRADED  降级通过（有已知缺口，但已显式标注且写明去向——须在「备注」写清缺口与去向）
- [ ] FAIL   不通过（须在「备注」写实际现象，并按「失败回指」登记退回对象）
```

---

## 2. 十一条核验条目

> 每条结构：§14 原文 → **大白话「怎么算过」** → 四元组（操作 / 检查对象 / 通过判据 / 产物位置）→ 失败回指。
> 判据来源标注：【冻结值】= 工单已冻结数字，直接引用；【既有口径】= 工单已定案的断言/词表/机制；【新定阈值】= 本清单新提出的阈值，已于 2026-09-06 经用户 HITL 拍板定案（T1–T6，登记见 §5）。

### 2.1 §14-① 用户从哪个页面开始

**大白话怎么算过：** 打开档案，不需要问任何人、也不看采集过程，就能说出"这次采集是从哪个页面起步的"，而且和核验人实际起步的页面一致。

| 四元组 | 内容 |
|---|---|
| **操作** | 打开本次 run 的根 `manifest.json` 与时间线首行，读出起始页；与核验人自己记的起始 URL 对照 |
| **检查对象** | `manifest.json`（targetUrl / startedAt）；`raw/timeline.ndjson` **首行 `meta.session`**（含 runId / targetUrl / startedAt / tool 版本）；时间线上第一条导航类行（`action.nav` 或首个 `why:'nav'` 的 `snap.mark`）的 `page.url` 与 `page.title` |
| **通过判据** | ① 时间线**首行必须是 `meta.session`** 且 `v=1`（04 Q3 冻结：首行 meta.session）；② `manifest.targetUrl == meta.session.targetUrl`，且与核验人实际起步 URL 一致；③ 第一条导航类行能定位到起始业务页面（`page.url` 非空；若起步为 about:blank 再跳转，则取第一个真实业务 URL，且 `page.title` 非空）；④ 三处读数互相不矛盾 |
| **产物位置** | `<out>/<runId>/manifest.json`；`<out>/<runId>/raw/timeline.ndjson`（首行 + 首个导航行）；`<out>/<runId>/analysis/index.json`（概览） |

**失败回指：**
- 首行不是 meta.session / 信封字段缺失 → **工单 04**（Q3 首行契约、F2/F3 信封冻结）；
- manifest 缺 targetUrl 或与实际不符 → **工单 04**（Q1 manifest 为元数据单一落点）+ **工单 05**（`--url` 传入与启动初始化）；
- 起始页 URL/title 为空或错 → **工单 06**（Q1 nav 触发 + snap.mark 的 page.url 归属，06 S3 内容滞后实证）。

---

### 2.2 §14-② 用户依次进入了哪些页面

**大白话怎么算过：** 顺着档案往下读，能排出一条"首页 → A 页面 → B 页面 → 返回首页"这样的访问顺序，和你实际走的顺序对得上，中间的页面切换没有整段丢失。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 按 seq 顺序读出全部页面切换事件；② 打开 `analysis/flows.json` 读流程步骤；③ 打开 `analysis/pages.json` 读页面身份清单；④ 与实际路径逐步对照 |
| **检查对象** | raw 侧：`action.nav` / `action.route`（SPA）序列 + `snap.mark`（`why:'nav'` / `'route'`）；B 类：`analysis/pages.json`（页面身份：代表 URL/title、证据 seq）、`analysis/flows.json`（片段与步骤、enterVia、returnTo） |
| **通过判据** | ① 人工操作中的**每一次页面切换**（跨文档导航 + SPA path 变化）在时间线上都有对应 `action.nav` 或 `action.route` 行，次数 ≥ 实际切换次数（重复回归可合并，**不得缺失**）；② `flows.json` 的步骤序列覆盖全部切换点，步骤数 ≥ 实际切换次数；③ 每一步都带 `evidence`（≥1 个 raw seq），回 raw 能核到具体行；④ **页面身份不靠 URL 硬判定**（09 Q2 四类判据：dialog 硬信号 / home 双判据 / module 出边≥2 / detail 入边1出边0；home 分歧时**并列候选不硬选**）；⑤ SPA 同 URL 不同结构 = 不同身份（09：身份独立于 URL）；**⑥【2026-09-09 追加 · 工单 17】多标签归属判据**：若本轮操作开了多个标签/窗口并存，时间线各行 `page.url`+`pageId` 归属与实际操作页面一致（**0 行串页**），`page-open`/`page-close` 配对无幽灵页（17 Q1/Q5 实测口径）；关中间窗只记 `page-close`、**不得误触发收尾**，`meta.seal` 只出现在最后窗关闭（或 float-stop 结束）时 |
| **产物位置** | `<out>/<runId>/analysis/flows.json`、`analysis/pages.json`；`raw/timeline.ndjson`（action.nav / action.route / snap.mark 行） |

**失败回指：**
- 步骤缺失 / 切片错乱 → **工单 09**（Q2 页面识别四类判据、Q3 流程切片；参数 FLOW_GAP_MS=300000 / ENTER_NEAR_MS=10000 / STEP_ACTION_BACK_MS=60000 属「待补样」，误判优先查参数校准）；
- SPA path 切换没记录 → **工单 06**（Q1 ④ route 四分类 + 竞态修复：基准重置点在 domcontentloaded）+ **工单 01**（pushState/popstate 钩子）；
- 身份归属错（页面内容滞后导致张冠李戴）→ **工单 09**（身份归属按 snap.mark 的 page.url + staleContent 注记，06 S3 实证修正）；
- 多标签行归属串页 / 幽灵页 / 关中间窗误触发收尾 → **工单 17**（Q1 归属规则：page.url+pageId 各行归属 + page-open/close 配对；Q5 结束语义：关最后窗才 seal；Q3 popup 按 page 生命周期判别）。

---

### 2.3 §14-③ 点击了哪些主要控件

**大白话怎么算过：** 档案里能一条一条读出"你点了哪些按钮/菜单/链接"，**读得出控件上的文字**（读不出文字的图标按钮，能读出它长在页面的哪个位置也行），**顺序和你实际点的顺序一致**；你点过的东西，没有凭空消失，也没有凭空多出来。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 按 seq 读出全部 `action.*` 操作行；② 与核验人事先记下的"主要点击清单"逐条对照；③ 打开 `analysis/coverage.json` 看交互/发现对账结果；④ **【2026-09-09 工单 15 追加】** 若标准核验 run 含下载行为，核对 `download.record` 行 |
| **检查对象** | `raw/timeline.ndjson` 的 `action.click` / `action.change` / `action.submit`（带 target）/ `action.input`；每行的 `target{name, path, tag, href}` 与 `ts`；`analysis/coverage.json` 的 `discovery[]`（`status: interacted / discovered-only`、匹配方式）与 `gaps`；**【2026-09-09 工单 15 追加】** 含下载时：`download.record` 行（`sourceType` / `triggerSeq` / `requestSeq` / `state`） |
| **通过判据** | ① 每一次"主要点击"都有对应 `action.click` 行，且**能读出控件文字（`target.name`）或定位路径（`target.path`）**——匿名图标控件有 path 无 name **算通过**（01 F7 定案：以 target.path 定位补录）；② 按 `ts`/`seq` 排序后的顺序与实际操作顺序一致；③ 对账无"幽灵项"：`discovery[].status='interacted'` 的条目与人工清单一致，**未对齐项必须进 `gaps` 并带原因码**（`element-not-in-any-snap` 快照盲区 / `region-click-no-interactive-ancestor` 区域点击，11 Q1 定案）；④ **采集器自己的悬浮控件（结束采集/手动保存/添加备注）不在名单里**（11 Q4：排除 3 条实证）；⑤ **【2026-09-09 工单 15 追加】** 含下载行为时，每条下载都有 `download.record` 行、`triggerSeq` 回指触发点击、`state` 为 `finished/canceled/interrupted/failed` 之一且与事实一致（15 Q1/Q2/Q5 定案），下载 URL 无明文鉴权参数（15 Q4，判据⑥ capture-time 已覆盖） |
| **产物位置** | `<out>/<runId>/raw/timeline.ndjson`（action.* 行）；`analysis/coverage.json`（discovery[] / gaps） |

**失败回指：**
- 缺操作行 / target 字段空 → **工单 01**（12 kind 与 target/name/path/ctxText 字段、F3/F5/F6 降噪、F7 匿名控件补录）；
- 顺序错乱 → **工单 04**（F2 单 writer 全序 seq、F6 时钟主轴；跨通道用 `ts` 不用 `recv`）+ **工单 01**（页内 `tPerf` + timeOrigin 折算）；
- 对齐失败（点了却对不上控件）→ **工单 11**（Q1 五级对齐链：路径全等 → 祖先归属 → 名字相等 → 宽松对齐 → 跨页兜底）+ **01/07 路径归一规则**（11 定案并登记 schema CHANGELOG，V1 实现侧统一）；
- 控件压根没被拍进任何快照 → **工单 06**（important 旁路：menu-open/expand-open 等必拍，06 Q1 §7.2 去重不得破坏业务状态）；
- 【2026-09-09 工单 15 追加】下载行为无 `download.record` 行 / 关联缺失（triggerSeq 指不到点击、requestSeq 与 net.request 对不上）/ state 与事实不符 → **工单 15**（Q1 可观测性：page/context on('download')；Q2 关联口径：url 相等配对 + byActionSeq 到达序；Q5 失败态词表）。

---

### 2.4 §14-④ 页面当时是什么样

**大白话怎么算过：** 每个被记下来的页面状态，都配了一张**当时那个页面的截图**。抽几张打开看，确实是你当时看到的画面——不是黑屏、不是别的时刻、不是别的页面。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 核对每个 kept 快照的截图引用是否指向真实文件；② **人工目视抽样**（张数见 §5 T1）：打开文件与核验人记忆中的画面对照 |
| **检查对象** | `snap.mark` 行的 `shot.ref`；`raw/blobs/shot/`（视口 `snap-<id>-v.png`、长图 `snap-<id>-full.jpg`）；`raw/meta/snapshots.json`（快照决策留痕：keep/skip + 原因） |
| **通过判据** | ① 每个 kept 快照的 `shot.ref` 指向的**文件真实存在、非空、可打开**（ref 可达性）；② 【新定阈值 T1·已定案】目视抽样 **≥3 张**，且必须覆盖：起始页、**一个重要态**（弹窗 / 菜单展开 / 提交前 / 手动保存任选其一）、结束前最后一屏；抽样图像内容与当时页面一致（非黑屏、非错位、非他时刻）；③ 所有 `important` 快照必带截图（06：重要态不参与去重与限流，自然也必被拍到并落图）；④ 若某通道未启用或降级，**`manifest.json` 的「通道启停与降级」必须写明原因**（04 Q1：manifest 含降级声明） |
| **产物位置** | `<out>/<runId>/raw/blobs/shot/`；`raw/timeline.ndjson`（snap.mark 行）；`raw/meta/snapshots.json`；`manifest.json` |

**失败回指：**
- 截图缺失 / ref 断链 → **工单 03**（截图通道与长图分块策略）+ **工单 04**（F7 负载外置 ref 机制）；
- 该拍的重要态没拍到 → **工单 06**（Q1 四触发机制 + important 旁路；查 `snapshots.json` 里是否出现对 important 行的 `skip`）；
- 抽到黑屏/半渲染 → **工单 06**（Q2 稳定判据：QUIET_SIG 800 / QUIET_ANY 300 / MIN_INTERVAL 2000 已由 20 实测安全；**MAX_WAIT 已修订默认 8000**——重 SPA/长渲染页（>3s 稳定）仍抽到半渲染 → 查 MAX_WAIT 配置值是否被下调 / 是否需内容就绪信号，回指 ADR-0004）。

---

### 2.5 §14-⑤ 页面有哪些主要文字和组件

**大白话怎么算过：** 不给 AI（或人）看截图，只给它看档案里那份"页面结构说明书"，它也能说出这个页面是干什么的、有哪些区域、有哪些按钮/表格/输入框、主要文字是什么——和截图对照**没有实质性偏差**。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 核对每个 kept 快照都有结构树文件且可解析；② **盲读抽样**（07 的方法：只读 struct，不给截图），把答案与截图对照判偏差（张数见 §5 T2） |
| **检查对象** | `raw/blobs/struct/snap-<id>.json`（struct-v0.1）；同 snap 的截图（仅作对照，不提前给）；`analysis/snapshots.json`（B 类代表快照） |
| **通过判据** | ① 每个 kept 快照都有 `struct.ref` 且文件**可解析**（含版本、节点、按文档序混排的 `kids`）；② 【新定阈值 T2·已定案】盲读抽样 **3 张**（建议含 1 个表格页 + 1 个弹窗/菜单态页；站点无表格时放宽为任意 3 张），**零实质偏差**：页面用途判对、主要区域与交互控件判对；③ 护栏未被静默突破——若 `budgetHit=true`，报告中**必须可见**（不判失败，但读档方要能感知树被截断）；④ 表格/列表按采样（前 3 行×6 列 / 前 5 项）但**总量字段在**（rows/cols/count），据此能判断"还有更多没展开"；⑤ canvas/svg 有降级标注（w/h/fallback + note 指向截图）——画布型页面语义近零属 **V1 已接受上限**（07 Q3），不判失败，但截图必须互补存在 |
| **产物位置** | `<out>/<runId>/raw/blobs/struct/`；`analysis/snapshots.json`；盲读答卷与对照结论落核验报告 |

**失败回指：**
- 结构树缺/解析失败 → **工单 07**（struct-v0.1 序列化 + 挂接 snap.mark.struct ref）；
- 盲读判不出页面用途或控件 → **工单 07**（Q1 语义树表达、Q2 护栏 maxNodes=1200 / maxDepth=24 / 文本 4000 / 表格前3×6 / 列表前5）；07 遗留「legend 释义」为 **V1 必修**（fallback、overVisit、table.header=[] 约定等），缺释义会直接拉低盲读成绩；
- 容器被误剪枝导致控件缺席 → **工单 07**（display:none 才剪枝、其余 FLATTEN 透传，S6 锁门断言）；
- 跨域 iframe 内容丢失 → **工单 07**（Q3：`frames[]` + `frameRef` 合并）。

---

### 2.6 §14-⑥ 哪些重要弹窗或状态出现过

**大白话怎么算过：** 你在操作过程中打开过的**弹窗、菜单、折叠面板、Tab 切换、下拉变更、编辑态**，档案里都有独立的一条记录，标明"这里出现过这个状态"；而且这些记录**没有被去重或限流悄悄吃掉**。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 列出人工操作里实际出现过的重要状态清单；② 在时间线里按 `why` 检索对应 snapshot 标记行；③ 在快照决策留痕里确认它们没有被跳过；④ 与 `analysis/pages.json` 的弹窗身份组、`coverage.json` 的"打开过的弹窗"视图对照 |
| **检查对象** | `snap.mark` 行的 `why` 集合与 `important` 标志；`raw/meta/snapshots.json`（decisions：keep/skip + skipReason）；struct 的 `dialogOpen` 硬信号；`analysis/pages.json`（弹窗独立身份组）；`coverage.json` 的 reportView「打开过的弹窗」 |
| **通过判据** | ① 人工实际出现的每一类重要态，都有对应 `why` 的 `snap.mark` 行（why 取值见 06 Q1：`dialog-open/close`、`menu-open/close`、`expand-open/close`、`tab-switch`、`dropdown-change`、`edit-enter/exit`、`submit-before`、`route(path)`、`manual-save`）；② 这些行**带 `important` 标志，且决策留痕中不得出现对它们的 `skip`**（Important 旁路，06 Q1 §7.2）；③ 弹窗在页面身份分组中**独立成组**，不与其底层页面混为同一身份（09：dialogOpen 硬信号异态隔离）；④ coverage「打开过的弹窗」清单与实际一致；⑤ 已知盲区形态（无 ARIA、纯 style/transform 切换的菜单，06 F1）**如实不出现**——不因它没被记录而判失败，但须在 `knownBlindSpots` 声明 |
| **产物位置** | `<out>/<runId>/raw/timeline.ndjson`（snap.mark 行）；`raw/meta/snapshots.json`；`analysis/pages.json`、`analysis/coverage.json` |

**失败回指：**
- 重要态没被触发成快照 → **工单 06**（Q1 四触发机制与 dom-change 开合语义；开合对合并以结算态落行）；
- 被误去重/误限流 → **工单 06**（important 旁路 + SIM_THRESHOLD=0.92【冻结值】+ min-interval 2000ms 仅约束 generic 快照）；
- 弹窗与底层页面混为一组 → **工单 09**（M1 三重保护：important 永不 slim、弹窗态独立身份、身份归属按 snap.mark page.url）；
- 盲区形态未声明 → **工单 11**（Q4 误报控制 + knownBlindSpots 如实声明）。

---

### 2.7 §14-⑦ 操作过程中调用了哪些主要网络请求

**大白话怎么算过：** 你在页面上做的那些"明显要问后台要数据"的动作，档案里都能找到对应的请求记录：什么方法、什么地址、返回什么状态、花了多久；整理后的接口清单还能看出"一共调过哪几类接口"，而**不会把账号密码之类的参数值也抄进去**。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 对几个已知有后台交互的动作，在时间线里找对应请求/响应行；② 打开 `analysis/endpoints.json` 看接口分组；③ 看参数是否只留键名；④ 站点用 WS 时查 WS 行 |
| **检查对象** | `raw/timeline.ndjson` 的 `net.request` / `net.response`（含 `status`、`timing{start,requestStart,responseStart,responseEnd}`）/ `net.body`（白名单外置）/ `net.ws.*`；`analysis/endpoints.json`（path 归一分组、参数键名频次） |
| **通过判据** | ① 白名单（`xhr` / `fetch` / `document` / `eventsource`，02 定案）内每一次后台交互都有 `net.request` + `net.response` 行，含 method / url / status / timing；② `net.response` 在 `requestfinished` 时落行并带完整 timing（08 F7 additive 澄清）；③ `endpoints.json` 分组正确——path 归一规则 `{n}` / `{uuid}` / `{hash}` 生效（09 Q3），同类请求收敛为一组；④ **参数只记键名，值不展开**（09 Q3 + 10 介质矩阵）；⑤ §7.5 红线：接口用途不臆测，`endpoints.json` 内建**序列化键黑名单自检零命中**（09 Q3）；⑥ 站点使用 WebSocket 时有 `net.ws.open/frame/close` 帧级记录（02 定案） |
| **产物位置** | `<out>/<runId>/raw/timeline.ndjson`（net.* 行）；`raw/blobs/body/`；`analysis/endpoints.json` |

**失败回指：**
- 请求缺失 / 响应无 timing 或 status → **工单 02**（白名单、配额、requestfinished 后异步读盘）+ **工单 08**（F7：`net.response` 落行口径；09 遗留建议 V1 必含 status）；
- 分组爆炸或归一错 → **工单 09**（Q3 path 归一三规则）；
- 参数值泄漏进 B 类 → **工单 10**（介质矩阵：net header/url/body 全部自动脱敏）+ **工单 09**（参数只记键名）；
- WS 无记录 → **工单 02**（WS 帧走 CDP `webSocket*` 事件）。

---

### 2.8 §14-⑧ 可以大致对应出操作、请求和页面结果

**大白话怎么算过：** 抽几条你亲手做过的链路（比如"点查询 → 发了请求 → 表格变了"），档案里能把这三件事**串起来**：知道是哪个操作、哪个请求、哪个页面变化，也知道**依据是硬证据还是只是时间上挨得近**。措辞上只说"疑似/候选"，不会拍胸脯说"确定是这个原因"。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 挑几条核验人自己清楚因果的真实链路；② 在 `analysis/correlation.json` 里找正向归因与反向信号源分类；③ 回 raw 用 seq 核到具体行；④ 检查措辞分级是否守规矩（条数见 §5 T3） |
| **检查对象** | `analysis/correlation.json`（正向：basis 三档 + 候选列表 + alts；反向：`src` 信号源分类 single / multi:N / ws / other）；raw 侧 `byActionSeq`（最近操作标注，非因果）；`analysis/endpoints.json` 的触发操作字段 |
| **通过判据** | ① 【新定阈值 T3·已定案】抽样 **≥3 条**真实链路，每条都能在 `correlation.json` 里找到正向候选（带 basis 标注）与/或反向 `src` 分类，且 `evidence` seq 可回 raw 核到行；② **因果措辞止步于「候选」**——只出现 `url-evidence` / `window`（Δ≤300ms）/ 时间邻近（Δ>300ms）/ multi 并列四档，**不出现"已确认因果"级表述**（08 Q3 词表）；③ Δ>300ms 的只标时间邻近，不被写成因果（【冻结值】300ms 分界，08 Q1）；④ 多候选时 `multi:N` **列出全部候选 seq**，不替分析方选主（08 Q2）；⑤ 提交后未见独立结果态的，B 类侧带 `resultUnobserved` 标注（09 M3）——**如实标注算通过，假装链路完整算失败**；⑥ **【2026-09-09 工单 19/23 追加】** capture 侧结果态保护生效后，对「真实有结果」的流程步（提交后值变/列表替换等），`resultUnobserved` **不应出现**（19：值指纹 + after-response 已拍到；23：09 M3 判据已联动反证输入，命中即不报缺口并附 `step.resultEvidence` 留痕）——**仅当 capture 侧确无结果态快照（真没拍到）时才允许出现**（此时仍须如实标注，判据⑤口径不变） |
| **产物位置** | `<out>/<runId>/analysis/correlation.json`；`analysis/endpoints.json`；`raw/timeline.ndjson`（byActionSeq / net.* / snap.mark） |

**失败回指：**
- 归因找不到 / 明显误归因（如周期埋点被吸窗）→ **工单 08**（Q1 正向：白名单 + PRE_MS=150 / POST_MS=1500 窗 + basis 三档；三参数属「待补样」，误归因优先查参数而非改机制）；
- 反向分类缺失或把 multi 强行选主 → **工单 08**（Q2 反向窗口与四类 src）；
- 因果措辞越级（出现"确定/已确认"）→ **工单 08**（Q3 词表 + §7.5 不臆测）；
- 变化端快照缺失（提交后没拍到结果）→ **工单 09**（resultUnobserved 显式标注 + coverage.gaps 暴露）；capture 侧修复（不吞结果快照）→ **工单 19**（19 additive 三层机制：after-response why / 值指纹 D1 bypass / 兜底三件套；SIM_THRESHOLD=0.92 冻结不动）；
- 【2026-09-09 工单 19/23 追加】真实有结果却报 resultUnobserved（误报）→ **工单 23**（09 M3 判据 additive 联动：反证输入——主证据 `snap.result.bySubmitSeq === 本 submit.seq`（结果态锚点，无窗）；辅证据 `why∈{dom-change,after-response}` 且 `valueFp.changed>0`（上界=下一 submit.ts）；命中置 0 附 `step.resultEvidence`；IDENT_TH=0.92 冻结不动）。capture 侧没拍到时仍如实报属正常（查 19 机制是否启用）。

---

### 2.9 §14-⑨ 原始操作过程存在视觉兜底记录

**大白话怎么算过：** 整段操作过程有一份**连续的录屏**兜底，中间没断片；但它只是兜底——同一段时间里，截图和结构记录也都在，不会因为"有视频"就少了别的证据。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 核对视频分段注册行与文件；② 检查分段是否连续衔接；③ 确认同一时间轴上截图/快照也在（视频不是唯一来源）；④ 若视频未启用，查 manifest 降级声明；⑤ 【2026-09-09 追加 · 工单 18】抽查 manifest `degrade[]`：配额/超限事件（如有）如实记录且动作与 18 拍板口径一致（提醒为主，非自动停/丢） |
| **检查对象** | `video.seg` 注册行（`seg` / `path` / `startMs` / `endMs` / `size`）；`raw/blobs/video/seg-*.webm`；同时间轴的 `snap.mark` 与截图；`manifest.json` 的「通道启停与降级」 |
| **通过判据** | ① 存在覆盖会话主体的连续视频分段，**每个 `video.seg` 的 `path` 文件真实存在、可播放、时长非零**；② 【新定阈值 T4·已定案】**分段无缝衔接**：相邻段 `endMs` 与下一段 `startMs` 间隔 ≤1s，且覆盖会话时长的主体部分（建议 ≥90%）；③ **视频不唯一**：会话时间轴上同时存在 `snap.mark` 与对应截图（§14-④ 已单独核验）；④ 档位不低于 03 定案（1280×720 / quality 80），若降级须在 manifest 写明原因；⑤ 分段策略为 `stop()` 分段落盘（规避 recordVideo 的 close 才 flush 缺陷，03 定案） |
| **产物位置** | `<out>/<runId>/raw/blobs/video/`；`raw/timeline.ndjson`（video.seg 行）；`manifest.json` |

**失败回指：**
- 无视频 / 文件损坏 / 只有关闭时才落盘 → **工单 03**（Playwright `page.screencast` 主通道 v1.59+，stop() 分段落盘）；
- 分段断裂或档位不足 → **工单 03**（档位与分段策略）；
- 未启用却无降级声明 → **工单 04**（Q1：manifest 记录各通道启停与降级）；
- 单分段超 300MB 未轮转 / 会话视频超 2GiB 无提醒记录 / `degrade[]` 缺失或含自动停动作 → **工单 18**（体积预算：视频单段 300MB、会话 2GiB 软上限弹提醒不强制停、degrade[] 14 码、提醒口径）。

---

### 2.10 §14-⑩ 敏感信息经过处理

**大白话怎么算过：** 拿去外发的那份档案（B 类）里，**扫不出任何原始的敏感信息**——Cookie、Token、手机号、身份证、内网 IP 这些要么被替换、要么被打码、要么被哈希成指纹；同时能查到一本"处理台账"：哪条被处理了、按哪条规则、在哪儿；截图和视频不自动打码，但会给你一份**外传前人工复核清单**。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 检查 B 类脱敏三件是否齐备；② 跑**敏感字段扫描**（脚本入口 `verify:sensitive`），对 B 类全量文本过规则库；③ 抽看脱敏日志与复核清单；④ 确认 A 类未外发（纪律勾选项） |
| **检查对象** | `analysis/redaction/rules.json`（本次生效规则快照）、`log.json`（脱敏台账）、`review-checklist.md`（截图/视频人工复核清单）；`analysis/index.json` 的 `redaction` 声明；B 类六清单全部文本介质 |
| **通过判据** | ① **三件齐备**：`rules.json`（必落盘）、`log.json`（每条 `{medium, where, rule, action, valueFp}`，**不含原值**）、`review-checklist.md`（含敏感证据的截图/视频 ref + 命中上下文时间线行）；② **零原值泄漏断言**：对 B 类全量文本按 `rules.json`（内置默认库 + 用户覆盖）扫描，**原始敏感值命中数 = 0**【既有口径：10 selftest 已锁门的同款断言】；已被处理的形态（`sha256:` 前缀指纹、`138****0000` 掩码、`192.168.*.*` 网段掩码、`<idcard>` 占位符）**不算命中**；③ `index.json.redaction` 声明完整 `{profile, rulesFile, log, mediaCoverage{textAuto[], manualReview[]}, stats}`，且 `manualReview` 覆盖截图与视频（10 裁定：截图/视频不做自动模糊，走外传前人工复核）；④ **A 类 raw 不外发**（04 F1 语义）——外发纪律单独勾选，不因 A 类含原值判失败；⑤ 文本类介质全部自动脱敏（net header/url/body、struct、action.input.value / submit.fields、console、storage、`--also-dom` 时的 HTML，10 介质矩阵）；**⑥【2026-09-06 审计追加 · ADR-0002】capture 期零明文秘密断言**：对 `raw/` **全量字节**（timeline.ndjson + `blobs/` 全部文本文件）扫描密码 / Authorization / Cookie / Set-Cookie / Session Secret / Token / API Key / 明确 Secret（含 JWT、Bearer、Access Key 形态），**原值命中数 = 0**——这些值在 A 类中也只以 `sha256:` 指纹与形态标签存在；**⑦【2026-09-06 审计追加 · ADR-0003】外发包自包含断言**：把 `analysis/` 单独拷到**没有任何 raw** 的环境，`pages/flows/endpoints/correlation` 每条 `evidence` 都能在 B 类证据包内打开（两跳以内读到），**悬空 seq 指针数 = 0** |**⑧【2026-09-09 追加 · 工单 16】console/storage 通道形态判据**（16 定案 V1 纳入后新增，防「采集了但形态失控」）：`console.entry` 行分级生效（error/warn 全量、log/info/debug 采样 + 会话总量配额 1–2MB 超限记 manifest 降级码、单条 ≤4KB 截断、参数序列化深度 ≤3）；`storage.snapshot` 形态合规（只记键名 + 值类型 + 长度；秘密键只落 `sha256:前8` 指纹或 `<password>` 占位符；非秘密键不落值）；**storage 通道 password 键零明文**（13 KR10 jsonKey 缺口 V1 修复复核——修复后判据⑥对 storage 通道自动覆盖，本判据点名确认该通道已接入 capture-time 管线）；`storage.cookies` 经 CDP 采集含 HttpOnly 标记、值与 13 网络层 Cookie 拦截合并去重无重复行 |
| **产物位置** | `<out>/<runId>/analysis/redaction/`（三件）；`analysis/index.json`；扫描命令输出与命中报告落核验报告 |
| **验证样本** | 沿用 10 Q5「**合成 fixture 双轨**」先例：假值（`DEMO_*` 前缀）注入合成 timeline 覆盖六介质场景 + 真实 run 键名命中复核（211e 实证命中 9 组），**不新采公开站、不引入真实凭证** |

**失败回指：**
- B 类扫出原值 → **工单 10**（介质矩阵：该介质未接入自动脱敏管线；或规则库缺该类模式 → 内置默认库 / 用户覆盖文件）；
- 台账缺失或含原值 → **工单 10**（Q4 三方对应：A 类 seq ↔ B 类脱敏值 ↔ 日志 where+指纹，日志不含原值）；
- 截图/视频无复核清单 → **工单 10**（Q2 介质矩阵 + review-checklist.md 生成）。
- console 行形态失控（未分级/未截断/未配额）或 storage 落值超形态（非秘密键落了值）→ **工单 16**（Q1 console 档位：分级过滤 + 单条 4KB + 会话配额 1–2MB、只开单通道；Q2 storage 形态：随快照采 + 键名/类型/长度 + 秘密键指纹、非秘密键不落值）。
- storage 通道扫出 password 明文（判据⑧/⑥ FAIL）→ **工单 13**（KR10 storage 缺口，V1 修复登记）+ **工单 16**（A 采 storage 时缺口必触发）。

---

### 2.11 §14-⑪ 能够指出明显尚未探索的功能

**大白话怎么算过：** 档案最后会给出一份"**还没碰过的东西**"清单——哪些菜单见过没点、哪些按钮出现没按、哪些入口根本没探索。你抽几条一看："对，这些我确实没点过。"同时它也会老实告诉你"有些功能我看不见（页面里根本没有），发现不了"，不会假装已经把所有功能都摸遍了。

| 四元组 | 内容 |
|---|---|
| **操作** | ① 打开 `analysis/coverage.json` 核对七类视图是否齐备；② 【新定阈值 T5·已定案】抽 **≥3 项**"发现未交互"条目，与核验人自己的记忆对照（确认"确实没点过"）；③ 看 gaps 与 knownBlindSpots 是否如实；④ 若跑了第二轮补漏，看合并报告的五类转移 |
| **检查对象** | `analysis/coverage.json`：`discovery[]`、`reportView`（七类）、`gaps`、`knownBlindSpots`、`runs[]`（会话链） |
| **通过判据** | ① **七类视图齐备**（对应《开发计划》§9 七项，11 Q2 定案）：已访问菜单 / 发现未访问菜单 / 点击过的按钮 / 出现未点击的按钮 / 访问过的页面（**直接引用 pages.json，不重复造**）/ 打开过的弹窗（引用 dialogOpen 身份组）/ 未探索的业务入口；② 抽验条目与事实一致——核验人明确指出"我没点过"的功能，确实出现在「发现未交互 / 未探索入口」清单里（**抽验项若出现在"已交互"里 = 误报，判 FAIL**）；③ `gaps` 如实记录未对齐与 `resultUnobserved`，**每条带具体原因码**（`element-not-in-any-snap` / `region-click-no-interactive-ancestor` / 结果态缺失），既不为空也不夸大；④ `knownBlindSpots` 明确声明"DOM 里不存在的功能发现不了"，**不假装穷尽**；⑤ 若执行第二轮补漏：`runs[]` 标注 `base` / `gap-fill` + `gapFillFor`，合并报告给出五类转移（`already-interacted` / `promoted-by-gap-fill` / `new-in-delta-and-interacted` / `new-in-delta-discovered-only` / `still-uncovered`），其中 `promoted-by-gap-fill` 非空（补漏成功的直接证据）；⑥ **采集器自身浮动控件不在发现名单**（11 Q4） |
| **产物位置** | `<out>/<runId>/analysis/coverage.json`（多轮时：合并覆盖报告，原始档案各自独立保留、不物理合并） |

**失败回指：**
- 七类视图缺 / 清单为空 → **工单 11**（Q2 reportView 七类 + discovery[] 元素条目）；
- 误报（没点过却算交互 / 点过却算未交互）→ **工单 11**（Q1 五级对齐链 + Q4 误报控制：hover 展开算发现不算交互、staleContent 快照不参与发现扫描、name 不进匹配键）+ **01/07 路径归一**（V1 实现侧统一，11 已登记 CHANGELOG）；
- 补漏合并结果不对 → **工单 11**（Q3 补漏五步与五类转移：补漏=新 runId 全量采集，合并在报告视图层完成，原始档案不物理合并）；
- 盲区未声明 → **工单 11**（Q4：无 DOM 即无发现，如实进 knownBlindSpots）。

---

## 3. 核验命令与脚本入口（形态登记，V1 编码期落地）

> 本节**只登记入口形态与职责**，不实现脚本本体（plan-only 纪律）。形态沿用 06/07/08/09/10 各原型 selftest 的既有做法：**纯离线 node 脚本、零外部依赖、读 run 目录、输出 PASS/FAIL 计数并落报告**；测试集按 10 Q5「合成 fixture 双轨」先例重建（假值 `DEMO_*` 注入 + 真实 run 复核），**不新采公开站点**。

| 入口 | 职责 | 对应条目 | 输出 |
|---|---|---|---|
| `npm run verify:v1 -- <runId>` | **总入口**：依次跑下面四项，汇总成核验报告 | 全部 | `<runId>/verification-report.md`（逐条勾选表 + 备注栏 + 结论） |
| `verify:archive` | 档案完整性：目录结构、首行 `meta.session`、seq 单调、`ref` 可达（shot/struct/body/video）、manifest 必备字段与降级声明 | ①②③④⑥⑨ | 结构检查明细（含 ref 断链清单） |
| `verify:sensitive` | **敏感字段扫描（双轨）**：① B 类全量文本介质过 `analysis/redaction/rules.json`，断言原值命中 = 0；② **【ADR-0002 追加】** 对 `raw/`（timeline + blobs 文本）扫**高危秘密**原值，断言命中 = 0 | ⑩ | 命中报告（命中数、位置指针；两项命中数均 = 0 才 PASS） |
| `verify:evidence` | **【ADR-0003 追加】外发包自包含**：把 `analysis/` 拷到无 raw 的临时环境，逐条验证七清单 `evidence` 在 B 类证据包内可达，统计悬空指针（原型脚本形态已由工单 14 实证：`assertEvidenceReachable(analysisDir)` 七类检查 A–G，见 `prototypes/14-evidence-bundle/assert-evidence-reachable.js`） | ⑩ / 八问判据 | 证据可达性清单（悬空指针数 = 0 才 PASS） |
| `verify:sample` | **抽样导出**：按 §5 抽样阈值导出待人工判断的截图 / struct / 关联链路 / 覆盖条目清单 | ④⑤⑧⑪ | `<runId>/verification/samples/`（抽样清单 + 盲读用 struct 副本） |
| `verify:report` | 汇总机器结果 + 人工勾选，产出最终核验报告与结论（PASS/DEGRADED/FAIL 计数） | 全部 | `<runId>/verification-report.md` |

约定：

1. **脚本只出事实，不下结论**：截图目视、struct 盲读、链路抽验、覆盖抽验这四项判断**必须由人做**（HITL），脚本不得代答（与"验收不以代码能跑为准"同构，§14 原文）。
2. 报告落点与 run 共存：`<out>/<runId>/verification-report.md`，随档案归档，便于回溯（用户拍板 2026-09-06）。
3. 脚本失败不等于 V1 失败——脚本只负责把"该看的东西"摆出来，判定权在本清单。

---

## 4. 失败回指映射总表

> 粒度（**用户拍板 2026-09-06 取此档**）：**工单级 + 该工单定案的具体部位**（Q 编号 / 冻结值 / 断言口径），并附《开发计划》Phase 作定位参考。本图正是按工单组织决策的，回指到定案部位最精确；Phase 与工单不是一一对应（一个 Phase 横跨多张工单），故只作附注不代替工单定位。
> 原则：**清单是收口判据，本身不新增功能**——回指一律指向既有定案的修正，不在验收阶段新提需求。

| 验收条 | 主要回指 | 定案部位（修哪儿） | Phase 参考 |
|---|---|---|---|
| ① 起始页 | 04 → 05 → 06 | 04 Q3 首行 meta.session / Q1 manifest 单一落点 → 05 `--url` 与启动初始化 → 06 nav 触发与 snap.mark 的 page.url 归属 | Phase 1 |
| ② 页面顺序 | 09 → 06/01（+**17** 多标签归属） | 09 Q2 四类判据、Q3 流程切片（FLOW_GAP/ENTER_NEAR/STEP_BACK 待补样）→ 06 Q1④ route 四分类与竞态 → 01 pushState 钩子 → 17 多页 page.url+pageId 归属（0 串页）+ page-open/close 配对 | Phase 2 / 4 |
| ③ 点击了哪些控件 | 01 → 11 → 06（+**15** 下载行为） | 01 12 kind 与 target 字段、F3/F5/F6/F7 → 11 Q1 五级对齐链 + 01/07 路径归一 → 06 important 旁路；含下载时 + 15 `download.record`（sourceType/triggerSeq/requestSeq/state 四件套） | Phase 1 / 5 |
| ④ 页面什么样 | 03 → 06 → 04 | 03 截图与长图策略 → 06 Q1 触发 + Q2 稳定判据（四参数待补样）→ 04 F7 ref 机制 / manifest 降级声明 | Phase 2 |
| ⑤ 主要文字与组件 | 07 | 07 Q1 语义树、Q2 护栏（maxNodes=1200 等）、Q3 iframe/canvas、legend 释义（V1 必修）、S6 剪枝锁门 | Phase 2 |
| ⑥ 重要弹窗与状态 | 06 → 09 → 11 | 06 Q1 触发源与 important 旁路、SIM_THRESHOLD=0.92【冻结】 → 09 M1 三重保护（弹窗独立身份）→ 11 Q4 knownBlindSpots | Phase 2 |
| ⑦ 主要网络请求 | 02 → 08 → 09 | 02 白名单/配额/WS 帧 → 08 F7（net.response 落行含 timing）→ 09 Q3 path 归一 `{n}/{uuid}/{hash}` + 键名黑名单自检 | Phase 3 / 4 |
| ⑧ 操作-请求-结果对应 | 08 → 09（+**19/23** 结果态保护与判据联动） | 08 Q1 正向（PRE 150/POST 1500/300ms 分界）、Q2 反向四类 src、Q3 候选因果词表 → 09 M3 resultUnobserved → **19 capture 侧结果态保护（after-response/值指纹/兜底三件套）** → **23 M3 反证输入联动（resultEvidence，见 §2.8 判据⑥）** | Phase 3 |
| ⑨ 视觉兜底 | 03 → 04（+**18** 体积预算/降级码） | 03 screencast 通道、1280×720/quality 80、stop() 分段落盘 → 04 manifest 通道启停与降级 → 18 体积预算（单段 300MB/会话 2GiB 软上限）+ degrade[] 14 码 | Phase 1 / 2 |
| ⑩ 敏感信息处理 | 10（+04 F1 外发纪律）（+**16** console/storage 通道形态） | 10 介质矩阵、四档动作、三件套（rules/log/review-checklist）、零原值泄漏断言 → 16 Q1 console 档位（分级/截断/配额）+ Q2 storage 形态（键名/类型/长度 + 秘密键指纹）→ 13 KR10 storage 缺口 V1 修复 | Phase 4 |
| ⑪ 未探索功能 | 11（+01/07 路径归一） | 11 Q1 发现/交互、Q2 七类视图、Q3 补漏五类转移、Q4 误报控制 | Phase 5 |

---

## 5. 新定阈值登记表（T1–T6，均已拍板）

> 以下阈值为本清单新提出（既有定案中无对应数字）。**已于 2026-09-06 经用户 HITL 逐条拍板：T1–T6 全部按推荐值定案**（下表「推荐值」列即定案值）。凡引用既有冻结值的判据（SIM_THRESHOLD=0.92、IDENT_TH=0.92、Δ≤300ms 等）不在此表，已在正文标【冻结值】；MAX_WAIT 原冻结 3000ms 已于 2026-09-09 由工单 20 挑战修订为默认 8000（ADR-0004，探索区间 5000–8000）。

| 编号 | 条目 | 阈值 | 推荐值 | 理由 |
|---|---|---|---|---|
| T1 | ④ 截图目视抽样 | 抽样张数 | **≥3 张**（必含起始页、一个重要态、结束前最后一屏） | 兼顾成本与代表性；重要态截图是 §14-⑥ 的交叉证据 |
| T2 | ⑤ struct 盲读抽样 | 抽样张数 | **3 张**（建议含 1 表格页 + 1 弹窗/菜单态；站点无表格则放宽） | 沿用 07 盲读方法（5 样本零偏差），抽 3 足以暴露系统性偏差又不至过劳 |
| T3 | ⑧ 关联链路抽验 | 抽样条数 | **≥3 条**真实链路 | 08 演示以 baidu 2611 行 / 正向 20 条为样本，抽 3 条可覆盖 basis 三档 |
| T4 | ⑨ 视频连续性 | 覆盖要求 | **相邻段间隔 ≤1s 且覆盖会话时长 ≥90%** | screencast 分段落盘理论上无缝；≥90% 容忍首尾启动/收尾裁剪 |
| T5 | ⑪ 覆盖抽验 | 抽验条数 | **≥3 项**「发现未交互」 | 11 a9ce 实证发现 38 / 未交互 30，抽 3 项足以验证误报控制 |
| T6 | 全清单通过线 | 判定规则 | **0 条 FAIL；DEGRADED ≤3 条且每条写明缺口与去向** | 呼应 §14「如果这些目标基本实现，则 V1 达到可用状态」；DEGRADED 只收"如实标注的已知缺口"（resultUnobserved / knownBlindSpots / 画布型页面语义近零 / 参数待补样） |

---

## 6. 第 12 条（预留）：内网真实业务流程最终验证

> 条目措辞由用户拍板（2026-09-06）取**草案版**：勾选条目标「不在本清单范围」+ 一句话引用 map Out of scope + 说明真实系统暴露的新决策应另起新 effort。

- [ ] **不在本清单范围内** —— 见 map「Out of scope」：**内网真实业务站点适配与测试**，用户明确"框架完成后作为独立后续任务"；届时真实系统暴露的新决策（登录方式、下载鉴权、特殊控件）应作为**新 effort** 起图，不并入本地图。

> 本清单（§2.1–§2.11）只覆盖**公开站点**上的一次人工操作核验。进入内网后选真实业务流程做最终验证，是 V1 之后的独立任务；此处仅预留条目，不展开判据。

---

## 7. 遗留与「本清单不做的事」

1. **不新增功能**：本清单只做收口判定；任何一项不达标都回指既有工单定案修正，不在验收阶段新提需求（工单 12 定位）。
2. **不实现脚本本体**：§3 只登记入口形态与职责，V1 编码期落地（plan-only 纪律）。
3. **不覆盖的已知缺口**（照实列出，不因它们判 FAIL，但须在 DEGRADED 备注中写明）：
   - 06 F1：无 ARIA、纯 style/transform 切换的菜单对现有信号全盲（如实盲区，进 knownBlindSpots）；
   - 08 F4+F5 / 09 resultUnobserved：**已由 19 + 23 resolve**（2026-09-09）——capture 侧结果态保护（19：after-response why / 值指纹 D1 / submit-grace / 兜底三件套）修掉「真结果被吞」；organize 侧 M3 判据反证联动（23：result-anchor 主证据 + value-fp 辅证据）修掉「拍到了还误报」；真漏拍仍如实标注（判据⑤收口）。**23 剩余登记（不阻塞）**：辅证据路径（dom-change+changed 无锚点）本数据集 0 触发——**V1 期补一条合成 fixture 固化**（用户拍板）；多 submit 单步粒度——**V2 口径 C（逐 submit 标注）候选**（用户拍板）；极端场景（无锚点 + 下一 submit <2.5s + 确有 dom-change 结果）辅证据可能漏判——届时评估 `EV_WIN` 软常数（默认 5000）兜底；
   - 07：画布型页面（地图/纯 dashboard）语义近零，为 V1 已接受上限，靠截图互补；
   - 06/08/09 参数：**已由工单 20 校准**（2026-09-09）——QUIET_SIG=800/QUIET_ANY=300/MIN_INTERVAL=2000/PRE=150/POST=1500/300ms/IDENT_TH=0.92/FLOW_GAP/ENTER_NEAR/STEP_BACK 十项维持冻结，**MAX_WAIT 默认修订 8000**（ADR-0004）；剩余待补样（V1）：>3s 慢接口压力、{hash} 真实命中、FLOW_* 真实多段长停顿、MAX_WAIT 长会话标定；
   - 多标签页/多窗口会话的合并与归属、Console 记录规范、capture 期体积上限：**已分别由 17/16/18 resolve**（2026-09-09，见各工单 Answer）——归属=page.url+pageId 不串页只拍活动页、console/storage V1 纳入带配额、体积预算=视频预算+degrade[] 14 码；不再属雾区。
4. **判定权在人**：截图目视、struct 盲读、链路抽验、覆盖抽验四项判断不得由脚本代答（§3 约定 1）。
