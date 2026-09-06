# 05 启动/结束与手动补充交互形态

Type: prototype
Status: resolved
Blocked by: 01

## Question

V1 以**脚本一键启动**为交付形态（用户裁定，双击打包延后），那么启动、结束与三处人工交互怎么设计才"少打扰用户"（§15）？

需要定案的子问题：

1. 启动方式：一条启动脚本（`.cmd` / `npm start`）拉起受控 Chromium + 采集进程，日志输出到哪里（终端？文件？）？
2. 结束采集：用户怎么告诉程序"我操作完了"——关闭浏览器窗口？终端回车？页面内悬浮"结束采集"按钮？各方案在 headful 会话下的可靠性（关窗事件是否能可靠捕获并触发整理阶段）？
3. 手动保存当前状态（§6.1）与添加业务备注（§6.2）的入口：页面内注入悬浮控件 vs 键盘快捷键 vs 仅终端？如何保证不遮挡 / 不干扰业务操作、不与业务页面快捷键冲突？
4. 悬浮 UI 是否与 01 的事件捕获共用同一个注入通道与生命周期（依赖 01 的定案）。

## 验证方式

在公开站点演示一轮"启动 → 人工操作 → 中途手动保存 + 加备注 → 结束 → 进入整理阶段"的最小闭环，确认交互不干扰操作。

## 产出

- 交互形态定案（启动 / 结束 / 手动保存 / 备注入口）；
- 最小原型演示记录（挂接本工单）。

## Comments

- 2026-09-04 子代理认领（AFK prep）：完成起草与原型脚手架阶段。产出资产位于 `prototypes/05-launch-stop-interactions/`（`交互形态草案.md` / `决策问题清单.md` / `演示操作册.md` / `README.md` / `src/`）；脚手架复用 01 原型底座（`buildGlue` + `lib/semantic.js`）。结论：4 个子问题均已给「推荐+备选+开放点」草案，**演示闭环与最终拍板待用户在公开站点真实操作一轮后执行**（HITL，不得由 Agent 代决、未标记 resolved）。
- 2026-09-05 Cua 采集子代理第 1 轮实跑：**PROTOTYPE FAILURE — float UI missing**（run-2026-09-05T02-31-34-8a88；窗口截图 + UIA 树 453 元素双通道一致确认控件未渲染，Gate 1 纪律触发，未伪造事件，兜底关窗收尾）。主会话以 `probe-float-init.js` 探针实证根因：`float-ui-injection.js` 在 document-start 立即 `appendChild(style)`，此时 head/documentElement 均为 null → TypeError 使整个 uiBody IIFE 中止（01 `buildGlue` 不提前触 DOM 故不受影响；修复前探针 errors=[TypeError]、hasRoot=false）。最小修复：style 追加同样走 whenBody 延迟到 body 可用；修复后探针 errors=[]、hasRoot=true、tabText="录"、`[ac-float] 悬浮控件已就绪` 出现。
- 2026-09-05 Cua 采集子代理第 2 轮实跑（run-2026-09-05T02-49-53-a8de）：**演示闭环大部分打通**——float UI 渲染（截图+UIA 双证据）✓、AX 路线可点击 float UI（展开/保存/备注/提交）✓、手动保存 `snap.mark` + `snap-00014.png`（472,301 B）三方核验 ✓、`action.note` 与输入逐字一致（seq 19）✓、备注后普通操作仍被采集 ✓；主会话磁盘核验与报告一致。**float-stop 正常结束未走通**：UIA provider 挂起约 12 分钟后 float（无 role 的 fixed div）永久脱离 UIA 树、4K 分辨率下像素点击路线系统性失效（7 次实验均未命中）、div 无 tabindex 键盘不可达 → 按授权以关窗兜底收尾（`meta.seal reason=context-close`，count=27，进程干净退出）。最小 a11y 加固（不改交互形态/视觉）：ac-tab 补 `role="button"`/`tabindex="0"`/`aria-expanded` + Enter/Space 键触发（`role=button` 使其成为正规 UIA Button 控件，直指"脱树+无键盘路径"两个失败分量；probe 复跑全绿）。待第 3 轮干净子代理从头复测。
- 2026-09-05 Cua 采集子代理第 3 轮实跑（run-2026-09-05T03-29-57-24c1）：**技术验证 PASS，零兜底**——Gate 1 通过（role=button 加固后控件以正规 UIA Button"采集控件"稳定在树中，第 2 轮脱树未复现）；AX 元素路线点击 float 全部 5 入口（展开/保存/备注/提交/结束）一次成功；手动保存 `snap.mark`（seq10）+ `snap-00010.png`（387,136 B）；`action.note`（seq15）与输入逐字一致；备注后普通导航仍被采集（seq16/17）；**float-stop 正常结束全链路走通**（seq20 meta.stop → `[finalize] 触发原因=float-stop` → seq21 `meta.seal reason=float-stop`）→ 浏览器自动关闭、node 干净退出。主会话磁盘核验与报告一致。新观察（待 HITL/后续工单判断）：`buildFloatUi` 无 frame 门禁，含 iframe 的页面会出现 3 个"采集控件"按钮（主视口 1 + iframe 2）；stdin-enter 结束入口未被覆盖。技术验证完成后进入独立审查（双轴）+ HITL 拍板，工单保持 claimed 不自动 resolve。
- 2026-09-05 独立审查子代理（Standards+Spec 双轴）结论：**PASS WITH NON-BLOCKING NOTES**，无 BLOCK 项；三轮证据链自洽性核验通过（含 undocumented 前置 run 交叉验证）。有效发现已当场处置：S1 `aria-expanded` 未维护（根因：主会话三处并行 Edit 同一文件发生写入竞态，丢失 openPanel/closePanel 修改）→ 已串行补上并复跑探针全绿。其余 notes 留待拍板/后续工单：S2 键盘路径对 timeline 不可见（01 glue isTrusted 过滤，设计使然，观测缺口待记档）；S3 snap 截图文件名预测竞态（原型单人场景不触发）；S4–S7 文档漂移（依赖说明三方矛盾 / 28×28→实际 30×30 / 终端标签名 / README 未列 probe 与 a11y 加固）；S8 float-stop 路径 seal 非严格末行（其后有 page-close，关窗路径则 seal 即末行）；S9 meta.session 样例级字段偏差；S11 两段注入 ES6/ES5 风格漂移。Spec 轴待定项：stdin-enter 入口未实测（finalize 已 5 次实证、风险低，但不测不算覆盖）；npm start/.cmd 包装未实做（Q1 待拍板）；iframe 页多控件处置待拍板；CSP `connect-src` 受限页 fetch collector 静默失败 → float 三入口全失效只能关窗（V1 切 addBinding 前需明确）。工单保持 claimed，等待用户 HITL（Q1–Q9 + 主观体感）。

## Answer（2026-09-05 定案）

**拍板方式**：用户授权「采纳所有具备技术证据的项目」。Q1–Q9 推荐项经三轮 Cua 授权实跑（R1 失败→根因修复→R2 大部打通→a11y 加固→R3 全程零兜底）+ 独立双轴审查（PASS WITH NON-BLOCKING NOTES，无 BLOCK 项）后全部采纳，逐条定案如下。

| # | 子问题 | 定案 | 技术证据 |
|---|---|---|---|
| Q1 | 启动入口 | `npm start`（`node src/start-capture.js`）为主 + 薄 `start.cmd` 双击包装 | `node src/start-capture.js --url …` 三轮实跑通过（run-…-8a88/-a8de/-24c1）；本轮补实 `scripts.start` 与 `start.cmd` 并过 `node --check` 校验 |
| Q2 | 启动目标 | 空白页起步；目标站经 `--url <站点>` 传入 | `--url` 参数三轮实跑；无参时保持 about:blank 初始页（start-capture.js L223–226，meta.session 记 `targetUrl`） |
| Q3 | 结束主触发 | 悬浮「结束采集」为主；关窗 + 终端回车双兜底；三入口同路 finalize | float-stop 全链路实证：seq20 `meta.stop` → `[finalize] 触发原因=float-stop` → seq21 `meta.seal reason=float-stop`（run-…-24c1）；关窗兜底实证（run-…-a8de，`reason=context-close`，count=27） |
| Q4 | 多标签结束语义 | 关最后一个窗（context close）才结束；其余窗只记 `page-close` | 接线实证：`context.on('close')` + `page.on('close')` 三轮在位；多标签并行场景未实测（登记开放点） |
| Q5 | 保存/备注入口 | 页面内注入悬浮控件三入口（结束/保存/备注），不挂全局快捷键 | AX 路线 5 入口一次成功（run-…-24c1）；a11y 加固（role=button/tabindex=0/aria-expanded/Enter-Space）后控件以正规 UIA Button 稳定在树 |
| Q6 | 备注 kind | `action.note`（复用 action.* 信封与全局 seq） | seq15 `action.note` 与输入逐字一致；备注后采集持续（seq16/17） |
| Q7 | 手动保存截图 | 手动保存必截图：外置 `blobs/shot/snap-<seq>.png`，ref 进 `snap.mark` | seq10 `snap.mark` + `snap-00010.png`（387,136 B）三方核验；R2 同（snap-00014.png，472,301 B） |
| Q8 | 与 01 通道复用 | 共用 `addInitScript` 注入通道 + context 生命周期（第一段 `buildGlue` + 第二段 `buildFloatUi`） | 两段注入三轮实跑；document-start 触 DOM 缺陷修复后 `probe-float-init.js` 全绿（errors=[]、hasRoot=true） |
| Q9 | 传输过渡 | 原型期 fetch(keepalive) collector `/ac`；V1 生产期切 CDP `Runtime.addBinding` | 原型期 fetch 通道三轮全量事件落盘实证；addBinding 切换为 V1 交付阶段事项（CSP 风险登记 map 雾区） |

**落地动作**（本轮收尾）：`package.json` 补 `scripts.start`；新增薄 `start.cmd`；README / 演示操作册 / 交互形态草案文档漂移修正（依赖口径定案「01 与 05 各装一次」、终端标签 `timeline  :`、控件实测 30×30、probe 与 a11y 加固入档、seal 末行语义说明）；`CONTEXT.md` glossary 补 5 词（悬浮控件 / 手动保存 / 业务备注 action.note / 正常结束 float-stop / finalize）。

**遗留开放点**（不阻塞本定案，均已登记 map「Not yet specified」或随 V1 处理）：

1. stdin-enter 结束入口未实测（finalize 通道已 5 次实证、风险低，但不测不算覆盖）；
2. `buildFloatUi` 无 frame 门禁：含 iframe 的页面出现多个「采集控件」→ map 雾区；
3. 页面 console（`[ac-float]` 等）不落盘，排障盲区 → map 雾区；
4. CSP `connect-src` 受限页 fetch collector 静默失败 → float 三入口失效只剩关窗，V1 切 addBinding 前需明确 → map 雾区；
5. S3 snap 截图文件名预测竞态（原型单人场景不触发）；S8 float-stop 路径 seal 非严格末行（其后有 page-close 行，关窗路径 seal 即末行）；S11 两段注入 ES6/ES5 风格漂移——均随 V1 重构统一。
