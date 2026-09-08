# Wayfinder 地图：V1 采集框架技术路线（v1-roadmap）

## Destination

在《内网业务平台完整信息采集器_开发计划》（Phase 1→5、11 条 V1 验收）基础上，把 **Node.js + TS + Playwright 受控 Chromium 底座**下的全部待定技术决策逐一走完（人工操作捕获 / 网络层采集 / 视觉与视频 / 档案 Schema / 状态快照 / 结构序列化 / 关联模型 / 整理管线 / 脱敏 / 覆盖率与补漏 / 验收判据），使 **Phase 1→5 之间不再残留任何"由开发 Agent 验证后决定"的开放问题**，产出：

1. 一份开发 Agent 可无决策、逐 Phase 执行的技术路线；
2. 档案 Schema V0.1（数据契约）与 V1 验收核验清单两个落地文档。

> plan-only：本地图只产出决策与路线，不亲自编写 V1 框架代码。写代码属于地图走完之后的交付阶段。

> **✅ Destination 达成（2026-09-06）**：12/12 工单全部 resolve，前沿清空；两张落地文档均已交付——**档案 Schema V0.1（数据契约）** `docs/schema-v0.1.md` 与 **V1 验收核验清单** `docs/v1-acceptance-checklist.md`。收尾核验明细见文末「地图收尾」。
>
> **⚠️ Post-Wayfinder Roadmap Audit（2026-09-06，审计后状态更新）**：回到原始《开发计划》逐条核对后，地图**前沿重新打开**——新增 10 张工单（13–22），其中 3 项与现有定案/ADR 冲突（高危秘密源头阻断、可外发脱敏证据、下载记录），1 项为原计划要求但地图零覆盖的接线（结束→整理→出包）。
> **结论：暂不具备进入批量 `/implement` 的条件**；放行闸 = 工单 22 端到端 Vertical Slice 通过。审计报告见 [`docs/post-wayfinder-audit.md`](../../docs/post-wayfinder-audit.md)；新增 ADR：`docs/adr/0002-capture-time-secret-suppression.md`、`docs/adr/0003-exportable-evidence-bundle.md`（ADR-0001 已标注 Amended）。Vertical Slice 执行手册见 [`vertical-slice-plan.md`](vertical-slice-plan.md)。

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
- [10 脱敏范围与策略](issues/10-redaction-scope.md): 脱敏定案（用户 HITL 整体确认全按推荐）：**四档动作** drop/placeholder/hash/mask——凭证类 hash（同值同指纹保跨请求关联）、身份类 mask 类型保留、内网 IP 网段掩码、证件号 placeholder、私钥块 drop；**介质矩阵**：文本类介质（net header/url/body、struct、action、console、storage、html）全部自动脱敏，**截图/视频用户裁定=外传前人工复核清单**（不做自动模糊）；**规则三件套**（内置默认库 + 用户覆盖文件 + run 规则快照必落盘）；**脱敏日志**三方对应（A 原文 seq ↔ B 脱敏值 ↔ 日志 where+指纹，日志不含原值）；匿名输入 value 粒度定案（A 类 4000 截断不改 + B 类全量过规则），雾区「匿名/无 name 输入控件的 value 记录策略」毕业。验证：selftest 15/15 + 同值同 hash 关联性 + 零原值泄漏断言 + 211e 真实键名命中 9 组。详见 [prototypes/10-redaction-scope/演示报告.md](prototypes/10-redaction-scope/演示报告.md)
- [11 覆盖率模型与补漏采集](issues/11-coverage-model.md): 覆盖率定案（用户 HITL 四项拍板全按推荐）：**已发现**=快照 struct 的交互控件（hover 展开=发现非交互、折叠/隐藏不发现、DOM 不存在的权限项=如实盲区、浮动采集控件排除、staleContent 滞后快照不扫描）；**已交互**=01 操作流（click/change/submit带target/input，key 不参与）；五级对齐链（exact-path→祖先归属→name→id 感知宽松→跨页兜底）+ 未对齐如实进 gaps（快照盲区信号 element-not-in-any-snap / 区域点击 region-click-no-interactive-ancestor）；**coverage.json additive 扩展**（discovery[] + reportView 七类视图 + runs[] 会话链，双层粒度=run 内页面身份级/报告站点级 rollup，name 不进匹配键）；**补漏**=新 runId 照常全量采集（补漏是人的纪律非采集器模式）+ 跨 run 站点级合并五类转移（promoted-by-gap-fill / still-uncovered 第三轮候选等）；实证 01/07 路径方言差并定归一规则（登记 CHANGELOG）。样例：[prototypes/11-coverage-model/demo/out/](prototypes/11-coverage-model/demo/out/)
- [12 V1 验收核验清单](issues/12-acceptance-checklist.md): 《开发计划》§14 十一条逐条转成「操作 / 检查对象 / 通过判据 / 产物位置」四元组（用户 HITL 逐条过、无修改）：判据优先引用已冻结值与既有断言（SIM_THRESHOLD=0.92、IDENT_TH=0.92、Δ≤300ms、零原值泄漏、struct-v0.1 护栏），新定阈值仅 6 个（抽样类 3 条 ×4、视频相邻段 ≤1s 且覆盖 ≥90%、通过线 = 0 FAIL 且 DEGRADED≤3 须写明缺口与去向）；载体 = `docs/v1-acceptance-checklist.md`（勾选表）+ `npm run verify:v1 -- <runId>` 四子命令（archive/sensitive/sample/report，报告随 run 归档），**脚本只出事实、人工判断不得代答**；失败回指粒度 = 工单 + 定案部位（Q 编号/冻结值）+ Phase 参考列；内网最终验证仅留条目（Out of scope 措辞）不展开。详见 [docs/v1-acceptance-checklist.md](../../docs/v1-acceptance-checklist.md)

- [13 采集期高危秘密源头阻断](issues/13-capture-time-secret-suppression.md): capture-time suppression 定案（用户 HITL 三项拍板）：**拦截点 = capture writer 写盘前**改写落盘数据形态（三写盘点：request 的 headers/url/postData、response 头含 Set-Cookie、requestfinished 后异步读 body 再落盘前）——不改浏览器实际请求、不需 CDP 拦截（观察不改纪律不冲突）；**命中判据三层 OR**（高危头名 × 高置信值形态 JWT/Bearer/AKIA/私钥块/key=value × URL/JSON/storage 键名），规则子集复用 10 的 rules-draft.json 时机提前；**落盘形态 = sha256:前8 指纹 + 形态标签**（`bearer:sha256:…`/`cookie:sha256:…`，同值同指纹保关联，密码走 `<password>` 占位）；九文本通道实测零明文（含请求侧 Cookie 走 context.cookies() 补捕获）；**截图/视频不适用 capture-time**（像素栅格无可拦值）→ 人工复核清单 + capture 侧只产精准指针；误伤 0/20、引擎开销亚毫秒级（+0.03ms/请求量级）、**body 扫描上限 128KB**（100KB 约 0.37ms/请求线性增长实测支持）；A 类值形态收窄按 ADR-0002 + schema CHANGELOG additive 落地。断言脚本 `assertNoPlaintextSecrets` 已导出供 22 复用。证据：断言 9/9 PASS（主审独立重跑一致）+ 双轴审查 PASS WITH NON-BLOCKING NOTES（2 条当场修、5 条归 22）。详见 [prototypes/13-capture-time-suppression/演示报告.md](prototypes/13-capture-time-suppression/演示报告.md)

- [14 可外发的脱敏证据包](issues/14-exportable-evidence-bundle.md): 证据包定案（用户 HITL 三项拍板，含一次 BLOCK→修复→干净复测闭环）：**七清单兑现**——`analysis/evidence/` 按类型分文件 + seq 索引（actions/network/page-states/structs/screenshots 必选 + body 摘要/WS/视频引用按需预留），双路径实测 ≤2 跳、独立盲读找证据仅开 7 文件；**evidence 双写落地**——六清单条目保留 `evidence:[seq]`（内网溯源）+ 新增 `evidencePack`（外发必达），顶层 index.json 加 `selfContained:true` + `entries.evidence` + `redaction.sourceNote` 诚实标注；**体积**：默认档 7.15MB（97.7min 会话，截图 70.8%）/ 极限裁剪档 4.40MB / **整包软上限 50MB**（用户拍板），tar.gz −32%；脱敏一致性 = evidence 层全量过 10 规则 + 六清单 URL 补过 netUrl（213 处）+ 截图 14 张复核清单全定位；审查揪出 B1（六清单原值泄漏 + 09 诚实标注被覆盖）→ 修复（URL 补脱敏 + 标注保留 + G 项脱敏断言）→ 干净复测 PASS；`assertEvidenceReachable(analysisDir)` 七类检查导出供 22 复用，反向用例 3/3；盲读三方交叉（自模拟 8/8 + 审查独立复跑无实质偏差 + 复测抽测两跳可达）、零悬空 1031 条。10 规则库素材（KR12 补 sugsid、VR01 hex 误伤 12 处）登记归 10 补样。详见 [prototypes/14-evidence-bundle/演示报告.md](prototypes/14-evidence-bundle/演示报告.md)
- [21 收尾→整理→外发包接线与一键体验](issues/21-finalize-organize-wiring.md): 接线定案（用户 HITL 四项拍板，审查 BLOCK×2 + 复测 BLOCK×1 → 三轮干净复测 PASS WITH NOTES）：**编排进程 + 三独立子进程**（`start.cmd → run-session.js` 依次拉起 capture-child / organize-cli / export-bundle），选独立进程理由=崩溃隔离（采集崩 raw 已落盘、整理崩 raw 不受影响）+ 可重跑；**幂等=字节级**——`generatedAt` 由 raw 时间线最大 ts 确定性推导（方案甲，修复全在 21 侧不碰冻结 09；`P21_DISABLE_DETERMINISM=1` 复现差异证非真空），保留旧键 + 并列新增 `rawCompletedAt`（schema CHANGELOG additive），墙钟只进 manifest；**失败兜底**=organize 只读 raw + manifest 记 failed+补救命令；**崩溃三道安全网**=append-only 时间线（kill -9 后全行可解析）+ 撕裂尾行原样隔离（字节零丢失 + meta.integrity）+ 启动扫描补封口（reason=seal-repaired-crash 如实标注，manifest capture.status/sealReason 同步纠正不与 degraded 打架）；**外发四件套**=manifest + 六清单 + evidence 证据包 + verify-report（FAIL 也如实进包），打包前三重保险（index/evidence 归一化 + manifest 路径字面量清洗，旧产物实测兜住），**凡进包文字一律不含 A 类 raw 路径字面量**（12 处全局扫描进包 0）；一键体验=中文分步提示 + 自动打开产出文件夹（5 类开发术语泄漏如实记录判降级，V1 由 05+21 收敛；英文路径撤回判失败改 NOTE；核验失败中文告警）；stdin-enter 三入口同路 finalize 补测通过。遗留去向：undefined.png 归 14、体积预算归 18、verify:v1 全套归 22。详见 [prototypes/21-finalize-organize-wiring/演示报告.md](prototypes/21-finalize-organize-wiring/演示报告.md)

## Not yet specified

> **2026-09-06 审计销账**：下列条目中，标注「→ 工单 NN」的已毕业为精确工单（不再属雾区）；未标注的维持雾区或已按审计结论处置。

以下雾区随 frontier 推进逐步毕业为工单；当前还不足以写成精确问题：

- 长时间会话的磁盘 / 性能预算：快照数量侧已由 06 定案（相似度去重 + min-interval 限流 + important 旁路），03 已定视频录制档位；**09 已补 B 类档案期瘦身定案**（slimmed：同身份成员 B 类不展开详情，不删 A 类数据）；剩余为**capture 期体积上限决策**——单快照截图/结构大小、视频分段与总量上限、磁盘水位清理策略。**→ 工单 18**（2026-09-06 审计毕业）。
- 多标签页 / 多窗口会话的合并与归属（用户并行开多个平台窗口时的处理）。**→ 工单 17**（2026-09-06 审计毕业；此前未标注去向）。
- Console 与网络错误信号的记录规范（§5.8"原始现场记录"的一部分；**console 的脱敏档位已由 10 定案**：值形态兜底自动脱敏，记录规范本身仍待定）。**→ 工单 16**（2026-09-06 审计毕业，与 Storage 合并；此前未标注去向）。
- 悬浮控件的多 frame 门禁：`buildFloatUi` 无 frame 判定，含 iframe 的页面会出现多个「采集控件」按钮（05 R3 实跑观察，待处置）。**→ 工单 17**（2026-09-06 审计归属）。
- 页面 console 不落盘：`raw/logs/console.log` 仅记录 Node 侧日志，页面内 console（如 `[ac-float]`）是排障盲区（05 审查发现）。**→ 工单 16**（2026-09-06 审计归属）。
- CSP 受限页面的注入事件出口：`connect-src` 限制下原型期 fetch collector 静默失败 → 悬浮三入口失效只剩关窗；V1 切 `Runtime.addBinding` 前需明确（01 已定 addBinding 为终态，此处为迁移前风险登记）。**→ 随 01 addBinding 迁移落地，22 Vertical Slice 复查**（2026-09-06 审计归属）。
- 快照触发参数的校准补样：QUIET_SIG / QUIET_ANY / MIN_INTERVAL / MAX_WAIT 四参数维持原型默认值、缺「半渲染/漏拍」反例数据；重 canvas / 重表格 / 长列表等站点形态未覆盖（06 resolve 时拍板「本工单不补跑」）。**→ 工单 20**（2026-09-06 审计毕业）。
- **快照去重/限流与结果态快照的冲突**（08 F4+F5 实证）：submit-before 重置 min-interval 会吞掉 1.2s 后的提交结果快照；值变化型更新（表格数值刷新）sim 0.92–0.96 被 06 相似度去重判重 → §5.7「返回结果 → 页面变化」链路的**变化端快照可能缺失**。**B 类侧已由 09 定案闭环**（resultUnobserved 显式标注 + coverage 暴露，不假装链路完整）；**capture 侧修复**（触发与限流参数如何不吞结果快照）。**→ 工单 19**（2026-09-06 审计毕业：本条触碰 §4.2「不得因采集期智能判断漏采」，属 REVISE 不属可选优化）。
- **整理管线参数补样**（09）：struct 离线载体的 IDENT_TH=0.92 已冻结但未经独立校准（3 run 零误归、灰区观测薄）；FLOW_GAP_MS=300000 / ENTER_NEAR_MS=10000 / STEP_ACTION_BACK_MS=60000 三参数标「待补样」（机制已由 fixture 正反构造锁门，缺真实站点数据）；path 归一 {hash} 分支待真实样本命中。**→ 工单 20**（2026-09-06 审计毕业；允许据实测挑战冻结值，须走 ADR 修订）。
- 归因参数补样（08）：PRE_MS=150 / POST_MS=1500 / 时间邻近分界 300ms 缺反例数据（baidu 样本对 POST 500–3000 不敏感）。**→ 工单 20**（2026-09-06 审计毕业）。

## Out of scope

- **双击免安装 exe 打包**：用户裁定 V1 以脚本一键启动为准，打包形态延后（对应《开发计划》§5.1 的一键启动需求在 V1 内降级承接）。
- **内网真实业务站点适配与测试**：用户明确"框架完成后作为独立后续任务"；届时真实系统暴露的新决策（登录方式、下载鉴权、特殊控件）应作为**新 effort** 起图，不并入本地图。
- **自建模拟业务靶场**：用户原裁定"开发期以公开网页验证，不为验证搭建模拟平台"。**2026-09-06 审计收窄**：用户在审计中明确"可自由使用公开网站、本地测试站点、自建模拟业务系统进行实验" → 允许为 **Vertical Slice（工单 22）搭建最小本地模拟业务系统**（下载 + 登录 + 业务表单 + SPA 组合在公开站无法稳定复现）；**不替代公开站点验证**，框架不得对靶场硬编码（通用框架原则 §3）。除该例外，原裁定不变。
- 《开发计划》§11 明确 V1 不发展的内容：通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动生成业务需求文档 / 自动重建前端 / 自动生成平台数字孪生。

## 地图收尾（2026-09-06，工单 12 resolve 后）

- **前沿：清空。** 12/12 工单全部 resolved，无 open 票、无未认领票，本单未新开工单（清单是收口判据，不新增功能、不新开决策）。
- **Destination 交付物（两张落地文档均已交付）**：
  1. 数据契约 V0.1 — `docs/schema-v0.1.md`（04 定稿，06/08/09/10/11 以 additive 追记）；
  2. V1 验收核验清单 — `docs/v1-acceptance-checklist.md`（12 定案，十一条 × 四元组 + 失败回指 + 脚本入口登记）。
- **Not yet specified 去向核对（逐条如实登记）**：
  - **已带「V1 实现期按需毕业 / 参数补样」去向（8 条）**：capture 期磁盘与体积上限；快照触发四参数补样（QUIET_SIG/QUIET_ANY/MIN_INTERVAL/MAX_WAIT）；capture 侧「结果态快照被去重/限流吞掉」修复；整理管线参数补样（IDENT_TH 独立校准、FLOW_GAP/ENTER_NEAR/STEP_BACK、path 归一 {hash}）；归因参数补样（PRE/POST/300ms）；悬浮控件多 frame 门禁；页面 console 不落盘；CSP 受限页注入事件出口（V1 切 Runtime.addBinding 前需明确）。
  - **未显式标注处置去向（2 条，如实登记、不在本图内裁定）**：① 多标签页 / 多窗口会话的合并与归属；② Console 与网络错误信号的记录规范（脱敏档位已由 10 定案，记录规范本身仍待定）。建议 V1 交付期首轮排期时裁定归属（V1 实现 vs 另起 effort）。
- **Out of scope 复核**：4 条不变（双击免安装 exe 打包 / 内网真实业务站点适配与测试 / 自建模拟靶场 / 《开发计划》§11 V1 不发展内容），均不毕业。
- **下一步（地图之外，2026-09-06 审计后修订）**：**暂不进入批量 V1 编码交付**。审计回到原始《开发计划》逐条核对后，重开前沿并新增 10 张工单（见下节）。放行条件 = **13、14、15、19、21 resolve + 22 Vertical Slice 通过**。内网真实业务站点适配与测试按 Out of scope 另起新 effort（不变）。

---

## Post-Wayfinder 审计新增前沿（2026-09-06）

> 审计报告：[`docs/post-wayfinder-audit.md`](../../docs/post-wayfinder-audit.md) ｜ 切片手册：[`vertical-slice-plan.md`](vertical-slice-plan.md)
> 修订生效：**ADR-0001 Amended**、新增 **ADR-0002**（capture-time 高危秘密阻断）、**ADR-0003**（B 类自包含证据包）；Schema V0.1 CHANGELOG 已 additive 登记；验收清单 §2.10 追加判据 ⑥⑦。

| 票 | 标题 | Type | Status | Blocked by | 分类来源 |
|---|---|---|---|---|---|
| [13 采集期高危秘密源头阻断](issues/13-capture-time-secret-suppression.md) | capture-time suppression vs export-time redaction | prototype | open | 02, 04, 10 | REVISE（不变量 #5） |
| [14 可外发的脱敏证据包](issues/14-exportable-evidence-bundle.md) | B 类自包含，evidence 双写 | prototype | open | 09, 10, 13 | REVISE（不变量 #6） |
| [15 下载行为与产出文件记录](issues/15-download-artifact-capture.md) | `download.*` kind 与文件策略 | prototype | open | 04 | ADD（不变量 #7） |
| [16 Console 与浏览器状态记录规范](issues/16-console-and-storage-signals.md) | console.* / storage.* 是否纳入 V1 | prototype | open | 04 | ADD（§5.8 / §8） |
| [17 多标签 / 多窗口 / 多 frame 归属](issues/17-multitab-multiframe-session.md) | 归属 + 悬浮控件 frame 门禁 | prototype | open | 01, 04 | ADD（§5.2 / 05 遗留） |
| [18 采集期体积与性能预算](issues/18-capture-volume-budget.md) | 配额、磁盘水位、降级码 | prototype | open | 03, 04, 06 | ADD（§12） |
| [19 采集侧结果态快照保护](issues/19-result-snapshot-protection.md) | 去重/限流不得吞结果 | prototype | open | 06, 08 | REVISE（§4.2 不漏采） |
| [20 参数校准补样](issues/20-parameter-calibration.md) | 快照/归因/整理三组参数 | prototype | open | 06, 08, 09 | VERIFY（§12 先验证再决定） |
| [21 收尾→整理→外发包接线与一键体验](issues/21-finalize-organize-wiring.md) | finalize→organize→export + 崩溃兜底 | prototype | resolved | 05, 09, 13, 14 | ADD（§3 第 7–9 步） |
| [22 端到端 Vertical Slice（放行闸）](issues/22-vertical-slice-e2e.md) | 八问盲读 + 零明文硬断言 | prototype | open | 01–11, 13, 14, 15, 19, 21 | ADD（审计要求） |

**执行顺序（阻塞优先）**：13 → 14 → 21 → 15 → 19 → 16 → 18 → 17 → 20 → **22（闸）**。

**纪律**：① 新票一律「先实验再定案」，禁止无证据的确定结论；② 冻结值（SIM_THRESHOLD / IDENT_TH）若被真实样本证伪，走 ADR 修订不得悄改；③ 22 未过不进批量实现，失败回指到具体工单与定案部位。
