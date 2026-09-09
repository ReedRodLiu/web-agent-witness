# 09 整理管线：去重/页面识别/流程/接口整理

Type: prototype
Status: resolved
Blocked by: 07, 08

## Question

采集结束后，整理阶段（§7 + Phase 4）的四项整理如何算法化，使产物达到"可直接交给外部 AI"的质量（B 类档案）：

1. **状态快照去重**：跨时间相似度去重（结构指纹 / 文本相似度），且不破坏弹窗、提交前后等重要业务状态（与 06 的采集期限流去重分工：06 防快照风暴，09 做档案瘦身）；
2. **页面识别与归类**：SPA 下不依赖 URL（§7.3），用什么特征聚类出"首页 / 模块页 / 详情页 / 弹窗态"（标题 / 结构指纹 / 导航上下文 / URL 模式综合）？
3. **操作流程整理**：从操作事件链聚合出业务访问路径（首页 → 模块 → 详情 → 提交 → 返回），切片与聚合规则？
4. **网络接口整理**：请求聚类为接口清单（host / path 模式 / 参数形状），并复用 08 的关联结果标出"该接口由哪些操作触发"；如何避免臆测接口用途（§7.5 红线）？
5. B 类档案的组织方式：页面清单 / 流程清单 / 接口表 / 覆盖报告的索引结构（供 04 Schema 的 B 类布局定稿）。

## 验证方式

用 06/07/08 定案后产出的真实采集样本跑一遍整理管线，输出 B 类档案样例，直接交给 LLM 试读验证可理解性。

## 产出

- 整理管线算法定案（去重 / 页面识别 / 流程提取 / 接口整理）；
- B 类档案样例（挂接本工单）。

## Comments

- 2026-09-06 (WorkBuddy): 认领本工单。前置 07/08 均已 resolve，处于 frontier。计划：① 搭 `prototypes/09-organize-pipeline/`（throwaway，复用 06 指纹口径 + 07 struct 产物 + 08 analyze-attribution.js，不重写归因器）；② 五模块离线管线：跨时间快照去重（档案瘦身，保护 important；F4+F5 变化端缺失以覆盖报告显式标注处置）/ 页面身份聚类与四类归类（弹窗态走 struct.dialogOpen 硬信号）/ 流程切片聚合 / 接口聚类复用 08 归因（§7.5 无用途字段）/ B 类档案组织（index.json + pages/flows/apis/coverage，08 关联落 apis/correlation.json）；③ fixture 自测断言锁门（每个实现分支含反向用例）；④ 对 ≥2 个真实 run（a9ce saucedemo / 211e baidu / 7ed0 校准）跑完整管线出 B 类样例，LLM 盲读子代理仅读 B 类产物按问卷作答、对照截图/时间线核偏差；⑤ 独立双轴审查 + trust-but-verify → 修复回归 → HITL 五项拍板 → resolve 回写。
- 边界确认：plan-only 不写 V1 框架代码；脱敏归 10，B 类样例以公开站点样本验证、标注「未脱敏、仅验证用」；B 类布局定稿后按 additive 纪律登记 schema CHANGELOG；全程只读公开站点、不自动操作业务；同一文件串行 Edit；拍板前不 resolve。
- 2026-09-06 完成回执（orchestrator）：① 原型 `prototypes/09-organize-pipeline/`（纯离线零依赖，五模块 M1–M5，复用 06 指纹口径 + 07 struct 产物 + 08 analyzeRun 未重写）；② fixture 自测 **56/56 PASS**（T1–T27，含反向用例与时序显式构造）；③ 三真实 run 实跑（a9ce/211e/7ed0）出 B 类七件套样例；④ LLM 盲读双样本验证 PASS（可核对项零实质偏差、§7.5 红线盲读实证）；⑤ 独立双轴审查 PASS WITH NON-BLOCKING NOTES（S1/S2/S3 修复落地后复归 56/56）；⑥ 用户 HITL 四项拍板全按推荐。见 Answer。
- 2026-09-09 additive 追记（工单 23 resolve）：**M3 `resultUnobserved` 判据已扩展反证输入**——19 修复后 capture 侧能拍到结果态，但 M3 原判据「submit 后第一张 kept 快照身份未变 → 报缺口」对 F5 类「值变身份不变」仍误报（实测 E5 修复 run e413 报 1，三连查询结果全部已拍到）。23 定案（additive，IDENT_TH=0.92/身份分组/slimmed 三重保护零改动，本 Answer 冻结语义不变）：仅对已标 1 的 submit 步评估证据，命中即置 0 并附 `step.resultEvidence`——主证据=`snap.result.bySubmitSeq === 本 submit.seq`（结果态锚点自归因，无窗）；辅证据=`why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0`（上界=下一 submit.ts）。回归：16/27 实验 run 误报归零、真漏拍（89ef/4765）仍=1、本票 3 个真实样例零漂移。原型与断言（供 22 复用）在 `prototypes/23-resultunobserved-09-linkage/`。V1 实现期须把该判据扩展并入正式 organize（extract-flows），并保留「老数据无证据字段时行为与冻结一致」的降级路径。

## Answer

**整理管线定案**（2026-09-06，用户 HITL 四项拍板全按推荐）。原型：[prototypes/09-organize-pipeline/](../../prototypes/09-organize-pipeline/README.md)。

### Q1–Q5 定案表

| 子问题 | 定案 |
|---|---|
| ① 跨时间快照去重（Q1 拍板） | **IDENT_TH=0.92 冻结**（B 类身份组阈值，起点复用 06 数字；载体为 struct-v0.1 离线树，与 06 活 DOM 口径的公式适配修订两处随定案：0/0 特征取中性值 1、dialogOpen 异态 sim=0）。**三重保护**：important 永不 slim；弹窗态独立身份（§7.2/§7.3）；**身份归属按 snap.mark 的 page.url（触发时刻）**——06 S3 内容滞后实证的修正，滞后快照带 staleContent 注记。瘦身语义 = B 类不展开成员详情（保留 seq 证据），**不删数据、A 类不动**；灰区 [0.90,0.92) 拒归留痕（greyZonePairs） |
| ② 页面识别归类（Q2 拍板） | **四类判据定案**：dialog-state = struct.dialogOpen 硬信号；home = 首个内容页身份 ∪ 最大回归次数身份（一致→定案，**分歧→并列候选不硬选**，a9ce 实证避免误定案）；module = 前进出边目标 ≥2；detail = 前进入边 1 且前进出边 0。**转移边区分前进/回归**（目标已见 = 回归边，不算下钻）；弹窗转移作 overlay。URL 模式归一仅辅助输出（§7.3 不依赖 URL） |
| ③ 流程切片聚合（Q2 拍板） | 片段边界 = page-open ∪ 相邻快照 gap > FLOW_GAP_MS；路径步 = 身份变化；enterVia = 10s 窗内 nav/route；步内操作 60s 回看窗口；submit 后身份未变 → **resultUnobserved=1**（F4+F5 缺口显式暴露进 coverage.gaps，不假装链路完整）；returnTo/return-home 标注 |
| ④ 接口整理（Q3 拍板） | endpoint 组 = method + host + **path 归一**（数字段→{n}、UUID→{uuid}、≥16hex→{hash}；211e 实证 1067 请求收敛 212 组）；参数形状 = query 键名频次（**值不展开，归 10**）；触发操作 = **复用 08 analyzeRun 全档**（basis 三档 + Δ≤300ms candidate / >300ms time-adjacency-only + alts 留痕）；WS 帧计数并列无 payload 语义；**§7.5 红线内建自检**（序列化键黑名单零命中）+ 盲读实证「无法读出接口用途」 |
| ⑤ B 类档案组织（Q4 拍板） | **六清单布局定案**：`analysis/index.json`（唯一入口，04 Q9 契约）+ pages.json / flows.json / endpoints.json / correlation.json（**08 因果关联独立承载落点**）/ snapshots.json / coverage.json；每条目带 evidence seq；coverage 暴露 resultUnobserved / 灰区对 / 无归因接口 / 未归类页 / 已知盲区。已按 additive 登记 schema CHANGELOG |

### 参数处置（HITL 拍板 2026-09-06）

| 参数 | 值 | 处置 |
|---|---|---|
| IDENT_TH（B 类身份） | 0.92 | **冻结**（3 run 零误归：a9ce 三分身正确拆分、211e 灰区 0.918 正确拒归；struct 载体独立校准补样登记雾区） |
| FLOW_GAP_MS | 300000 | 标「待补样」（无窗敏 sweep） |
| ENTER_NEAR_MS | 10000 | 标「待补样」（T26 正反构造覆盖机制，缺真实数据校准） |
| STEP_ACTION_BACK_MS | 60000 | 标「待补样」 |
| path 归一规则 | {n}/{uuid}/{hash} | **定案**（{n} 有数据、{uuid} 真实命中、{hash} 机制覆盖待真实样本） |

### 证据锚点

- 原型（throwaway，纯离线零依赖）：`prototypes/09-organize-pipeline/`（src/ 五模块 + selftest.js 56 断言）
- fixture 自测 **56/56 PASS**（独立双轴审查复跑一致）；开发中修复 5 项均带锁门断言（0/0 中性值 T1d、前进/回归边 T9c、idSeq 键空间 T15c、ACTION_KINDS 同表 T17c、因果分级 T17d/e、page.url 归属 + staleContent T23）
- 真实样本 B 类样例：`prototypes/09-organize-pipeline/samples/`——**a9ce**（saucedemo：5 身份 / 登录页三分身含 staleContent / 5 段 9 步 / home 并列候选）、**211e**（baidu：5 身份 / 9 段 13 步 / 212 endpoints / 归因 20 / home 定案）、**7ed0**（06 R2 无 struct：M1 保守自成组边界实证）
- LLM 盲读验证 **PASS**：`prototypes/09-organize-pipeline/blind-read-verification.md` + 两份答卷原件（可核对项零实质偏差、「不能得知」均对应格式边界、§7.5 红线盲读实证）
- 独立双轴审查 **PASS WITH NON-BLOCKING NOTES**：`prototypes/09-organize-pipeline/review-report.md`（0 BLOCKER / 0 MAJOR；S1/S2/S3 修复已落地）

### 遗留开放点（不阻塞 resolve，均已带处置去向）

1. **盲读改进点 4 条**（V1 清单）：B 类字段释义自包含（staleContent/returnTo/complete/负 deltaMs）、通道未启用原因说明（endpoints=0 引 manifest）、内部编号黑话外发措辞、returnEdges 方向语义解释；
2. **S4/S5（审查 INFO）**：ACTION_KINDS 与 08 双份维护（V1 由 08 单一导出）、CLI 未暴露 ENTER_NEAR_MS/STEP_ACTION_BACK_MS（V1 参数面对齐）；
3. **211e statusDist 全 unknown**：08 原型 net.response 未落 status（对上游 additive 建议：V1 net.response 应含 status）；
4. **struct 载体 IDENT_TH 独立校准 + 流程三参数补样**：登记 map 雾区「整理管线参数补样」（处置同 06/08 参数包）；
5. **7ed0 形态**：无 struct 的历史 run 页面归类退化（18 身份链）——M1 保守边界如实行为，V1 无此形态（07 起 struct 必挂）。

### 雾区毕业

- 「快照去重/限流与结果态快照的冲突」（08 F4+F5）→ **B 类侧定案关闭**：整理管线以 resultUnobserved 显式标注 + coverage 暴露承接缺失（不假装链路完整）；capture 侧修复（不吞结果快照）仍待 V1 实现期精确工单，雾区条目改写保留。
- 「磁盘/性能体积上限」→ 加注：09 补充 B 类档案期瘦身（slimmed）定案，capture 期体积上限仍待精确工单（已具备毕业条件维持）。
