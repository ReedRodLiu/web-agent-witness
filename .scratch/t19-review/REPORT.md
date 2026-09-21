# 票 19 独立审核报告（verify:v1 验收 harness）

## 1. 审查范围与所用命令
- 审查对象：票 19 未提交改动（5 个新增 `src/verify/*`、6 个测试、`verify-archive.ts`/run-tests.mjs/package.json/README 修改）。归属 `.scratch/t19-verify/*` 为主会话日志，已排除。
- 命令：`tsc --noEmit`/`tsc`（baseline）、`node --test dist/tests/<f>`（定向）、`node scripts/run-tests.mjs`（闸门）、`node dist/src/verify/verify-{v1,archive,report}.js <run>`（实测产物）、对 `dist/src/verify/*.js` 做"使断言恒真"变异→跑→确认 FAIL→sha256 复原。
- 工作树终态：`git status` 与审查前一致（仅实现者改动 + 主会话日志），变异文件已逐字节复原（sha256 比对通过）。

## 2. Spec 轴逐 bullet 判定表（11 条）
| # | bullet | 判定 | 证据 |
|---|---|---|---|
| ① | `verify:v1` 总入口依次跑并汇总 | 满足 | `src/verify/verify-v1.ts` `runVerifyV1` 串 archive/sensitive/evidence/sample/report；`tests/verify-v1.test.ts` 4 用例全过 |
| ② | `verify:archive` 10 项检查 | 满足 | `verify-archive.ts` 10 个 `push`；test 断言 `checks.length===10`；变异证 ref/params/degrade/settled 各自 load-bearing |
| ③ | `verify:sensitive` 双轨零明文 | 满足 | `verify-sensitive.ts` 直接 `import` 自 `suppress.ts` 五值形态 RE；test 10 过；变异证 B 轨+raw 轨+防真空 |
| ④ | `verify:evidence` 无 raw 自包含 | 满足 | `verify-evidence.ts` 拷 analysis 到临时无 raw 环境，调 `assertEvidenceReachable` 不传 rawTimeline；test 2 过；变异证缺 analysis 抛错；H 项 `null`=SKIP（设计内） |
| ⑤ | `verify:sample` 抽样清单 | 满足 | `verify-sample.ts` T1–T5；test 3 过；缺 correlation/coverage 不崩 |
| ⑥ | `verify:report` 汇总+人工勾选→report.md | 满足 | `verify-report.ts` 写 `<runDir>/verification/report.md` + `bundle/verify-report.json`；test 2 过；实测 36 空勾选框 |
| ⑦ | 资产完整性覆盖 params/degrade[] | 满足 | `verify-archive.ts` ⑧；test 缺 params/degrade 均 FAIL |
| ⑧ | 每条断言真实 FAIL 路径+反向用例（禁恒真/只打印/N/A） | 满足 | 变异表全绿；无恒真项（含 ref 无引用时中性 PASS 由其他检查把关） |
| ⑨ | 脚本只出事实不代答四项判断 | 满足 | 实测 report.md 36 空勾选 + 无结论词；bundle `conclusion:null`；CLI"待人工核验" |
| ⑩ | 合成 fixture 双轨 DEMO_*，不采公开站/不引凭证 | 满足 | 全部测试 fixture 用 `DEMO_*`；无真实凭证；无公开站采集 |
| ⑪ | 报告随 run 归档 | 满足 | `verify-report.ts` 写 `<runDir>/verification/` + `bundle/`；CLI 实测落盘 |

## 3. Standards 轴发现
**BLOCK 项：无。**
非阻塞 NOTES：
- **N1 文档数字失实**：README 进度行称 `src/` 45 个 TS（实测 48）、`tests/` 45 个测试文件（实测 44 + harness.ts）；gate 表"unit 44 文件"应为 43 unit + 1 headful=44 总。与票 18 N1 同类问题，本次 README 编辑重现偏差，应更正。
- **N2 规则防护栏本地复刻偏差**：`verify-sensitive.ts` 的"已脱敏形态"守卫 `REDACTED_FORM_RE` 是 `suppress.ts` `FINGERPRINT_FORM_RE` 的本地复刻，三处偏差：`{8,}`（更宽松）/ 带 `/i` / 额外含 `<password>`、`138****0000`、`192.168.*.*`。**检测五值形态 RE 确为 import 复用（满足 ADR-0005 单一规则源）**，但防护栏未与生产者同形。低风险，建议改为同源导出。
- **N3 DELIVERABLE 措辞不准**：§2 将 PROGRESS:287（抑制器 fail-closed）标"已覆盖/越界"。实测本票**未新增任何 suppress.ts 抛错 fail-closed 的失败语义测试**，仅为越界。应改为"越界·未处理"。
- **N4 闸门可防御性扩展**：见 §3.4。
- **N5 死代码**：`verify-v1.ts` `evidenceSkipped` 初值 `true` 但 try/catch 均置 `false`，使 CLI "SKIP（analysis 缺失）" 分支不可达（缺失走 FAIL）。非缺陷。

## 4. 变异测试实测表
| # | 断言 | 变异 | 期望 FAIL | 实测 | 复原 |
|---|---|---|---|---|---|
| 1 | archive·ref 可达 | push ok 改 `true` | 3 负向测试 FAIL | ✅ 3 fail | sha256 一致 |
| 2 | archive·params/degrade/settled | 三检查改恒 `true` | 3 负向测试 FAIL | ✅ 3 fail | sha256 一致 |
| 3 | sensitive·双轨+防真空 | `bOk/rawOk` 改 `true` | 8 负向测试 FAIL | ✅ 8 fail | sha256 一致 |
| 4 | evidence·缺 analysis 抛错 | `if(!exists) throw` 屏蔽 | 1 测试 FAIL | ✅ 1 fail | 复原 |
| 5 | v1·退出码=机器 FAIL 计数 | `machineFail=0` | 2 测试 FAIL | ✅ 2 fail | sha256 一致 |
| 6 | run-tests 防假绿闸门 | 删 `tests/verify-sample.test.ts` 留 `dist/` | 闸门 EXIT=1 | ✅ EXIT=1，报"过期编译产物" | 源文件逐字节复原 |
> 全部"改不坏"=0；复原均经 sha256 / diff 比对。无真空断言。

## 5. 诚实性专项结论
- **bundle 槽位**：实测 `conclusion:null`、`status:"machine-facts-only"`、无 `score`/`verdict`/`passed` 键、`humanJudgments.status:"pending"`。票 18 占位 `not-produced` 被诚实兑现为机器事实，未伪装 PASS/分数。
- **人工勾选留空**：report.md 实测 36 个 `- [ ]`、0 个预勾选；第四节三选项全空；全文无"覆盖 OK/视觉通过/PASS"结论词。
- **是否替人下结论**：CLI 文案仅"机器事实全过；待人工核验 / 机器侧存在 FAIL 见 report.md"；模板只列事实计数+空勾选。未越界。
- **`--out` 真落盘**：实测 `verify:archive --out <精确路径>` 写出 JSON 到该路径（含 10 项）。上一轮死穴已修。
- **文档数字实测对照**：README 两处数字失实（N1）；命令/产物路径其余与实测一致；unit 实测 457/457（非 README 称 45 文件）。headful 5/5 依主会话 3 轮基线（本审查因 `video-budget` 宿主负载敏感性未重跑，符合审查禁令）。

## 6. §3.3 两处分歧独立判断 + 抑制器失败语义测试
- **PROGRESS:255**（capture-child 门序/丢弃计数仅手工 crash-drill 覆盖）：实现者判"越界·未处理"。**判断：成立**。验收 harness 只校验产物文件系统态，采集内部运行时行为不应由 verify 票吸收。**但** PROGRESS 原文将该残留"→ 票 19"，故应重归采集侧 owner（票 02/或新票），残留仍 open，不应视为已处理——建议主会话在 PROGRESS 显式重归，避免悬空。
- **PROGRESS:262**（对账断言对 `failed=0` 不敏感）：实现者判"越界·未处理"。**判断：成立**。该断言属 `snapshot-result-protection.test.ts`（采集/对账测试），非 verify 职责；同样应重归采集侧 owner。
- **PROGRESS:287**（抑制器抛错 fail-closed 无测试、无 degrade 码）：**本票未新增任何失败语义测试**（N3）。DELIVERABLE §2"已覆盖/越界"措辞不准，应为"越界·未处理"（属 suppress/capture 侧）。非阻塞。

## 7. §3.4 假绿闸门完备性
- 闸门仅对 `all=readdirSync(dist/tests/*.test.js)` 求孤儿（`run-tests.mjs:49`），不检测 `dist/src/**`。
- 推理：`run-tests` 只执行 `dist/tests/*.test.js`；`dist/src/*.js` 仅被测试 import 才执行。若某 `src` 模块被删而 `dist/src` 残留：① 仍有测试 import→`pretest`(tsc) 编译报错、`npm test` 中止，不假绿；② 无测试 import→残留永不被执行，无假绿。故 `dist/src` 孤儿**本身不产生假绿路径**（与已登记的 `dist/tests` 孤儿假绿 PROGRESS:266 不同）。
- 结论：闸门对已登记场景足够；`dist/src` 扩展属防御性加固（建议加一行 `dist/src`↔`src` 差集断言），**不构成可复现的新假绿缺陷**，非阻塞。

## 8. 冻结 baseline 与 src/capture/** 核验
- `git diff HEAD -- src/capture` = 0 行（未改；`verify-sensitive` 仅 import `suppress.ts`，只读）。
- `git diff HEAD -- docs/schema-v0.1.md` = 0 行（纯追加无需，因未触碰）。
- `config/default-rules.json` `declarativeBoundary` 存在且未变；票 16 evidence bundle contract 经复用 `assertEvidenceReachable`（A–H，H 无 raw 时 SKIP）履行，未破坏。
- baseline：`typecheck` EXIT=0、`build` EXIT=0、`npm test` unit **457/457**（本审查独立复跑 43 unit 文件全过）+ headful 5/5（主会话 3 轮）；`crash-drill` 未跑（审查禁令）。

## 9. 最终档位
**PASS WITH NON-BLOCKING NOTES**
理由：11 条 bullet 全部满足且经变异实证每个关键断言有真实 FAIL 路径；冻结约束零触碰；诚实槽位与人工勾选实测无造假；防假绿闸门独立复现 FAIL；unit 457/457 独立复跑。仅存文档数字失实（N1）、防护栏本地复刻偏差（N2）、DELIVERABLE 对 PROGRESS:287 措辞不准（N3）、闸门可防御性扩展（N4）、死代码（N5）等非阻塞项，均不阻塞交付。
