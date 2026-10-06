# CONTEXT

> This file is retained as a read-only migration and compatibility entry point. Stable domain terms are maintained in [GLOSSARY.md](GLOSSARY.md). Put architecture rationale in `docs/adr/`, implementation contracts in technical documentation, and current work in GitHub Issues. The historical snapshot below is preserved so existing references remain traceable; do not update it as an active specification.

## Historical snapshot (2026-10-06)

# CONTEXT

本仓库为「内网业务平台完整信息采集器」——一套**通用 Web 业务平台信息采集框架**，而非针对单一业务系统写死逻辑的采集器。

> **目标**：业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

## 核心词汇（glossary）

- **采集会话 / Session**：一次从启动到结束的完整人工操作过程，对应一份输出档案。
- **采集阶段（capture）**：实际观察并记录平台行为的阶段，只观察、不改动原系统。
- **整理阶段（organize）**：去重、脱敏、页面归类、接口整理、流程关联、打包。
- **页面状态快照（state snapshot）**：某次用户操作前后保存的页面视觉 + 结构 + 语义信息。
- **留痕 / 自动留痕**：后台自动记录，不打扰用户正常操作。
- **脱敏（redaction）**：整理阶段对 Cookie / Token / 账号 / 手机号 / 内网地址等敏感字段的处理，落名四档动作：**drop**（删除，私钥块等出现即高危）/ **placeholder**（类型占位符 `<idcard>`，无关联价值）/ **hash**（sha256 前 8 位，凭证类默认——同值同指纹，保留「同一凭证跨请求/介质出现」的关联语义）/ **mask**（类型保留掩码 `138****0000`/`张*丰`/`192.168.*.*`，身份类与内网 IP 默认）（10 定案）。
- **介质覆盖矩阵（media coverage matrix）**：八类介质 × 脱敏处理的定案映射——文本类介质（网络 header/url/body、结构树、操作事件、Console、LocalStorage/SessionStorage、`--also-dom` 时的 HTML）自动脱敏；**截图与视频不做自动模糊，走外传前人工复核**（10 定案，用户裁定）。
- **人工复核清单（review checklist）**：截图/视频的脱敏替代机制——整理阶段自动生成 `analysis/redaction/review-checklist.md`，列出含敏感证据的截图/视频 ref 与命中上下文（对应时间线行），外传前由人过目确认（10 定案）。
- **脱敏日志（redaction log）**：整理阶段随 B 类档案落盘的脱敏台账（`analysis/redaction/log.json`），每条 `{medium, where(位置指针), rule, action, valueFp}`；与 A 类原文（seq）、B 类脱敏值（evidence seq 不变）三方对应，**不含原值**（仅 sha256 指纹，审计可核对、不可逆）（10 定案）。
- **规则快照（rule snapshot）**：每次 run 实际生效的脱敏规则集落盘副本（`analysis/redaction/rules.json`）——B 类档案自包含、可复现，离开代码库也能知道按什么规则脱敏（10 定案；规则形态三件套=内置默认库 + 用户覆盖文件 + 规则快照）。
- **原始采集档案 / AI 分析版档案**：输出结果的两类形态（A 原始、B 整理脱敏后）。
- **runId**：一次采集会话（Session）的唯一标识，格式 `run-<UTC紧凑时间>-<4hex>`（如 `run-2026-09-03T153000-8f3a`）；同时作为档案根目录名。
- **时间线 / timeline**：capture 期所有通道记录（操作/网络/快照注册/视频分段/meta）按全局 seq 汇入的单一 NDJSON 事件流文件（`raw/timeline.ndjson`）；08 关联与外部 AI 读档的公共坐标。
- **负载外置 blobs / ref**：体积超限的负载（网络 body、截图、结构序列化、视频段）不内联进时间线，存放于 `raw/blobs/` 目录，时间线行内仅保留指向它的 `ref`。
- **快照注册行 snap.mark**：时间线上代表"某次页面状态快照被建立"的元数据行（内容外置：截图 shot / 结构 struct）；触发源（why）由 06 定案：`nav` / `dom-change`（含 dialog-open/close、menu-open/close、expand-open/close、tab-switch、dropdown-change、edit-enter/exit 开合语义）/ `submit-before` / `route` / `after-action` / `manual-save`，**19 additive 追加 `after-response`**（白名单响应结束点挂"待观察"，页面稳定后经 no-change 前置门才建快照——结果态候选）；重要态带 `important` 标志并旁路去重与限流。
- **重要态快照（important snapshot）**：业务关键状态变化对应的快照（manual-save / submit-before / menu-open / dialog-open / expand-* / route path 变化等），带 `important` 标志，不受相似度去重与最小间隔限流约束——保证去重不破坏业务状态（06 定案）。
- **稳定判据（settle criteria）**：判定"页面变化已稳定、可以拍照"的条件——显著变化静默 ≥ QUIET_SIG_MS（800ms）且任意变化/长任务静默 ≥ QUIET_ANY_MS（300ms），MAX_WAIT_MS 硬上限兜底（超时也拍；**20 校准修订：默认 3000 → 8000**，见 ADR-0004——重 SPA/长渲染页实测需至 7.3s）；rAF 帧数不可作忙碌判据（06 定案）。三组参数可配置化（20 定案）：集中 `config/params.json`，run 生效值落 `manifest.params`。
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
- **编排进程（run-session）**：一键链路的「总指挥」进程（21 定案）——`start.cmd → node src/run-session.js` 依次拉起三个**独立子进程**：采集子进程（capture-child，05 finalize）→ 整理子进程（organize-cli）→ 出包子进程（export-bundle）。选独立进程不选同进程内联，理由=崩溃隔离（采集崩则 raw 已落盘可整理、整理崩则 raw 不受影响）+ 各步可独立重跑补救；每步向业务人员输出中文分步提示，结束时自动打开产出文件夹。
- **降级产物（degraded）**：采集进程未正常结束（异常退出/强杀）时整理出的 B 类档案——完整性劣于正常产物，但**照常产出完整六清单**，并在 index.json 与 manifest 里如实写明「降级」与原因，统计不代表用户完整操作过程（21 定案）。
- **补写封口（seal-repair）**：启动时扫描未封口 run 的接线层兜底（21 定案）——补写 `reason=seal-repaired-crash` 的 seal 行并**如实标注「非采集进程原笔」**；撕裂尾行（写入被强杀打断的半截行）先原样隔离到独立字节文件（字节零丢失）并留 `meta.integrity`；manifest 的 capture.status/sealReason 同步纠正，不与降级标注自相矛盾。organize 管线本体保持只读 raw 不变。
- **确定性整理时钟（rawCompletedAt）**：B 类 `index.json` 的 `generatedAt` 改由原始时间线最大时间戳**确定性推导**（21 定案，方案甲）——同一 raw 整理 N 次七份产物字节一致，可用哈希核验「结论没变」；`generatedAt` 冻结键名保留、并列新增 `rawCompletedAt` 同值（additive）；接线层补写行的 repairedAt 不参与推导；真实整理时刻只记 manifest 过程段。
- **语义结构树（struct-v0.1）**：页面结构记录的定案格式（07 定案，语义树单留、DOM 不默认落盘）——以 body 为根的树状摘要：区域（landmark 索引）/交互控件（role/name/value）/表格与列表采样/文本块 {t} 按文档序混排（相邻关系即顺序）；每节点带 ref/path/bbox 三重定位。格式冻结仅 additive。
- **节点三重定位（ref/path/bbox）**：结构树节点的三种定位途径——ref=树内短 id；path=CSS 短路径（tag#id 锚点或 :nth-of-type，可 querySelector 回环唯一定位原元素，§5.2 操作对象定位复用）；bbox=[x,y,w,h] 视口坐标（07 定案）。
- **跨域 frame 合并（frames/frameRef）**：跨域 iframe 页内 contentDocument 读不到（正常），页内标 `crossOrigin=1`，由 Node 侧 Playwright `page.frames()` 枚举各 frame 独立成树放入顶层 `frames[]`，与页内 iframe 节点经 `frameRef` 关联（07 定案）。
- **canvas/svg 降级标注（degraded annotation）**：canvas 等无 DOM 语义容器的记录方式——记 w/h/fallback 并以 note 指向同 snap 截图；画布型页面（地图/纯 dashboard）语义近零为 V1 已接受上限，截图互补为必需品（07 定案）。
- **budgetHit**：结构树触达节点/文本预算时的截断标志（读档方据此感知树不完整）；JSON 明文落盘、gzip 不默认启用（07 定案）。
- **页面身份（page identity）**：整理阶段对 kept 快照做跨时间相似度分组产生的身份组（同 path + 结构相似 ≥ IDENT_TH=0.92 归同组）；分组独立于 URL（SPA 下同 URL 不同结构为不同身份，弹窗态因 dialogOpen 异态硬隔离独立成组）；身份归属按 snap.mark 的 page.url（触发时刻），内容采集滞后（06 S3）的快照带 staleContent 注记（09 定案）。
- **快照瘦身（slimmed）**：整理阶段对同身份重复快照的 B 类处理——每组只展开代表详情，其余成员保留 seq 证据、明细不展开；important 快照永不 slim；**不删除任何 A 类数据**（与 06 采集期限流去重分工：06 防快照风暴，09 做档案瘦身）（09 定案）。
- **结果态快照保护（result-snapshot protection）**：capture 侧保证「用户点查询 → 发请求 → 返回结果 → 页面变化」的**变化端必被拍到**的三层 additive 机制（19 定案，叠加在 06 冻结逻辑之外，不改 SIM_THRESHOLD=0.92 / min-interval 冻结值）：① **触发**——`after-response` 新 why（白名单响应后待观察、no-change 前置门）+ submit-before 后 `SUBMIT_GRACE_MS=5000` 宽限内免 min-interval（专修 F4 快返回被吞）；② **去重**——**值指纹 valueFp**（表格/列表文本指纹，值变即 bypass 06 的 dup 判定，救回 F5「值变化 sim 0.92–0.96 被判重丢弃」难例）；③ **限流**——兜底三件套（same-value 同值合并 / result-merge 结果态短间隔合并 / result-cap 每分钟上限 `RESULT_CAP_PER_MIN=15`），防连续刷新型页面快照风暴（实测 60s 从 62 张压到 15 张）。值指纹与结果态锚点同时是 09 M3 resultUnobserved 判据联动的输入（工单 23，2026-09-09 已落地——见「结果态证据反证」词条）。
- **结果态缺失标注（resultUnobserved）**：流程步上有 submit、但提交后第一个 kept 快照身份未变时打的标注——可观察事实「未见独立结果态快照」；对应 06 F4+F5 已知缺口在 B 类侧的显式暴露（进 coverage.gaps），不假装链路完整（09 定案）。**19 补正**：capture 侧修复后「真结果没被拍到」时应不再出现；对 F5 类「值变身份不变」的更新，09 现行判据（身份是否变化作代理）会误报——判据输入维度扩展归工单 23（additive，不动 IDENT_TH=0.92）。**23 落地**：判据已 additive 扩展反证输入（见「结果态证据反证」词条）——真实有结果的 run 不再误报缺口，真漏拍（capture 侧确无结果态快照）仍如实报；老数据无证据字段时行为与冻结版逐字节一致。
- **结果态证据反证（result-evidence rebuttal）**：09 M3 `resultUnobserved` 判据的 additive 反证通道（23 定案，口径 B 步级）——冻结判据把某 submit 步标 1 后，在本片段提交后限定窗内找 19 机制留下的结果态证据，命中即把该步置 0 并附 `step.resultEvidence={snapSeq, why, submitSeq, via, bySubmitSeq?, valueChanged?}`。两级证据：**主证据** = `snap.result.bySubmitSeq === 本 submit.seq`（结果态锚点自归因，无窗全段搜索，延迟到达也认——实测最迟 11386ms）；**辅证据** = `why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0`（上界 = 下一 submit.ts——实测 result 间隔 max 11386ms > submit 间隔 min 2518ms，固定常数窗不可行；显式排除 `submit-before`，绕开 base run「上一轮结果残差」误清陷阱）。证据全部来自 `snap.mark` 行内嵌字段（19 additive），organize 侧无新文件输入；`bySubmitSeq`/`byActionSeq` 与 submit 行 seq 同空间（timeline 全局行号）可直接比较。回归口径：只信时间线实际证据、不信 run 标记自报（19 experiment index 曾把真漏拍 89ef/4765 误标 resultCovered）。实测 30 run：16 误报归零 / 0 异常 / 真漏拍仍报。
- **B 类六清单**：analysis/ 内部布局定案——index.json（唯一入口）+ pages.json（页面清单）/ flows.json（流程清单）/ endpoints.json（接口表）/ correlation.json（08 因果关联独立承载）/ snapshots.json（身份分组与瘦身映射）/ coverage.json（覆盖报告），每条目带 evidence seq（09 定案，additive 登记 schema CHANGELOG）。
- **已发现（discovered）**：页面快照的结构树（07）里出现过的可操作控件——链接、按钮、输入框、下拉框、菜单项、Tab 等（无名字的控件也算，用定位路径代称）。判定以快照时点用户视角可见为准：菜单 hover 展开那一刻被快照拍到 = 已发现（但不算已交互）；折叠中 / display:none 隐藏的不算；DOM 里根本不存在的权限项发现不了，作为如实盲区在报告中声明。内容滞后快照（staleContent）不参与发现统计，防止同一控件被记两次（11 定案）。
- **已交互（interacted）**：操作事件流（01）里真正落到控件上的动作——点击、改值、提交、键入——对应的控件。与「已发现」独立统计、事后对账：发现且交互 = 覆盖完成；发现未交互 = 补漏对象；交互了但快照从没拍到 = 快照盲区信号（进覆盖报告 gaps）；点击落在无交互祖先的区域（表单空白、错误提示文字）不强行归属（11 定案）。
- **补漏会话（gap-fill session）**：针对上一轮覆盖报告里「已发现未交互」部分的第二轮采集会话。形式上是全新 runId 的正常全量采集（采集器没有特殊「补漏模式」，只操作没碰过的内容是操作者的纪律）；整理阶段把多轮会话的覆盖在报告视图层合并成一份累计覆盖报告（原始档案各自独立保留、不物理合并），并给出「补漏成功项 / 新发现项 / 仍未覆盖项（下一轮候选）」的增量结论（11 定案）。

- **采集期秘密阻断（capture-time secret suppression）**：采集阶段、**写盘之前**对高危秘密的处理——密码 / Authorization / Cookie / Set-Cookie / Session Secret / Token / API Key / 明确 Secret（含 JWT、Bearer、Access Key 形态）的**原值永不写盘**，只落不可逆指纹（`sha256:` 前 8 位，同值同指纹，保留跨请求/跨介质关联语义）与形态标签。**与 export-time redaction 不可混用**（ADR-0002，2026-09-06 审计定案）。
- **导出期脱敏（export-time redaction）**：整理阶段产出 B 类时对**全部敏感字段**（含普通业务字段）按四档动作处理（10 定案，不变）。与 capture-time 的分工：**高危秘密在采集期就只剩指纹，其余在整理期脱敏**。
- **高危秘密（high-risk secret）**：capture-time 阻断的适用类目（见上）。A 类不再是"任意值的原值都在"——F1 语义已按 ADR-0002 收窄。**视觉介质（截图/视频）不适用 capture-time**（无法在入口判定），沿用人工复核清单。
- **证据包（sanitized evidence bundle）**：B 类 `analysis/evidence/` 下**已脱敏的证据副本**（操作事件 / 网络元数据与 body 摘要 / 结构证据 / 页面截图 / 页面状态 / 视频引用等），使外部 AI **不看 raw 就能独立复核** pages/flows/endpoints/correlation 的每条结论（ADR-0003，2026-09-06 审计定案）。
- **evidence 双写**：B 类条目的 `evidence` 字段同时给出——① 指向 `raw/timeline.ndjson` 的 seq（**内网溯源**，外发时不可达）；② 指向 B 类证据包内的可访问条目（**外发必达**，两跳以内可读到）。只有前者视为"悬空指针"，不合格。字段落地形态（14 定案）：六清单条目保留 `evidence:[seq]` 并新增 `evidencePack:["evidence/<file>#<seq>",…]`；顶层 `index.json` 声明 `selfContained:true` + `entries.evidence`，并以 `redaction.sourceNote` 保留上游来源标注（禁止静默覆盖）。
- **下载记录（download record）**：`download.record` kind 下对"用户点击下载 → 浏览器产生下载 → 产出文件"的记录（15 定案）——字段：文件名（A 类原值 `suggestedFilename`，organize 期 10 掩码预览 `suggestedFilenameRedacted`）/ 扩展名 / 大小 / 来源 URL（已 capture-time 阻断）/ `sourceType`（content-disposition / a-download-blob / form-submit / token-url）/ `triggerSeq`（最近 action，byActionSeq 到达序非因果）/ `requestSeq`（blob 下载为 null）/ 成败状态（started/finished/canceled/interrupted/failed）。**文件保存策略**=默认只落 `sha256` + 前 16 字节魔数 + 文本类头部 ≤256B 采样，不存完整文件；≤5MB 高证据文本（csv/json/xml）按白名单完整落盘（会话聚合 ≤50MB，与 18 共用）；超大（≥50MB）采样截断 ≤1MB 兜底。**外发默认不进外发包**（下载物是业务数据密集区），只留元数据；≤5MB 非敏感文本白名单可外发须过 10 规则 + 14 判据。下载请求有 net.request+response 但**无 requestfinished**（body 被浏览器导向文件），blob 下载无网络请求。下载 URL 鉴权参数按 ADR-0002 capture-time 阻断（零明文，实测）。

## 设计原则

- 人负责探索，程序负责记录（第一阶段以人工浏览 + 自动留痕为主）。
- 原始采集优先完整，不提前判断“哪些信息有价值”而导致原始信息丢失（含：采集期的去重/限流这类“智能判断”也不得吞掉业务结果态——19）。
- 不影响原业务系统：采集工具原则上只观察和记录。
- 采集与整理分离（概念上分两阶段）。
- **高危秘密源头阻断优先于事后脱敏**：先采进 raw 再脱敏不可接受（ADR-0002）。
- **外发档案必须自包含**：B 类不得依赖不可外发的 A 类才能被读懂（ADR-0003）。
- **一次人工操作完成多路采集**：启动 → 人工操作 → 结束 → 自动整理 → 出包，全程不要求用户重复操作或另开工具（21 承接）。

## 约束（V1 不发展）

通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动重建前端 / 自动生成数字孪生。

开发阶段在可联网、可自由测试的环境验证通用框架，不提前将实现绑定到某一特定内网站点。

- **Console 记录（console.entry）**：采集期对页面 console 输出（含未处理异常 pageerror）的记录 kind（16 定案，V1 纳入）——V1 只开 `page.on('console')` + `pageerror` 单通道（CDP Runtime/Log 与 page.on 高度重叠、双开≈体积翻倍）；档位：error/warn 全留、log/info/debug 采样 + 会话总量配额 1–2MB（超则丢弃/降采样）、单条 ≤4KB、参数序列化深度 ≤3；字段 level/text/argsPreview/url/location。**记录量纪律**：真实站点单轮 console 量小（1–17 条），但话痨 SPA 长会话会累积（合成风暴 N=3000 ≈ 1.46MB console-only），必须配额。价值判读：error/warn 是高价值信号（usefulRatio 0.06–0.5 启发式），框架噪声内的 error 需单独评估。
- **Storage 状态记录（storage.snapshot / storage.cookies）**：采集期对浏览器状态（LocalStorage / SessionStorage / Cookie）的记录 kind（16 定案，V1 纳入）——**时点 = 随快照采**（页面稳定时读一次，低侵入）+ Cookie 走 **CDP `Network.getCookies`**（HttpOnly 唯一通道）；**形态 = 只记键名 + 值类型 + 长度**，秘密键（token/password 等）capture 期落指纹/占位符、非秘密键不落值（防 MB 级业务缓存撑爆档案）。与 13 网络层 Cookie 头拦截的关系 = 双来源合并去重（V1 口径）。SPA 页面身份/状态线索（token、功能开关、当前租户）常只在 Storage，不采会缺 §7.3/§9 线索。
- **体积预算（capture volume budget）**：采集期各通道的体积/配额参数（18 定案，用户拍板）——视频单段 **300MB**（03 stop() 轮转）、视频会话 **2GiB 软上限**（弹提醒**不强制停**）、body 会话配额 **200MB 软配额**（**提醒不强制丢**，02 悬空项回填）、长图单张提醒阈值 10MB（**提醒不丢仍落盘**）、视口图提醒阈值 5MB、net 元数据提醒阈值 50MB。实测量级：视频 1280×720 q80 ≈930kbps（30min≈227MB / 2h≈0.9GB，**体积预算本质=视频预算**）、body 可靠读取 ≤5MB（≥10MB 被 inspector 逐出）。**拍板口径 = 软上限提醒 + 人工决策，不自动停/不自动丢**（与「原始采集优先完整」不变量一致）；唯一例外 console.quota 沿用 16 丢弃口径（噪声）。磁盘水位**不做自动分级降级**（写满风险由 21 崩溃三道安全网兜底）。启动档位 = 标准档（视频开+全通道，30min≈227MB）与轻量档（视频关/长图关/body 50MB，30min≈3.6MB）。
- **降级原因码（capture.degrade）**：manifest 新增 `degrade[]` 数组的记录码命名空间（18 定案，14 码）——每条 `{code, atSeq?, reason, recoveredAt?, action}`，code 形如 `capture.degrade.<channel>.<reason>`（disk.low-water / video.seg-full / video.quota-exceeded / video.encoder-fail / body.cap-10mb / body.evicted / body.session-quota / snap.long-oversize / snap.viewport-oversize / struct.budget-hit / net.quota / console.quota / session.crash-recovered / session.seal-repaired）。**additive 落点 = degrade[] 数组本身**（不触碰 F1–F7 冻结字段；session.* 两码记录 21 事件但不重写 21 的 capture.status/sealReason 字段值；struct.budget-hit 属 07 冻结机制）。降级动作一律「提醒 + 记码 + 人工决策」（18 拍板口径）。
- **多标签归属（multitab ownership）**：多页面/多窗口并存时时间线与快照的归属规则（17 定案，用户拍板）——时间线行按 `page.url`+`pageId` **各行归属不串页**（实测 0 串页），`page-open`/`page-close`（含 opener 关系）为归属锚点；**活动页（前台页）= 用户当前正在操作的页面**，快照/截图/视频**只拍活动页**（后台页默认不拍不录，「全拍」为可选开关——与 18 视频预算联动：多 page 同录体积≈按页数线性，实测 2 页≈1.65×）；浏览器弹窗（window.open）= 独立 page 生命周期，页内模态 = `dialog.open`（06 语义，两者不互误）。
- **顶层 frame 门禁（top-frame gate）**：采集悬浮控件只在顶层 frame 渲染（`window !== window.top` 时 return，17 定案）——修复 05「含 iframe 页渲染 3 个控件」遗留（实测 3→1）；**事件监听保持全 frame 注入**（01 语义不变），iframe 内操作照常进时间线。Playwright `context.addInitScript` 走隔离 world 可注入跨域 frame（17 additive 观察，V1 以之为准；CSP 严格站点保留视觉层兜底）。
