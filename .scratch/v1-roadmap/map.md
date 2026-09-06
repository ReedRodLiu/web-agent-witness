# Wayfinder 地图：V1 采集框架技术路线（v1-roadmap）

## Destination

在《内网业务平台完整信息采集器_开发计划》（Phase 1→5、11 条 V1 验收）基础上，把 **Node.js + TS + Playwright 受控 Chromium 底座**下的全部待定技术决策逐一走完（人工操作捕获 / 网络层采集 / 视觉与视频 / 档案 Schema / 状态快照 / 结构序列化 / 关联模型 / 整理管线 / 脱敏 / 覆盖率与补漏 / 验收判据），使 **Phase 1→5 之间不再残留任何"由开发 Agent 验证后决定"的开放问题**，产出：

1. 一份开发 Agent 可无决策、逐 Phase 执行的技术路线；
2. 档案 Schema V0.1（数据契约）与 V1 验收核验清单两个落地文档。

> plan-only：本地图只产出决策与路线，不亲自编写 V1 框架代码。写代码属于地图走完之后的交付阶段。

## Notes

- **Effort 级既定决策（用户拍板，不再重开）**：
  - 技术底座：Node.js + TypeScript + Playwright 受控 Chromium（headful 持久化用户目录，用户在其中人工操作、程序后台留痕）。
  - 启动形态：V1 以脚本一键启动为准；"双击免安装 exe 打包"延后（不因打包需求约束早期设计）。
  - 验证靶场：开发期使用**公开网页**验证通用采集能力，不为验证自建模拟平台、不卡进程；**内网真实业务站点测试留作 V1 之后的独立后续任务**。
- **领域词汇**以 `CONTEXT.md` glossary 为准（Session / 采集阶段 capture / 整理阶段 organize / 状态快照 / 留痕 / 脱敏 / 两类档案）。名词新定案时即时回写 CONTEXT.md（domain-modeling 纪律）。
- **参考源**：根目录《开发计划》§12（开发 Agent 自主判断范围）、§13（Phase 1→5）、§14（V1 验收）；`docs/adr/` 决策明确后按需写入 ADR。
- 工单格式遵守 `docs/agents/issue-tracker.md`（本地 markdown tracker）：`Type:` / `Status:` / `Blocked by:` 行。
- 工作语言：简体中文。Ticket 涉及技能：prototype / grilling / research / domain-modeling。
- 每会话只 resolve 一个非 research 工单；HITL 工单必须由用户实时参与，不得由 Agent 代替用户作答。

## Decisions so far

<!-- 每行一条已关闭工单：gist + 链接。格式：- [<工单标题>](issues/NN-<slug>.md): <一句话结论> -->

- [01 人工操作捕获机制原型](issues/01-capture-human-actions.md): 注入式 DOM 监听（context.addInitScript 全 page/全 frame）= headful 不接管输入下唯一全保真观察通道；语义层与传输层分离、V1 传输层走 CSP 免疫的 CDP Runtime.addBinding（F8）；F3/F5 降噪（isTrusted/空值/修饰键）与 F6 paste（只记 valueLen）实证入案；F7 匿名输入控件以 target.path 定位补录并自动化复验；操作事件流最小字段草案（12 kind + 信封）已交付 04 采纳。详见 [prototypes/01-action-capture/样例节选与评审.md](prototypes/01-action-capture/样例节选与评审.md)
- [02 网络层采集方案调研](issues/02-network-capture-research.md): Playwright 高层事件（request/response/requestfinished）为主通道 + raw CDP Network 会话增强（body 缓存上限、WS 帧级时间戳、SSE）；WS 帧记录走 CDP webSocket* 事件；body 白名单（xhr/fetch/eventsource）+ 逐请求 10MB/会话配额 + requestfinished 后异步读盘。注入 patch 不作主通道。详见 [research/02-network-capture-research.md](research/02-network-capture-research.md)
- [03 视觉与视频记录方案调研](issues/03-visual-video-research.md): 视频主通道 = Playwright `page.screencast`（v1.59+，自带 ffmpeg 编 WebM/VP8，stop() 分段落盘规避 recordVideo 的 close 才 flush 缺陷）；1280×720/quality 80 档；不取 raw CDP / gdigrab；fullPage ≥16384px 需分块低频补拍，连续视觉由视频兜底。详见 [research/03-visual-video-research.md](research/03-visual-video-research.md)
- [04 档案 Schema 与统一时间线](issues/04-archive-schema.md): 数据契约 V0.1 定案（用户经 ask-matt 授权采纳 Q1–Q9 推荐项）：单 run 目录（runId=`run-<UTC>-<4hex>`；raw/ A 未脱敏 + analysis/ B 脱敏 + 根 manifest.json）；操作/网络/快照/视频注册/meta 汇入单条 raw/timeline.ndjson（单 writer 全序 seq、大负载 blobs 外置 ref、>128MB 滚动续号）；信封 ts=裸 epoch ms + tCDP/tPerf 平铺；kind 前缀化 action.*/net.*/snap.*/video.*/meta.*；页面级 timeOrigin 校准 V1 必做（raw/meta/clock.json）；F1–F7 语义冻结仅 additive；正文 [docs/schema-v0.1.md](../../docs/schema-v0.1.md) + ADR-0001；最小交付物 = analysis/（index.json 入口 + 证据 seq），A 不外发。详见 [prototypes/04-archive-schema/schema-v0.1-draft.md](prototypes/04-archive-schema/schema-v0.1-draft.md)
- [05 启动/结束与手动补充交互形态](issues/05-launch-stop-interactions.md): 交互形态定案（用户授权采纳 Q1–Q9，三轮 Cua 授权实跑 + 双轴审查 PASS）：`npm start` + 薄 `start.cmd` 启动；空白页起步、`--url` 传入目标；悬浮「结束采集」为主，关最后一个窗（context close）与终端回车兜底，三入口同路 finalize；手动保存/备注走注入悬浮控件三入口（a11y 加固后 UIA 稳定可达），手动保存必截图（`snap.mark` → blobs/shot ref）、备注落 `action.note`；与 01 共用 addInitScript 通道与生命周期；原型期 fetch collector、V1 切 Runtime.addBinding。
- [06 状态快照触发与限流去重](issues/06-snapshot-triggering.md): 自动触发策略定案（用户 HITL 拍板）：四触发机制（nav / dom-change 含 dialog/menu/expand/tab/dropdown/edit 开合语义 / submit-before / route）+ **important 旁路**（重要态不受去重与限流约束，§7.2）；稳定判据 = 双静默窗口（QUIET_SIG 800 / QUIET_ANY 300）+ longtask + MAX_WAIT 3000 兜底（rAF 帧数实证不可作忙碌判据；stable 0=从未发生记 null）；风暴防护 = 结构指纹相似度去重 **SIM_THRESHOLD=0.92 冻结**（n=38 分离干净零误杀）+ min-interval 2000ms（四时序参数标「待补样」）；SPA 路由：path 变化=业务语义切换 important、query 记录、hash 不触发；R1 揭开 Chromium PNA 对 public→local fetch 硬拦 → **CDP Runtime.addBinding（bridge）提前落地**，01/05/06 三段注入统一「bridge 优先、fetch 回退」；审查揪出真竞态（framenavigated 对同文档 pushState 也触发 → lastRouteUrl 提前重置 → route 被误判 same 丢弃）已修（重置点移 domcontentloaded），自测 21/21 锁门；F1 无 ARIA 纯 style 菜单盲区、E2 原生 select 驱动缺口登记遗留。详见 [prototypes/06-snapshot-triggering/README.md](prototypes/06-snapshot-triggering/README.md)
- [07 页面结构序列化格式](issues/07-dom-semantic-format.md): 语义结构树 **struct-v0.1 定案**（用户 HITL 四项拍板采纳推荐）：**语义树单留**（DOM 不默认落盘，`--also-dom` 仅对比开关）——盲读 5 站零实质偏差、页面用途全对，体积 0.6–8 倍优于 DOM（×18 snap ≈ 120KB/run）；护栏冻结（maxNodes=1200/maxDepth=24/表格前3×6/列表前5项/文本 4000），kids 按文档序混排 {t} 与节点（相邻关系），节点 ref/path/bbox 三重定位（path 可 querySelector 回环，§5.2 复用验证）；**iframe** 同源内嵌 + 跨域 frames[]/frameRef 合并（jqueryui 对话框完整重建零偏差）；**canvas/svg 降级标注**（w/h/fallback+note 指向截图），画布型页面语义近零接受为 V1 上限、截图互补必需；JSON 明文落盘、budgetHit 感知截断；开发中修复容器剪枝缺陷（display:none 才剪枝、其余 FLATTEN 透传，S6 锁门）；selftest 40/40 + 双轴审查 PASS WITH NOTES；雾区「特殊容器表达」随本单毕业。详见 [prototypes/07-dom-semantic-format/README.md](prototypes/07-dom-semantic-format/README.md) 与 out/t07-cua-evidence/t07-20260905T1236-e7a1/
- [08 操作-网络-页面变化关联模型](issues/08-correlation-model.md): 关联模型定案（用户 HITL「全按推荐」，Q1–Q5）：正向归因=白名单 xhr/fetch/document + 时间窗（PRE 150/POST 1500 待补样）取最近动作，basis 三档 **url-evidence ＞ window ＞ last-of-many**，Δ≤300ms 才算候选因果、>300ms 只标时间邻近；反向=（前 kept 快照, 本快照]窗口内 single / **multi:N 列全候选不选主** / ws / other，manual-save 与 submit-before 不参与；落地=**两层**（A 类 capture 期只写到达序 `byActionSeq`「最近操作」非因果——378s 幽灵归属实证，B 类 organize 侧承载全部因果关联、布局归 09）；词表=因果标注只有**候选因果**强度分级、不设「已确认因果」级（§7.5）；WS 深度定案=帧级时间线并列 + src 标注、不做 payload 语义关联；F7 对 02 additive 澄清（net.response 在 requestfinished 落行含完整 timing）。证据：fixture selftest 15/15 + baidu 实操 2611 行（白名单 54/1067、正向 20、反向 single 4/multi 14/other 4）。详见 [prototypes/08-correlation-model/演示报告.md](prototypes/08-correlation-model/演示报告.md)
- [09 整理管线：去重/页面识别/流程/接口整理](issues/09-organize-pipeline.md): 整理管线五模块定案（用户 HITL 四项拍板全按推荐）：M1 跨时间去重 **IDENT_TH=0.92 冻结**（B 类身份组，struct 离线载体）+ 三重保护（important 永不 slim / dialogOpen 异态 sim=0 / 身份归属按 snap.mark page.url——06 S3 内容滞后实证修正，滞后件 staleContent 注记），瘦身= B 类不展开成员详情不删数据；M2 页面归类四类判据（dialog 硬信号 / home 双判据一致定案**分歧并列不硬选** / module=前进出边≥2 / detail=前进边 1-0，转移边区分前进/回归，URL 归一仅辅助）；M3 流程=page-open∪gap 切片、身份变化=步、submit 后身份未变 → **resultUnobserved 显式暴露**（F4+F5 B 类侧闭环）；M4 接口=path 归一（{n}/{uuid}/{hash}，1067→212 组）+ 参数只记键名 + **复用 08 analyzeRun 全档归因** + §7.5 黑名单内建自检；M5 B 类**六清单布局定案**（index + pages/flows/endpoints/correlation/snapshots/coverage，evidence seq，additive 登记）。验证：selftest 56/56（独立复跑一致）+ 三真实 run 样例 + **LLM 盲读 PASS**（零实质偏差、§7.5 红线盲读实证）+ 双轴审查 PASS WITH NOTES（修复落地）。详见 [prototypes/09-organize-pipeline/README.md](prototypes/09-organize-pipeline/README.md) 与 blind-read-verification.md

## Not yet specified

以下雾区随 frontier 推进逐步毕业为工单；当前还不足以写成精确问题：

- 长时间会话的磁盘 / 性能预算：快照数量侧已由 06 定案（相似度去重 + min-interval 限流 + important 旁路），03 已定视频录制档位；**09 已补 B 类档案期瘦身定案**（slimmed：同身份成员 B 类不展开详情，不删 A 类数据）；剩余为**capture 期体积上限决策**——单快照截图/结构大小、视频分段与总量上限、磁盘水位清理策略（06/03/09 均已 resolve，本条已具备毕业为精确工单的条件）。
- 多标签页 / 多窗口会话的合并与归属（用户并行开多个平台窗口时的处理）。
- 匿名/无 name 输入控件的 value 记录策略：全量 / 增量 / 摘要的取舍与脱敏边界（01 F7 揭示；原型以 4000 截断兜底，待 04 Schema + 10 脱敏范围定案）。
- Console 与网络错误信号的记录规范（§5.8"原始现场记录"的一部分）。
- 悬浮控件的多 frame 门禁：`buildFloatUi` 无 frame 判定，含 iframe 的页面会出现多个「采集控件」按钮（05 R3 实跑观察，待处置）。
- 页面 console 不落盘：`raw/logs/console.log` 仅记录 Node 侧日志，页面内 console（如 `[ac-float]`）是排障盲区（05 审查发现）。
- CSP 受限页面的注入事件出口：`connect-src` 限制下原型期 fetch collector 静默失败 → 悬浮三入口失效只剩关窗；V1 切 `Runtime.addBinding` 前需明确（01 已定 addBinding 为终态，此处为迁移前风险登记）。
- 快照触发参数的校准补样：QUIET_SIG / QUIET_ANY / MIN_INTERVAL / MAX_WAIT 四参数维持原型默认值、缺「半渲染/漏拍」反例数据；重 canvas / 重表格 / 长列表等站点形态未覆盖（06 resolve 时拍板「本工单不补跑」，V1 实现期按需毕业为精确工单）。
- **快照去重/限流与结果态快照的冲突**（08 F4+F5 实证）：submit-before 重置 min-interval 会吞掉 1.2s 后的提交结果快照；值变化型更新（表格数值刷新）sim 0.92–0.96 被 06 相似度去重判重 → §5.7「返回结果 → 页面变化」链路的**变化端快照可能缺失**。**B 类侧已由 09 定案闭环**（resultUnobserved 显式标注 + coverage 暴露，不假装链路完整）；**capture 侧修复**（触发与限流参数如何不吞结果快照）仍待 V1 实现期毕业为精确工单。
- **整理管线参数补样**（09）：struct 离线载体的 IDENT_TH=0.92 已冻结但未经独立校准（3 run 零误归、灰区观测薄）；FLOW_GAP_MS=300000 / ENTER_NEAR_MS=10000 / STEP_ACTION_BACK_MS=60000 三参数标「待补样」（机制已由 fixture 正反构造锁门，缺真实站点数据）；path 归一 {hash} 分支待真实样本命中。处置同 06/08 参数包，V1 实现期按需补样。
- 归因参数补样（08）：PRE_MS=150 / POST_MS=1500 / 时间邻近分界 300ms 缺反例数据（baidu 样本对 POST 500–3000 不敏感）；处置同 06 参数包，V1 实现期按需补样。

## Out of scope

- **双击免安装 exe 打包**：用户裁定 V1 以脚本一键启动为准，打包形态延后（对应《开发计划》§5.1 的一键启动需求在 V1 内降级承接）。
- **内网真实业务站点适配与测试**：用户明确"框架完成后作为独立后续任务"；届时真实系统暴露的新决策（登录方式、下载鉴权、特殊控件）应作为**新 effort** 起图，不并入本地图。
- **自建模拟业务靶场**：用户选择开发期以公开网页验证，不为验证搭建模拟平台。
- 《开发计划》§11 明确 V1 不发展的内容：通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动生成业务需求文档 / 自动重建前端 / 自动生成平台数字孪生。
