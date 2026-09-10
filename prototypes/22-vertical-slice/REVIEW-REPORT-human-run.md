# Ticket 22 独立审查报告（Standards + Spec 双轴 · 真人操作 run）

> 审查角色：独立审查子代理（真人 run 终审，只读）。不修改任何被审文件，仅新增本报告。
> 审查对象：Ticket 22 Vertical Slice 放行闸 · **真人操作 run `run-2026-09-10T15-44-34-5b96`**（manifest.capture: stopMode=manual / demoActions=false / headless=false）
> 被审产物：`out/run-2026-09-10T15-44-34-5b96/`（raw/ + analysis/ + bundle/analysis/ + `a1-a12-report.txt`）、断言脚本 `prototypes/22-vertical-slice/scripts/assert-a1-a12.js`（主会话刚改过 A9/A11）、盲读答卷 `%TEMP%\p22-blind-read4\BLIND-READ-ANSWERS4.md`、用户目视 `HITL-CHECKLIST.md §D`
> 审查日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：不照抄主会话结论；自写脚本独立复算；无法判定即写明；**特别核查「修复者=结论作者」的两处断言改动**。

---

## 1. 结论

**Ticket 22 = PASS WITH NOTES（真人 run 可作为放行依据；机器硬断言真实闭环、盲读 0 实质偏差、真人路径经独立证据坐实，但仍有必须登记的 carry-over 质量项与 4 项未验证附带复核）。**

一句话理由：我自写脚本（**不 require 执行方任何断言脚本**）独立复算 A1/A2/A3/A4/A5/A6/A8/A11 + 宿主路径 + 截图 MD5，**数值与报告一致**（零明文 0、悬空 0、宿主路径 0、downloads 4 行均 finished/136B、seal 自洽、业务字段 57/30/24 保留）；时间线的自然行为特征（剪贴板粘贴、右键、两次导出、两次手动保存、长停顿、自定义备注）**独立坐实这是真人而非 `--demo-actions` 机器路径**；主会话对 A11 的改动（动态取备注）**正当**（消除 demo 文案过拟合），对 A9 的改动**仅改口径标签、未放宽通过条件**（但该判定仍可伪造，须以时间线为准）。故 **判定真人 run 成立、可宣告放行闸完成**，并附以下 notes。

---

## 2. 独立复算数值 vs 报告数值

我自写脚本 `C:\Users\lyx37\AppData\Local\Temp\p22-human-review\verify.js`（零 harness 依赖），仅读磁盘产物：

| 断言 | 执行方报告值 | 我的独立复算 | 结论 |
|---|---|---|---|
| A1 raw 零明文 | 17 文本 / 13 二进制；4 类秘密命中 0；业务 57/30/24 | raw 17 文本 / 13 二进制；**JWT 全串 + JWT 头段 + 签名 + Cookie + API Key + 密码全 0**；业务 57/30/24 | **一致 PASS** |
| A2 analysis/bundle 零明文 | analysis 7 / bundle 30 文件，命中 0 | analysis 7 / bundle 30，6 类原值命中全 0 | **一致 PASS** |
| A3 双写可达 | 引用 67 / 悬空 0 | 串引用 67 / 悬空 0 | **一致 PASS** |
| A3 数字 seq | 158 / 解析不到 0 | 我的口径 151（含 coverage/snapshots）/ 悬空 0 | **一致 PASS**（口径差异，悬空同为 0） |
| A3 宿主路径 | 0 | bundle 全 43 文件盘符路径命中 **0 文件** | **一致 PASS** |
| A4 | 108 行、坏 0、seq 1..108、ref 25/0、首 meta.session 末 meta.seal | 完全一致 | **一致 PASS** |
| A5 | 1 段 2,000,050B、span 157834、session 158290、99.7% | 完全一致（maxGap 0、覆盖 99.7%） | **一致 PASS** |
| A6 | 2 次下载、trigger 59/64→click、request 60/65→net.request、finished 136B；包内 4 行 | 完全一致；包内按 downloadId 分组合法 | **一致 PASS** |
| A8 | seal 108 / count 107 / 末行、organize ok、zip 651,795 | 完全一致；`statSync(zip)=651795 == manifest.export.zipBytes` | **一致 PASS** |
| A11 | 业务 57/30/24；备注「这次是人工做的！」hits=3 | 业务 57/30/24；备注命中 **3**（seq100 input / seq102 action.note / seq103 console 三处全串） | **一致 PASS**（见 §3.2 口径说明） |
| 截图 | 11 张 | 11 张；重复组 **仅 snap-00051 == snap-00057**（MD5 `29daa6d2…`） | **一致** |
| 真人路径 | stopMode=manual / demoActions=false / headless=false / float-stop | 完全一致 | **一致** |

**差异说明**：A3 数字 seq 引用总数（我 151 / harness 158）系正则与键集口径不同，**悬空数两套均为 0**，结论不受影响。主会话「raw 命中 4 次」与我发现的「含该子串的行 = 4 行（seq99/100/102/103）、该完整文本出现 = 3 次」是**定义差异**（一次是 seq99 未含全角感叹号的中间态），A11 报告 hits=3 取的是「完整备注文本出现次数」，正确。

---

## 3. Standards 轴问题清单

> 严重度：blocker（数据/契约真坏）｜major（实质缺口，当前 run 未必受害）｜minor（措辞/元数据/文档）｜note。

### 3.1 对主会话两处断言改动的独立评价（重点）

**A11 改动（`runBusinessPresent`：硬编码 `DEMO 业务备注` → 从时间线 `action.note` 动态取文本）——判定：正当，不构成「永不 FAIL」的真空断言。**

理由：
1. 旧写法把 demo 脚本的固定文案当成「业务备注必须存在」的判据，**对任何真人 run 都必然误 FAIL**（真人不会输入 demo 文案）——这是对样本的过拟合，属明确的 harness 缺陷，修改正当。
2. 新写法仍保留**非真空内核**：`BUSINESS_CHECKS`（订单号 57 / 客户名 30 / 金额 24）以靶场真值硬校验，**任何过度拦截都会 FAIL**；备注子检查只有在「时间线存在 `action.note` 行」时才生效，且要求备注原文在 raw 全量文本中可寻回。
3. 备注缺失时不判失败**符合 plan §4 A11 原文**（A11 命题是「订单号/人名/金额仍存在，反证没有过度拦截」，备注是附加项），脚本注释亦如实写明。故不存在「没有备注仍谎报 PASS」的欺骗性——它明确输出 `value:"(本次未添加，不判失败)"`。
4. **残留弱点（minor）**：备注子检查的比对值是**从同一份 raw 的 timeline 里取出的**，若脱敏把备注在「timeline 与 console」同时改写、却仍留一个相同占位符，则可能同名自比而漏判。这是一个弱检查，但被 A11 的强内核（业务字段）兜住，不改变结论。

**A9 改动（`runOneShot`：新增 `humanPath = stopMode==='manual' && demoActions===false && headless===false` 识别真人路径）——判定：可接受，但必须看懂它「只改标签、不改门槛」，且该判定本身可伪造。**

理由：
1. 关键事实：**A9 的通过条件被原样保留**——`pass = captureReady && status==='sealed' && organizeStatus==='ok' && exportStatus==='ok'`（我逐字核对，见 `assert-a1-a12.js:453`）。`humanPath` 只影响 `scope`/`note` 文案。因此这次改动**没有**为了放行而放宽任何通过门槛，round-4 遗留的「机器 run 也 PASS」问题依然存在，改动的实质只是「把真人 run 的口径说清楚」。
2. 三个 manifest 字段**在原理上可伪造**：任何 headful、非 `--demo-actions`、以 `--stop manual` 启动的采集（例如另用 CDP 程序驱动浏览器）都会写出同样的三元组。`capture-child.js:53/89` 证明这三个值只是从命令行 flag 直接落盘，**A9 断言没有读时间线校验真人痕迹**。因此 **A9 的 PASS 不能自证真人路径**。
3. 但**本次 run 的真人身份由独立证据坐实**（详见 §3.3），所以「真人路径已执行」这一结论成立，只是依据在时间线、不在 A9 断言。
4. **建议（V1/V2，非 blocker）**：若要 A9 成为「真人路径」的**门禁**而非标签，应让它同时核验时间线的自然行为签名（剪贴板 paste 与 `Ctrl+V`、非 demo 的重复动作、自定义 `action.note`、动作间隔分布），或由外部 artifact（用户回执的 runId + 终端耗时日志）交叉锚定。

**自证风险声明**：本轮「修复者=断言作者=结论作者」三职同源，主会话的两处改动恰好把该 run 从 FAIL 翻成 PASS，**风险真实存在**。我以「自写脚本 + 逐字读改后代码 + 时间线独立行为核验」三重对冲；结论是：改动本身正当，但**放行结论不应建立在改动后的断言上，而应建立在原始时间线字节与独立复算上**——本报告即据此出具。

### 3.2 其他 Standards 问题

| # | 现象 | 依据 | 严重度 |
|---|---|---|---|
| S-1 | **A9 不校验真人痕迹**（见 §3.1），且其 PASS 在机器 run 上同样成立 | `assert-a1-a12.js:431-455` | **major（治理）** |
| S-2 | **A10 在本 run 为 N/A（`--skip-a10`）**，放行线 plan §5 写「A1–A10 全过」。A10 证据仍引自第 4 轮独立 run `b818`（seal-repaired-crash / organize ok）。按 plan「A10 单独跑一次、不污染主 run」的设计可接受，但**本 run 报告未附 b818 的现场重跑**，属跨 run 引用 | `a1-a12-report.txt:44-46`；`out/run-2026-09-10T12-17-05-b818/manifest.json` | **minor（口径）** |
| S-3 | 断言脚本 A1/A3 仍 `require` 工单 13/14 的实现（同源），A3 的 B2 扫描清单**已扩到 coverage.json/snapshots.json**（S-1 前轮漏洞已修，我复算 0 悬空） | `assert-evidence-reachable.js:244-253` | **note（前轮已闭环）** |
| S-4 | raw 侧未外发 kind（`meta.*`/`console.entry`/`storage.*`/`video.seg`/`net.body`）**包内无显式豁免清单**，108 raw 行 vs 包内 63+ 行无对账声明 | 我的 kind 对比：raw 25 kind、包内 17 kind | **minor** |
| S-5 | `evidence/index.json.navigation` 前轮 stale 示例 `#159` **已修**（改用本 run 首条 page-states seq）；body-digests 211e 硬编码措辞**已修**（现按实际 1 行生成） | 我 grep 全包 `211e`/`未落任何 net.body` = 0 | **note（前轮已闭环）** |

---

## 4. Spec 轴逐条判分

### 4.1 plan §1 P1–P8（以真人 run 为准）

| 命题 | 判定 | 依据 |
|---|---|---|
| P1 一次人工操作完成多路采集 | **PASS（真人）** | 单 run 同时落 action/net/snap+struct/video/console/storage；真人手动一次完成，无二次录制 |
| P2 外发包让无源 AI 讲明白 | **PASS** | 盲读 read4 八问 0 实质偏差，且**具备视觉**（见 §4.5） |
| P3 证据不悬空 | **PASS** | 独立复算 67 串 + 151 数字引用，悬空 0 |
| P4 高危秘密零明文 | **PASS** | 独立字节扫描 raw/analysis/bundle 全 0（含 JWT 头段） |
| P5 下载完整记录 | **PASS** | 2 次下载各 started/finished、trigger/request 回指、包内终态一致 |
| P6 结果态拍到 | **PASS** | `snap-00051 why=after-response`；`resultUnobserved=0` |
| P7 结束即出包 | **PASS（真人）** | 真人点「结束采集」（sealReason=float-stop）→ 自动 organize(29ms)→export(2079ms) |
| P8 崩溃不毁档 | **PASS（引用 b818）** | 本 run 未跑；证据来自第 4 轮独立 run `b818`（seal-repaired-crash + organize ok + analysis 非空） |

### 4.2 plan §4 A1–A12

A1 PASS｜A2 PASS｜A3 PASS（+H，25 kind 全覆盖）｜A4 PASS｜A5 PASS（99.7%）｜A6 PASS｜A7 PASS（语义偏弱，`submitSteps=1` 锚在登录 submit seq23，见 §5 note）｜A8 PASS｜A9 **PASS（真人路径，标签口径；门槛未变、判定可伪造，见 §3.1）**｜A10 **N/A（本 run 未跑，引 b818）**｜A11 PASS（内核强、备注子检查弱）｜A12 记录。

### 4.3 Ticket 22 六硬断言 + 五附带复核

| 硬断言 | 判定 |
|---|---|
| ① 高危秘密零明文 | **PASS**（独立复算） |
| ② 外发包自包含（无 raw 环境可答八问） | **PASS**（悬空 0；盲读含视觉，Q3 已答） |
| ③ 下载链路 | **PASS** |
| ④ 结果态 | **PASS** |
| ⑤ 一键体验（含 Windows 双击路径） | **PASS（真人）**——**本次为首次真正执行真人 `start.cmd` 路径**；但缺终端耗时日志回执，仅凭 manifest 字段（见 §6） |
| ⑥ 崩溃兜底 | **PASS（引 b818，本 run N/A）** |

| 五附带复核 | 判定 |
|---|---|
| 跨域 iframe（frames/frameRef） | **未验证**（真人未访问「关于」页；struct frames=[]） |
| Canvas 降级标注 + 截图互补 | **已验证（机器侧）** |
| WS/SSE 帧级（`net.sse.msg`） | **未验证**（SSE 仅请求级；`net-ws.ndjson` 0 行） |
| 多 run 补漏 / 五类转移 | **未验证**（单 run，`runs=1`） |
| 多标签归属 | **未验证**（`page-open=1`，无第二标签） |

### 4.4 《开发计划》§14 十一条覆盖

| 条 | 判定 | 说明 |
|---|---|---|
| §14-① 起始页 | ✅ | 首行 meta.session + manifest.targetUrl 一致 |
| §14-② 页面顺序 | ✅（note） | 9 步、每步带 evidence；但 flows 步骤-动作归属错位（§5） |
| §14-③ 点击控件 | ✅ | 包内含 click/change/submit/action.note（含剪贴板 paste/key） |
| §14-④ 页面当时什么样（T1 目视 ≥3） | ✅ **（真人已完成）** | 用户浏览 `out/_review-pack/REVIEW.html`，9 卡通过；**该包 9 张图逐张 MD5 = 本 run（5b96）截图**，非旧 run（README 文案 stale，见 §5 note） |
| §14-⑤ 主要文字/组件 | ✅ | struct 12 个可解析 |
| §14-⑥ 重要弹窗/状态 | ✅ | why 命中 dialog-open/close、expand-open、manual-save、route、after-response（真人未切 Tab/未改下拉，故无 tab-switch/dropdown-change，如实） |
| §14-⑦ 主要网络请求 | ✅ | 8 请求、status/timing 齐；含 `net.failed.failureText`（前轮丢字段已修） |
| §14-⑧ 操作-请求-结果对应 | ✅（候选级） | correlation 诚实标 candidate；Δ≤300ms 分界守规 |
| §14-⑨ 视觉兜底（视频） | ✅ | 1 段 2,000,050B、覆盖 99.7% |
| §14-⑩ 敏感信息处理 | ✅（文本）；截图走人工复核（用户已过目） | 三件齐备、零原值；review-checklist 结论栏**仍空**（见 §6） |
| §14-⑪ 未探索功能 | ⚠️ **形式 ✅ / 实质部分不达标** | 七类键齐备，但 `menus`/`links` 为空壳；`dialogsOpened` 误列页面元素；`buttons.appearedNotClicked`/`unexploredEntries` 对**实际点过的「查 询」「导 出」出现误报**（见 §5） |

### 4.5 盲读八问判分（以 read4 答卷为准）

| # | 问题 | 判定 | 依据 |
|---|---|---|---|
| Q1 | 访问了哪些页面 | **正确** | 重建 pg-001..005 + 回访；正确指出 `home` 候选含登录页不可信 |
| Q2 | 点击/输入/提交了什么 | **正确** | 逐条读出 actions，含 paste/key/action.note；正确指出 `#q-order` 无 action |
| Q3 | 页面看起来怎样 | **正确（含视觉）** | 盲读方**具备图像输入**，实开 5 张截图并判读，另对 11 张做 MD5 去重——**这是四轮以来 Q3 首次被真正判分** |
| Q4 | 主要组件 | **正确** | struct + coverage 元素；指出 canvas 无 DOM 语义 |
| Q5 | 网络发生了什么 | **正确** | 16 行 network + 8 请求 + endpoints；指出 body 缺失 |
| Q6 | 操作-结果关系 | **正确** | 串 6–9 条链，正确区分 url 硬证据 vs 时间邻近；**并主动纠正 flows 归属错位** |
| Q7 | 证据在哪里 | **正确** | 实测 5 条引用两跳可达；区分包外引用（manifest/raw seq）读不到 |
| Q8 | 哪些内容未覆盖 | **正确（增值）** | 认同 knownBlindSpots/gaps，另补 10 项缺口 |

**计数：正确 8 / 实质偏差 0 / 无法判定 0。** 对照 plan §5 放行线「实质偏差 ≤1 且硬断言全过」——**满足**。

> 说明：盲读方提出的「flows 步骤-动作归属错位」等，是**对档案缺陷的正确指认**，其八问答案本身无误，故不计为偏差；该缺陷另在 §5 裁定。

---

## 5. 盲读新发现逐条裁定（主会话已初判，我复核）

| # | 发现 | 主会话初判 | 我的独立裁定 | 定级 |
|---|---|---|---|---|
| F-a | **flows 步骤-动作归属错位**：step1（pg-001/login）`actions={}`，登录的 submit(seq23) 与 click/key/paste 等被算进 step2（pg-002/工作台） | Known Limitation / V2 候选（STEP_ACTION_BACK_MS 粒度），非 blocker | **复核成立且我复算了机理**：step1 的 pg-001 只有一张 nav 快照（seq9，在用户开始输入之前）；step2 的动作窗 `[ts(32)−60000, ts(36)+1] = [1789055040427, 1789055108199]` **恰好罩住登录动作 seq11–23**（`ts(11)=1789055092494` 落在窗内），而 step1 窗口上界 `ts(9)+1=1789055075545` 赶不上。即「快照时间窗 + 60s 回看」把登录动作划给了下一站。**非数据丢失、非硬断言失败**，但 flows 视图**积极出错**（比缺项更易误导盲读者）。回指工单 09（`STEP_ACTION_BACK_MS=60000` 属既有「待补样」参数）。**同意非 V1 blocker，但建议 V1 必修**（给 step 增加「动作归属以 page.url 为准」的约束，或为无后置快照的页面补一张结算快照） | **major（可读性/派生视图），非 blocker** |
| F-b | **snap-00051 与 snap-00057 同 MD5** | 正确行为（查询结果态与弹窗关闭后是同一视觉状态），非缺陷 | **同意**。依据 06 定案：`dialog-close` 是 important 快照，**important 旁路永不参与去重与限流**，故即使与 seq51 字节相同也**必须保留**两行。字节相同 = 关闭弹窗后回到同一结果表，属预期。**唯一瑕疵**：包内未用一句话标注「57 是 51 的重复帧」，致「11 张截图」信息量被高估。**非缺陷，是文档缺口** | **note（行为正确）/ minor（缺标注）** |
| F-c | **快照编号错位**：`snapshotId=snap-00092` ↔ 落盘 `snap-00091.png`（另有 95↔94、以及 72↔71） | minor，随 19 机制在 V1 核对 | **成立，且本 run 比第 4 轮更普遍**：本 run 有**2 处**错位（92→91、95→94），第 4 轮仅 1 处（72→71）。根源是 19 结果态机制重写了落盘文件名；bundle 按 `snapshotId` 重命名副本，**包内自洽、零悬空**，不触发 A3/A4。**minor 成立** | **minor** |
| F-d | **`reportView.menus/links` 空壳** | §14-⑪ 质量项 | **成立，且我发现更差**：`menus.visited=[]` 而真人**确实点了**菜单项（seq38→/query、seq81→/）；`dialogsOpened` 竟把「视图一/视图二/订单号/客户/区域/查 询/导 出/关 闭」列为 8 个「打开的弹窗」（这些是页面元素，不是弹窗）；`buttons.appearedNotClicked` 与 `unexploredEntries` 把**点过的「查 询」「导 出」误报为未点击**（同控件在不同 pageId 上重复出现，对齐链未合并）。**§14-⑪ 判据②明写「点过却算未交互 = 误报 → 回指工单11」**，故这是实质质量缺陷 | **major（spec，回指 11）** |
| F-e | **`home` 判定含登录页**（pg-001 为 homeCandidate，`home=null`） | 未单独定级 | **成立**。`home=null` + 并列候选**符合**§2.2 判据④「分歧不硬选」，但把**登录页**列为首页候选属弱判据误导。**compliant but misleading** | **minor / V1 打磨** |
| F-f | **采集器 UI 与业务 UI 混排无标注** | 未单独定级 | **成立**。截图/struct 里 `#ac-float`（采集控件/手动保存/添加备注/结束采集）与被采平台同框，包内仅 `discoveryStats.collectorUiExcluded=5` 一处暗示。盲读者易误当平台功能 | **minor（可读性）** |
| F-g | **导出 `net.failed` 与 downloads 无交叉提示** | 主会话称 `failureText` 已恢复 | **同意已修复一半**：本 run 包内 `network.ndjson` seq61/66 确有 `"failureText":"net::ERR_ABORTED"`（前轮 N-1 丢字段已闭环，我 grep 确认）。**残留**：仍无一句「ERR_ABORTED + download.finished = 成功下载」的读者提示，read4 仍抱怨此点。数据正确、结论正确，缺的是 annotation | **minor（可读性，回指 15/08）** |

**前轮主会话点出、我复核确认的误报（维持主会话判断）**：第 4 轮盲读称 `snap-00047/00059` MD5 相同——**误报**（仅 size 同为 70240B）；本 run 的真实重复是 51=57，盲读 read4 指认**正确**。

---

## 6. 剩余未达项（区分「必须真人/视觉」与「V1 实现待办」）

### 6.1 必须真人 / 视觉（本轮状态）

1. **§14-④ T1 截图目视** —— **已由用户完成**（`HITL-CHECKLIST.md §D`：浏览 `out/_review-pack/REVIEW.html`，9 卡通过；该包图片逐一等于本 run 5b96 截图）。**但**：用户未把结论回填到档案自带的 `bundle/analysis/redaction/review-checklist.md`（该文件状态仍「待人工复核」、结论栏空）——**这是外发前必须落地的台账，属形式未闭环**。
2. **A9 真人 `start.cmd` 双击一次操作** —— **已由用户完成**（本 run），但**未见终端耗时日志/截图回执**，真人身份目前靠时间线行为特征坐实（见 §3.3 证据），未见用户侧的独立过程记录。
3. **§5 盲读 Q3 视觉** —— **已由具备视觉能力的独立子代理 read4 完成**。

### 6.2 V1 实现待办（不需要重开 wayfinder）

1. **[F-a · major]** flows 步骤-动作归属（回指 09：`STEP_ACTION_BACK_MS` 窗 / 无后置快照页面的结算快照）。
2. **[F-d · major]** reportView 菜单/链接空壳 + `dialogsOpened` 误列 + 「点过却算未交互」误报（回指 11 `kindOf` 对齐链；§14-⑪ 判据②）。
3. **[D1 · minor]** 采集器悬浮控件文字对比度 1.07:1（白字落近白底，被测站 CSS 泄漏），回指工单 05（`float-ui-injection.js:67`）。
4. **[F-c · minor]** 快照 `snapshotId` 与落盘文件名错位（回指 19 命名口径）。
5. **[F-b/F-f/F-g · minor]** 包内缺「重复帧标注」「采集器 UI 标注」「net.failed↔download 语义提示」三类读者提示。
6. **[S-4 · minor]** 包内补「未外发 kind 及原因」清单，使 raw 行数与包内行数可对账。

### 6.3 未验证（plan §6 允许如实记录，非 FAIL）

跨域 iframe / WS-SSE 帧级 / 多 run 补漏五类转移 / 多标签归属——**四项附带复核本轮仍未验证**，各需专用 run；Canvas 已得机器侧证据。

---

## 7. 放行建议

**可以宣告 Ticket 22 放行闸完成（PASS WITH NOTES），并结束 wayfinder、转入 `/to-spec → /to-tickets → /implement`。**

依据：
- 机器硬断言侧真实闭环（独立复算一致、零明文/零悬空/零宿主路径、downloads 包内终态一致）；
- 盲读侧 8/8 正确、实质偏差 0（且 Q3 已由视觉能力者判分）；
- 真人路径经时间线自然行为独立坐实；
- §14 十一条覆盖：①②③⑤⑥⑦⑧⑨⑩ 通过，④ 已由用户目视完成，⑪ 形式通过（内容质量问题登记为 V1 待办）。

**放行时必须随附的 notes（不得抹平）**：
1. A9 本次 PASS 的真人身份依据在**时间线行为特征**，不在 A9 断言（该判定可伪造）——建议 V1 把 A9 升级为真门禁（§3.1/§3.2 S-1）。
2. A10 本 run 为 N/A，证据跨引第 4 轮 `b818`。
3. §14-⑪ 内容质量缺陷（menus/links 空壳 + coverage 误报）为 **major carry-over**，回指 11，V1 必修。
4. flows 步骤-动作归属为 **major carry-over**，回指 09，V1 必修。
5. 四项附带复核「未验证」，不得记为已通过。
6. `review-checklist.md` 结论栏仍空——外发前须由用户回填。

**不建议**：把本 run 记为「无保留 PASS」，或把 §14-⑪ 的「七类键齐备」当成「菜单覆盖已达标」。

---

## 8. 诚实声明（我无法验证的部分）

1. **视觉**：本审查模型无图像输入能力，**未**亲自判读任何截图。§14-④/T1 的「已通过」以**用户 HITL §D 结论 + 我的 MD5/文件映射核验**（确认审阅包图片 = 本 run 截图）为依据，不是我目视所得。D1 对比度缺陷以用户提供的 Playwright 计算样式为准，我未复跑。
2. **真人身份**：我从时间线行为特征（粘贴/右键/两次导出/两次保存/长停顿/自定义备注）**推断**为真人操作；但「是否为真人」在原理上无法由磁盘产物 100% 证明，我未见证操作过程。
3. **运行时**：我只读磁盘产物，未重跑采集、未重跑 A10 强杀；A10 结论引自 `b818` 的 manifest。
4. **审阅包与 run 的对应**：我以 MD5 与 REVIEW.html 引用**确认**审阅包 9 张图 = 本 run 截图（README 文案 stale 写为 974a，属文档瑕疵）；但用户实际是否逐张看过、看的哪几张，我无法验证。
5. **断言改动评价**：我对 A9/A11 的裁定基于逐字阅读改后代码 + 独立复算；我未审计主会话改动前后的完整 git 历史之外的未提交内容。
6. **附带复核**：跨域 iframe / WS-SSE / 多 run / 多标签四项我未验证，仅按材料如实标注「未验证」。
7. **14 之外消费端**：我未穷举其他原型是否有同类「丢 kind / 误对齐」问题。

---

## 附：本审查新增证据路径

- 我的独立复算脚本：`C:\Users\lyx37\AppData\Local\Temp\p22-human-review\verify.js`（零 harness 依赖）
- 关键回指：`out/run-2026-09-10T15-44-34-5b96/bundle/analysis/coverage.json`（reportView 误报）、`bundle/analysis/flows.json`（步骤-动作错位）、`raw/timeline.ndjson` seq72/92/95（编号错位）、`bundle/analysis/evidence/network.ndjson`（failureText 已恢复）
- 断言源：`prototypes/22-vertical-slice/scripts/assert-a1-a12.js:431-479`（A9/A11 改动）；`prototypes/22-vertical-slice/src/capture-child.js:53/89`（manifest 三字段来源，证明可伪造）
- 审阅包：`out/_review-pack/REVIEW.html`（引用 5b96 seq）、`out/_review-pack/a-0*.png`（MD5 = 5b96 截图）
