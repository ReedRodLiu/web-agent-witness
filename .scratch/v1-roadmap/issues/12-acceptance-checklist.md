# 12 V1 验收核验清单

Type: task
Status: resolved
Blocked by: 09, 10, 11

## Question

把《开发计划》§14 的**十一条 V1 验收标准逐条转成可执行核验步骤**，使开发完成后按清单在公开站点跑一次人工操作，即可判定 V1 是否达标。

需要定案的子问题：

1. 每条验收的操作化：对应的"操作 / 检查对象 / 通过判据 / 产物位置"（如"点击了哪些主要控件"→ 检查操作事件流能否还原控件文字与序列；"敏感信息经过处理"→ 检查 B 类档案敏感字段扫描为 0）？
2. 核验执行的载体：一份核验清单文档（逐条勾选）+ 必要的核验脚本 / 扫描命令（如敏感字段扫描、快照抽样），放在仓库哪个位置？
3. 未达标时的处置约定：每条失败 → 回指到哪个工单 / Phase 修正？（验收清单是 V1 路线在终点处的"收口判据"，本身不新增功能。）
4. 与开发计划 §14"进入内网后选真实业务流程最终验证"的衔接：本地图只覆盖公开站点核验；内网最终验证属 Out of scope（见 map），在清单中预留但不展开。

## 参与方式

本工单为 HITL：Agent 在 09/10/11 全部定案后起草十一条验收核验清单，与用户逐条确认判据。

## Comments

### 2026-09-06 认领（主会话）

前置 09/10/11 均已 resolve，本单为地图前沿最后一张决策票。已读事实源：《开发计划》§14 十一条原文 + §5/§7/§9 相关要求、map（Notes 既定决策 + Decisions 01–11 + Out of scope）、docs/schema-v0.1.md（目录树 / 信封 / kind / redaction 落点）、CONTEXT.md glossary、06/07/08/09/10/11 各定案中的可量化判据（SIM_THRESHOLD=0.92、struct-v0.1 护栏、Δ≤300ms、IDENT_TH=0.92、脱敏零泄漏断言、coverage 七类视图与五类转移），并核对真实 run 产物形态（`out/run-…7ed0` 与 `…211e`：raw/timeline.ndjson + raw/meta/snapshots.json + raw/logs/console.log）。

计划：① 起草 `docs/v1-acceptance-checklist.md`（十一条 × 操作/检查对象/通过判据/产物位置 + 失败回指 + 脚本入口登记）；② 与用户 HITL 逐条确认判据（可量化判据引用冻结值，新定阈值单独标出拍板）；③ 定案后回写本工单 Answer、map Decisions so far 加 12 行、宣告 Destination 达成。

纪律：plan-only——本单只产出清单文档与判据定案，不实现核验脚本本体、不写 V1 框架代码；判据措辞用平实语言先说清「怎么算过」再列技术细节（11 拍板反馈沿用）；不臆测业务含义；不新采公开站点。

## Answer

**V1 验收核验清单定案**（2026-09-06，用户 HITL：**十一条判据逐条过、逐条通过、无修改**；六个新定阈值全部按推荐值拍板）。文档：[docs/v1-acceptance-checklist.md](../../../docs/v1-acceptance-checklist.md)

### 一句话版本

V1 做完以后，找一个人**在公开网站上像真实业务人员那样完整操作一遍**（只操作一次），采集器在后台自动留痕。操作结束后打开产出的档案，按清单**十一条逐条打勾**：每条都先说清「怎么算过」——不看代码、不看开发过程，只看档案本身能不能回答那个问题；打叉的按清单里写好的「失败回指」退回对应工单的定案去修，修完再跑一遍。有些条目的答案是「降级通过」：缺口被如实标注出来了（比如「提交后没拍到结果页」）但没有假装链路完整——这算过，前提是缺口写清楚、去向写明。十一条判完，就得到 V1 是否达到可用状态的结论。

### 十一条判据（摘要，完整四元组见文档 §2.1–§2.11）

| # | §14 原文 | 怎么算过（一句大白话） | 关键判据与来源 | 产物位置 |
|---|---|---|---|---|
| ① | 从哪个页面开始 | 不看过程就能说出起点页，且与实际一致 | 首行 `meta.session` 且 v=1（04 Q3）+ manifest.targetUrl 三方一致 + 首条导航行可定位 | manifest.json / raw/timeline.ndjson / analysis/index.json |
| ② | 依次进入哪些页面 | 能排出访问顺序，切换没有整段丢失 | 每次切换有 `action.nav`/`action.route`；flows 步骤 ≥ 实际切换数；身份不靠 URL（09 Q2/Q3） | analysis/flows.json、pages.json |
| ③ | 点击了哪些主要控件 | 读得出控件文字（或位置）、顺序对、无幽灵项 | target.name/path（01 F7）；未对齐必进 gaps 带原因码（11 Q1）；悬浮控件排除 | raw/timeline.ndjson、analysis/coverage.json |
| ④ | 页面当时什么样 | 抽几张截图确实是当时画面 | ref 可达 + important 必带图 + 目视抽样 ≥3 张（含起始页/重要态/结束前） | raw/blobs/shot/、snapshots.json、manifest.json |
| ⑤ | 主要文字和组件 | 只给结构树不给截图，也能说清页面用途与控件 | struct 可解析 + 盲读抽样 3 张零实质偏差 + budgetHit 可见（07 护栏） | raw/blobs/struct/、analysis/snapshots.json |
| ⑥ | 重要弹窗或状态 | 弹窗/菜单/Tab/展开都有独立记录且没被去重吃掉 | why 集合齐 + important 无 skip（06）+ 弹窗独立身份（09 M1）+ 盲区如实声明 | raw/timeline.ndjson、snapshots.json、pages.json、coverage.json |
| ⑦ | 主要网络请求 | 后台交互都能找到请求，接口清单收敛正确、参数只留键名 | 白名单 net.* + status/timing（08 F7）+ path 归一（09 Q3）+ 键名黑名单自检零命中 | raw/timeline.ndjson、blobs/body/、endpoints.json |
| ⑧ | 操作/请求/结果对应 | 抽几条链路能串起来，且措辞只说「候选」 | basis 三档 + Δ≤300ms【冻结】+ multi:N 全列（08）+ resultUnobserved 如实标注（09） | analysis/correlation.json、endpoints.json |
| ⑨ | 视觉兜底 | 有连续录屏兜底，且截图也在（视频不唯一） | 分段文件存在可播 + 相邻段 ≤1s 且覆盖 ≥90% + manifest 降级声明（03/04） | raw/blobs/video/、timeline（video.seg）、manifest.json |
| ⑩ | 敏感信息经过处理 | B 类扫不出任何原始敏感值，有台账与复核清单 | 三件齐备 + **零原值泄漏 = 命中 0**（10 既有断言）+ A 类不外发（04 F1） | analysis/redaction/、index.json |
| ⑪ | 尚未探索的功能 | 「没点过」的清单抽验确实是我没点过的，盲区如实声明 | 七类视图齐（§9）+ 抽验 ≥3 项 + 五类转移（11 Q3）+ knownBlindSpots 不假装穷尽 | analysis/coverage.json |

判据优先引用已冻结数字与既有断言（SIM_THRESHOLD=0.92、IDENT_TH=0.92、Δ≤300ms、MAX_WAIT 3000ms、零原值泄漏断言、struct-v0.1 护栏），**不新造标准**。

### 新定阈值（T1–T6，用户拍板「全部按推荐值」）

| 编号 | 条目 | 定案值 |
|---|---|---|
| T1 | ④ 截图目视抽样 | ≥3 张（必含起始页、一个重要态、结束前最后一屏） |
| T2 | ⑤ struct 盲读抽样 | 3 张（建议含 1 表格页 + 1 弹窗/菜单态；站点无表格则放宽） |
| T3 | ⑧ 关联链路抽验 | ≥3 条真实链路 |
| T4 | ⑨ 视频连续性 | 相邻段间隔 ≤1s 且覆盖会话时长 ≥90% |
| T5 | ⑪ 覆盖抽验 | ≥3 项「发现未交互」 |
| T6 | 全清单通过线 | 0 条 FAIL；DEGRADED ≤3 条且每条写明缺口与去向（呼应 §14「基本实现即达可用」） |

### 核验执行载体（形态登记，V1 编码期落地）

- 清单文档：**`docs/v1-acceptance-checklist.md`**（勾选表 + 脚本入口登记 + 失败回指总表 + 阈值登记表）；
- 脚本总入口 **`npm run verify:v1 -- <runId>`**，下分四项：`verify:archive`（档案完整性与 ref 可达）、`verify:sensitive`（B 类全量敏感扫描）、`verify:sample`（抽样导出供人工判断）、`verify:report`（汇总产出 `<runId>/verification-report.md`，**报告随 run 归档**）；
- 形态沿用 06/07/08/09/10 各原型 selftest（纯离线 node 脚本、零外部依赖、PASS/FAIL 计数并落报告）；测试集按 10 Q5「合成 fixture 双轨」先例重建（`DEMO_*` 假值 + 真实 run 键名复核），**不新采公开站**；
- **脚本只出事实、不下结论**：截图目视、struct 盲读、链路抽验、覆盖抽验四项判断必须由人做，脚本不得代答。

### 失败回指（粒度经用户拍板）

**工单级 + 该工单定案的具体部位（Q 编号 / 冻结值 / 断言口径）**，并附《开发计划》Phase 作定位参考列（文档 §4 总表）。回指一律指向既有定案修正——**清单是收口判据，本身不新增功能**。例如：④ 失败 → 03（截图通道）/ 06（important 旁路、稳定判据四参数待补样）；⑧ 失败 → 08（正向三参数、反向 src、候选因果词表）/ 09（resultUnobserved）；⑩ 失败 → 10（介质矩阵、四档动作、三件套）。

### 内网最终验证（预留条目，措辞经用户拍板取草案版）

勾选条目标「**不在本清单范围**」+ 一句话引用 map「Out of scope」（内网真实业务站点适配与测试 = 框架完成后的独立后续任务，届时新决策应另起新 effort）+ 一句「本清单只覆盖公开站点核验，不展开内网判据」。**仅预留，不展开。**

### 证据与纪律

- 判据可追溯：每条判据均标注来源（工单编号 + Q 编号 + 冻结值），无一条凭空新造；
- 事实核对：动笔前核对真实 run 产物形态（`out/run-…7ed0`、`…211e`：raw/timeline.ndjson + raw/meta/snapshots.json + raw/logs/console.log），判据中的文件/字段命名据此落笔，V1 侧新增（manifest/blobs/analysis）按 04/09/10 定案；
- plan-only：不实现核验脚本本体、不写 V1 框架代码；不新采公开站点；不臆测业务含义。

### 收尾状态

- 工单 Status → resolved；map Decisions so far 已加 12 行；
- **本单为地图最后一张工单**：resolve 后前沿清空（12/12），map 上已宣告 **Destination 达成**（两张落地文档均已交付：数据契约 V0.1 `docs/schema-v0.1.md` + V1 验收核验清单 `docs/v1-acceptance-checklist.md`）；
- 雾区：本单无毕业条目（未新增功能，也未新开决策）；既有 10 条雾区逐条核对，8 条已带「V1 实现期按需毕业 / 参数补样」去向，2 条（多标签页/多窗口会话、Console 记录规范）未显式标注去向，已在 map 收尾节如实登记，建议 V1 交付期首轮排期时裁定归属；
- **决策阶段结束**：V1 编码交付阶段可启动（写代码属地图之后的交付期，不在本地图内）。

## 产出

- V1 验收核验清单文档（十一 条 × 操作化判据，含核验命令 / 脚本入口）；
- 该文档作为 V1 开发交付的收口文件。
