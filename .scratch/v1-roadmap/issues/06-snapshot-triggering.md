# 06 状态快照触发与限流去重

Type: prototype
Status: resolved
Blocked by: 01

## Question

**什么时候建立新的状态快照、什么时候不建**（§5.3 + §12"避免快照过多"）？这是 Phase 2 的核心决策。

需要验证与定案的子问题：

1. 触发源：导航 / 用户操作后 / 显著 DOM 变化（MutationObserver 聚合）/ 弹窗 / 下拉 / Tab / 编辑态开合 / 手动保存——各自如何判定？
2. 页面稳定判据：如何判断"页面变化已经稳定、可以拍照"（network idle？rAF 静默窗口？固定防抖？），避免拍到半渲染中间态？
3. 快照风暴防护：相似度去重与限流策略（相邻快照高度相似时跳过？结构指纹阈值？），同时保证不丢掉弹窗、提交前后等**重要业务状态**（§7.2 去重不得破坏业务状态）。
4. SPA 路由变化（pushState / popstate）与"业务页面语义切换"的关系（只换局部组件 vs 真正进入新页面）。

## 验证方式

在公开站点按真实业务节奏人工浏览一轮，统计触发数量、相似度分布与遗漏的重要状态，校准阈值。

## 产出

- 状态快照触发策略定案（触发条件 + 稳定判据 + 限流去重参数）；
- 原型验证数据（触发数 / 去重率 / 遗漏抽查），供 04 Schema 的快照字段定稿参考。

## Comments

- 2026-09-05 主会话认领（orchestrator）：已读三份事实源（本工单 / map Notes+Decisions / schema-v0.1 §2 snap.* + 05 交互定案）。计划：① 搭 `prototypes/06-snapshot-triggering/` 脚手架（复用 01 buildGlue + 05 buildFloatUi，新增第三段 snap-glue 注入 + Node 侧调度器：稳定判据轮询 / 结构指纹相似度去重 / 限流 / stats.json 校准数据）；② 探针回归 + fixture 自测（确定性验证触发/稳定/去重）；③ 委派干净 Cua 子代理公开站点按业务节奏实跑（saucedemo + jqueryui 组件页），证据落 `out/t06-cua-evidence/<runId>/`；④ 独立双轴审查；⑤ 阈值类主观判断（相似度阈值/静默窗口/最小间隔等）整理决策问题清单交用户 HITL 拍板，工单保持 claimed 不自动 resolve。边界确认：手动保存（why:'manual-save'）已由 05 定案不重开，本工单只做自动触发策略 + snap.* 内容字段定稿素材。
- 2026-09-05 Cua 采集子代理 R1 实跑（run-2026-09-05T05-08-24-3369，PARTIAL）：浏览脚本 E1–E11 全部真实执行、进程正常收尾（context-close 兜底），**但页内事件通路在 https 公开源上 100% 静默失效**——timeline 仅 nav/snap(nav) 类行，零 click/route/suggest。根因 A1：页内 `fetch(keepalive) → http://127.0.0.1` 被 Chromium **Private Network Access 硬拦**（public→local），fixture 自测全绿系 file:// 不触发 PNA，盲区被 R1 首次揭开。次要发现：A3 float-stop 失效与 A1 同根因（meta.stop 也是页内 fetch）；UIA 树中 edge://permission-request-dialog 隐藏文档存在悬浮控件同名副本（按 label 找 token 会误中，须按右下角坐标过滤）；原生 select 弹层打开时主窗口 UIA 树超时（A4）。
- 2026-09-05 主会话修复（最小修复 + 传输升级）：① PNA 预检头修复实证**无效**（probe direct "Failed to fetch"，Edge 硬拦不认预检头）→ **把 01 定案的 V1 终态传输 CDP `Runtime.addBinding` 提前落原型**：`context.exposeBinding('__acSend')`，01/05/06 三段注入发送函数统一「bridge 优先、fetch 回退」（语义零改动）；② 新增传输健康探针（bridge 在位性 + fetch 回退可达性双查，导航后 1.5s 自动双查留痕）；③ snap-glue 判定修复（自测期发现）：MutationRecord 无 `newValue` 属性（须 attributeOldValue+oldValue/getAttribute 对比）、rAF 帧数不可作活动判据（只反映刷新率，改 longtask）、预渲染隐藏弹窗误报 dialog-open（改 flush 时可见性扫描）、悬浮控件自噪声排除（#ac-float 子树）、开合对合并替换（edit-enter→edit-exit 以结算态落行）、route/nav 竞态（独立 lastRouteUrl）。回归门全绿：bridge 探针（https 上 01/06 双段 glue 经桥可达）✅、snap-glue 探针 ✅、05 probe-float-init（errors=[]、hasRoot=true）✅、06 fixture 自测 16/16 ✅（01 selftest 因其 out/selftest.html fixture 缺失无法运行，属既有环境问题，01 补丁回归由 bridge 探针+06 自测间接覆盖）。
- 2026-09-05 Cua 采集子代理 R2 复测（run-2026-09-05T05-56-39-7ed0，PARTIAL→技术主体 PASS）：**R1 修复全部验证通过**——bridge present=true ×19（页内事件恢复）、float-stop 全链路走通（seq125 meta.seal reason=float-stop）、幽灵副本坐标校验有效、submit-before ×3。校准数据入账：snap.mark 18 条（nav 8 / dom-change 3 / submit-before 3 / menu-open 1 / after-action 1 / route 1 / manual-save 1）；decisions 46 条（keep 13 / skip 28：dup 25 + min-interval 3 / keep-important 5）；sim 分布 n=38（均值 0.696，≥0.92 共 25 条全被去重正确拦截）；waitMs 均值 658ms / max 2236ms。**两项机制明确缺口**：F2（真缺陷）iframe 内文档的 suggest 携带 frame URL、按顶层 URL 匹配被静默丢弃（jqueryui 演示区 iframe 内 dialog-open 即此丢失）→ 已修（findPageByUrl 改 frame 感知匹配）并新增 fixture-iframe + 自测用例（17/17 PASS 锁门）；F1（校准发现，HITL）saucedemo 汉堡菜单为纯 style/transform 切换且无 ARIA role → 现有信号（MutationObserver/可见性扫描）全盲，属已知盲区形态待用户定处置。另：E2 原生 select 弹层 HWND 对 Cua 驱动面不可达（8 条路线全败，属驱动能力缺口非 glue 缺陷，dropdown-change 触发逻辑已由 fixture 键盘路径确定性覆盖）。
- 2026-09-05 独立双轴审查子代理（读 code-review SKILL.md，静态读码 + 磁盘证据逐项比对 + 独立复跑自测）：**结论 PASS WITH NON-BLOCKING NOTES，无 BLOCK 项**。核验确认：四子问题均有实现与验证载体；实跑数据与磁盘一致（126 行 / 18 snap.mark / 46 decisions / sim n=38 均值 0.696 / waitMs 均值 658 max 2236）；传输补丁对 01/05 属最小改动（01 diff 仅 +7 行）语义无回归；snap.mark struct 与 schema additive 兼容、未越界。数据支撑度判定：SIM_THRESHOLD=0.92 分离干净（keep 侧 max 0.903 / dup 侧 min 0.982，n=38 零误杀）可进提案；QUIET_SIG/QUIET_ANY/MIN_INTERVAL/MAX_WAIT 数据不足标注「待补样」；expand-* 与 route path/query 零样本（实现验证缺口）。发现：S1 seal 后落 page-close 行（破坏 seal=末行契约，V1 前必修）、S2 longQuiet 哨兵污染（R2 实测 14/18 条为 13 位 epoch，校准读数不可用）、P1 expand 零验证、P2 route path/query 零验证、P4 manual-save 行缺 important 字段、P6 自测断言实为 16 条（此前 Comments「17/17」系笔误，审查者独立复跑 16/16 PASS）、S3/S4/S5 INFO 项若干（详见审查报告，已归并 README 已知边界）。主会话对 S1/S2/P6 三项关键主张已做磁盘抽查核验，与报告一致。
- 2026-09-05 主会话修复处置（V1 前必修清单全部落地 + 自测扩至 21 断言）：① S1 wirePage 三处 envelope（page-open/nav/page-close）加 finalizing 门禁，保住「meta.seal=末行」契约；② S2 stable 三字段状态为 0 时记 null（判定侧按无穷静默处理），消除 epoch 哨兵污染；③ P1 fixture 增 aria-expanded 折叠面板用例 + expand-open/close 断言；④ P2 经 collector 增 GET /fixture 以 http 同源补 pushState 换 path / 换 query 确定性用例（file:// 上换 path 抛 SecurityError），并暴露**新竞态**：framenavigated 对同文档 pushState 也触发，原「按 URL 对比重置 lastRouteUrl」把基准提前刷成新 URL → route 记录被 classifyRoute 误判 'same' 静默丢弃（hash 用例 pathname 未变不触发该条件，故此前未暴露）→ 修复：基准重置点移至 domcontentloaded（仅真实跨文档加载触发）；⑤ P4 manual-save 行补 important:1。回归门全绿：06 自测 **21/21 PASS**（含 S1/S2/P1/P2 四条新锁门断言）、probe-snap-glue ✅、05 probe-float-init errors=[] ✅。S3（submit-before 跨文档时序滞后）、S5（edge:// 内部页噪声）按 INFO 登记 README 已知边界，V1 处理。待 HITL：阈值包拍板、F1 盲区处置、单行 input 编辑态、E2 驱动缺口登记、数据不足参数的补样策略。

## Answer

**触发策略定案**（2026-09-05，用户 HITL 四项拍板完成，本工单 resolve）。

### Q1–Q4 结论

| 子问题 | 定案 |
|---|---|
| ① 触发源 | 自动触发四机制：**nav**（跨文档导航）/ **dom-change**（MutationObserver 聚合 + 可见性扫描，携带 dialog-open/close、menu-open/close、expand-open/close、tab-switch、dropdown-change、edit-enter/exit 开合语义，开合对合并以结算态落行）/ **submit-before**（表单提交前必拍）/ **route**（SPA pushState/popstate）。**important 旁路**：重要态快照（manual-save、submit-before、menu-open、dialog-open、expand-*、route-path 等）不受相似度去重与最小间隔限流约束（§7.2 去重不得破坏业务状态；fixture 以「path pushState 刻意渲染同 DOM」反向验证旁路有效）。手动保存沿用 05 定案不重开。**单行 input 不作编辑态重要信号（HITL 拍板：维持现状）**，由 change + after-action 兜底 |
| ② 稳定判据 | 双静默窗口 + longtask + 网络在途 + readyState：信号静默 ≥ QUIET_SIG_MS 且任意变化/longtask 静默 ≥ QUIET_ANY_MS，MAX_WAIT_MS 硬上限兜底（超时也拍）。rAF 帧数不可作忙碌判据（只反映刷新率，R1 实证废弃）。stable 三字段状态 0 =「从未发生」记 null（判定侧按无穷静默处理），消除 epoch 哨兵污染（S2 修复） |
| ③ 风暴防护 | 结构指纹相似度去重：sim ≥ **SIM_THRESHOLD=0.92（冻结）** 且非重要态 → skip（why=dup）；min-interval 2000ms 限流 generic 自动快照。R2 校准：snap.mark 18 条、decisions 46（keep 13 / skip 28 / keep-important 5）；sim 分布 n=38（keep 侧 max 0.903 / dup 侧 min 0.982，零误杀），去重未吞任何重要业务状态 |
| ④ SPA 路由语义 | route 记录由 01 glue 的 pushState/replaceState/popstate 钩子发出，classifyRoute 四分类：**path 变化 = 业务页面语义切换（important）**；query 变化 = 记录但不标重要；hash = 纯锚点不触发；same = 丢弃。⚠️ 修复竞态（P2 用例实证）：framenavigated 对同文档 pushState（含 path/query 变化）也触发，不得据其重置 lastRouteUrl（否则 route 被误判 'same' 静默丢弃）；基准重置点在 domcontentloaded（仅真实跨文档加载触发） |

### 参数处置（HITL 拍板 2026-09-05）

| 参数 | 值 | 处置 |
|---|---|---|
| SIM_THRESHOLD | 0.92 | **冻结**（数据支撑充分：n=38 分离干净、零误杀） |
| QUIET_SIG_MS | 800 | 维持原型默认值，标「待补样」（缺半渲染/漏拍反例数据） |
| QUIET_ANY_MS | 300 | 同上 |
| MIN_INTERVAL_MS | 2000 | 同上 |
| MAX_WAIT_MS | 3000 | 同上 |

### 证据锚点

- 实跑校准：`out/run-2026-09-05T05-56-39-7ed0/`（saucedemo + jqueryui，R2；snap.mark 18 / decisions 46 / sim n=38；waitMs 均值 658 / max 2236）
- 回归自测：`out/run-2026-09-05T07-55-35-a396/`（**21/21 PASS**，含 S1/S2/P1/P2 四条锁门断言）
- 探针：probe-snap-glue ✅；05 probe-float-init errors=[] ✅
- 传输实证：bridge（CDP Runtime.addBinding）在 https 公开源 ×19 可达（R1 PNA 拦截修复；01/05/06 三段注入统一「bridge 优先、fetch 回退」）

### 遗留（不阻塞 resolve）

- **F1 信号盲区**（拍板：登记已知边界）：无 ARIA、纯 style/transform 切换的菜单（如 saucedemo 汉堡菜单）对 MutationObserver/可见性扫描全盲 → 已入原型 README 已知边界。
- **E2 驱动缺口**（登记）：原生 select 弹层 HWND 对 Cua 驱动面不可达（8 条路线全败），属测试驱动能力边界而非 glue 缺陷；dropdown-change 触发逻辑已由 fixture 键盘路径确定性覆盖。
- **参数补样**（拍板：本工单不补跑，标注遗留）：静默/限流/上限四参数缺「半渲染/漏拍」反例数据；重 canvas / 重表格 / 长列表等站点形态未覆盖 → 已登记 map 雾区，V1 实现期按需毕业。
- **S3**（submit-before 跨文档提交时序滞后，R2 seq67 实证）与 **S5**（edge:// 内部页 dom-change 噪声混入，snap-00008/00050 实证）按 INFO 登记 README 已知边界，V1 处理。

## Comments 追加（2026-09-09，工单 20 参数校准结果登记）

- **MAX_WAIT_MS 冻结值被挑战修订（→ ADR-0004）**：工单 20 真实样本（55 run / 319 snap，p95=2467 / max=7302，4 例>3000 全为百度结果页）+ 形态靶场实测（longList/chunked 三档 QUIET_SIG 下全部命中 MAX_WAIT=3000 截断提前拍照，证明漏拍由 MAX_WAIT 决定）→ 用户 HITL 拍板：**MAX_WAIT_MS 默认 3000 → 8000**（探索区间 5000–8000，V1 长会话标定后可配置下调，无需再走 ADR）。稳定判据机制不变，只改上限数值。详见 docs/adr/0004-max-wait-revision.md。
- **其余三参数维持冻结（20 实测安全）**：QUIET_SIG_MS=800（QS=400 骨架屏半渲染反例实证 402ms 拍到骨架）、QUIET_ANY_MS=300、MIN_INTERVAL_MS=2000 均无反例，维持冻结，不再属「待补样」。
- 参数可配置化（20 Q4 拍板）：四参数入 config/params.json + manifest.params（source/schemaVersion），20 追记入 schema CHANGELOG。
