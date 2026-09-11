# Spec：内网业务平台完整信息采集器 · V1 Production

Status: ready-for-agent

> 来源：Wayfinder 决策地图（`.scratch/v1-roadmap/`）**23/23 工单全部 resolve** + 放行闸工单 22 端到端 Vertical Slice **真人 run PASS WITH NOTES**（`out/run-2026-09-10T15-44-34-5b96`，人工复核 2026-09-11 闭合）。
> 性质：**把已验证完成的设计压缩为可实现、可验收的 V1 生产规格**。本 Spec **不重新开启 Wayfinder、不新增研究课题、不改写任何已冻结的 Accepted ADR 或 HITL 拍板**。
> 权威顺序（冲突时以此为准）：`docs/schema-v0.1.md`（F1–F7 冻结项）→ `docs/adr/0001–0004`（Accepted）→ `CONTEXT.md`（glossary）→ `docs/v1-acceptance-checklist.md` → `.scratch/v1-roadmap/issues/*.md`（Answer）→ 原型（**仅作决策证据**）。
> 领域词汇一律使用 `CONTEXT.md` glossary 用词，不造同义词。

---

## Problem Statement

业务人员面对一个内网 Web 业务平台，需要把它讲清楚——有哪些页面、怎么跳转、有哪些组件、业务流程怎么走、操作触发了什么后台请求、页面状态怎么变。今天要得到这些信息，得分别录屏一次、打开开发者工具抓一次 HAR、再跑一遍自动化采集、再手工截图整理结构，重复劳动且互相割裂。

更麻烦的是两件事：

1. **这些东西最终要交给外部 AI**，而内网平台里到处是 Cookie、Token、账号、手机号、内网 IP，甚至下载链接里带鉴权参数。随手把原始材料发出去，等于泄漏。而只给"整理结论"不给证据，外部 AI 又无法自己核对结论是否成立。
2. **一次人工浏览天然只能看到平台的一部分**。哪些菜单没点、哪些按钮没见过，如果不显式列出来，业务人员会误以为"已经采集完了"。

因此需要的不是"再写一个爬虫"，而是一套工具：**业务人员只正常操作一次平台，程序在后台自动留痕、结束后自动整理脱敏、产出一份外部 AI 能独立读懂并独立复核的结构化档案，同时明确告诉他"还有哪些没采到"。**

## Solution

一套 Node.js + TypeScript + Playwright 受控 Chromium 的采集框架，按"采集阶段 → 整理阶段"两段式交付：

1. **一键启动**：业务人员双击 `start.cmd`（或 `npm start`，`--url` 传目标），程序打开受控浏览器、创建本次 Session 的 run 目录、自动开启全部记录通道；业务人员在其中**像平时一样人工操作**，采集器只观察、不接管输入、不改动原页面行为。
2. **后台多路留痕**：操作事件、网络请求与响应、页面状态快照（截图 + 语义结构树）、连续录屏、Console 与浏览器状态、下载行为，全部汇入**单条统一时间线**（全局 seq），大负载外置 `blobs/`。
3. **高危秘密源头阻断**：密码 / Authorization / Cookie / Token / API Key 等高危秘密在**写盘之前**就只落不可逆指纹，原值永不落盘（含 A 类 raw）。
4. **收尾即出包**：点悬浮「结束采集」（或关最后窗 / 终端回车）→ 自动依次跑整理、脱敏、出包三个独立子进程，中途崩溃产降级档案而非废档。
5. **两份档案**：A 类 `raw/`（原始证据、仅内网留存、不外发）+ B 类 `analysis/`（脱敏、AI 可读、外发包自包含——用 `analysis/` 单独拷走也能独立复核每一条结论）。
6. **可勾选的验收**：附一套 `verify:v1` 机器核验入口 + 一份十一条人工核验清单，把"能不能用"变成可以逐条打勾的事实。

**已由 Vertical Slice 实证成立的机制**：注入式操作捕获、多通道统一时间线、脱敏四档与 capture-time 阻断、语义结构树、关联模型、整理五模块、覆盖与补漏、证据包自包含、下载记录、结果态保护、一键编排与崩溃兜底。本 Spec 的任务是把这些机制变成生产代码，**不是重新设计它们**。

---

## User Stories

### A. 业务人员（操作者）

1. 作为业务人员，我想要双击一个入口就开始采集，这样我不需要理解 Playwright、也不需要分别启动多个工具。
2. 作为业务人员，我想要用 `--url` 指定要采的平台地址，这样同一个采集器能用于不同系统。
3. 作为业务人员，我想要在受控浏览器里像平时一样正常登录、点菜单、填表单、查询、开弹窗、切 Tab、下载文件，这样我的操作习惯不需要为采集而改变。
4. 作为业务人员，我想要采集器完全不接管我的鼠标键盘输入（不自动点击、不自动填表、不自动提交），这样它不会改变平台的真实行为，也不会破坏我的业务数据。
5. 作为业务人员，我想要采集过程安静地在后台进行、不弹出打扰式的窗口或对话框，这样我能专注做业务。
6. 作为业务人员，我想要在右下角有一个可拖拽收纳的悬浮控件，这样它不遮挡页面内容，但我随时能找到它。
7. 作为业务人员，我想要在觉得某一屏特别重要时点一下「手动保存」，这样这一屏被明确标记并强制截图留档。
8. 作为业务人员，我想要在重要节点写一句业务备注（例如"这是预警制作完成后的状态"），这样这句说明会和当时的页面状态绑定在一起，供日后理解。
9. 作为业务人员，我想要通过点悬浮「结束采集」、关掉最后一个浏览器窗口、或在终端按回车这三种方式之一结束采集，这样不管我当时怎么收手都能正常收尾。
10. 作为业务人员，我想要结束之后整理和出包全自动完成、不需要我再点任何东西，这样我一次操作就拿到结果。
11. 作为业务人员，我想要结束时终端用中文分步告诉我"正在整理""正在脱敏""正在打包"，并自动帮我打开产出文件夹，这样我知道发生了什么、东西在哪。
12. 作为业务人员，我想要看到本次采集的体积/耗时概况，这样我能判断长时间会话的量级是否可接受。
13. 作为业务人员，我想要在采集标准档（含视频）和轻量档（不含视频）之间选择，这样短会话可以要全量、超长会话可以控制体积。
14. 作为业务人员，我想要采集过程中如果某个通道降级或超限，程序提醒我而不是偷偷停掉或偷偷丢数据，这样"原始采集优先完整"这条底线不被违反。
15. 作为业务人员，我想要在采集多个平台页面（多标签/多窗口）时各行记录归属不串页，这样档案不会张冠李戴。
16. 作为业务人员，我想要采集工具自身的悬浮控件不出现在"我点过的控件"名单里，这样覆盖报告不会把工具当成业务功能。

### B. 外部 AI 读档方（消费 `analysis/`）

17. 作为外部 AI，我想要只打开一个 `analysis/index.json` 就得到平台概览、页面清单、流程清单、接口表、覆盖报告与证据入口，这样我不需要先猜目录结构。
18. 作为外部 AI，我想要 `analysis/` 自成一体——被单独拷到一台没有 `raw/` 的机器上仍能回答全部问题，这样我不必要求对方交出原始数据。
19. 作为外部 AI，我想要每一条结论（页面/流程/接口/关联）都带可打开的证据指针，而不是指向一个我访问不到的路径，这样我能独立复核而不是只能选择相信。
20. 作为外部 AI，我想要证据指针两跳以内就能读到原文，这样复核成本可接受。
21. 作为外部 AI，我想要知道"用户访问了哪些页面、顺序是什么"，这样我能还原业务路径。
22. 作为外部 AI，我想要知道"用户点击了哪些控件、控件上的文字是什么、在页面什么位置"，这样我能理解功能入口。
23. 作为外部 AI，我想要看到每个页面状态的截图，这样我能对页面的视觉形态有直接认知。
24. 作为外部 AI，我想要读到页面的语义结构树（区域/按钮/表格/输入框/菜单/主要文字/相邻关系），这样我在不看图的情况下也能判断页面用途。
25. 作为外部 AI，我想要知道页面里出现的弹窗、菜单、折叠面板、Tab、下拉变更等状态，这样我能理解动态交互。
26. 作为外部 AI，我想要知道每次后台交互的方法、地址、状态码、耗时，这样我能梳理接口面。
27. 作为外部 AI，我想要接口按路径归一分组、参数只给键名不给值，这样我既能看清接口族又不会读到不该读的字段值。
28. 作为外部 AI，我想要**不要把接口用途当成确定结论喂给我**——只给"候选因果"分级（URL 证据 / 窗口唯一 / 多候选并列 / 时间邻近），这样我不会被臆测误导。
29. 作为外部 AI，我想要明确区分"硬证据"与"只是时间上挨得近"，这样我知道每条关联的可信度。
30. 作为外部 AI，我想要在"提交了但没拍到结果态"时被明确告知，而不是被假装成链路完整，这样我不会基于缺失证据下结论。
31. 作为外部 AI，我想要拿到覆盖报告——哪些菜单见过没点、哪些按钮出现没按、哪些入口根本没探索，这样我能判断这份档案的完备程度。
32. 作为外部 AI，我想要明确知道"页面上根本不存在的功能发现不了"这类盲区声明，这样我不会把"未发现"误读成"不存在"。
33. 作为外部 AI，我想要下载行为有独立记录（文件名、大小、来源、触发它的点击、对应的请求、成败），这样我能理解"导出"这类操作，同时在默认情况下拿不到下载文件内容本身。

### C. 安全 / 合规负责人

34. 作为安全负责人，我想要密码、Authorization、Cookie、Set-Cookie、Session Secret、Token、API Key、明确 Secret 在**采集期写盘之前**就只剩不可逆指纹与形态标签，这样即使有人误拷、误同步、误备份 raw 目录也不会泄漏凭据。
35. 作为安全负责人，我想要"同值同指纹"——同一个凭证在不同请求、不同介质里指纹一致，这样我能保留"这是同一个凭证"的关联信息而不需要明文。
36. 作为安全负责人，我想要对 raw 与外发包各自做一次全量字节扫描，证明高危秘密原值命中数为 0，这样"零明文"是被断言的事实而不是承诺。
37. 作为安全负责人，我想要普通业务字段（订单号、人名、金额）在 raw 中依然保留，这样我能反证"没有因为过度拦截而把业务数据也毁了"。
38. 作为安全负责人，我想要 B 类外发包对全部敏感字段走四档动作（删除 / 类型占位符 / 哈希指纹 / 掩码），且掩码保留类型形状（`138****0000`、`192.168.*.*`），这样脱敏后仍能读懂平台结构。
39. 作为安全负责人，我想要每次运行实际生效的脱敏规则集落盘成快照，这样离开代码库也能知道这份档案当初按什么规则处理的。
40. 作为安全负责人，我想要一本脱敏台账，记录"哪条被处理了、按哪条规则、在什么位置、指纹是什么"，且台账本身不含原值，这样审计可核对但不可逆。
41. 作为安全负责人，我想要截图与视频**不做自动模糊**、而是生成一份"外传前人工复核清单"列出含敏感证据的图/视频与命中上下文，这样我在外发前能逐张过目确认。
42. 作为安全负责人，我想要外发包内每个视觉引用都能在复核清单里被定位到，这样复核不会漏项。
43. 作为安全负责人，我想要外发包里不残留任何指向内网 raw 的路径字面量或宿主绝对路径，这样包本身不泄漏内部目录结构。
44. 作为安全负责人，我想要非秘密键（业务缓存等）在浏览器状态记录里只留键名/类型/长度而不落值，这样档案不会被 MB 级业务缓存撑爆。
45. 作为安全负责人，我想要 Console 记录有分级与配额（error/warn 全留、其余采样、单条截断），这样既不漏错误信号也不会被话痨日志淹没。

### D. 开发 Agent / 维护者（实现本 Spec）

46. 作为开发 Agent，我想要一份冻结值总表（相似度阈值、身份阈值、静默窗口、归因窗口、护栏上限、配额），这样我实现时不需要自己发明数字。
47. 作为开发 Agent，我想要所有可调参数集中在一个配置文件、并把本次生效值写进 manifest，这样参数可以补样复算、可以在不重新设计的前提下校准。
48. 作为开发 Agent，我想要 A 类只被 capture 写、B 类只被 organize 从 A 派生且不回写 raw，这样"采集与整理分离"是可执行的约束而不是口号。
49. 作为开发 Agent，我想要整理阶段对同一份 raw 反复运行产出字节一致的结论，这样我可以用哈希核验"结论有没有变"。
50. 作为开发 Agent，我想要采集崩了 raw 仍可解析、整理崩了 raw 不受影响、三步各自可独立重跑，这样长会话不会因为一处失败而全废。
51. 作为开发 Agent，我想要时间线 append-only、被强杀留下的半截行被原样隔离保留（字节零丢失）并在元数据里如实标注，这样崩溃恢复不会丢数据也不会撒谎。
52. 作为开发 Agent，我想要启动时能扫描并补封口未正常结束的 run，并如实标注"这是补写的、不是采集进程原笔"，这样档案的可信度边界是清晰的。
53. 作为开发 Agent，我想要顶层 frame 才渲染悬浮控件、但事件监听覆盖所有 frame，这样含 iframe 的页面不会出现多个采集控件，而 iframe 内的点击照样被记录。
54. 作为开发 Agent，我想要快照/截图只针对活动页（后台页默认不拍不录，全拍为可选开关），这样多标签场景的体积与归属都可控。
55. 作为开发 Agent，我想要一套统一的注入/传输通道（CDP binding 优先、fetch 回退），这样 CSP 严格站点上悬浮控件与事件出口仍有兜底。
56. 作为开发 Agent，我想要把语义层（记什么）与传输层（怎么送出来）分离，这样传输通道替换不影响记录语义。

### E. 验收人 / 项目负责人（HITL）

57. 作为验收人，我想要一个总入口 `verify:v1 -- <runId>` 跑出机器事实（档案完整性、零明文、证据可达、抽样清单），这样体力活先做完。
58. 作为验收人，我想要脚本**只出事实、不下结论**——截图目视、结构树盲读、关联链路抽验、覆盖抽验必须由人判断，这样验收不会被"脚本都绿了"糊弄。
59. 作为验收人，我想要每条判据都写明"操作 / 检查对象 / 通过判据 / 产物位置"，并带失败回指到具体定案部位，这样不过的时候我知道该退回去修哪里。
60. 作为验收人，我想要允许"降级通过"这一档——只要缺口被如实标注且写明去向（例如"提交后没拍到结果页"），这样我不会为了好看的报告而逼实现方假装完整。
61. 作为验收人，我想要通过线明确为"0 条 FAIL，DEGRADED ≤3 条且每条写明缺口与去向"，这样 V1 达不达标有一个不含糊的判定。
62. 作为验收人，我想要一次核验的成本压到"人工只操作一次平台"，这样验收可持续、可重复。
63. 作为项目负责人，我想要 V1 明确不发展通用爬虫 / RPA / AI 自动操作业务 / 完整 API 逆向 / 自动重建前端 / 数字孪生，这样范围不会失控。
64. 作为项目负责人，我想要内网真实业务站点的适配与最终验证作为独立后续任务另起 effort，这样 V1 专注于通用框架能力。

---

## Implementation Decisions

> 以下决策**全部来自已 resolve 的工单 Answer 与 Accepted ADR**。凡是原型（prototype）的产物只作决策证据，不默认等同生产实现；凡是本 Spec 新给出的取舍，均标注「Spec 取舍」并说明依据来源。

### 0. 契约的权威顺序与冲突处置

- **权威顺序**：`docs/schema-v0.1.md`（F1–F7 冻结）> `docs/adr/`（Accepted）> `CONTEXT.md` glossary > `docs/v1-acceptance-checklist.md` > 工单 Answer > 原型。
- **原型与文档冲突时，文档（冻结契约）为准**；若需偏离冻结契约，必须走 ADR 修订，不得在实现中静默改写。
- 本 Spec 识别出 **2 处原型与冻结文档的真实结构性分歧**（见 §F「已知冲突登记」），已按上表取向给出「doc-of-record」实现口径，并保留为用户待确认项。

### 1. 工程形态与进程模型

- **技术底座**：Node.js + TypeScript + Playwright 受控 Chromium（headful、持久化用户目录）。用户在其中人工操作，程序后台留痕。
- **启动形态**：`npm start` + 薄 `start.cmd`（双击可用）。「双击免安装 exe 打包」**不在 V1 范围**（用户已裁定降级）。
- **编排进程 + 三个独立子进程**（21 定案）：编排进程依次拉起 ① 采集子进程 ② 整理子进程 ③ 出包子进程。选独立进程而非同进程内联的理由是**崩溃隔离**（采集崩则 raw 已落盘仍可整理；整理崩则 raw 不受影响）+ **各步可独立重跑补救**。
- **幂等 = 字节级**（21 定案，方案甲）：B 类 `index.json` 的 `generatedAt` 由原始时间线最大时间戳**确定性推导**，冻结键名保留并**并列新增** `rawCompletedAt` 取同值（additive）；真实整理时刻只记 manifest 过程段。接线层补写行的 `repairedAt` 不参与推导。
- **参数集中**（20 定案）：11 个参数集中在 `config/params.json`，运行期可覆盖；每个 run 实际生效值 + `source: default/override` + `schemaVersion` 落 `manifest.params`。
- **输出根**：可配置，默认 `out/`；一次 Session = 一个 `run-<UTC紧凑>-<4hex>` 目录，内含 `raw/`（A 类）+ `analysis/`（B 类）+ 根 `manifest.json`。

### 2. 采集侧（capture）

**2.1 注入与传输**

- 操作捕获主通道 = 注入式 DOM 监听（`context.addInitScript`，全 page / 全 frame），**不接管输入**（不自动点击/填表/提交）。
- **语义层与传输层分离**：V1 传输层走 **CDP `Runtime.addBinding`（bridge）优先，fetch collector 回退**（CSP 严格站点兜底）。
- **顶层 frame 门禁**（17 定案）：悬浮控件仅在 `window === window.top` 渲染；**事件监听保持全 frame 注入**。
- 注入脚本必须对 DOM 访问做延迟保护（`document-start` 时 `head/body/documentElement` 可能为 null）。

**2.2 操作事件（`action.*`，F4 冻结，12 个 kind）**

`action.click` / `action.contextmenu` / `action.input` / `action.change` / `action.submit` / `action.focus` / `action.key` / `action.paste` / `action.nav` / `action.route` / `action.page-open` / `action.page-close`；外加 05 定案的 `action.note`（业务备注）。

- 记录语义 = "用户做了什么业务操作"，不是鼠标坐标；保留操作对象的可见文字 / 控件类型 / 页面位置 / 页面地址 / 时间 / 前后状态关系。
- 降噪（01 F3/F5/F6）：`isTrusted` 判定、空值不落、修饰键处理；paste 只记 `valueLen` 不记内容。
- **匿名/无 name 控件**（F7）：以 `target.path` 定位补录。
- `action.input.value`：A 类 4000 截断 + 密码掩码 + 空值不落；B 类全量过脱敏规则（10 定案）。

**2.3 网络（`net.*`，F5 冻结）**

- 主通道 = Playwright 高层事件（`request` / `response` / `requestfinished`）；增强 = raw CDP Network 会话（body 缓存、WS 帧级时间戳、SSE）。
- body 白名单 = `xhr` / `fetch` / `eventsource` / `document`；逐请求上限 10MB、会话软配额 200MB（提醒不强制丢）；`requestfinished` 后异步读盘。
- **`net.response` 在 `requestfinished` 时落行并含完整 `timing{start, requestStart, responseStart, responseEnd}`**（08 F7 additive 澄清：`request` 事件时刻 `timing()` 不可得，startTime=−1 实证）。
- WS 走 CDP `webSocket*` 事件 → `net.ws.open/frame/close`，**帧级时间线并列 + `src` 标注，不做 payload 语义关联**。
- `byActionSeq`：capture 期写在操作行之后产生的事件行上的「最近操作」**到达序线索**，非因果断言。
- **注入 patch 不作主通道**（只观察不改动）。

**2.4 快照触发与限流（`snap.mark`，06 定案）**

- 四触发机制：`nav` / `dom-change`（含 dialog/menu/expand/tab/dropdown/edit 开合语义）/ `submit-before` / `route`。
- **important 旁路**：重要态（manual-save / submit-before / menu-open / dialog-open / expand-* / route path 变化等）不受相似度去重与 min-interval 约束。
- 稳定判据 = 双静默窗口（`QUIET_SIG_MS=800` + `QUIET_ANY_MS=300`）+ longtask + 网络在途 + readyState + `MAX_WAIT_MS` 硬上限兜底。**rAF 帧数不可作忙碌判据。** `stable 0 = 从未发生` 记 null。
- SPA 路由：path 变化 = important；query 记录；hash 不触发。基准重置点在 `domcontentloaded`（修复 pushState 竞态）。
- 去重 = 结构指纹相似度 ≥ `SIM_THRESHOLD=0.92`（冻结）且非 important → 跳过建立快照（**决策留痕**）。
- 限流 = `MIN_INTERVAL_MS=2000` 仅约束 generic 自动快照。

**2.5 结果态快照保护（19 定案，additive，三层）**

叠加在 06 冻结逻辑之外，**不改 `SIM_THRESHOLD=0.92` / min-interval 冻结值**：

1. **触发**：`snap.mark.why` 新增 `after-response`（白名单响应结束点挂"待观察"，页面稳定后经 no-change 前置门才建快照）；`submit-before` 后 `SUBMIT_GRACE_MS=5000` 宽限内免 min-interval（专修"快返回结果被吞"）。
2. **去重**：值指纹 `valueFp`（表格/列表文本指纹）任何值变化即 bypass 06 的 dup 判定（救回"值变化型更新 sim 0.92–0.96 被判重丢弃"难例）；随决策落盘 `valueFp` / `valueChanged` / `vSim`。
3. **限流兜底三件套**：`same-value`（相邻同值合并）/ `result-merge`（结果态短间隔合并 `RESULT_MIN_GAP_MS=1000`）/ `result-cap`（`RESULT_CAP_PER_MIN=15`）。
4. 新快照行携带 `bySubmitSeq`（submit 到达序标注，additive，供 09 M3 消费）。

**2.6 结构序列化（`struct-v0.1`，07 定案，仅 additive）**

- **语义树单留**，DOM 不默认落盘（`--also-dom` 仅对比开关）。
- 节点三重定位：`ref`（树内短 id）/ `path`（CSS 短路径，可 `querySelector` 回环）/ `bbox`（视口坐标）。
- `kids` 按文档序混排 `{t}` 文本块与节点（相邻关系即顺序）。
- **冻结护栏**：`maxNodes=1200` / `maxDepth=24` / 表格前 3 行 × 6 列 / 列表前 5 项 / 单文本块 4000；触达预算置 `budgetHit`（读档方须能感知截断）。
- 剪枝规则：仅 `display:none` 剪枝，其余容器 FLATTEN 透传。
- **iframe**：同源内嵌；跨域由 Node 侧 `page.frames()` 独立成树放入顶层 `frames[]`，经 `frameRef` 关联。
- **canvas/svg 降级标注**：记 `w/h/fallback` + `note` 指向同 snap 截图；画布型页面语义近零为 **V1 已接受上限**，截图互补为必需品。
- JSON 明文落盘，gzip 不默认启用。

**2.7 视觉与视频（03 定案）**

- 主通道 = `page.screencast`（自带 ffmpeg 编 WebM/VP8），**`stop()` 分段落盘**（规避 `recordVideo` 的 close 才 flush 缺陷）。
- 档位 = 1280×720 / quality 80。不取 raw CDP / gdigrab。
- `video.seg` 注册行入时间线（`seg` / `path` / `startMs` / `endMs` / `size`），`.webm` 外置 `blobs/video/`。
- longPage（≥16384px）分块低频补拍，连续视觉由视频兜底。

**2.8 Console 与浏览器状态（16 定案，V1 纳入）**

- **`console.entry`**：V1 只开 `page.on('console')` + `pageerror` **单通道**（CDP Runtime/Log 双开≈体积翻倍）。档位：error/warn 全留；log/info/debug 采样 + 会话总量配额 **1–2MB**（超则丢弃/降采样并记降级码）；单条 ≤4KB 截断；参数序列化深度 ≤3。字段：`level` / `text` / `argsPreview` / `url` / `location{line,col}`。
- **`storage.snapshot`**：时点 = **随快照采**；形态 = **只记键名 + 值类型 + 长度**；秘密键 capture 期只落 `sha256:前8` 指纹 / `<password>` 占位符；**非秘密键不落值**。
- **`storage.cookies`**：走 CDP `Network.getCookies`（HttpOnly 唯一通道）；字段含 `name/value(指纹)/domain/path/httpOnly/secure/sameSite/expires`。
- 与 13 网络层 Cookie 拦截 = **双来源合并去重**。

**2.9 下载记录（`download.record`，15 定案）**

- 单 kind + `state` 字段承载生命周期（started/finished/canceled/failed/interrupted）。
- 必记：`downloadId` / `url`（已 capture-time 阻断）/ `suggestedFilename`（A 类原值）+ `suggestedFilenameRedacted`（B 类掩码）/ `sourceType`（content-disposition / a-download-blob / form-submit / token-url）/ `triggerSeq`（byActionSeq 到达序）/ `requestSeq`（blob 下载为 null）/ `size` / `sha256` / `magicBytes` / `textHeadSample` / `savedPath` / `error` / `stage`。
- **文件保存策略**（用户拍板）：默认 A = 校验和 + 嗅探（sha256 + 前 16 字节魔数 + 文本头部 ≤256B 采样，不存完整文件）；B = 完整落盘白名单（≤5MB 文本 csv/json/xml，会话聚合 ≤50MB）；C = 采样截断兜底（≥50MB 存前 ≤1MB）。
- 可观测性 = `page`/`context` 的 `on('download')`；「另存为」系统对话框为工具固有限制，如实记录。
- **外发默认**：下载文件**内容**不进证据包，只留元数据；≤5MB 非敏感文本白名单可选（须过 10 规则 + 14 判据）。
- 下载请求有 `net.request` + `net.response` 但**无 `net.requestfinished`**（body 被导为文件）；blob 下载无网络请求。

**2.10 capture-time 高危秘密阻断（ADR-0002 + 13，与 export-time 严格分离）**

- **拦截点** = capture writer **写盘前**改写自身落盘的数据形态（三个写盘点：`request` 的 headers/url/postData、`response` 头含 Set-Cookie、`requestfinished` 后 body 落盘前）。**不改浏览器实际请求、不需 CDP 拦截。**
- **命中判据三层 OR**：高危头名 × 高置信值形态（JWT/Bearer/AKIA/私钥块/key=value）× URL/JSON/storage 键名。规则子集复用 10 的 rules，调用时机提前。
- **落盘形态 = `sha256:前8` 指纹 + 形态标签**（如 `bearer:sha256:…` / `cookie:sha256:…`），同值同指纹；密码走 `<password>` 占位符。
- `body` 扫描上限 **128KB**（超限跳过全量扫描，已知高危 MIME 仍扫）。
- 请求侧 Cookie 走 `context.cookies()` 补捕获（Playwright `request.headers()` 不暴露自动附加 Cookie）。
- **截图/视频不适用 capture-time**（像素栅格无可拦值）→ 人工复核清单 + capture 侧只产精准指针。
- 已登记缺口（16 发现）：storage 通道 password 键漏拦（KR10 jsonKey 靶向未进 storageKey 索引）→ **V1 必修**。

**2.11 多标签 / 多窗口 / 多 frame（17 定案）**

- 时间线行按 `page.url` + `pageId` **各行归属不串页**；`page-open` / `page-close`（含 opener 关系）为归属锚点。
- **快照/截图/视频只拍活动页**（后台页默认不拍不录，「全拍」为可选开关）。
- `window.open` 业务弹窗 = 独立 page 生命周期；页内模态 = `dialog.open`/`dialog.close`（两种 kind 不互误）。
- 结束语义（05 维持）：关**最后**一个窗才 seal；中间窗只记 `page-close`。

**2.12 体积与降级（18 定案）**

- **拍板口径 = 软上限提醒 + 人工决策，不自动停 / 不自动丢**（唯一例外：`console.quota` 沿用 16 丢弃口径）。
- 配额：视频单段 **300MB**（`stop()` 轮转）；视频会话 **2GiB 软上限**；body 会话 **200MB 软配额**；长图单张提醒 10MB；视口图提醒 5MB；net 元数据提醒 50MB。
- **磁盘水位不做自动分级降级**（写满风险由崩溃安全网兜底）。
- 启动档位 = **标准档**（视频开 1280×720 q80 + 全通道）与**轻量档**（视频关 / 长图关 / body 50MB）。
- **`manifest.degrade[]`** 命名空间 `capture.degrade`，**14 码**：`disk.low-water` / `video.seg-full` / `video.quota-exceeded` / `video.encoder-fail` / `body.cap-10mb` / `body.evicted` / `body.session-quota` / `snap.long-oversize` / `snap.viewport-oversize` / `struct.budget-hit` / `net.quota` / `console.quota` / `session.crash-recovered` / `session.seal-repaired`。每条 `{code, atSeq?, reason, recoveredAt?, action}`。
- `session.*` 两码记录事件于 `degrade[]`，**不重写** 21 的 `capture.status` / `sealReason` 字段值。

**2.13 统一时钟（F6 冻结）**

- 单一 **epoch 毫秒主轴**（信封 `ts`）；行内保留原始刻度 `tCDP{mono,wall}` / `tPerf`。
- 页面级 timeOrigin 校准 **V1 必做**：每 page `addInitScript` 早捕 + Node 侧首步 `evaluate` 同步一次，样本写 `raw/meta/clock.json`。
- **禁止**用 `recv`（Node 到达时刻）代替事件自带时钟做精确关联。

**2.14 时间线与崩溃安全（F2 冻结 + 21 定案）**

- 单 writer 串行 append → 全局唯一 `seq`；大负载一律 `blobs/` 外置（行内只给 `ref`）；主文件超 **128MB** 滚动 `timeline-000001.ndjson → …`，seq 跨片连续不重置。
- **三道安全网**：append-only 时间线（强杀后全行可解析）+ 撕裂尾行**原样隔离**（字节零丢失 + `meta.integrity`）+ 启动扫描补封口（`reason=seal-repaired-crash`，如实标注"非采集进程原笔"，manifest 的 `capture.status`/`sealReason` 同步纠正）。
- **finalize**：flush 未发事件 → 写 `meta.seal` 末行（含 reason 与 count）→ 关闭 context → 退出。

### 3. 整理侧（organize，09 定案）

- **只读 raw、写 analysis**；organize 管线本体对 raw 保持只读。
- **M1 跨时间去重/瘦身**：`IDENT_TH=0.92`（冻结）身份组 + 三重保护（important 永不 slim / `dialogOpen` 异态 sim=0 / 身份归属按 `snap.mark` 的 `page.url`、内容滞后件带 `staleContent` 注记）；瘦身 = B 类不展开成员详情、**不删任何 A 类数据**。
- **M2 页面归类四类判据**：dialog 硬信号 / home 双判据一致（分歧**并列不硬选**）/ module（前进出边 ≥2）/ detail（入边 1 出边 0）；转移边区分前进/回归；URL 归一仅辅助。
- **M3 流程**：`page-open ∪ gap` 切片、身份变化 = 步；提交后身份未变 → `resultUnobserved` 显式暴露；**23 additive 反证扩展**：仅对已标 1 的 submit 步评估证据，命中置 0 并附 `step.resultEvidence`——
  - 主证据 = `snap.result.bySubmitSeq === 本 submit.seq`（无窗全段，实测最迟 11386ms）；
  - 辅证据 = `why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0`（上界 = 下一 submit.ts，**显式排除 submit-before**）；
  - 只信时间线实际证据，不信 run 标记自报。
- **M4 接口**：path 归一（`{n}` / `{uuid}` / `{hash}`）+ 参数只记键名 + 全档归因复用 08 + 序列化键黑名单内建自检（§7.5 不臆测接口用途）。
- **M5 B 类布局 = 七清单**：`index.json`（唯一入口）+ `pages.json` / `flows.json` / `endpoints.json` / `correlation.json` / `snapshots.json` / `coverage.json` + **证据包**，每条目带 `evidence` seq。
- **覆盖报告扩展**（11 定案，additive）：`discovery[]` 元素级发现条目 + `reportView` **七类**视图 + `runs[]` 会话链（双层粒度：run 内页面身份级 / 报告站点级 rollup；**`name` 不进匹配键**）。
  - **01/07 路径归一规则**（V1 实现侧统一）：01 `target.path` 子先父后 ` < ` 分隔带 class；07 `struct.path` 父先子后 `>` 分隔；对齐前统一为「反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class」。
  - **五级对齐链**：exact-path → ancestor-path（区域级点击归最近交互祖先）→ name 精确 → 末段 id 感知宽松 → 跨页 path+name 兜底；未命中如实记 `unmatched`（`element-not-in-any-snap` / `region-click-no-interactive-ancestor`）。
  - **补漏** = 新 runId 照常全量采集（采集器无特殊"补漏模式"）；合并只在报告视图层，原始档案**不物理合并**；五类转移 `already-interacted` / `promoted-by-gap-fill` / `new-in-delta-and-interacted` / `new-in-delta-discovered-only` / `still-uncovered`。
- **脱敏（10 定案，export-time）**：四档动作 **drop / placeholder / hash / mask**；介质矩阵 = 文本类介质（net header/url/body、struct、action、console、storage、`--also-dom` 的 HTML）全部自动脱敏，**截图/视频走外传前人工复核清单**；规则三件套 = 内置默认库 + 用户覆盖文件 + **run 规则快照必落盘**；脱敏日志三方对应（A 原文 seq ↔ B 脱敏值 ↔ 日志 where+指纹，**日志不含原值**）。
- **证据包（ADR-0003 + 14 定案）**：B 类自包含；`evidence` **双写**——保留 `evidence:[seq]`（内网溯源）+ 新增 `evidencePack:["evidence/<file>#<seq>",…]`（外发必达，两跳以内）；顶层 `index.json` 加 `selfContained:true` + `entries.evidence` + `redaction.sourceNote`（诚实标注，禁止静默覆盖）；证据包内部按类型分文件 + seq 索引（actions / network / page-states / structs / screenshots 必选，body 摘要 / WS / 下载 / 视频引用按需）；**整包软上限 50MB**。

### 4. 出包侧（export，21 定案）

- **外发四件套**：`manifest` + 七清单 + 证据包 + `verify-report`（**FAIL 也如实进包**）。
- **打包前三重保险**：index / evidence 归一化 + manifest 路径字面量清洗。
- **凡进包文字一律不含 A 类 raw 路径字面量，也不含宿主绝对路径**。
- 产出 `.zip`（tar.gz 可选）。
- 出包结束自动打开产出文件夹；中文分步提示。

### 5. 验收 harness（12 定案，V1 编码期落地）

- **总入口** `npm run verify:v1 -- <runId>`：依次跑四子命令，汇总为 `<runId>/verification-report.md`（逐条勾选表 + 备注栏 + 结论）。
- `verify:archive`：档案完整性（目录结构、首行 `meta.session`、seq 单调、`ref` 可达、manifest 必备字段与降级声明）。
- `verify:sensitive`（**双轨**）：① B 类全量文本过 `rules.json`，原值命中 = 0；② `raw/` 全量字节扫高危秘密原值，命中 = 0。
- `verify:evidence`：把 `analysis/` 拷到无 raw 环境，逐条验证七清单 `evidence` 在包内可达，悬空 = 0。
- `verify:sample`：导出待人工判断的抽样清单（截图 / struct / 关联链路 / 覆盖条目）。
- `verify:report`：汇总机器结果 + 人工勾选 → 最终结论（PASS / DEGRADED / FAIL 计数）。
- **脚本只出事实，不下结论**；截图目视 / struct 盲读 / 链路抽验 / 覆盖抽验**必须由人判断**。
- 测试集按 10 Q5「合成 fixture 双轨」重建（假值 `DEMO_*` 注入 + 真实 run 复核），**不新采公开站、不引入真实凭证**。

### 6. V1 必修项（Ticket 22 major carry-over，回指既有工单，不新开票）

1. **覆盖报告质量（回指 11，连带 01/07 路径归一）**：`buttons.appearedNotClicked` / `unexploredEntries` 会把实际点过的控件又列为"出现未点击"（与同文件 `buttons.clicked` 自相矛盾）；`dialogsOpened` 误列页面元素而非弹窗名；`menus` / `links` 空壳（div 型菜单未被识别）。**属验收清单 §2.11 判据② 的"误报"方向，V1 必须修。**
2. **flows 步骤-动作归属错位（回指 09）**：`STEP_ACTION_BACK_MS=60000` 动作窗把登录动作罩进下一步（step1 登录页 `actions={}`）。
3. **悬浮控件文字对比度（回指 05）**：白字落近白底（对比度 1.07:1），根因 = 注入 UI 未声明 `color`、被宿主 `button{color:#fff}` 覆盖。
4. **A9 真人门禁偏弱（回指 22 自身）**：真人身份目前靠时间线行为特征佐证，manifest 三字段可被 headful 手停的机器 run 伪造 → V1 升级为真门禁（如非 demo 驱动的显式运行模式标记）。
5. **storage 通道 KR10 缺口（回指 13 + 16）**：password 键漏拦，须接入 capture-time 管线。
6. **`snapshotId` 与落盘文件编号 ±1 错位（回指 19）**：画面正确、编号口径需在 V1 核对统一。
7. **`net.sse.msg` 帧级记录未实现**（02/08 冻结 kind 表已含该 kind）：V1 按 02 通道实现。
8. **19 白名单未含 `document` 型提交**：辅靶场 `resultUnobserved=1` 即此边界 → V1 纳入评估。
9. **`struct-v0.1` legend 释义**（07 遗留）：`fallback` / `overVisit` / `table.header=[]` 等约定须有释义文件，否则直接拉低盲读成绩。
10. **网络层对「已配对 download 的 `ERR_ABORTED`」缺语义标注**：V1 可标注 `expectedDownload`。

### 7. 冻结值总表（实现期不得自行变更；变更走 ADR）

| 组 | 参数 | 值 | 出处 |
|---|---|---|---|
| 快照 | `QUIET_SIG_MS` | 800 | 06 / 20 |
| 快照 | `QUIET_ANY_MS` | 300 | 06 / 20 |
| 快照 | `MIN_INTERVAL_MS` | 2000 | 06 / 20 |
| 快照 | `MAX_WAIT_MS` | **8000**（探索区间 5000–8000） | ADR-0004 |
| 快照 | `SIM_THRESHOLD` | 0.92 | 06 |
| 结果态 | `SUBMIT_GRACE_MS` | 5000 | 19 |
| 结果态 | `RESULT_MIN_GAP_MS` | 1000 | 19 |
| 结果态 | `RESULT_CAP_PER_MIN` | 15 | 19 |
| 整理 | `IDENT_TH` | 0.92 | 09 / 20 |
| 整理 | `FLOW_GAP_MS` | 300000 | 09 / 20 |
| 整理 | `ENTER_NEAR_MS` | 10000 | 09 / 20 |
| 整理 | `STEP_ACTION_BACK_MS` | 60000 | 09 / 20 |
| 归因 | `PRE_MS` | 150 | 08 / 20 |
| 归因 | `POST_MS` | 1500 | 08 / 20 |
| 归因 | `TIME_ADJACENCY` | 300ms | 08 |
| 结构 | `maxNodes` / `maxDepth` | 1200 / 24 | 07 |
| 结构 | 表格 / 列表采样 | 前 3×6 / 前 5 | 07 |
| 结构 | 单文本块 | 4000 | 07 |
| 网络 | 单请求 body 上限 | 10MB | 02 |
| 网络 | 会话 body 软配额 | 200MB | 18 |
| 阻断 | body 扫描上限 | 128KB | 13 |
| 视频 | 单段 / 会话软上限 | 300MB / 2GiB | 18 |
| 视频 | 档位 | 1280×720 q80 | 03 |
| Console | 会话配额 / 单条 / 深度 | 1–2MB / 4KB / 3 | 16 |
| 下载 | 白名单落盘 / 采样兜底 | ≤5MB（会话 ≤50MB）/ ≥50MB 存 ≤1MB | 15 |
| 证据包 | 整包软上限 | 50MB | 14 |
| 时间线 | 滚动分片 | 128MB | 04 |
| 输入值 | A 类截断 | 4000 | 01 / 10 |

### 8. 已知未验证项（V1 期须实测或如实标注；**不得当作已验证**）

- **`MAX_WAIT_MS` 长会话标定**（8000 为保守上界，V1 首轮真实长会话后可在配置下调，不需再走 ADR）。
- **`{hash}` path 归一** 无真实命中样本。
- **>3s 慢接口** 无压力样本。
- **`FLOW_*` 真实多段长停顿** 缺真实站点数据。
- **跨域 iframe `frames[]/frameRef`**：Vertical Slice 未跑（附带回指 07）。
- **WS / SSE 帧级记录**：Vertical Slice 未在真实 WS/SSE 站点实测（02）。
- **多 run 补漏合并**：SPA 同 URL 多身份下跨 run 键是否碰撞未实证（11）。
- **多标签归属**：Vertical Slice 未跑专用 run（17）。
- **A10 崩溃恢复**：人工 run 为 `N/A`（跳过），证据引自已通过的独立自动化 run；且已知杀点偏早、判据偏弱（21/22）。
- **辅靶场的 P2 盲读未做**（公开站 run 未盲读），「未过拟合本地靶场」这一命题**无盲读证据**。
- **`manifest.params` 与 `manifest.degrade[]` 在 Vertical Slice 中未落**（人工 run manifest 两者皆无）→ V1 必须补齐并纳入核验。
- **23 辅证据路径（`dom-change` + `valueFp.changed>0` 无锚点）本地数据集 0 触发** → V1 补一条合成 fixture 固化（用户拍板）。

---

## Testing Decisions

### 测试接缝（seam）：单一最高接缝——**run 目录产物契约**

**决策（已与用户确认）**：V1 的验收测试只在**一个接缝**上进行——**「一个 run 目录」这条边界**。

- 输入：一份 `raw/`（时间线 + blobs）或一次完整运行；
- 断言对象：`<runId>/analysis/`（七清单 + 脱敏三件 + 证据包）+ `bundle/` + `verify:v1` 的报告；
- 不新增任何"模块内部接缝"。原型阶段的各 fixture 自测（01/06/07/08/09/10/13/14/19/23 的 selftest）**原样保留为回归，不升级为验收接缝**。

理由：这条接缝已经存在且被证明有效——Ticket 22 的 `assert-a1-a12.js`、Ticket 13 的 `assertNoPlaintextSecrets`、Ticket 14 的 `assertEvidenceReachable` 全部只读 run 目录产物、不 require 被测模块。接缝数量最少（理想值 1），与验收清单 §3 的四子命令形态一一对应。

### 什么是好的测试（本 Spec 的口径）

- **只断言外部可观察行为**：给定 `raw/`，`analysis/` 与 `bundle/` 里出现了什么、字节里有没有明文秘密、指针是否可达、覆盖报告是否自相矛盾。**不断言内部函数、不 mock 内部模块、不测私有实现细节。**
- **断言必须可 FAIL**：每个断言必须有真实的失败路径（Ticket 22 审查已确认 A1–A11 均具备可 FAIL 路径；A12 为记录项）。禁止"只打印不判定"的恒真项，禁止 `N/A` 逃逸口（A5 的"无视频即 N/A"已在修复中堵上，V1 保持强制核 `manifest.degrade[]`）。
- **反向用例必须存在**：每条硬断言至少配一个已知会失败的 fixture（14/15/22 均已用该手法，V1 沿用）。
- **元测试**：断言脚本本身要有"防真空"检查（例如 22 的 H 项「raw kind → 包内覆盖」系统性守卫，防"再丢一个 kind"）。

### 被测对象（经单一接缝）

| 断言族 | 断言内容 | 前身（prior art） |
|---|---|---|
| 零明文（双轨） | `raw/` 全量字节 + `analysis/`+`bundle/` 全量字节扫高危秘密原值 = 0 | 13 `assertNoPlaintextSecrets`；22 A1/A2 |
| 反证不过度拦截 | 普通业务字段（订单号 / 人名 / 金额 / 备注）仍在 raw 中 | 22 A11（动态取真实备注，不做 demo 文案硬编码） |
| 证据可达 | 无 raw 环境下七清单 `evidence` 两跳可达，悬空 = 0；`selfContained`、数字 seq 引用、视觉引用覆盖复核清单、无 raw/宿主路径字面量、seq 索引一致、raw kind 覆盖 | 14 `assertEvidenceReachable`；22 A3（A–H 项） |
| 档案完整性 | 首行 `meta.session`、seq 单调、信封齐备、`ref` 可达（shot/struct/body/video）、`meta.seal` 末行且统计自洽 | 04；22 A4/A8 |
| 视频连续性 | 相邻段间隔 ≤1s 且覆盖会话 ≥90%，文件真实存在可播放非零 | 03；22 A5 |
| 下载链路 | 每条下载有 `download.record`、`triggerSeq` 回指点击、`requestSeq` 配对请求、`state` 与事实一致；包内终态一致 | 15；22 A6 |
| 结果态 | 真实有结果的流程步不出现 `resultUnobserved`（或出现时带 `step.resultEvidence`） | 19/23；22 A7 |
| 一键编排 | 结束 → 整理 → 出包全程无手工干预；organize/export 状态一致 | 21；22 A8/A9 |
| 崩溃兜底 | 强杀后时间线全行可解析 + `seal-repaired-crash` + analysis 非空档 | 21；22 A10（**须按 V1 必修 4 升级判据**） |
| 确定性 | 同一份 raw 反复整理，`contentFingerprint` 恒定（字节级幂等） | 21 |
| 双流一致性 | `manifest.params` / `manifest.degrade[]` 存在且与实际配置、降级事件一致 | 18/20（**Vertical Slice 未覆盖，V1 新增**） |
| 覆盖报告自洽 | `reportView` 七类齐备；`interacted` 与 `clicked` 不自相矛盾；`gaps` 每条带原因码；`knownBlindSpots` 非空；浮控件不在名单 | 11；核对清单 §2.11 |

### 人工判断（脚本不得代答，HITL）

1. 截图目视抽样 ≥3 张（起始页 / 一个重要态 / 结束前最后一屏）；
2. `struct-v0.1` 盲读 3 张，零实质偏差；
3. 关联链路抽验 ≥3 条（覆盖 basis 三档与反向 `src` 四类）；
4. 覆盖"发现未交互"抽验 ≥3 项；
5. 外发前截图/视频复核清单逐张过目。

### 端到端回归基线

Ticket 22 的靶场（本地最小模拟业务系统：登录 + SPA + 查询表单 + 值变化表格 + 详情弹窗 + `?token=` 导出下载 + 手风琴）**保留为 V1 回归基线**。纪律不变：**框架不得对靶场硬编码**（不写选择器白名单、不写 URL 特判）。辅靶场（公开站点）保留用于证明通用性。

---

## Out of Scope

1. **内网真实业务站点的适配与测试**：用户明确"框架完成后作为独立后续任务"；届时暴露的新决策（登录方式、下载鉴权、特殊控件）应作为**新 effort 起图**，不并入本 Spec。
2. **双击免安装 exe 打包**：V1 以脚本一键启动为准（`start.cmd` / `npm start`）。
3. **自建模拟系统的产品化**：靶场仅用于验证，**不得**被框架硬编码或作为产品交付物。
4. **《开发计划》§11 明确 V1 不发展**：通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动生成业务需求文档 / 自动重建前端 / 自动生成平台数字孪生。
5. **自动操作平台**：V1 只观察与记录，不自动遍历、不自动点击、不自动提交。
6. **截图/视频自动打码或 OCR 脱敏**：V1 走人工复核清单（HITL 拍板）。
7. **V2 候选（不得在 V1 实现）**：
   - 多 submit 单步粒度 → V2「口径 C（逐 submit 标注）」；
   - 重复帧自动标注（`dialog-close` 与结果态同帧、MD5 相同）—— V1 至多如实记录，不做自动去重；
   - A 类脱敏副本（10 时已裁定不做）。
8. **多 run 原始档案物理合并**：只做报告视图层合并。
9. **`--also-dom`** 仅为对比开关，不是 V1 默认产物。

---

## Further Notes

### A. 已识别的真实冲突（须在 `/to-tickets` 前确认或明确处置）

> 原则：不自行重做产品决策；以下按"冻结文档为准"给出实现口径，但请确认。

**冲突 1（结构性，需拍板口径）：`evidence/` 与 `redaction/` 落在哪里。**

- **文档说**：`docs/schema-v0.1.md` §1 目录树把 `evidence/` 与 `redaction/` 放在 **run 的 `analysis/` 下**；ADR-0003 第 3 条"`analysis/` 在六清单之外增加证据包落点 → 七清单"；验收清单 §2.10 检查对象明写 `<out>/<runId>/analysis/redaction/`（三件）、§3 `verify:evidence` 定义为"把 `analysis/` 拷到无 raw 的临时环境"。
- **原型实现（22/14/21）说**：`<runId>/analysis/` 只有 7 个 JSON；`evidence/`、`redaction/`、`verify-report.json` 只出现在 **`bundle/analysis/`**。
- **实测证据**：`out/run-2026-09-10T15-44-34-5b96/analysis/` 仅 `index/pages/flows/endpoints/correlation/snapshots/coverage` 七个文件；`bundle/analysis/` 才有 `evidence/`、`redaction/`、`verify-report.json`。
- **Spec 取向（未擅自改写冻结契约）**：以**冻结文档为准** —— `<runId>/analysis/` 即 B 类交付单元，须包含七清单 + `redaction/` 三件；`bundle/` = 在外发包形态下的等价物（可含额外 manifest/verify-report）。实现应保证**两者都能被 `verify:evidence` 通过**。若产品意图实际是"analysis 为中间态、bundle 才是交付物"，那属于对 ADR-0003 / schema §1 语义的修订，**须走 ADR，不得静默处理**。

**冲突 2（证据口径，需补做或如实降级）：放行闸的两项声明与磁盘产物不完全一致。**

- `prototypes/22-vertical-slice/issues/22` 最终裁定写"**A1–A12 全部 PASS**"，但人工 run 的 `a1-a12-report.txt` 实为 **`A10 = N/A`（`--skip-a10`）**，A10 证据跨引自动化 run `b818`；且 A10 自身已知"杀点偏早（30/85 行）、analysis 空档、Windows 用 `taskkill /F /T` 非字面 `kill -9`、判据偏弱"。
- 放行计划 §5 的放行线写"A1–A10 硬断言全部通过"。
- **Spec 取向**：这是**如实登记的口径不一致**，不推翻放行结论（A10 按 plan 设计本就是独立 run，不污染主 run），但 **V1 必须把崩溃恢复做成可信判据**（见 V1 必修 4），并在 V1 核验中**在同一次核验里跑通 A10**。

**冲突 3（覆盖度，需如实标注）：Vertical Slice 未覆盖 16/17/18/20 的集成。**

- 事实：Ticket 22 的 `Blocked by` 不含 16/17/18/20；人工 run 的 `manifest.json` **既无 `params` 也无 `degrade[]`**；跨域 iframe / WS-SSE / 多 run 补漏 / 多标签四项附带复核**全部未验证**；辅靶场的 P2 盲读**未做**。
- **Spec 取向**：这些是**已 resolve 的决策**（在 V1 scope 内），但**验证证据缺失**。V1 必须补齐实现与核验；在核验完成前，相关能力**按"未验证"如实标注**，不得声称已验证。

**冲突 4（术语，已解决，登记备查）：`A 类 raw 不改动` 的表述。**

- 10 定案写"A 类 raw 不改动"，ADR-0002 收窄为"高危秘密在 A 类也只落指纹"。**ADR 为准**，10 的旧表述须理解为"脱敏动作不改动 A 类结构"。审计已明确"capture-time 与 export-time 两词此后不得混用，评审时发现混用视为缺陷"。

### B. 不变量清单（V1 实现期须持续守住）

1. 人负责探索，程序负责记录（不自动操作）；
2. 原始采集优先完整（采集期智能判断不得吞掉业务结果态）；
3. 不影响原业务系统（只观察和记录）；
4. 采集与整理分离（A/B 互不读写，organize 只读 raw 写 analysis）；
5. 高危秘密源头阻断优先于事后脱敏（ADR-0002）；
6. 外发档案必须自包含（ADR-0003）；
7. 不臆测业务含义（因果只到"候选"级，接口用途不推断）；
8. 一次人工操作完成多路采集（启动 → 操作 → 结束 → 自动整理 → 出包）。

### C. 与 `/to-tickets` 的衔接

- 建议按 **Phase 1→5 + 放行闸** 切票（审计 §1.2 的 Phase ↔ 工单映射可直接复用），其中 **Phase 1 必须包含 21 的"收尾→整理→出包"接线**（否则主流程只能跑一半）。
- **V1 必修项（§Implementation Decisions 6）须各自成票**，不吃进"顺带修"。
- 每票内部执行 `/tdd → 独立 /code-review → 主会话验收`；冻结值不得被实现票擅自变更。

### D. 本 Spec 明确不做的事

- 不重新开启 Wayfinder、不新开研究/原型票；
- 不改写任何 Accepted ADR 与 HITL 拍板；
- 不把 Known Limitation / V2 Candidate 无理由提升为 V1 scope（已逐条标注去向）；
- 不为文档完整性而发明没有证据的结论。
