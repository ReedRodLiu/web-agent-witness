# 21 收尾 → 自动整理 → 外发包的接线与一键体验

Type: prototype
Status: resolved
Blocked by: 05, 09, 13, 14

## 背景（为什么要开这张票）

《开发计划》§3 的脚步是：

> 6. 用户完成操作后结束采集。7. **程序自动整理本次采集结果。** 8. 执行必要的脱敏和检查。9. 输出一个可以直接归档或交给 AI 分析的数据目录或压缩包。

现状核对结果：**这三步没有任何一张票定义过接线。**

- 05 定案的 `finalize` = flush 未发事件 → 写 `meta.seal` → 关闭 context → **退出进程**，不含整理；
- 09 定案的是整理管线**内部五个模块**（M1–M5）与 B 类六清单，没有定义谁调用它、什么命令、整理失败怎么办；
- 12 验收清单 §1.1 直接写了"收尾后自动进入整理阶段"——**这是被假定的，不是被定案的**；
- 13/14 新增的 capture-time 阻断与证据包，也需要明确挂在这条链的哪一环。

这条链不通，"一次人工操作完成多路采集"就不成立（用户会拿到一个 raw 目录而拿不到可交付档案）。

## Question

1. **接线形态**：finalize 之后是同一进程内直接调用 organize（优点：一步到位；风险：整理崩溃会拖垮收尾、用户等待时间长），还是采集进程退出后由启动脚本拉起独立整理进程（优点：崩溃隔离、可重跑；风险：需要处理进程交接与失败提示）？
2. **入口与可重跑**：`npm run organize -- <runId>` 独立入口是否必须（重跑整理、崩溃后补救）？整理是否幂等（同一 raw 跑两次结果一致）？
3. **整理失败怎么办**：整理阶段抛异常时，必须保证 **A 类 raw 已封口可读**、manifest 记录 `organize.status=failed` 与原因，且给出可执行的补救命令——不能出现"采了一小时，最后崩了什么都没有"。
4. **崩溃/异常退出下的可读性**（与 22 联动，本票给机制）：`kill -9` 采集中途 → 时间线是否仍可解析（append-only + 滚动分片）？organize 能否在无 `meta.seal` 的情况下产出降级 B 类？需要什么兜底（例如启动时扫描未封口 run 并自动补全 seal）？
5. **外发包生成**：打包（zip/tar）还是目录直给？包内是否含 `manifest.json`？包体积与 18 预算的关系；打包后是否自动跑一遍 12 的 `verify:v1` 四件套并把报告放进包里？
6. **Windows 一键体验**：`start.cmd` 双击 → 采集 → 结束 → 整理 → 出包，全程终端输出什么样的进度与结果提示（给业务人员看，不是给开发看）；结束时是否自动打开产出目录？
7. **stdin-enter 收尾入口**（05 遗留未实测）在本票一并补测。

## 验证方式

1. 本地靶场跑三条路径：正常 float-stop 收尾 / 关最后一个窗收尾 / 终端回车收尾，各自验证是否都进入整理并出包；
2. 人为让 organize 抛错，验证 A 类可读、manifest 记录失败、补救命令可用；
3. `kill -9` 中途强杀，验证时间线可解析与降级产出；
4. 同一 raw 连跑两次 organize，对比 B 类产物是否一致（幂等）；
5. 完整走一遍 `start.cmd` 双击（Windows），记录业务人员视角的每一步提示与耗时。

## 产出

- finalize → organize → export 的接线形态定案（含进程模型）；
- 独立整理入口与幂等约定；
- 整理失败与崩溃退出的兜底机制（含未封口 run 的补救）；
- 外发包形态与内含物清单（含是否内置核验报告）；
- Windows 一键体验的提示文案与耗时实测。

## Comments

- 2026-09-06 认领（13–22 主审编排会话）。前置 05/09/13/14 均已 resolve（13/14 同日完成，capture-time 阻断与证据包生成件可挂链）。
- 2026-09-08 定案 resolve（主审编排会话）。用户 HITL 四项拍板（全按推荐）：①E5 raw 指针修法=改写说明文字（非剥离字段）；②E6「打印英文绝对路径」撤回判失败改 NOTE（真问题=开发术语泄漏）；③补测降级 run 出包 + 顺手修 manifest 状态自相矛盾；④generatedAt 保留旧键 + 并列新增 rawCompletedAt（additive，不动冻结 schema）。
- 质量闭环（trust but verify，主审逐轮独立复核磁盘证据）：首轮独立双轴审查 **BLOCK×2**——E5「09/14 跨工单冲突」归因被推翻（实为 21 自身 BASIS_NOTE 文案含 `raw/timeline.ndjson`，09 样本复测 0 命中）；E6「开发术语未命中」为假通过（forbidden 漏报 + 核验 FAIL 仍打印「完成」）。二轮复测 **BLOCK×1**——撕裂尾行说明文字残留 `raw/timeline.torn-tail.bin`（同类自伤未扫净）。修复后第三轮干净复测 **PASS WITH NON-BLOCKING NOTES**（5 条 NOTE：报告旧指纹/条数口径 2 条当场更正、verifyLiteNotice(undefined) 当场修、float 驱动超时归 05、undefined.png 归 14）。
- 执行纪律备注：二轮修复子代理因额度 429 中断，剩余 4 项收尾（sealReason 纠正 / 顶层英文堆栈改内网日志 / e5 旧文案撤回 / e5c 整链证据）由主审在 Agent 模式亲自补完——偏离「主审不亲自执行」，已向用户披露；收尾后仍派发**从未见过失败上下文的干净子代理**完成三轮复测，未破坏 trust-but-verify 链。
- 额度备注：子代理派发多次 429（重置窗口 00:15–00:17），修复/复测轮次间有等待。

## Answer（2026-09-08 定案，用户 HITL 四项拍板）

**一句话（大白话）：业务人员双击 `start.cmd` 之后全自动——采集、结束、整理、出包一气呵成；就算中途断电强杀，已录的数据也不丢、还能降级整理出包；每次整理出来的结论文件字节级一致，可以直接用哈希核验「结论没变」。**

逐条定案（证据锚点：`prototypes/21-finalize-organize-wiring/演示报告.md`，经执行 → 独立审查 BLOCK×2 → 修复 → 二轮复测 BLOCK×1 → 修复 → 三轮干净复测 PASS WITH NOTES 完整闭环）：

1. **接线形态（Q1）= 编排进程 + 三个独立子进程**：`start.cmd → node src/run-session.js`（总指挥）依次拉起 `capture-child.js`（采集+收尾）→ `organize-cli.js`（整理）→ `export-bundle.js`（出包）。选独立进程不选同进程内联调用，理由=**崩溃隔离**（采集崩了 raw 已落盘可整理、整理崩了 raw 不受影响）+ **可重跑**（每步独立入口可补救）。用户等待期用中文分步提示（`[1/5]…[5/5]`）兜住体验。
2. **独立入口与幂等（Q2）**：`npm run organize -- <runId>` 必须存在（崩溃补救/重跑）。**幂等=字节级**：同一 raw 整理 N 次，B 类七份产物完全一致（不排除任何字段）。根因=09 `build-archive.js:28` 的 `generatedAt: Date.now()`（真实 diff 仅此 1 字段）；修法取**方案甲**——21 侧新增 `determinism.js`，`generatedAt` 由 raw 时间线最大 ts 确定性推导（补写行 repairedAt 不参与），**不改冻结的 09**；`P21_DISABLE_DETERMINISM=1` 可复现修复前差异（证明检测非真空）。实测：fixture 3 轮 `9caa0c1157b7241a`×3、富 run 2611 行 3 轮 `ccdee7b0d5cade09`×3、降级 run 2 轮一致。决策④：保留 `generatedAt` 旧键（冻结语义不动）+ **并列新增 `rawCompletedAt`**（同值，键名不误读），schema CHANGELOG additive 追记；墙钟只进 manifest 过程记录，绝不进 B 类。
3. **整理失败兜底（Q3）**：organize **只读 raw**，失败时 A 类原始档案必然完好；manifest 记 `organize.status=failed` + `error` + **可执行补救命令**；终端中文提示（无堆栈、给命令）。实测 `e3-fail.log`（坏 JSON → exit=1 + 补救命令 + raw 完好声明）。
4. **崩溃兜底（Q4）= 三道安全网**：①时间线 append-only 逐行写——kill -9（taskkill /F /T 实测）后全部行可解析，只丢「还没写的」；②**撕裂尾行隔离**——半截 JSON 原样搬进隔离文件（字节零丢失）、时间线截到最后完整行、追加 `meta.integrity` 如实说明、该条不计入统计；③**启动扫描补封口**——`seal-repair` 扫描未封口 run 补写 `reason=seal-repaired-crash` 的 seal（如实标注「非采集进程原笔」），manifest 同步纠正为 `capture.status=crash-recovered` + `sealReason=seal-repaired-crash` + `sealRepaired=true`（不与 `organize.degraded=true` 自相矛盾）；降级整理照常产出完整六清单 + index.json 写明「降级产物、统计不代表完整操作」。实测 `e4a–e4d` + `e5b`（降级包 20 条目 57.2KB 核验通过）。
5. **外发包（Q5）**：形态=`bundle/` 目录 + zip（Windows 内置 Compress-Archive）；内含四件套=`manifest.json` + `analysis/` 六清单 + `evidence/` 证据包（14）+ `verify-report.json`（**核验报告进包，FAIL 也如实进包**，业务人员可自查）；打包前**三重保险**——analysis/index.json 归一化、evidence/index.json 归一化、manifest 副本路径字面量清洗（幂等，兜住旧产物直接出包，实测注入旧形态后命中 2→0）；zip 不套娃（先删旧包再压）。**本票原则：凡会进包的文字一律不得含指向 A 类原始档案的路径字面量**（12 处字面量全局扫描逐条分类，进包 0 处）。体积只报实测（小样 56.7KB / 降级 57.2KB），**不做预算判定——归工单 18**。
6. **Windows 一键体验（Q6）= 降级通过**：`cmd /c start.cmd` 整链 exit=0（实跑 采集 6.2s｜整理 0.1s｜出包 1.6s），中文「正在…/完成/产出在这里/耗时汇总」4/4 命中、结束自动打开产出文件夹、失败分支有中文补救提示。**如实记录 5 类开发术语泄漏**（`[driver]`/`[ok]` 来自冻结的 05、`[organize]`/`[export]` 是 21 接线层诊断）——检测口径已从 5 条扩到 9 条并全部抓住，V1 由 05+21 各自收敛；「打印英文绝对路径」经用户拍板撤回判失败改 NOTE（业务人员需要知道产出位置 + 已自动打开文件夹）；核验失败时打中文告警（报告位置 + 补救命令），不再「FAIL 照样打印完成」；顶层出错只打中文一行，英文堆栈写入 `out/p21-diagnostic.log`（不进包）。
7. **stdin-enter 收尾（Q7）= 实测通过**：`e1c-stdin-enter.log` 证明终端回车与悬浮按钮（`e1a`）、关窗（`e1b`）三入口同路 finalize → 自动进入整理出包。05 遗留「stdin-enter 未实测」就此补齐。

**跨工单衔接与遗留（均登记去向）**：`assertEvidenceReachable`（14）作为包内核验 lite 内置进链路（FAIL 不拦挡、如实进包，全套 `verify:v1` 归 22）；开发术语收敛归 V1（05+21）；`undefined.png` 命名归 14；重复出包在 WorkBuddy 沙箱护栏下的重建方式归 V1 约定（实测仅环境护栏非 21 缺陷）；体积预算阈值回填归 18。

## Comments 追加（2026-09-09，工单 18 回填登记）

- **体积预算阈值回填**：21 Answer「体积只报实测（小样 56.7KB/降级 57.2KB），不做预算判定——归工单 18」→ 18 已 resolve 回填：视频单段 300MB / 会话 2GiB 软上限弹提醒 / body 200MB 软配额提醒 / 长图 10MB 提醒不丢 / 磁盘水位不做自动分级 / degrade[] 14 码（含 session.crash-recovered / session.seal-repaired 两码记录 21 封口事件，additive 落点=degrade[] 不重写 21 的 capture.status/sealReason）。21 出包体积（56.7KB）远低于各通道预算量级，无冲突。21 的 degrade 码先例（crash-recovered / seal-repaired-crash / degraded）已纳入 capture.degrade 命名空间（18 定案）。
