# Vertical Slice 执行报告（工单 22 · **第 4 轮干净重跑**）

> 状态：**全新主靶场 headful 端到端切片完成；A1–A12 全部 PASS（硬断言 FAIL=0）；三处历史 FAIL（F1 悬空 / 路径泄漏 / coverage 缺口）+ 两处新增（download 缺 / snap kind 缺）在本轮全部消除；H 项 raw→包 kind 覆盖断言 PASS 且反向用例证明非真空。**
> 执行方式：`run-session.js --stop float --demo-actions` = **Playwright CDP 驱动的 Automated GUI rehearsal（非真人 HITL、非 Cua）**。
> 日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：本轮**从零起一次全新端到端 run，不复用任何旧 run**；未只重跑失败断言——完整链路 + 全部断言重跑；结论逐条由证据支撑；未验证项如实标注（见 §8）。
> 历史报告：第 3 轮已原样另存 `RUN-REPORT-round3.md`，第 2 轮为 `RUN-REPORT-round2.md`（首轮审查见 `REVIEW-REPORT.md`，两次修复见 `FIX-REPORT.md` / `FIX-REPORT-2.md`）。本文件为**最新（第 4 轮）**。

---

## 0. 结论摘要（先看这里）

| 项 | 本轮结果 |
|---|---|
| 全新主 run | **`run-2026-09-10T12-16-36-974a`**（85 行，9/9 步 ok） |
| A1–A12 | **全部 PASS，FAIL=0**（A12 记录=N/A） |
| 历史 FAIL ①：A3 悬空 seq（F1） | **已消除**：B 引用 51/悬空 0；B2 数字 seq 引用 89/悬空 0；B3 计数不符 0；独立复算同样为 0 |
| 历史 FAIL ②：宿主绝对路径泄漏（S7） | **已消除**：`bundle/` 全文本宿主盘符路径命中 **0**；包内 `manifest.outRoot`=`〈宿主路径已脱敏〉`；verify 报告 detail 相对路径 |
| 历史 FAIL ③：coverage 缺 discovery/reportView/runs（F2） | **已消除**：`coverage.json` 含 `discovery`(28) + `reportView`(7 键) + `runs`(1) + `discoveryStats` + `unmatchedInteractions`(6)；09 冻结字段全保留 |
| 新增缺陷 A：可外发包丢 `download.record` | **已消除**：`evidence/downloads.ndjson` 2 行；`coverage.downloads`=1 条、2 引用零悬空；`flows` step5 挂载下载；`index.seqIndex/media` 登记 |
| 新增缺陷 B：`page-states.ndjson` 行丢 `kind` | **已消除**：9 行全部 `kind='snap.mark'`；`seqIndex.page-states.kinds=['snap.mark']` |
| **H 项（raw→包 kind 覆盖）** | **PASS**：raw kind=22，契约必发 kind 缺失/seq 缺失=**0**；反向用例（修复前旧包）**FAIL 且点名 `snap.mark`+`download.record`** → 断言非真空 |
| A3 零明文 / 零悬空 / 包内无宿主路径 | 全部 0；coverage 七类齐备 |
| §14-④ 截图目视 | **未验证** —— 本执行/复核模型**无视觉能力**（已实测图片输入被拒），仅做 PNG 头/尺寸程序化核验，未做画面内容判定（见 §7.1、§8） |
| 五项附带复核 | canvas 得机器侧证据；iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签 **本次未验证**（见 §6） |
| 辅靶场（saucedemo） | 新 run `run-2026-09-10T12-17-59-a35b`：P1 PASS、P4 PASS、P2 仅机器侧确认（盲读判分不归本轮） |
| A9 口径 | **机器口径**（`run-session.js` 一键编排）；真人 `start.cmd` 双击路径**本次仍未做**，如实标注 |
| 放行结论 | 22 的机器硬断言与全部历史 FAIL 均已闭环；**整体放行闸仍未完成**，因 §14-④ 目视（F5）与五项附带复核未验证——须由具视觉能力复核者补做 |

> 强调：本轮是 **Automated GUI rehearsal**，**不得**记为 Human usability PASS。

---

## 1. 主 run 身份与路径

| 项 | 值 |
|---|---|
| **runId** | `run-2026-09-10T12-16-36-974a` |
| run 根 | `D:\development\网页采集\out\run-2026-09-10T12-16-36-974a` |
| raw/ | `...\raw`（85 行 `timeline.ndjson`，seal 后不再写行） |
| **analysis/** | `D:\development\网页采集\out\run-2026-09-10T12-16-36-974a\analysis` |
| **bundle/analysis/** | `D:\development\网页采集\out\run-2026-09-10T12-16-36-974a\bundle\analysis` |
| zip | `...\bundle\run-2026-09-10T12-16-36-974a-bundle.zip`（391,844 字节） |
| 断言报告（落盘） | `...\a1-a12-report.txt`、`...\a1-a12-report.json` |
| 采集时长 | 23.1 秒（采集）/ 0.1 秒（整理）/ 1.9 秒（证据包+打包）/ 总计 25.2 秒 |
| 内容指纹 | `2154b6b49ebb3d3d` |
| 驱动 | Playwright 1.63.0 + Edge（`channel:'msedge'`），headful（`manifest.capture.headless=false`） |
| 采集通道 | action / network / video（enabled）/ snapshot / struct / download / console / storage / 结果态保护 全部启用 |

主 run 的 9 步脚本（demo-actions）**9/9 步 ok**：登录 → 菜单 route → 查询（表格刷新）→ 详情弹窗 开/关 → Tab 切换 → 导出下载 → 折叠面板展开 → 手动保存 + 业务备注 → 悬浮控件结束采集（float-stop）。
起始页：`manifest.targetUrl = http://127.0.0.1:2174/login` == timeline 首行 `meta.session.targetUrl`（首行 `v=1`）。

---

## 2. A1–A12 逐条结果（含数值）

来源：`node scripts/assert-a1-a12.js run-2026-09-10T12-16-36-974a`（已落盘 txt+json）。

| # | 断言 | 关键数值 | 结论 | 回指 |
|---|---|---|---|---|
| A1 | raw/ 零明文秘密 | 扫 14 文本（跳 10 二进制）；原值命中 **0**（password/jwt/jwt_signature/session_cookie/api_key 各 0）；指纹 16 个、畸形 0；业务字段 39/18/14（保留） | **PASS** | 13 / ADR-0002 |
| A2 | analysis/ 与 bundle/analysis/ 零明文 | analysis 7 文件命中 0；bundle/analysis 27 文件命中 0 | **PASS** | 10/13 · §2.10② |
| **A3** | 无 raw 环境 evidence 可达 + raw→包 kind 覆盖 | A–G+H 13 项检查全 PASS；B 双写引用 **51/悬空 0**；**B2 数字 seq 引用 89/包内解析不到 0**；B3 计数不符 **0**；锚点缺失 0；未覆盖截图 0；raw 实指路径 0 + **宿主绝对路径 0**；seqIndex 不一致 0；**H raw kind=22、缺失 0** | **PASS** | 14 / ADR-0003 / 15（H 项） |
| A4 | 首行/单调/信封/ref | 85 行、坏 JSON 0；首 `meta.session` / 末 `meta.seal`；seq 严格 1..85、断点 0；信封缺字段 0；ref 检查 19、悬空 0 | **PASS** | 04 F2/F3/F7 |
| A5 | 视频连续性 | 1 段 `seg-00001.webm` 645,826B；相邻间隔 **0ms**；视频 21,450ms / 会话 21,754ms；**覆盖 98.6%** | **PASS** | 03 / 12 T4 |
| A6 | download.* 回指 + 包内下载核查 | 2 行（started→finished）；`sourceType=token-url`；`triggerSeq=54`→click；`requestSeq=55`→net.request；终态 `finished`；文件 136B；包内 `downloads.ndjson` 2 行、`coverage.downloads` 1 条、2 引用零悬空、flows 1 步挂载 | **PASS** | 15 / §2.3⑤ |
| A7 | 查询后独立结果态 | submit 步 1；`resultUnobserved=0`；`coverage.gaps.resultUnobserved=0`；`after-response` 快照 1 张；`resultEvidence` 命中 1 步（`via=result-anchor, submitSeq=22, snapSeq=31`） | **PASS** | 19 + 23 · §2.8⑥ |
| A8 | seal 自洽 + organize + 出包 | seal seq=85、reason=`float-stop`、count=84=85−1、**末行是 seal**；organize=ok；export=ok；zip 存在 391,844B；bundle index 存在 | **PASS** | 21 / 04 F2 |
| A9 | 结束→出包无手工干预 | captureReady / status=sealed / organize=ok / export=ok / degraded=false（单次 `run-session.js` 调用完成） | **PASS（机器口径）** | 21 |
| A10 | 强杀后 Session 可读（独立 run） | 隔离 run `run-2026-09-10T12-17-05-b818`；强杀于 `业务事件>=8`（30 行、1 张 snap）；organize exit=0；**analysis 非空档 identities=1/steps=1/snaps=1**；`degraded=true`、`sealRepaired=true`、`sealReason=seal-repaired-crash`、`captureStatus=crash-recovered` | **PASS** | 21 |
| A11 | 普通业务字段仍在（反证） | 订单号 39 / 客户名 18 / 金额 14 / 业务备注 3 | **PASS** | 13 |
| A12 | 体积/耗时（记录） | 整理 21ms、出包 1,794ms；zip 391,844B；bundle 671,913B；指纹 `2154b6b49ebb3d3d` | **记录=N/A** | 18 |

> A10 说明：本轮 A10 未跳过，随全量断言一并跑（独立 run，不污染主 run）。见 §2.4。

### 2.1 A12 体积明细（字节）

| 通道 | 体积 | 文件数 | 占 raw |
|---|---|---|---|
| timeline.ndjson | 31,789 | 1 | 2.36% |
| blobs/shot | 618,201 | 9 | 45.92% |
| blobs/struct | 37,769 | 9 | 2.81% |
| blobs/video | 645,826 | 1 | 47.97% |
| blobs/body | 0 | 0 | 0% |
| meta/ | 9,753 | 3 | 0.72% |
| logs | 2,890 | 1 | 0.21% |
| **raw 合计** | **1,346,228** | **24** | 100% |
| analysis | 35,082 | 7 | — |
| bundle | 1,063,757 | 37 | — |
| zip | 391,844 | — | — |

> 通道占比：视频 47.97%、截图 45.92%、struct 2.81%、timeline 2.36%、meta 0.72%、logs 0.21% —— 与 18「体积预算本质 = 视频预算」一致（视频+截图合计 ≈93.9%）。

### 2.2 我亲手复算的 ≥3 条（不复用 harness 脚本，自写解析）

脚本与输出落盘：`out/_r4-independent/verify-independent.js`、`verify-independent-result.json` / `.txt`。

| 断言 | 我的独立计算 | 判定 |
|---|---|---|
| **A4** | 自读 `raw/timeline.ndjson` 字节 → 85 非空行、坏 JSON 0；seq 严格 1..85（断点 `[]`）；首行 `meta.session`、末行 `meta.seal`；ref 检查 19 条（shot/struct/video/body）悬空 0；kinds 22 类 | **PASS**（与 harness 一致） |
| **A6** | 自解析 download.record 2 行：`seq57 started{triggerSeq:54→click, requestSeq:55→net.request, sourceType:token-url}`、`seq58 finished{size:136}`；包内 `downloads.ndjson` 2 行、states=[started,finished]、finished size=136、coverage.downloads=1、2 引用可解析/0 悬空、flows 标注步=1 | **PASS**（与 harness 一致） |
| **A8** | seal seq=85 / count=84 / 总行 85 / 末行是 seal（true）；organize=ok、export=ok；zip 实际 `statSync.size=391844 == manifest.export.zipBytes`（zipMatches=true）；bundle index 存在；指纹 2154b6b49ebb3d3d | **PASS**（与 harness 一致） |
| A3 / A5（额外独立复算） | A3：自写递归扫描包内 6 个 ndjson（seq 集合 63、max 81），扫 `flows/correlation/endpoints/pages/coverage` 的 `*seq` 数字字段 → 数字 seq 引用 77、**悬空 0**；六清单 `evidencePack/actionPack/reqPack` 引用 39、悬空 0；宿主盘符路径（否定后顾正则）命中 **0 文件**；契约必发 kind 缺失 **0**。A5：span 21,450 / session 21,754 → 98.6%，文件 645,826B | **PASS**（悬空=0、路径=0、H=0） |

> 方法透明度：我独立脚本的「引用总数」与 harness 略有差异（A3 packRefs 39 vs 51、numeric 77 vs 89），原因是 harness 的 14 脚本把 `evidence/index.json` 与 `verify-report` 等额外载体里的 ref 也纳入 gather，我的脚本只递归 6 个清单 JSON。**两套口径的悬空数均为 0**，结论一致。

### 2.3 A3 反向用例（证明断言非真空）——H 项直接证据

本轮**亲自复跑**修复后的 14 `assert-evidence-reachable.js --raw`：

| 用例 | 包 | H 项结果 |
|---|---|---|
| 本轮新包 + 本轮 raw | `out/run-2026-09-10T12-16-36-974a/bundle/analysis` | **PASS**：`raw kind 数=22，契约必发 kind 缺失/seq 缺失=0`（A–H 全 PASS，exit 0） |
| 修复前旧包 + 其原配 raw（同 run fe51） | `out/_fix2-oldbundle-fe51/analysis` ← `out/run-2026-09-10T11-57-14-fe51/raw/timeline.ndjson` | **FAIL**：`契约必发 kind 缺失=2`，**点名 `kind=snap.mark 应落=evidence/page-states.ndjson raw行数=9`、`kind=download.record 应落=evidence/downloads.ndjson raw行数=2 rawSeq样例=[57,58]`**（exit 1） |
| 修复前旧包，不传 `--raw`（旧用法） | 同上 | `[SKIP] H.raw-kind-coverage 未提供 raw/timeline.ndjson`，其余 PASS（**无回归**，旧单参用法不炸） |

**结论：H 项能真的 FAIL 吗？能——旧包被当场抓住并点名缺失的两类 kind。这不是空断言。**

### 2.4 A10 独立强杀 run（本轮未跳过）

| 项 | 值 |
|---|---|
| 隔离 runId | `run-2026-09-10T12-17-05-b818`（独立建，主 run 未受影响） |
| 强杀点 | `业务事件>=8`（实际 8），强杀时 30 行、1 张 snap |
| 强杀方式 | Windows `taskkill /F /T`（SIGKILL 级等价，非字面 `kill -9`；S9 note 沿用） |
| 整理 | seal-repair 触发，organize exit=0；整理后 31 行 |
| analysis | 非空档：identities=1 / steps=1 / snaps=1 |
| 状态 | `captureStatus=crash-recovered`、`sealReason=seal-repaired-crash`、`degraded=true` |
| 判定 | **PASS**（崩溃后仍产出可读 Session，且 analysis 非空档） |

> 局限（如实）：杀点落在早期（30/85 行、仅 1 张 snap），未达「≥3 张 snap.mark」的强杀点；判据已用「analysis 非空档」硬化，但崩溃点仍偏早，属 demo 采集节奏限制（见 §8.2-5）。

---

## 3. 三处历史 FAIL + 两处新增缺陷在本轮的状态

| 缺陷 | 历史判定 | 本轮实测 | 状态 |
|---|---|---|---|
| **F1** `ACTION_KINDS` 漏 change/submit/action.note → 包内 seq21 被 5–8 处引用悬空 | 首轮 blocker | `bundle/analysis/evidence/actions.ndjson` kinds= page-open1/nav5/focus5/input5/**change1**/click14/**submit1**/route2/**action.note1**（合计 35 行）；seq18/21/79 均在包内；B2 数字 seq 引用 89/悬空 0；B3 计数不符 0 | **已消除** |
| **S1** A3 断言盲区（只查 evidencePack/actionPack/reqPack） | major | 14 断言新增 B2（数字 seq 引用可达）+ B3（flows.actions{} 计数一致），本轮全部 0 悬空/0 不符 | **已消除** |
| **S7** 宿主绝对路径泄漏 | minor | 包内 `manifest.outRoot`=`〈宿主路径已脱敏〉`；`bundle/analysis` 全文本宿主盘符路径 grep **0**（我独立脚本也是 0，含否定后顾正则，未误伤 `http://`）；外层 run 根 manifest 仍为真实路径（过程记录、未进包，符合 21 定案） | **已消除** |
| **F2** coverage 缺 discovery/reportView/runs | major（V1 §14-⑪） | `coverage.json` 顶层含 **discovery=28 / reportView 7 键 / runs=1 / discoveryStats / unmatchedInteractions=6**，且 09 冻结字段 stats/gaps/knownBlindSpots 全保留 | **已消除** |
| **新增 A：可外发包丢 `download.record`** | 第 2 轮新发现 | `evidence/downloads.ndjson` 2 行；`index.media['downloads.ndjson'].rows=2`；`index.seqIndex` 登记 `kinds:['download.record'], seqRange:[57,58]`；`coverage.downloads`=1 条（evidencePack 2 ref 零悬空）；`flows` step5 `downloads[]` + evidencePack 4 ref | **已消除** |
| **新增 B：`page-states.ndjson` 行丢 `kind`** | 第 2 轮新发现 | 9 行全部 `kind='snap.mark'`；`seqIndex.page-states.kinds=['snap.mark']`；H 项未再报 snap.mark 缺失 | **已消除** |
| **F5** §14-④ 截图目视 | blocker-for-completion | 本轮仍**未验证**（无视觉能力，实测图片输入被拒）——见 §7.1 | **未消除（非脚本可代答）** |
| **S3** A5 恒 N/A 逃逸口 | major | 已硬化（无视频段且无降级声明 → FAIL）；本轮视频启用，A5 PASS（98.6%） | **已消除** |
| **S6** 报告数值与机器报告矛盾 | minor | 本报告所有数值取自本轮 `a1-a12-report.json`（同源）；A10 runId/行数一致 | **已消除** |

---

## 4. 采集通道清单 / video 是否启用

来源：`manifest.json → capture.channels`（`headless=false`）。

| 通道 | 状态 | 实测（本轮 raw，85 行） |
|---|---|---|
| action | ✅ | click14 / input5 / change1 / focus5 / submit1 / route2 / nav5 / action.note1 / page-open1（action 类合计 34） |
| network | ✅ | request8 / response7（status 200）/ body1 / failed1（下载伴随 ERR_ABORTED，见下）/ whitelisted2 |
| video | ✅ **启用** | screencast 1280×720 q80；1 段 645,826B；覆盖 98.6% |
| snapshot | ✅ | snap.mark 9 张（nav×2、route、after-response、dialog-open、dialog-close、expand-open、manual-save、after-action；拍 9 跳 2） |
| struct | ✅ | 9 个 struct-v0.1，ref 可达 0 悬空 |
| download | ✅ | 2 行（started/finished），triggerSeq/requestSeq 可回指；包内 downloads.ndjson 2 行 |
| console/storage | ✅ | console.entry 9；storage.snapshot 8；storage.cookies 1（含 HttpOnly） |
| 结果态保护（19） | ✅ | trigger=BC / dedup=D1 / guards=on；after-response 快照 1 |
| 13 capture-time 抑制 | ✅ | 指纹 16；raw 原值命中 0 |
| meta.* | ✅ | meta.session 首行 / meta.stop / meta.seal（末行） |

**video 是否启用：是。** `capture.channels.video = "enabled"`，未降级（`manifest.degrade[]` 未落，见 §8.1）。

> 下载链路网络语义（对照 15 定案）：`GET /api/export?token=sha256%3A20967a6b&format=xlsx`（`resourceType=document`，token 已 capture-time 阻断为指纹）在 network 中为 `net.request` seq55 + `net.failed` seq56（`net::ERR_ABORTED`，byActionSeq=54）——这是 Chromium 把请求交给下载管理器后主动 abort 的正常伴生噪声；「下载成功」结论由 `downloads.ndjson` seq58 `state=finished, size=136, magicBytes=44454d4f5f4558504f5254…`（`DEMO_EXPORT`）承担。该「成功下载记为 net.failed」为第 2 轮已如实登记、不修的 V2 候选。

---

## 5. Automated GUI rehearsal 标注

- 主 run 与辅 run 的操作脚本**全部由 Playwright CDP 驱动**（`--demo-actions` / `--demo-public`），即 **Automated GUI rehearsal**。
- **不是** Human usability PASS；**不得**当作真人 HITL 结论。真人一次操作留待用户本人执行（`start.cmd` 双击路径本次未做）。
- 未使用 Cua；GUI 机械操作执行器 = Playwright 1.63.0 CDP + Edge，headful。

---

## 6. 附带复核五项（§14 顺带项 + issue 22）

| 项 | 本轮 | 证据 |
|---|---|---|
| **跨域 iframe（frames/frameRef）** | **本次未验证** | 靶场跨域 iframe 只挂在「关于」页；demo 脚本**未访问**「关于」；全部 9 个 struct 的 `frames=[]`、无 `tag=iframe` 节点 → 无实测 |
| **Canvas 降级标注 + 截图互补** | **已验证（机器侧）** | `raw/blobs/struct/snap-00031.json` 含 `{tag:'canvas',path:'canvas#chart',w:560,h:220,fallback:0,note:'canvas 无可访问内容，视觉语义见同 snap 截图'}`；9 个 struct 的 legend 均有 canvas/svg 释义；含 canvas 的 snap 同 snap 有截图 → 互补成立 |
| **WS / SSE 帧级** | **部分覆盖；帧级未验证** | `net.request` 中 `resourceType=eventsource` 2 条（seq30/64，`/api/stream`）已录；但 `bundle/analysis/evidence/net-ws.ndjson` **0 行**，无 `net.sse.msg` 帧级行 → 帧级未验证（02 KEEP） |
| **多 run 补漏 / 五类转移** | **本次未验证** | 本轮只跑一次主 run（`runs:[{runId,role:'base'}]`），未跑第二轮 gap-fill → 五类转移无法呈现（11 Q3） |
| **多标签归属** | **本次未验证** | `page-open=1`、无第二标签；且各行 `page.pageId` 字段未落（17 Q1 归属键），多标签预演未做 |

---

## 7. §14-④ 截图目视 + §14-⑪ 七类覆盖抽验（T5）

### 7.1 §14-④ / §2.4② T1 截图目视 —— **未验证（诚实标注）**

- **本执行/复核模型无视觉能力**：本轮已实测（Read 一张 PNG 返回「Media omitted … selected model does not support image input」），**不能**代替人或具视觉能力模型判“画面内容与当时页面一致”。
- 本轮只做**程序化非视觉核验**：raw 9 张截图 PNG 头合法、字节非空（47–90KB）——**这只是“文件可打开”，不是“画面正确”**。
- `bundle/analysis/redaction/review-checklist.md` 状态仍为「待人工复核（外传前逐条确认画面内无敏感信息）」，8 行复核结论栏为空。
- **结论：Q3「页面看起来怎样」保持“无法判定”；需具视觉能力复核者或真人补做抽样目视（≥3 张：起始页 / 一个重要态 / 结束前最后一屏）并回填清单。**

### 7.2 §14-⑪ / §2.11 七类覆盖 —— **七类齐备；T5 抽验结果如下**

`coverage.json` 七类 `reportView` 均在场且形状正确：

| 视图 | 内容 |
|---|---|
| menus | `{visited:[], discoveredNotVisited:[]}`（本 demo 未把菜单识别为 menuitem 类，见 §7.2 边界） |
| buttons | clicked=5（登 录/实时推送/查 询/导 出/关 闭）；appearedNotClicked=4 |
| links | `{visited:[], discoveredNotVisited:[]}`（无 a 链接） |
| formControls | used=4（用户名/密码/订单号/客户）；appearedNotUsed=7 |
| pagesVisited | 5（pg-001..005，引用 pages.json） |
| dialogsOpened | 8（dialogOpen 身份组） |
| unexploredEntries | 4 |

其他：`discovery` 28 条（`interacted` 9 / `discovered-only` 19）；`runs=[{runId, role:'base'}]`；`gaps`（resultUnobserved=[]、unattributedEndpoints 2、unclassifiedPages 3、greyZonePairs=[]）；`knownBlindSpots` 4 条；`unmatchedInteractions` 6 条（含原因码）。

**T5 抽验（≥3 项“发现未交互”对照真实操作）**：

| 抽验项 | 真实操作（raw） | 判定 |
|---|---|---|
| `区域`（select#q-region） | raw 的 click/input/change/submit 中**无任何 select 操作** | **正确**（确实未交互） |
| `tab 视图一`（pg-003） | demo 仅点 `div.tab`（seq53，`ctxText=视图二`） | **正确**（视图一确实未点） |
| `tab 视图二`（pg-002/003） | demo **实际点了** seq53（`div.tab`，ctxText=视图二），却被列为 `discovered-only` | **保守漏报**：`unmatchedInteractions` 记 `seq53 reason=region-click-no-interactive-ancestor`（01 点击路径与 07 struct 路径方言未拉平）——附因码、非误报 |
| `button 查 询 / 导 出`（pg-004/pg-005） | 实际在 pg-003 点过 | **身份语义边界**：09「身份独立于 URL」使同 URL 另一身份重复列为未交互，与真人“一次记忆”不一致（属 09 分类语义，已如实暴露） |
| `textarea 业务备注 / button 提交` | 实际 seq77/78 操作过 | 落入 `unmatchedInteractions`（`element-not-in-any-snap`，采集器自身面板）；同为对齐方言边界 |

**判据②误报方向（未点过却算“已交互”）未触发**：9 条 `interacted`（用户名/密码/登 录/实时推送/订单号/客户/查 询/导 出/关 闭）**均为真实操作**；采集器自身悬浮控件被正确排除。

> 结论：七类视图齐备、无误报；存在**对齐漏报**（视图二、备注面板）与**同 URL 多身份重复**两处可读性/精确性问题，已用 `unmatchedInteractions` 原因码如实暴露（11 Q1 五级对齐链的已知覆盖边界），不构成 22 机器判据 FAIL。列为 V2 候选。

---

## 8. 未验证项诚实清单 / Known Limitations / V2 Candidates

### 8.1 本次未验证（不得计为 PASS）

| 项 | 原因 |
|---|---|
| **§14-④ / §2.4② T1 截图目视** | **执行/复核模型无视觉能力（已实测图片输入被拒）**；仅做 PNG 程序化核验，未判画面内容；`review-checklist.md` 仍「待人工复核」 |
| **§5 盲读八问判分（P2）** | 需独立读档子代理 + 真人对照真值；不归本轮（主/辅均未做盲读） |
| **真人 HITL 一次操作（A9 真人口径 / start.cmd 双击）** | 本 run 为 Automated GUI rehearsal；真人路径本次仍未执行 |
| 跨域 iframe（frames/frameRef） | demo 未访问「关于」页；全部 struct `frames=[]` |
| WS / SSE 帧级（`net.sse.msg`） | 仅 eventsource 请求级已录（seq30/64）；帧级未实现（net-ws.ndjson 0 行） |
| 多标签归属（17） | 未开第二标签；`page-open=1`；`page.pageId` 字段未落 |
| 多 run 补漏 / 五类转移（11 Q3） | 未跑第二轮 gap-fill |
| `manifest.params` / `manifest.degrade[]` | 本 harness 未落这两项（`undefined`；20/18 定案属 V1 实现期） |

### 8.2 Known Limitations（沿用前轮认定，本轮无新证据改变分类）

1. **裸 kind 未前缀化**：沿用 19/21/14/09 互通裸 kind，schema D2 `action.*` 前缀化留 V1。
2. **struct 需 harness 侧补抑制**（`sanitizeStructValues`）：13 引擎不覆盖 struct 介质；V1 应纳入官方拦截点（→13 §CHANGELOG / ADR-0002）。
3. **浏览器内置页需过滤**：V1 页面接线须排除非 http(s)/file scheme。
4. **document 型表单提交无 after-response**：19 白名单为 xhr/fetch；辅靶场登录（document POST）实测 `submit步=0`、`resultUnobserved=[]`（未复现缺口，但边界成立）。
5. **A10 强杀点偏早**：本轮触发于「业务事件≥8」（30/85 行、1 张 snap），未达「≥3 张 snap.mark」；判据已用「analysis 非空档」硬化，绝对值前移程度受 demo 采集节奏限制。
6. **A10 非字面 `kill -9`**：Windows 用 `taskkill /F /T`（SIGKILL 级等价），语义可接受但非字面。
7. **覆盖对齐漏报**：01 点击路径与 07 struct 路径方言未完全拉平，导致 region-click / 采集器面板点击未命中 → 真实点过的 tab/提交落入 discovered-only（已附因码，6 条 unmatched）。
8. **同 URL 多身份**使同元素按 pageId 重复计入 discovery/reportView（与真人“一次记忆”不一致）。
9. **成功下载在 network 层记为 `net.failed(ERR_ABORTED)`**：属 Chromium 下载管理语义噪声，本轮维持如实记录（结论由 downloads.ndjson 承担）；不改 02 网络层。

### 8.3 Ticket 22 机器 blocker

- **无**。A1–A12 全部 PASS，首轮 F1/S1/S7/F2 与第 2 轮新增「download 缺 / snap kind 缺」均已闭环；H 项反向用例证明断言非真空。剩余未达项均属“需人/具视觉能力复核”或 V1/V2 实现期，非 harness 链路缺陷。

### 8.4 V2 Candidates

- 把 `document`/表单 POST 导航纳入 19 结果态保护考察（辅靶场登录场景）。
- `net.sse.msg` 帧级记录（02 KEEP）在 SSE 靶场补验证。
- 跨域 iframe / canvas（已机器验）/ 多标签 / 多 run 补漏四项各补一次专用 run。
- 覆盖对齐：拉平 01/07 路径方言，减少 `region-click-no-interactive-ancestor` / `element-not-in-any-snap` 漏报；discovery 按元素身份（跨 pageId）提供去重视图。
- 网络层对「已配对 `download.record` 的 aborted 请求」标注 `expectedDownload:true`（或改记 `net.aborted`），使单看 network 介质也不误读（02+08 联动）。

---

## 9. 辅靶场（公开站 saucedemo）

| 项 | 值 |
|---|---|
| 站点 | `https://www.saucedemo.com/`（表格 + 排序下拉 + 汉堡菜单 + 多页面） |
| runId | `run-2026-09-10T12-17-59-a35b` |
| 驱动 | Playwright CDP `--demo-public`（Automated GUI rehearsal），headful |
| 步骤 | **5/5 成功**（登录页 → 登录 → 排序改值 → 汉堡菜单 → 商品详情往返） |
| 采集 | 95 行；action 22（click5/input2/change1/submit1/nav6/route4/focus3）、net.request 30、net.response 25、snap.mark 3、struct 3、video 1（593,400B）、console 6、storage 4 |
| 指纹 | `c2087634f8015ceb`；zip 1400.4 KB；verify-lite pass=true |

- **P1（一次操作多路采集）：PASS** —— 单 run 同时落 action + net + snap(含 struct) + video + console + storage（各通道目录齐备）。
- **P4（高危秘密零明文）：PASS（独立复算）** —— `secret_sauce` 在 raw / analysis / bundle-analysis 命中 **0**；raw 中 `<password>` 占位符 3 处；`standard_user`（非秘密用户名）raw 2 / bundle 1，非秘密，不判失败。
- **P2（外发包让无源 AI 讲明白）：仅机器侧确认** —— `bundle/analysis` 七清单齐备、verify-lite `pass=true`、coverage 七类齐备（reportView 7 键、discovery 24）；**盲读判分未执行**（属独立读档子代理/人，不归本轮）。
- 说明：该 run `submit步=0`（登录在采集期被判为 document 导航型，flows 未切出 submit 步），`coverage.gaps.resultUnobserved=[]`（未复现缺口）。

---

## 10. 交付物落点

| 交付物 | 路径 |
|---|---|
| 主 run 档案 | `out/run-2026-09-10T12-16-36-974a/`（raw + analysis + bundle + zip） |
| 断言报告（txt/json） | `out/run-2026-09-10T12-16-36-974a/a1-a12-report.txt` / `.json` |
| A10 独立 run | `out/run-2026-09-10T12-17-05-b818/` |
| 辅靶场 run | `out/run-2026-09-10T12-17-59-a35b/` |
| 我独立复算的脚本与结果 | `out/_r4-independent/verify-independent.js` / `verify-independent-result.json`（+ .txt） |
| 主/辅 run 终端日志 | `out/_r4-main-run.log`、`out/_r4-aux-run.log` |
| 反向用例夹具（H 项非真空证据） | `out/_fix2-oldbundle-fe51/analysis`（修复前旧包副本，配 fe51 raw 跑出 FAIL） |
| 历史报告（保留） | `RUN-REPORT-round2.md`、`RUN-REPORT-round3.md` |
| 本报告（最新，第 4 轮） | `prototypes/22-vertical-slice/RUN-REPORT.md` |

> 纪律声明：本轮未新增 Ticket / ADR / prototype；未改写 01–21 原型（仅只读 require）；未写 ADR；结论逐条由证据支撑，FAIL/未验证如实标注。

---

## 11. 放行结论

- **机器硬断言侧**：A1–A12 全 PASS（FAIL=0）；三处历史 FAIL（A3 悬空 / 宿主路径泄漏 / coverage 七类缺口）**均已闭环**；两处新增缺陷（download.record 缺 / page-states kind 缺）**均已闭环**；H 项 raw→包 kind 覆盖 PASS 且反向用例证明非真空；A3 零明文=0、悬空=0、包内无宿主路径、coverage 七类齐备。
- **完成度侧**：**放行闸仍未整体完成**，因 §14-④ 截图目视（F5，需具视觉能力者）与 §5 盲读八问判分、五项附带复核（iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签）未验证，A9 真人双击路径未执行。
- 建议：由**具视觉能力复核者或真人**补做截图目视 + 盲读八问（另起干净子代理），并按需补跑四项附带复核专用 run；其余无 harness 阻断项。
