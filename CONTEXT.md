# CONTEXT

本仓库为「内网业务平台完整信息采集器」——一套**通用 Web 业务平台信息采集框架**，而非针对单一业务系统写死逻辑的采集器。

> **目标**：业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

## 核心词汇（glossary）

- **采集会话 / Session**：一次从启动到结束的完整人工操作过程，对应一份输出档案。
- **采集阶段（capture）**：实际观察并记录平台行为的阶段，只观察、不改动原系统。
- **整理阶段（organize）**：去重、脱敏、页面归类、接口整理、流程关联、打包。
- **页面状态快照（state snapshot）**：某次用户操作前后保存的页面视觉 + 结构 + 语义信息。
- **留痕 / 自动留痕**：后台自动记录，不打扰用户正常操作。
- **脱敏（redaction）**：对 Cookie / Token / 账号 / 手机号 / 内网地址等敏感字段做替换或 Hash。
- **原始采集档案 / AI 分析版档案**：输出结果的两类形态（A 原始、B 整理脱敏后）。
- **runId**：一次采集会话（Session）的唯一标识，格式 `run-<UTC紧凑时间>-<4hex>`（如 `run-2026-09-03T153000-8f3a`）；同时作为档案根目录名。
- **时间线 / timeline**：capture 期所有通道记录（操作/网络/快照注册/视频分段/meta）按全局 seq 汇入的单一 NDJSON 事件流文件（`raw/timeline.ndjson`）；08 关联与外部 AI 读档的公共坐标。
- **负载外置 blobs / ref**：体积超限的负载（网络 body、截图、结构序列化、视频段）不内联进时间线，存放于 `raw/blobs/` 目录，时间线行内仅保留指向它的 `ref`。
- **快照注册行 snap.mark**：时间线上代表"某次页面状态快照被建立"的元数据行（内容外置：截图 shot / 结构 struct）；触发源（why）由 06 定案：`nav` / `dom-change`（含 dialog-open/close、menu-open/close、expand-open/close、tab-switch、dropdown-change、edit-enter/exit 开合语义）/ `submit-before` / `route` / `after-action` / `manual-save`，重要态带 `important` 标志并旁路去重与限流。
- **重要态快照（important snapshot）**：业务关键状态变化对应的快照（manual-save / submit-before / menu-open / dialog-open / expand-* / route path 变化等），带 `important` 标志，不受相似度去重与最小间隔限流约束——保证去重不破坏业务状态（06 定案）。
- **稳定判据（settle criteria）**：判定"页面变化已稳定、可以拍照"的条件——显著变化静默 ≥ QUIET_SIG_MS（800ms）且任意变化/长任务静默 ≥ QUIET_ANY_MS（300ms），MAX_WAIT_MS（3000ms）硬上限兜底（超时也拍）；rAF 帧数不可作忙碌判据（06 定案）。
- **结构指纹相似度去重（similarity dedup）**：对相邻候选快照的结构指纹计算相似度，≥ SIM_THRESHOLD（0.92，已冻结）且非重要态则跳过建立快照（决策留痕）；配 min-interval（2000ms）限流 generic 自动快照（06 定案）。
- **操作事件（action event）**：与 01"操作事件流"合并定案——一次用户操作在语义层的记录行（kind 前缀 `action.*`），内容字段以 01 表为基线。
- **归因（attribution）**：在统一时间线时钟上把因果性关联在操作、网络请求与页面变化之间建立的标注，分两个方向——**正向归因**（用户操作 → 触发的网络请求）与**反向关联**（页面变化 → 刚返回的响应）。归因只回答"谁先谁后、依据是什么"，不解释业务含义（08 定案）。
- **候选因果（candidate causality）**：归因标注的唯一强度形态——按依据强度分级的因果候选（确定性 URL 证据 > 窗口唯一候选 > 多候选取最近 > 时间邻近并列），**不存在"已确认因果"级**：采集框架无业务确认通道，一切因果表述止步于候选（08 定案，§7.5 不臆测接口用途）。
- **最近操作标注（byActionSeq）**：capture 期写在操作行之后产生的事件行（`snap.mark`、`net.request`）上的字段，指向时间线上最近一条操作事件的 seq。语义是"当时最近发生过什么操作"的**到达序线索**，不是因果断言——因果关联由整理阶段离线计算（08 定案）。
- **信号源分类（src）**：页面变化（快照）的归因分类——`single`（窗口内唯一白名单响应）/ `multi:N`（多个候选响应，并列不选主）/ `ws`（无响应但有 WebSocket 收帧，推送型变化）/ `other`（无网络信号源，如纯焦点态变化）（08 定案）。
- **悬浮控件（float UI）**：注入到页面右下角的采集控件（折叠态 30×30 圆形小标签，可拖拽收纳），展开后为三入口面板：结束采集 / 手动保存 / 添加备注；不挂全局键盘快捷键，与操作捕获共用 `addInitScript` 注入通道与生命周期（05 定案）。
- **手动保存（manual save）**：用户主动触发的页面状态快照——发出 `snap.mark`（`why:'manual-save'`）并对当前视口截图，截图外置 `blobs/shot/`、以 `ref` 回填注册行（05 定案：手动保存必截图）。
- **业务备注（action.note）**：用户在采集过程中添加的文字备注，落 `action.*` 命名空间、复用信封与全局 seq，与操作流同线、可被后续关联（05 定案）。
- **正常结束（float-stop）**：用户点悬浮「结束采集」触发的采集收尾；关最后一个浏览器窗口（context-close）与终端回车（stdin-enter）为兜底入口，三者同路收尾（05 定案）。
- **收尾（finalize）**：结束入口统一走的落盘流程——flush 未发事件 → 写 `meta.seal` 末行（含 reason 与 count）→ 关闭 context → 退出进程。
- **语义结构树（struct-v0.1）**：页面结构记录的定案格式（07 定案，语义树单留、DOM 不默认落盘）——以 body 为根的树状摘要：区域（landmark 索引）/交互控件（role/name/value）/表格与列表采样/文本块 {t} 按文档序混排（相邻关系即顺序）；每节点带 ref/path/bbox 三重定位。格式冻结仅 additive。
- **节点三重定位（ref/path/bbox）**：结构树节点的三种定位途径——ref=树内短 id；path=CSS 短路径（tag#id 锚点或 :nth-of-type，可 querySelector 回环唯一定位原元素，§5.2 操作对象定位复用）；bbox=[x,y,w,h] 视口坐标（07 定案）。
- **跨域 frame 合并（frames/frameRef）**：跨域 iframe 页内 contentDocument 读不到（正常），页内标 `crossOrigin=1`，由 Node 侧 Playwright `page.frames()` 枚举各 frame 独立成树放入顶层 `frames[]`，与页内 iframe 节点经 `frameRef` 关联（07 定案）。
- **canvas/svg 降级标注（degraded annotation）**：canvas 等无 DOM 语义容器的记录方式——记 w/h/fallback 并以 note 指向同 snap 截图；画布型页面（地图/纯 dashboard）语义近零为 V1 已接受上限，截图互补为必需品（07 定案）。
- **budgetHit**：结构树触达节点/文本预算时的截断标志（读档方据此感知树不完整）；JSON 明文落盘、gzip 不默认启用（07 定案）。
- **页面身份（page identity）**：整理阶段对 kept 快照做跨时间相似度分组产生的身份组（同 path + 结构相似 ≥ IDENT_TH=0.92 归同组）；分组独立于 URL（SPA 下同 URL 不同结构为不同身份，弹窗态因 dialogOpen 异态硬隔离独立成组）；身份归属按 snap.mark 的 page.url（触发时刻），内容采集滞后（06 S3）的快照带 staleContent 注记（09 定案）。
- **快照瘦身（slimmed）**：整理阶段对同身份重复快照的 B 类处理——每组只展开代表详情，其余成员保留 seq 证据、明细不展开；important 快照永不 slim；**不删除任何 A 类数据**（与 06 采集期限流去重分工：06 防快照风暴，09 做档案瘦身）（09 定案）。
- **结果态缺失标注（resultUnobserved）**：流程步上有 submit、但提交后第一个 kept 快照身份未变时打的标注——可观察事实「未见独立结果态快照」；对应 06 F4+F5 已知缺口在 B 类侧的显式暴露（进 coverage.gaps），不假装链路完整（09 定案）。
- **B 类六清单**：analysis/ 内部布局定案——index.json（唯一入口）+ pages.json（页面清单）/ flows.json（流程清单）/ endpoints.json（接口表）/ correlation.json（08 因果关联独立承载）/ snapshots.json（身份分组与瘦身映射）/ coverage.json（覆盖报告），每条目带 evidence seq（09 定案，additive 登记 schema CHANGELOG）。

## 设计原则

- 人负责探索，程序负责记录（第一阶段以人工浏览 + 自动留痕为主）。
- 原始采集优先完整，不提前判断“哪些信息有价值”而导致原始信息丢失。
- 不影响原业务系统：采集工具原则上只观察和记录。
- 采集与整理分离（概念上分两阶段）。

## 约束（V1 不发展）

通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动重建前端 / 自动生成数字孪生。

开发阶段在可联网、可自由测试的环境验证通用框架，不提前将实现绑定到某一特定内网站点。

> 术语表与 ADR 由 `/domain-modeling`、`/grill-with-docs` 等技能在概念真正明确后惰性补全。
