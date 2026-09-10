# 22 端到端 Vertical Slice 验证（/implement 放行闸）

Type: prototype
Status: resolved（2026-09-10，真人 run PASS WITH NOTES——见文末「执行进度」§最终裁定）
Blocked by: 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 13, 14, 15, 19, 21

## 背景（为什么必须有这张票）

前面 21 张票全部是**分通道、分模块**的验证：每一条都在自己的靶场里跑通了，但从来没有人把整条链路接起来看过一次。

进入批量 `/implement` 之前，必须用一次端到端切片证明：**一个无法访问原网站的 AI，仅凭外发包，能把这个平台讲明白**；同时证明**高危秘密从未以明文写入任何采集文件**。

这张票是**放行闸**：它不通过，不进入批量实现。

## Question（一句话）

按下面这条真实业务流程跑一遍，从最终外发包里验证"外部 AI 能否独立回答八个问题"，并验证"零明文秘密"。

### 业务流程（靶场见下）

打开平台 → 点击菜单 → SPA/页面状态发生变化 → 填写普通业务字段 → 发起查询/API 请求 → 页面展示结果 → 打开弹窗/Tab → **触发一次文件下载** → 结束 Session → organize → redaction → export

### 靶场（两张皮，都要有）

1. **主靶场：本地最小模拟业务系统**（本次审计已授权"可自建模拟业务系统进行实验"；仅用于验证，**不替代**公开站点验证，也不把框架绑死到它）——理由：下载、登录、业务表单、SPA 路由、弹窗、表格结果，这一整套在公开站上无法稳定复现，且公开站下载文件可能含不可控内容；
2. **辅靶场：1–2 个公开站点**（沿用 07/09 已采形态：表格 + 弹窗 + 多页面），用于证明框架没有偷偷过拟合到本地靶场。

### 八个必须被回答的问题（外部 AI 盲读判据）

1. 用户访问了什么页面？
2. 点击了什么？
3. 页面看起来怎样？
4. 页面有哪些主要组件？
5. 网络发生了什么？
6. 操作与结果之间是什么关系？
7. **证据在哪里**（读档方能否两跳以内拿到证据原文，而不是只有结论）？
8. 哪些内容未覆盖？

### 同时验证的硬断言

- **高危秘密零明文**：对 `raw/` 与 `analysis/` 全量字节扫描，密码 / Authorization / Cookie / Session Secret / Token / API Key 的原值命中数 = 0（复用 13 的断言脚本）；
- **外发包自包含**：把 `analysis/` 单独拷到一台没有任何 raw 的机器上，八个问题仍可回答（14 的证据包验收）；
- **下载链路**：点击下载 → `download.*` 记录 → 与触发点击、关联请求可对应（15）；
- **结果态**：查询后表格刷新被拍到，不出现"提交后无结果态"（19）；
- **一键体验**：`start.cmd` 双击 → 人工操作 → 结束 → 自动整理 → 出包，全程无需手工干预（21）；
- **崩溃兜底**：`kill -9` 一次采集中途，验证仍可产出可读 Session（21）。

### 附带复核（不单独开票，在本切片里顺带验证）

- 跨域 iframe：`frames[]/frameRef` 在真实跨域站上是否成立（07 KEEP 项）；
- Canvas / 地图：降级标注 + 截图互补是否够用（07 KEEP 项）；
- WS / SSE：若靶场可引入则验证帧级记录（02 KEEP 项，无 WS 则如实记为未验证）；
- 多 run 补漏：跑第二轮只操作未覆盖项，检查合并视图的五类转移，特别看 **SPA 同 URL 多身份**下跨 run 键是否碰撞丢条目（11 VERIFY 项）；
- 多标签：顺带开第二个标签验证归属（17 的预演，正式定案在 17）。

## 验证方式

1. 先出一份《Vertical Slice 执行手册》（靶场搭建、操作脚本、断言清单、判分表），见 `vertical-slice-plan.md`；
2. 人工操作**一次**（不重来、不补录），全程采集；
3. 机器断言跑完（零明文、自包含、ref 可达、seq 单调、视频连续）；
4. **外部 AI 盲读**：把只有 `analysis/` 的包交给读档方（独立子代理，无靶场访问权），按八个问题作答，人工对照真值判偏差；
5. 判分：八问中实质偏差项、硬断言失败项，逐条回指到具体工单（不是"整体不通过"）。

## 产出

- 靶场（本地最小模拟业务系统）+ 操作脚本 + 判分表（可复用为 V1 回归基线）；
- 一份完整样例档案（主靶场 + 辅靶场各一个 run，含 raw 与 analysis）；
- 盲读答卷与偏差判定；
- **放行结论**：可进入 /implement / 需修哪些票后重跑。

## Comments

- 本票**不是**把 01–21 重跑一遍，而是**只验证"接起来之后还成不成立"**——分模块已验证过的部分抽查，未验证过的接口处重点打。
- 本票失败不意味着前面的定案错，通常意味着"接线处有洞"或"某个参数在真实形态下失效"，回指到具体工单修。

### 执行进度（2026-09-10，主审编排 · 四轮闭环）

**结论：机器硬断言侧 + 外发包盲读侧已闭环（0 实质偏差）；放行闸整体仍差 2 项真人项。**

- **第 1 轮**（run `7e61`）：主审编排首次接通多通道链路。独立审查揪出 **blocker**——可外发 `evidence/actions.ndjson` 缺 `change/submit`，致包内 `submit.seq` 被 flows/correlation/endpoints **8 处悬空引用**（违反 ADR-0003 / 验收清单 §2.10 判据⑦）；另有宿主路径泄漏、coverage 缺 11 定案七类视图。**判定 FAIL**。
- **修复 R1–R6**（既有工单 14/22 内，未新开票）：14 `build-evidence.js` ACTION_KINDS 补齐全部 `action.*` + `action.note`；14 断言增 B2/B3（时间线数字 seq 引用可达）；22 出包清洗扩至宿主绝对路径；22 A5 堵 N/A 逃逸口、A10 改中后段强杀；22 接 11 的 coverage 扩展（`discovery/reportView 七类/runs`）。反向用例证明断言非真空。
- **第 3 轮**（run `fe51`）：干净重跑 A1–A12 全 PASS。终轮盲读又暴露**同类第二次**缺陷——raw 有 `download.record`、包内 0（违反 15 定案「元数据外发、文件内容不外发」+ 硬断言③），且 `page-states.ndjson` 丢 `kind`。
- **修复 D1–D5**：14 新增 `evidence/downloads.ndjson` 介质 + 六清单可解析引用；新增 **H 项「raw kind → 包内覆盖」系统性守卫**（防"再丢一个 kind"）；`page-states` 补 `kind`。
- **第 4 轮**（run `974a`）：干净重跑 A1–A12 全 PASS。终轮盲读 **0 实质偏差 / 1 无法判定（Q3 视觉）**，并**正确判定「成功下载」而非「导出失败」**（download 修复生效）。终轮独立审查 **PASS WITH NOTES**，新揪出 failureText 丢失 / 断言漏扫 coverage / 硬编码措辞 / stale 示例等机器项。
- **修复 F-1–F-5**：包内恢复 `net.failed.failureText`；B2 扫描扩至全六清单 + index（89→123 引用，0 悬空）；清硬编码与 stale 示例；A6 加包内终态一致性。主审独立复算复验全部通过。

**独立证据链**（均落盘）：`prototypes/22-vertical-slice/` 下 `RUN-REPORT.md`（第4轮）+ `RUN-REPORT-round2/3.md`、`REVIEW-REPORT.md`（首轮 FAIL）+ `REVIEW-REPORT-round4.md`（终轮 PASS WITH NOTES）、`FIX-REPORT(.md/-2/-3)`；盲读答卷 `%TEMP%\p22-blind-read{,2,3}\BLIND-READ-ANSWERS{,2,3}.md`；主 run `out/run-2026-09-10T12-16-36-974a/`。

**主会话独立复核**（不依赖执行方脚本）：自写字节扫描 raw/analysis/bundle 对合成密码/JWT/签名命中 **0**；自写悬空扫描 **=0**；`failureText`/download/page-states kind/无宿主路径 均逐项确认。

**剩余未达项（据实登记，不计 PASS）**：
1. **§14-④ 截图目视抽样 ≥3 张**（T1）——本会话执行/盲读/审查三方模型**均无图像输入能力**，仅完成 PNG 程序化核验；须由**具视觉能力者或真人**补做并回填 `bundle/analysis/redaction/review-checklist.md`（现「待人工复核」、结论栏空）。**放行闸的必要人工判据，Agent 不得代答。**
2. **A9 真人一次操作**——四轮均为 `Automated GUI rehearsal`（Playwright CDP 驱动），真人 `start.cmd` 双击路径**未执行**；须用户本人完成（《开发计划》§14 原文要求）。
3. **四项附带复核未验证**（plan §6 允许据实记录）：跨域 iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签，各需一次专用 run。canvas 已得机器侧证据。

**Known Limitation / V2 候选（回指既有工单，不新开票）**：11 `kindOf` 对 `div` 型菜单/Tab 识别不足（`reportView.menus` 空壳，§14-⑪ 质量项）；`coverage/` 同 URL 多身份按 pageId 重复计；19 白名单未含 `document` 提交（辅靶场 `resultUnobserved=1` 即此边界）；网络层对「已配对 download 的 `ERR_ABORTED`」可标注 `expectedDownload`；`net.sse.msg` 帧级未实现。

**纪律**：全程未新开 Ticket / ADR / prototype；未写 ADR（ADR 门禁已冻结）；改动限于既有 14/22 接线，未改写 01–21 其他原型。

**放行结论**：机器 + 盲读已具备进 `/to-spec` 的条件（整体 PASS WITH NOTES），但**放行闸正式完成仍待上述第 1、2 项真人核验**——完成后由主会话宣告并转入 `/to-spec → /to-tickets → /implement`。

### 最终裁定：**PASS WITH NOTES（2026-09-10，真人 run `run-2026-09-10T15-44-34-5b96`）**

> **状态更新（2026-09-11）**：`review-checklist.md` 已由用户人工复核回填——11 张截图**全部 PASS**，状态置「已复核（通过）」。至此 Ticket 22 的**全部人工项闭合**（§14-④ 目视、A9 真人操作、外发前复核台账），无遗留人工 gate。

**真人项已完成**：
- **§14-④ 截图目视（人工）**：用户完成——用「档案原件 vs 浏览器现场复现」并排审阅卡逐张比对（`out/_review-pack/`，生成器 `scripts/build-review-screenshots.js`），确认画面真实；唯一发现为采集器自身控件的对比度缺陷 D1（见下）。
- **A9 真人操作一次**：用户本人双击 `start.cmd`、真人浏览器操作、悬浮「结束采集」收尾（manifest.capture：`stopMode=manual` + `demoActions=false` + `headless=false` + `sealReason=float-stop`）。时间线行为特征（Ctrl+V 粘贴、右键 contextmenu、两次手动保存/两次导出、长停顿、自定义备注「这次是人工做的！」）独立佐证为真人（demo 脚本 `page.fill` 产生不了）。**此 run 为 Human-run，非 Automated GUI rehearsal。**

**真人 run 结果**：A1–A12 **全部 PASS**（硬断言 FAIL=0）；raw/analysis/bundle 零明文命中 **0**（主会话与终审各自独立字节扫描）；包内悬空 **0**；无宿主路径；downloads 4 行（2 次下载各 finished/136B，可回指触发点击与请求）；视频 1 段覆盖 98%+。**盲读八问：正确 8 / 实质偏差 0 / 无法判定 0**（首次由具视觉能力读档方完成 Q3 判分），满足放行线「实质偏差 ≤1 且硬断言全过」。独立终审（双轴）：**PASS WITH NOTES**。

**本次为放行闸修复的两处断言适配**（既有工单内实现修正，非架构决策）：① A11 原硬编码 demo 文案「DEMO 业务备注」，对真人 run 必误 FAIL → 改为从时间线 `action.note` 动态取实际文本；② A9 增加真人路径识别（读 manifest 三字段，仅改口径标签、未放宽门槛）。

**V1 blocker：无。**

**Major carry-over（回指既有工单，V1 实现期落地，不新开票）**：
- **§14-⑪ 覆盖报告质量（回指 11，连带 01/07 路径归一）**：`coverage.reportView` 的 `buttons.appearedNotClicked` / `unexploredEntries` 会把用户**实际点过**的「查 询 / 导 出」又列为「出现未点击」——与同文件 `buttons.clicked` 自相矛盾；`dialogsOpened` 误列页面元素而非弹窗名；`menus`/`links` 空壳（左侧 `div.menu-item` 无 link 语义，11 `kindOf` 未识别 div）。属验收清单 §2.11 判据② 定义的「误报」方向，**V1 必须修**。
- **flows 步骤-动作归属错位（回指 09）**：`STEP_ACTION_BACK_MS=60000` 动作窗把登录动作（seq12–23）罩进 step2（工作台），step1（登录页）`actions={}`。
- **悬浮控件文字对比度（回指 05）**：见 HITL-CHECKLIST §D1（白字落近白底，对比度 1.07:1，根因=注入 UI 未声明 `color`、被宿主 `button{color:#fff}` 泄漏覆盖）。
- **A9 真人门禁偏弱（回指 22 自身）**：真人身份目前靠时间线行为特征佐证，manifest 三字段可被 headful 手停的机器 run 伪造；V1 宜升级为真门禁（如非 demo 驱动的显式运行模式标记）。

**Known Limitation / V2 Candidate**：重复截图（dialog-close 与结果态同帧，MD5 相同）缺「重复帧」标注；快照 snapshotId 与落盘文件编号错位（19 机制）；19 结果态白名单未含 `document` 提交；`net.sse.msg` 帧级未实现；网络层对「已配对 download 的 `ERR_ABORTED`」缺语义标注；`{hash}` path 归一待真实命中；>3s 慢接口待补样。

**未验证（如实登记，不阻塞）**：四项附带复核——跨域 iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签归属，各需一次专用 run；canvas 已得机器侧证据。**`review-checklist.md` 已由用户复核回填（2026-09-11，11 张截图全部 PASS，状态置「已复核（通过）」），外发前人工复核项已闭合。**

**下一步**：Wayfinder / prototype 决策探索阶段**结束**。进入 `/to-spec → /to-tickets → /implement`，把上述 major carry-over 与 V1 缺口落成 spec 与实现票（不新开探索票）。
