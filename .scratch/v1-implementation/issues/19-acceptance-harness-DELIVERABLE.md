# 票 19 交付报告：验收 harness（verify:v1）

> 实现子代理产物。仅做实现与自测，**未提交 git**（提交由主会话统一处理）。
> 纪律红线：脚本**只出机器事实与计数，不代替人做四项判断**（截图目视 / struct 盲读 / 关联链路抽验 / 覆盖抽验）；**绝不伪造 PASS / 分数 / 结论**。
> 冻结约束已遵守：未改 `ADR-0005` 六角色模型 / 票 15 脱敏策略 / 票 16 evidence bundle contract / `src/capture/**` / `schema-v0.1.md`（仅可 CHANGELOG 追加）。测试 fixture 全部 `DEMO_*` 注入，**不新采公开站、不引入真实凭证**。

## 1. Spec checklist（票面 11 bullet 逐条落地）

| # | bullet | 落地文件 | 自证方式 |
|---|---|---|---|
| ① | 总入口 `verify:v1` 依次跑并汇总 | `src/verify/verify-v1.ts` | CLI 冒烟 + `verify-v1.test.ts`（端到端负向证明） |
| ② | `verify:archive`：目录结构 / 首行 `meta.session` / seq 单调 / `ref` 可达 / manifest 字段+降级 | `src/verify/verify-archive.ts`（**10 项检查**，原 6 项扩至含 ⑦ref 可达 ⑧params ⑧degrade[] ⑨无 `settled`） | `verify-archive.test.ts`（15 断言） |
| ③ | `verify:sensitive` **双轨**：B 类全量文本原值命中=0；raw 全量文本高危秘密原值命中=0 | `src/verify/verify-sensitive.ts`（复用 `suppress.ts` 五个 RE + `REDACTED_FORM_RE` 幂等护栏） | `verify-sensitive.test.ts`（10 断言：双轨各形态 FAIL + 防真空 + 已脱敏不误报） |
| ④ | `verify:evidence`：拷 `analysis/` 到**无 raw** 环境，七清单证据可达，悬空=0 | `src/verify/verify-evidence.ts`（复制 + 调 `assertEvidenceReachable`，**不传 rawTimeline ⇒ H 项 SKIP**） | `verify-evidence.test.ts`（自包含 fixture PASS + analysis 缺失抛错） |
| ⑤ | `verify:sample`：按阈值导出待人工判断清单（T1 截图 / T2 struct / T3 链路 / T4 视频 / T5 覆盖） | `src/verify/verify-sample.ts` → 落 `verification/samples/` | `verify-sample.test.ts`（T1–T5 计数 + 角色覆盖 + 缺文件不崩） |
| ⑥ | `verify:report`：汇总机器结果 + 人工勾选 → `verification-report.md` | `src/verify/verify-report.ts` | `verify-report.test.ts`（11 条勾选框全空 + bundle 槽位诚实兑现） |
| ⑦ | 资产完整性覆盖 `manifest.params` 与 `manifest.degrade[]` | `verify-archive.ts` ⑧ | 缺参/缺降级均 FAIL（测试） |
| ⑧ | 每条断言具真实 FAIL 路径 + 反向用例（禁恒真 / 禁只打印 / 禁 N/A 逃逸） | 全部测试 | 见 §5 变异表 |
| ⑨ | 脚本只出事实，不代答四项判断 | `verify-report.ts`（勾选框留空、结论栏留空）/ `bundle/verify-report.json`（`conclusion:null`） | `verify-report.test.ts` 断言 `conclusion===null`、勾选框全 `- [ ]` |
| ⑩ | 合成 fixture 双轨（DEMO_*）重建，不新采公开站/不引凭证 | 全部 `tests/*.test.ts` | fixture 均以 `DEMO_*` 假值构造 |
| ⑪ | 报告随 run 归档，便于回溯 | `verify-report.ts` 写 `<runId>/verification/report.md` + `<runId>/bundle/verify-report.json` | CLI 冒烟确认落盘 |

## 2. P1 残余处置表

| 来源 | 项 | 处置 | 说明 |
|---|---|---|---|
| PROGRESS 254 | `verify:archive --out` 静默忽略 | **已修** | `verify-archive.ts` 真正落盘 JSON（`--out` 用例验证） |
| PROGRESS 274(#2) | 产物 JSON 不得含 `settled` 键（负断言） | **已修** | `verify-archive.ts` ⑨；注入 `settled` 键 ⇒ FAIL |
| PROGRESS 266 | `run-tests.mjs` 跑过期产物→假绿 | **已修** | `run-tests.mjs` 加孤儿检测：dist 测试无对应 `tests/*.test.ts` 源 ⇒ 闸门 FAIL（配变异自证，见 §5 #10） |
| PROGRESS 255 | 收尾接线缺自动化回归（capture-child 门序/计数） | **越界·未处理** | 属采集期内部行为，验收 harness 只验证产物文件系统态；门序回归不在本票范围 |
| PROGRESS 262 | 真实 run 对账断言对 `failed=0` 样本不敏感 | **越界·未处理** | 属 `snapshot-result-protection` 测试敏感度，非 verify 职责 |
| PROGRESS 256 | `degrade` 码双份来源（repair.ts/degrade.ts） | **越界·未处理** | 采集侧代码去重，触碰 `src/capture/**`；本票不扩面 |
| PROGRESS 263(N2) | `bundle-zip` 未剥离 `..` 段 | **越界·未处理** | 当前不可达；留待下次触碰 `bundle-zip.ts` 顺手收，本票按「不扩面」未改 |
| 票08 NOTE#3 / #8/#9 | 落字文档（读档/出包文档说明边界） | **部分·文档** | `verification-report.md` 第四节已就「四项判断由人做」落字；完整边界文档落地归读档/出包文档 |
| 相关 | raw 字节哈希 / 指纹幂等 / 抑制器 fail-closed（#5/#6/#7） | **已覆盖/越界** | ⑤`verify:sensitive` ② 轨已对 raw 全量文本扫高危秘密原值（二进制视觉介质按 ADR-0002 不扫）；⑥⑦ 复用冻结 `suppress.ts` 同款形态与 fail-closed 语义，未另造 heuristic |

## 3. 覆盖模型

- **机器侧（脚本判定）**：档案完整性（10 检查）、双轨零明文、外发包自包含（无 raw 环境）、抽样清单计数。
- **人工侧（脚本不判定，仅摆证据）**：截图目视(④)、struct 盲读(⑤)、关联链路抽验(⑧)、覆盖抽验(⑪) —— `verify:report` 留 11 条空勾选框 + `verification/samples/` 供抽验。
- **阈值**：T1≥3 截图 / T2=3 struct / T3≥3 链路 / T4 相邻间隔≤1s 且覆盖≥90% / T5≥3 未交互 / T6 0 FAIL 且 DEGRADED≤3。均引自 `docs/v1-acceptance-checklist.md` §5，脚本只引用不重定。
- **防真空**：archive 的 ref/seq/全行可解析、sensitive 的 `filesScanned>0`、evidence 的 B/B2「确实扫到引用」——任一整体删除都不再 PASS。

## 4. provenance（来源与纪律）

- 规则同源：`verify-sensitive` **直接复用** `src/capture/suppress.ts` 的 `RE_PRIVATE_KEY/RE_JWT/RE_BEARER/RE_AKIA/RE_KEYVAL` 与 `FINGERPRINT_FORM` 形态（ADR-0005 单一规则源），**未另造第二套 heuristic**。
- 引擎复用：`verify-evidence` 直接复用工单 14 已实证的 `assertEvidenceReachable`（A–H 八项）。
- 测试纪律：全部 fixture 以 `DEMO_*` 假值注入合成 timeline / analysis，**无真实凭证、无公开站采集**。

## 5. 负向证明变异表（每条断言都有真实 FAIL 路径）

| # | 断言 | 变异操作 | 预期 | 是否证伪 |
|---|---|---|---|---|
| 1 | archive ref 可达 | 删 `raw/blobs/shot/*.png` | ref 断链 ⇒ FAIL | ✅ `verify-v1.test.ts` 端到端 |
| 2 | archive 全行可解析 | 追加撕裂尾行 | badJsonRows>0 ⇒ FAIL | ✅ 既有测试 |
| 3 | archive 末行 meta.seal | 去掉 seal | FAIL | ✅ 既有测试 |
| 4 | archive manifest.params | 删 params | FAIL | ✅ 既有测试 |
| 5 | archive manifest.degrade[] | 删 degrade | FAIL | ✅ 既有测试 |
| 6 | archive B 类无 settled | analysis 加 `"settled":true` | FAIL | ✅ 既有测试 |
| 7 | sensitive 双轨零明文 | 注入 `DEMO_*` JWT/Bearer/AKIA/私钥/key=value（B 与 raw 各一） | 命中>0 ⇒ FAIL | ✅ `verify-sensitive.test.ts` |
| 8 | sensitive 防真空 | analysis/ 或 raw/ 置空 | filesScanned=0 ⇒ FAIL | ✅ `verify-sensitive.test.ts` |
| 9 | evidence 自包含 | 删 analysis/ | 抛错（不静默 PASS） | ✅ `verify-evidence.test.ts` |
| 10 | run-tests 防假绿 | 移走测试源不重建 | 闸门 FAIL（过期产物不跑） | ✅ 手动变异自证（已复原） |
| 11 | verify:v1 退出码 | 删 blob 后重跑 | machineFail 上升 | ✅ `verify-v1.test.ts` |

## 6. 全量回归

- `npm run typecheck`：**PASS**（EXIT=0）。
- `npm run build`：**PASS**（EXIT=0）。
- `npm test`（双车道：`scripts/run-tests.mjs` unit 44 文件 / headful `float-ui`）：**unit 457/457 PASS，headful 5/5 PASS，0 fail**。
- 既有测试**无回归**：新增 6 源文件 + 6 测试文件，原 429 单元用例全部保持通过；`session-boot.test.ts` 仅按 name 取 checks 首/末行，不受 checks 总数变化影响。
- 注：计数较基线（+28）来自本票新增测试，非过期产物（假绿闸门已堵）。

## 7. 未决风险

- **STARTUP/PRE-SESSION HANG**（可靠性残余，Part C 2/18≈11%）：owner 映射见 §末行固定句；本票**未处理**（根因半边无既有 owner，按主会话指示不开新票）。
- **越界 P1 项**（§2 标注越界者）：capture-child 门序回归、`failed=0` 样本敏感度、`degrade` 码去重、`bundle-zip ..` 剥离 —— 均不在验收 harness 职责内，留归对应采集/出包侧后续票。
- **H 项 SKIP 语义**：`verify:evidence` 刻意不传 rawTimeline（无 raw 环境），故 raw→包 kind 覆盖（H）为 SKIP；如需该覆盖，须在持有 raw 的环境下另跑 `assertEvidenceReachable(analysisDir,{rawTimeline})`。
- **人工四项判断的真空风险**：脚本不替代人；若验收人未填写 `verification/report.md` 第四节即出结论，属流程违规而非脚本缺陷。

## 8. 固定句

STARTUP/PRE-SESSION HANG owner = 恢复半边票 02 / 根因半边 NO EXISTING OWNER（本票未处理）
