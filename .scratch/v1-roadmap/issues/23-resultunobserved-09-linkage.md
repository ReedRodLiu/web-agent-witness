# 23 09 M3 resultUnobserved 判据 additive 联动（19 跨票扩展）

Type: prototype
Status: resolved
Blocked by: 09, 19

## 背景（为什么要开这张票）

工单 19（采集侧结果态快照保护）resolve 时的**关键跨票发现**：

- 19 在 capture 侧修好了 F4/F5——结果态现在能被拍到（实测 E5：seq15 结果锚点 + 值指纹变化 12 项/vSim=0.429）；
- 但 09 M3 的 `resultUnobserved` 标注用「**页面身份是否变化**」当「有独立结果态」的代理判据——F5 类值变化**不改变结构身份**（struct sim 仍 ≥ IDENT_TH=0.92），所以即便 capture 侧已拍到结果，09 仍会**误报缺口**（实测口径 A 修复后仍报 resultUnobserved=1）；
- 后果：B 类报告（flows.json / coverage.gaps）会对「值变化型更新」持续标注「结果未观察到」，与真实采集事实不符。

19 的修复只在采集侧，无法单独消除这个 B 类误报——需要在 **organize 侧**给 09 M3 判据加输入维度。19 Answer 已记：**用户 2026-09-09 HITL 拍板立项本票**，在 22（Vertical Slice 放行闸）前落地。

## Question

09 M3 的 `resultUnobserved` 判据如何 additive 扩展，使 F5 类「值变身份不变」的更新不再误报、同时真没拍到时不漏报？

1. **判据扩展**：在 09 M3 现有「提交后第一个 kept 快照身份未变 → resultUnobserved」之外，增加 19 提供的两个证据作为**反证输入**（任一成立即视为"有独立结果态"，不报缺口）：
   - 结果态锚点存在（capture 侧 `after-response`/submit 宽限拍到的 `snap.mark`，带 result 锚点标记）；
   - 值指纹变化（快照决策留痕里 valueFp 维度显示值变，如 `valueFp.changed > 0`）。
   哪种证据组合误报消除最干净、真漏拍仍报？（口径 B：身份未变 + 无锚点 + 值指纹未变才算缺口；口径 C：逐次 submit 评估）
2. **与 09 冻结语义的边界**：扩展是 additive（扩判据输入维度）还是触碰冻结？（红线：`IDENT_TH=0.92` 冻结值不得改、身份分组逻辑不得动、slimmed/important 三重保护不得破坏）
3. **证据在 A 类/B 类的落点**：19 的新字段（after-response why / valueFp / result 锚点）在 raw/timeline.ndjson 里以什么形态给 09 读取？organize 侧消费是否需要 09 的输入格式假设（如快照决策留痕 snapshots.json 的字段名）？
4. **联动回归**：扩展后对「真没拍到结果」的 run（如 06 原样下 F4 漏拍场景）是否仍如实报 resultUnobserved（不漏报）？对 09 已有 3 个真实 run 样例（原有零误报基线）是否无回归？

## 验证方式

1. 复用 19 的 fixture 与 27 个 run（`prototypes/19-result-snapshot-protection/out/experiments/runs/`）：修复后 run（capture 已拍到结果态）过新判据 → resultUnobserved 归零；修复前/06 原样 run（真漏拍）→ 仍如实报；
2. 09 冻结管线的既有 3 个真实 run 样例回归（组织身份判定零变化）；
3. 正反构造：真没拍到的 run 报缺口、拍到的 run 不报——断言脚本形态（供 22 复用）；
4. 断言：IDENT_TH=0.92 与身份分组逻辑零改动（diff 或 require 引用核验）。

## 产出

- 09 M3 resultUnobserved 判据 additive 扩展定案（证据输入组合、语义边界说明）；
- 原型实现（organize 侧扩展 + 断言脚本，直 require 09 冻结管线）；
- 联动回归报告（19 run 归零 + 09 真实样例无回归 + 真漏拍仍报）；
- schema/CHANGELOG + 09 定案 additive 追记（by 主审在 resolve 时执行）。

## Comments

- 2026-09-09：19 resolve 时用户 HITL 拍板立项（19 Answer §5 + 审查独立裁定：可采纳 additive、未越权、非 ADR——不动冻结值、扩判据输入维度）。Blocked by 19（已 resolve）+ 09（已 resolve），可开工。
- 2026-09-09（主审认领）：已认领。主审预勘基线（冻结 09 管线实测）：①e413（E5 修复 run）7 snap/1 身份组，M3 现报 resultUnobserved=1——三连查询结果态均已拍到（snap-15/25/35 带 result 锚点 bySubmitSeq=11/21/31 + valueFp.changed=12/15/15），确属误报，本票消除目标；②4765（E5 base 真漏拍）同报 1——修复前 min-interval 吞结果，snap 序列只有 nav+submit-before（无 dom-change/after-response 结果 snap、无 result 锚点），扩展后必须仍报=1；③09 三真实样例重跑复现 golden（7ed0=2、a9ce=1、211e=0），回归基线成立（注：7ed0 源 run 的 struct 已瘦身致身份组碎片化为 18 组，但 resultUnobserved 数字仍与 golden 一致；a9ce/211e 完整含 struct 可全量复现）；④证据字段全部内嵌于 timeline snap.mark 行（why/valueFp.changed/result.bySubmitSeq/exempt），organize 侧无需新增文件输入，09 load-run 只读 timeline+struct 即可；⑤bySubmitSeq/byActionSeq 与 submit 行 timeline seq 同空间（实测 submit seq=11/21/31 == byActionSeq==bySubmitSeq），锚点匹配可直比；⑥关键陷阱：M3 现行判据取「submit 后第一个 kept 快照」，在修复 run 上落点恰为 submit-before 旁路快照（snap-14，ts 仅比 submit 晚 11ms，属提交前状态），须把证据视野扩到 submit 后限定窗内的 kept 快照（result 锚点匹配 or why∈{dom-change,after-response} 且 valueFp.changed>0），不能只看下一张；⑦base run 的 submit-before 快照可能携带残差 valueFp.changed>0（T2 submit-before 带 changed=12），故 valueFp 单维不能作反证，必须以 result 锚点为主、非 submit-before 快照的值为辅。已派发执行子代理。
- 2026-09-09（执行子代理回报）：口径推荐 B（步级 additive）——冻结 M3 在 step 级标 resultUnobserved，只对该字段反证、不重构步级；27 实验 + 3 真实样例全量离线对照：16 个翻转（1→0）全经 result-anchor、11 无变化（含 89ef/4765 真漏拍仍=1、无 submit 的 storm/jit 系列=0）、0 异常（无 0→1、无凭空虚清）；e413 1→0、4765 1→1；09 三样例 7ed0=2/a9ce=1/211e=0 与 golden 一致且扩展版与冻结版逐字节零漂移；断言 125 PASS / 0 FAIL（A1 IDENT_TH=0.92、每 run snapshots/pages 逐字节一致、flows 仅 resultUnobserved/resultEvidence 差异）。窗值设计=数据驱动（result 间隔 min 304/max 11386/p95 2632ms；submit 间隔 min 2518ms——固定常数窗不可行，主证据无窗 + 辅证据上界=下一 submit.ts，天然挡开下一轮 submit-before 残差）。原型在 prototypes/23-resultunobserved-09-linkage/。
- 2026-09-09（双轴审查）：Spec 轴 **PASS WITH NON-BLOCKING NOTES**——Q1–Q4 与红线全核通过（独立实跑断言 125 PASS；抽查 e413/9c4f/4765 对照自洽；diff 冻结体零改动）；N1 辅证据路径 0 触发无样本固化（报告已认领，V1 期补 fixture）；N2 7ed0 身份组碎片化已如实披露。Standards 轴 **PASS WITH NON-BLOCKING NOTES**——additive/拷贝保真/断言可复跑/确定性/报告与磁盘一致/无自伤全核通过（runner 重跑 md5 一致、summary 30/16/0）；N1 报告证据分支行号标注偏差（:103-133/:33-44 vs 实际 :103-137/:33-43，主审已修）；N2 报告「09 只读未写」措辞未含主审早先 23-probe 探针残留（主审已把残留移至本票原型 out/23-probe-09-frozen-repro-ignored 保管，09 samples 目录恢复原状）；N3 无下一 submit 时辅证据上界=Infinity 属已披露开放问题。
- 2026-09-09（用户 HITL 拍板）：①判据口径 → **采纳口径 B（步级 additive）**；②辅证据路径 → **V1 期补合成 fixture 固化**（登记遗留）；③多 submit 单步粒度 → **登记 V2 口径 C 候选**（不阻塞 22）。主审落笔完成（Answer + map/schema/CONTEXT/验收清单/09 Comments additive 追记）。

## Answer

**大白话结论**：工单 19 修好「采集侧能拍到提交后的结果页」之后，工单 09 的整理环节还在拿老办法（看"页面结构变没变"）判断"结果有没有被拍到"，于是对"值变了但结构没变"的更新继续误报"结果未观察到"。本票在 09 的判据上加了一个**反证通道**：只要提交之后拍到的快照带着 19 留下的"这就是这次提交的结果"标记（结果态锚点），或明摆着是一次值变化后的新结果快照，就不再报缺口。实测 30 个 run：16 个原本误报的 run 全部消除、2 个真没拍到的 run 仍然如实报、09 的三个真实样例零变化；IDENT_TH=0.92、身份分组、slimmed 三重保护全部没动。

**Q1 判据扩展（口径 B 定案）**：扩展只作用于「冻结判据已标 resultUnobserved=1 的 submit 步」，在提交后限定窗内找两类证据，任一命中即置 0 并附 `step.resultEvidence` 留痕：

| 证据 | 命中条件 | 置信 | 上界 |
|---|---|---|---|
| 主证据 result 锚点 | `snap.result.bySubmitSeq === 本 submit.seq`（自归因，指向该次提交） | 高 | 无窗（本片段全段搜索，延迟到达也认——实测锚点最迟 11386ms 才到） |
| 辅证据 值变化结果态 | `why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0` | 中 | 下一 `submit.ts`（数据驱动：result 间隔 max 11386ms > submit 间隔 min 2518ms，固定常数窗两头不讨好） |

两个实测陷阱决定此设计：① 冻结判据的「提交后第一张快照」在修复 run 上落点恰是 submit-before 旁路快照（提交前状态、无证据）——证据视野必须扩到窗内所有 kept 快照；② base run 的 submit-before 快照可能带上一轮结果的残差 valueFp.changed>0——故辅证据显式排除 submit-before，valueFp 单维不能作反证。选择**口径 B（步级）**而非 C（逐 submit）：冻结 M3 就在 step 级标注，B 只反证不改结构、回归面最小；口径 C 需拆 step 级字段，登记 V2。

**Q2 冻结边界（additive 确认）**：动的=仅 `step.resultUnobserved`（1→0）+ 新增 `step.resultEvidence` 及下游（flows.json 该字段、coverage.gaps.resultUnobserved、summary.resultUnobserved），且仅在证据字段存在时生效。没动的=IDENT_TH=0.92、身份分组（dedup-snapshots.js 原样 require）、slimmed/important 三重保护、切片规则、全部其它 step 字段。实现=09 `extract-flows.js` 逐字节拷贝为 23 原型 `extract-flows-m3ev.js`，冻结体除注释零改动、只追加证据函数与分支（diff 与断言双证）。

**Q3 证据落点（内嵌字段，无新假设）**：19 的 evidence 全部内嵌于 timeline snap.mark 行（`why`/`valueFp{sim,changed}`/`result{bySubmitSeq,…}`/`exempt`），organize 侧继续只读 timeline+struct，**不引入新文件输入、不假设 19 私有字段名**；`bySubmitSeq`/`byActionSeq` 与 submit 行 seq 同空间（timeline 全局行号），锚点直比可行（实测 submit seq=11/21/31 与 byActionSeq/bySubmitSeq 全同）。老 run（09 三真实样例）无这些字段 → 扩展零生效，行为与冻结逐字节一致。

**Q4 联动回归（数据）**：30 run（27 实验 + 3 真实样例）全量离线对照——**16 翻转（1→0，全经 result-anchor）**、11 无变化（含 89ef/4765 真漏拍仍=1；无 submit 的 storm/jit 系列=0）、**0 异常**（无 0→1、无凭空虚清）；e413 1→0（证据 snap-15 bySubmitSeq=11）、4765 1→1（残差未误清）；09 三样例 7ed0=2 / a9ce=1 / 211e=0 与 golden 一致且扩展版 flows 与冻结版逐字节一致。附证：E6-public-base/E1-base 等"trigger OFF"run 因时间线确有锚点被归零——扩展基于实际证据不盲信 run 标记（89ef/4765 被 19 experiment index 误标 resultCovered=2 但时间线无证据，仍如实报缺口）。断言脚本 `assert/assert-m3-evidence.js` 125 PASS / 0 FAIL，导出供 22 复用（红线 A1 + 身份组逐字节 + 归零/仍报 + golden 零漂移 + 全量仅证据 run 翻转）。

**遗留（V1 / V2）**：① 辅证据路径本数据集 0 触发（16 翻转全来自主证据）——代码路径正确但无样本固化，**V1 期补一条合成 fixture**（用户拍板）；② 多 submit 单步粒度——口径 B 下"一步多次提交仅部分观察到"会把整步标 0 掩盖个别漏拍（本数据集未触发），**登记 V2 口径 C 候选**（用户拍板）；③ 若未来出现"无锚点 + 下一 submit 极近（<2.5s）+ 确有 dom-change 结果"的极端场景，辅证据可能漏判——届时评估 `EV_WIN` 软常数（默认 5000）兜底。

**纪律核验**：09/19 原型与顶层 out/ 全程只读（执行子代理零写入，mtime 核验）；原型产物全部在 `prototypes/23-resultunobserved-09-linkage/`；主审早先探针残留已移至该原型 `out/23-probe-09-frozen-repro-ignored`（09 samples 目录恢复冻结原状）。
