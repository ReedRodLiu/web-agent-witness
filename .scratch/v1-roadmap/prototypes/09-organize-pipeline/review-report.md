# 工单 09 整理管线原型 · 独立双轴审查报告

- 审查者：独立双轴审查代理（不信赖工单自述，全部结论以实跑/读码/读盘为据）
- 方法：`~/.workbuddy/skills/code-review/SKILL.md` 双轴法（原型无 diff 固定点，改为以「工单 Question + 上游定案 ↔ src/ 七模块 + selftest + 实跑产物」为审查对象）
- 日期：2026-09-06

## 结论：PASS WITH NON-BLOCKING NOTES

计数：BLOCKER 0 / MAJOR 0 / MINOR 3 / INFO 2。Spec 轴 P1–P5 全 PASS；Standards 轴 3 MINOR + 2 INFO。

## 必做核验记录（trust-but-verify）

| # | 核验项 | 实测 | 证据 |
|---|---|---|---|
| 1 | 独立复跑 selftest | **47/47 全绿**（README 声称 39/39，已过时 → S1） | 本机 `node selftest.js` exit 0 |
| 2 | 断言计数 / 「写了没测」 | `chk(` 共 47 处；staleContent 有断言（T23b/c）；greyZone 有断言（T3b/T6）；coverage.gaps 四键仅 unattributedEndpoints 有 archive 层断言 → S3 | Grep selftest.js |
| 3 | 211e 产物黑名单 | endpoints.json / correlation.json 黑名单键（purpose/use/usage/meaning/semantic/用途/语义/业务含义）**grep 零命中**；index entries 六清单齐全；coverage.gaps 四键齐 | `grep -cE` = 0/0；python 解析 index/coverage |
| 4 | A 类只读 | out/ 整体 untracked（git 无基线）；三个样本 run 目录内**无 analysis/ 写回**，raw/ mtime 分别为 09-05 14:40、09-05 20:34、09-06 10:20（早于本审查会话）；产物全落 samples/ | `ls out/run-*/`、mtime 对比 |
| 5 | 08 复用非重写 | organize-apis.js:22 `require('../../08-correlation-model/src/analyze-attribution.js')` 调 `analyzeRun()`；fwd/rev/chains 全来自其返回值，归因逻辑零复制 | 读码比对 08 analyze-attribution.js |

## Standards 轴

**S1 · MINOR · README 自测数字失实**
README.md:8「39 断言」与 README.md:51「39/39 PASS」过时，实跑 47/47（T23 批次 4 断言 + T17c/d/e 等后补未回写文档）。throwaway 内部记录失实不影响定案质量，但「验证台账」将挂接 HITL，须先改 47/47。

**S2 · MINOR · selftest 内部文档漂移 + 弱断言**
- selftest.js:9 头注释「用例编号 T1–T22」未含 T23 批次。
- selftest.js:61 T1b 断言 `... || r.groups.length === 2`：析取第二支与 T1a 重复，恒真——该反向用例锁门力度被自身稀释，应删除析取支保留第一支。

**S3 · MINOR · 「写了没测」分支清单（fixture 侧）**
- `classify-pages.js:118` home 双判据**不一致 → homeCandidates 并列**分支无用例（T8a 仅测一致定案）。
- `organize-apis.js:37-38` {uuid}/{hash} 归一无 fixture（{uuid} 仅由 211e 真实数据偶然覆盖，{hash} 三 run 零命中零覆盖）。
- `extract-flows.js:61` enterVia 的 nav/route/interaction 三分支：T15 仅做词表成员断言，无「10s 窗内 nav → 'nav'」「窗外 → 'interaction'」正反构造。
- archive 层 `build-archive.js:75-81` gaps.resultUnobserved / unclassifiedPages / greyZonePairs 无直接断言（T22 仅查 unattributedEndpoints 为数组；M1/M3 层有对应断言，风险低）。

**S4 · INFO · ACTION_KINDS 双份维护**
organize-apis.js:26 与 08 的同名常量逐字相同（08 未导出，注释已声明「同表」）；漂移风险已由 T17c（focus 漏表→裸 seq）防御性锁住。V1 应由 08 单一导出。

**S5 · INFO · CLI 参数面不全**
organize.js:48 仅暴露 `--ident-th/--flow-gap-ms`；ENTER_NEAR_MS/STEP_ACTION_BACK_MS 只能改代码内 DEFAULTS（extract-flows.js:23，与 README 参数表一致，不算偏差，补 CLI 与拍板流程对齐即可）。

**Standards 正面项**：确定性（时序断言全部显式构造 ts，08 W-flaky 教训落实）；throwaway 纪律（纯离线零依赖 CommonJS，无 V1 框架代码、无过度抽象）；plan-only 边界（未越界写采集框架）；§7.5 自检内建于产物管线（organize-apis.js:129-131）而非仅靠测试。

## Spec 轴（Question 五子问题逐项）

**P1 · 跨时间快照去重且不破坏重要业务状态 → PASS**
载体：dedup-snapshots.js 贪心代表制分组，跨时间回归可归组（T5）、important 永不 slim（T2a，dedup-snapshots.js:52）、struct 缺失保守自成组（T4）、灰区留痕（T3b/T6）；弹窗态 sim=0 硬保护（struct-fingerprint.js:58，T7）。验证：3 run 实跑，a9ce 登录页「干净/滞后/错误 banner」三分身按业务态正确拆为 3 身份且滞后件 staleContent 注记（T23 + 盲读复述全对）。

**P2 · SPA 不依赖 URL 的四类归类 → PASS**
载体：classify-pages.js——dialog-state=struct.dialogOpen 硬信号；home=首内容页 ∪ 最大回归双判据（不一致→并列候选不硬选）；module/detail=身份转移图前进边图论特征；URL 归一仅辅助输出（classify-pages.js:102，§7.3）。验证：T7–T10 锁门 + 211e 盲读 5 身份 occurrences/分类零偏差。

**P3 · 流程切片聚合规则 → PASS**
载体：extract-flows.js——page-open ∪ gap>FLOW_GAP_MS 切片；身份变化=步；enterVia 10s 窗；步内操作 60s 回看；submit 后身份未变 → resultUnobserved=1（F4+F5 缺口显式暴露进 coverage.gaps，不假装链路完整）。验证：T11–T15 + 211e/a9ce 盲读流程步序、return-home、resultUnobserved 逐项复述全对。

**P4 · 接口聚类 + 08 归因复用 + 不臆测用途 → PASS**
载体：organize-apis.js——method+host+pathPattern 聚类；query 只记键名频次不展开值；**08 analyzeRun 直接 require 未重写**；因果仅候选分级词表（Δ≤300ms candidate / time-adjacency-only，08 定案同源）；§7.5 黑名单自检内建。验证：T16–T19 + 211e endpoints/correlation 黑名单 grep 零命中 + 盲读实证「无法从档案读出接口用途、推测均自我标注」——红线有效性由反幻觉实验闭环。

**P5 · B 类档案组织/索引结构 → PASS**
载体：build-archive.js——index.json 唯一入口 + pages/flows/endpoints/correlation/snapshots/coverage 六清单 + 每条目 evidence seq，符合 04 契约（docs/schema-v0.1.md:22 Q9、:173「B 类布局由 09 细化」）与 08「B 类承载因果关联」的分工。验证：T20/T21 + 三个 run 的 analysis/ 七件套落盘核验（211e entries 六键齐、redaction 声明在位）。

盲读验证报告与两份答卷原件（211e / a9ce）齐备，可核对项零实质偏差、无幻觉表述，与「B 类可直接交外部 AI」的工单验证标准相符。

## 参数支撑度判定表

| 参数 | README=代码默认值 | 判定 | 依据 |
|---|---|---|---|
| IDENT_TH=0.92（struct 载体） | 一致（dedup-snapshots.js:22） | **初步分离干净/零误杀（有数据）→ 维持待拍板** | 3 run 零误归；a9ce 三分身正确拆分；211e 灰区 0.918 正确拒归并留痕（greyZonePairs n=1）；但站点仅 3 个、灰区观测薄，README:27 自标未独立校准属实 |
| FLOW_GAP_MS=300000 | 一致（extract-flows.js:23） | **待补样** | 仅 T15b fixture + 单值；无窗敏 sweep；211e 9 段 7 单步碎片化未做对照（盲读改进点 5 已登记） |
| ENTER_NEAR_MS=10000 | 一致 | **待补样** | README:47 自认零样本校准；fixture 无窗内/窗外正反构造 |
| STEP_ACTION_BACK_MS=60000 | 一致 | **待补样** | T14 断言弱（click 落两步任一皆过）；无校准数据 |
| path 归一 {n}/{uuid}/{hash} | 一致（organize-apis.js:34-41） | **{n} 有数据；{uuid} 真实命中无 fixture；{hash} 待补样** | T16a 锁 {n}；211e endpoints 出现 {uuid}；{hash} 三 run 零覆盖 |

## 处置建议（不阻塞 resolve）

1. resolve 前把 README.md:8/:51 自测数字改 47/47、selftest.js:9 补 T23（S1/S2，各一处 Edit）。
2. T1b 删恒真析取支；S3 四个未测分支按「进入 04 拍板素材前补 fixture」或「登记 V1 测试清单」二选一处置。
3. 五参数表整体以「待拍板」进 HITL；IDENT_TH 可附 7ed0 sim 分布对照（工单已承诺）。
