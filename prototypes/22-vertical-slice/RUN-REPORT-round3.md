# Vertical Slice 执行报告（工单 22 · **第 3 轮干净重跑**）

> 状态：**全新主靶场 headful 端到端切片完成；A1–A12 全部 PASS（硬断言 FAIL=0）；首轮 FAIL 项（悬空/路径泄漏/coverage 缺口）本轮全部消除。**
> 执行方式：`run-session.js --stop float --demo-actions` = **Playwright CDP 驱动的 Automated GUI rehearsal（非真人 HITL、非 Cua）**。
> 日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：本轮**不复用任何旧 run 充当新 run**；结论逐条由证据支撑；未验证项如实标注（见 §8）。
> 历史报告：第 2 轮执行报告已原样另存 `RUN-REPORT-round2.md`（其首轮审查结论见 `REVIEW-REPORT.md`）；本文件为**最新（第 3 轮）**。

---

## 0. 结论摘要（先看这里）

| 项 | 本轮结果 |
|---|---|
| 全新主 run | `run-2026-09-10T11-57-14-fe51`（85 行，9/9 步 ok） |
| A1–A12 | **全部 PASS，FAIL=0**（A12 记录=N/A） |
| 首轮 FAIL ①：A3 悬空 seq（F1） | **已消除**：B 引用 45/悬空 0；B2 数字 seq 引用 87/悬空 0；B3 计数不符 0。`flows/correlation/endpoints` 数字 seq 引用**独立复算 = 0 悬空** |
| 首轮 FAIL ②：宿主绝对路径泄漏（S7） | **已消除**：`bundle/` 内宿主盘符路径命中 **0**；`manifest.outRoot`（包内）= `〈宿主路径已脱敏〉`；`verify-report` detail 改相对路径 |
| 首轮 FAIL ③：coverage 缺 discovery/reportView/runs（F2） | **已消除**：`coverage.json` 含 `discovery`(28) + `reportView`(7 键) + `runs`(1) + `discoveryStats` + `unmatchedInteractions`；09 冻结字段全保留 |
| A3 反向用例（断言非真空） | **本轮亲自复跑确认**：修复后断言对"修复前旧包"**FAIL（8 处悬空 + 2 处计数不符）**，对本轮新包 PASS |
| §14-④ 截图目视 | **未验证** —— 本执行/复核模型**无视觉能力**，仅做 PNG 头/尺寸程序化核验，未做画面内容判定（见 §7.1、§8） |
| 五项附带复核 | 仅 canvas 得机器侧证据；iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签 **本次未验证**（见 §6） |
| 辅靶场（saucedemo） | 新 run `run-2026-09-10T11-59-19-041c`：P1 PASS、P4 PASS、P2 仅机器侧确认（盲读判分不归本轮） |
| A9 口径 | **机器口径**（`run-session.js` 一键编排）；真人 `start.cmd` 双击路径**本次仍未做**，如实标注 |
| 放行结论 | 22 的机器硬断言与首轮三项 FAIL 均已闭环；**整体放行闸仍未完成**，因 §14-④ 目视（F5）与五项附带复核未验证——须由具视觉能力复核者补做 |

> 强调：本轮是 **Automated GUI rehearsal**，**不得**记为 Human usability PASS。

---

## 1. 主 run 身份与路径

| 项 | 值 |
|---|---|
| **runId** | `run-2026-09-10T11-57-14-fe51` |
| run 根 | `D:\development\网页采集\out\run-2026-09-10T11-57-14-fe51` |
| raw/ | `...\raw`（85 行 `timeline.ndjson`，seal 后不再写行） |
| **analysis/** | `D:\development\网页采集\out\run-2026-09-10T11-57-14-fe51\analysis` |
| **bundle/analysis/** | `D:\development\网页采集\out\run-2026-09-10T11-57-14-fe51\bundle\analysis` |
| zip | `...\bundle\run-2026-09-10T11-57-14-fe51-bundle.zip`（389,965 字节） |
| 断言报告（落盘） | `...\a1-a12-report.txt`、`...\a1-a12-report.json` |
| 采集时长 | 22.9 秒（采集）/ 0.1 秒（整理）/ 1.8 秒（证据包+打包）/ 总计 25.0 秒 |
| 驱动 | Playwright CDP + Edge（`channel:'msedge'`），headful（未传 `--headless`） |
| 采集通道 | action / network / video / snapshot / struct / download / console / storage / 结果态保护 全部启用 |

主 run 的 10 步脚本（demo-actions）**9/9 步 ok**：登录 → 菜单 route → 查询（fetch 表格刷新）→ 详情弹窗 开/关 → Tab 切换 → 导出下载 → 折叠面板展开 → 手动保存 + 业务备注 → 悬浮控件结束采集（float-stop）。

---

## 2. A1–A12 逐条结果（含数值）

来源：`node scripts/assert-a1-a12.js run-2026-09-10T11-57-14-fe51`（已落盘 txt+json）。

| # | 断言 | 关键数值 | 结论 | 回指 |
|---|---|---|---|---|
| A1 | raw/ 零明文秘密 | 扫 14 文本（跳 10 二进制）；原值命中 **0**（password/jwt/jwt_signature/session_cookie/api_key 各 0）；指纹 16 个、畸形 0；业务字段 39/18/14（保留） | **PASS** | 13 / ADR-0002 |
| A2 | analysis/ 与 bundle/analysis/ 零明文 | analysis 7 文件命中 0；bundle/analysis 26 文件命中 0 | **PASS** | 10/13 · §2.10② |
| **A3** | 无 raw 环境 evidence 可达 | A–G 10 项检查全 PASS；B 双写引用 **45/悬空 0**；**B2 数字 seq 引用 87/包内解析不到 0**；B3 计数不符 **0**；锚点缺失 0；未覆盖截图 0；raw 实指路径 0 + **宿主绝对路径 0**；seqIndex 不一致 0 | **PASS** | 14 / ADR-0003 |
| A4 | 首行/单调/信封/ref | 85 行、坏 JSON 0；首 `meta.session` / 末 `meta.seal`；seq 严格 1..85、断点 0；信封缺字段 0；ref 检查 19、悬空 0 | **PASS** | 04 F2/F3/F7 |
| A5 | 视频连续性 | 1 段 `seg-00001.webm` 657,693B；相邻间隔 **0ms**；视频 21,319ms / 会话 21,599ms；**覆盖 98.7%** | **PASS** | 03 / 12 T4 |
| A6 | download.* 回指 | 2 行（started→finished）；`sourceType=token-url`；`triggerSeq=54`→click；`requestSeq=55`→net.request；终态 `finished`；文件 136B | **PASS** | 15 |
| A7 | 查询后独立结果态 | submit 步 1；`resultUnobserved=0`；`coverage.gaps.resultUnobserved=0`；`after-response` 快照 1 张；`resultEvidence` 命中 1 步（`via=result-anchor, submitSeq=22, snapSeq=31`） | **PASS** | 19 + 23 · §2.8⑥ |
| A8 | seal 自洽 + organize + 出包 | seal seq=85、reason=`float-stop`、count=84=85−1、**末行是 seal**；organize=ok；export=ok；zip 存在 389,965B；bundle index 存在 | **PASS** | 21 / 04 F2 |
| A9 | 结束→出包无手工干预 | captureReady / status=sealed / organize=ok / export=ok / degraded=false（单次 `run-session.js` 调用完成） | **PASS（机器口径）** | 21 |
| A10 | 强杀后 Session 可读（独立 run） | 隔离 run `run-2026-09-10T11-57-44-9ad1`；强杀于 `业务事件>=8`（30 行、1 张 snap）；organize exit=0；**analysis 非空档 identities=1/steps=1/snaps=1**；`degraded=true`、`sealRepaired=true`、`sealReason=seal-repaired-crash`、`captureStatus=crash-recovered` | **PASS** | 21 |
| A11 | 普通业务字段仍在（反证） | 订单号 39 / 客户名 18 / 金额 14 / 业务备注 3 | **PASS** | 13 |
| A12 | 体积/耗时（记录） | 整理 23ms、出包 1,773ms；zip 389,965B；bundle 667,419B；指纹 `b2205598e50dfc4f` | **记录=N/A** | 18 |

### 2.1 A12 体积明细（字节）

| 通道 | 体积 | 文件数 |
|---|---|---|
| timeline.ndjson | 31,909 | 1 |
| blobs/shot | 617,250 | 9 |
| blobs/struct | 37,797 | 9 |
| blobs/video | 657,693 | 1 |
| blobs/body | 0 | 0 |
| logs | 2,890 | 1 |
| **raw 合计** | **1,357,311** | **24** |
| analysis | 35,103 | 7 |
| bundle | 1,057,384 | 36 |
| zip | 389,965 | — |

> 通道占比：视频 48.5%、截图 45.5%、struct 2.8%、timeline 2.4%、其余 <1% —— 与 18「体积预算本质 = 视频预算」一致。占比之和不含 zip。

### 2.2 我亲手复算的 3 条（不复用 harness 脚本，自写解析）

| 断言 | 我的独立计算 | 判定 |
|---|---|---|
| **A4** | 自读 `raw/timeline.ndjson` 字节（31,909B）→ 85 非空行、坏 JSON 0；seq 严格 1..85（断点 `[]`）；首行 `meta.session`、末行 `meta.seal`；ref 检查 19 条（shot/struct/video/body）悬空 0 | **PASS**（与 harness 一致） |
| **A6** | 自解析 download.record 2 行：`seq57 started{triggerSeq:54, requestSeq:55, sourceType:token-url}`、`seq58 finished{size:136}`；`seq54`=click、`seq55`=net.request | **PASS**（与 harness 一致） |
| **A8** | seal seq=85 / count=84 / 总行 85 / 末行是 seal（`true`）；organize.status=ok、export.status=ok；zip 实际存在且 `statSync.size=389965 == manifest.export.zipBytes` | **PASS**（与 harness 一致） |
| A3（额外独立复算） | 自写递归扫描：collect 包内全部 ndjson 的 seq 集合（61 行 / 61 seq，max 81），再扫 `flows/correlation/endpoints/pages` 的 `seq`/`*Seq`/`timelineNode` 数字字段与 `evidence[]/snaps[]/candidates[]` 数字数组 → **悬空 = 0**；宿主盘符路径（含否定后顾正则）命中 **0** 文件 | **PASS（悬空=0、路径=0）** |

### 2.3 A3 反向用例（证明断言非真空）

本轮**亲自复跑**修复后的 14 `assert-evidence-reachable.js`：

- 对**修复前旧包** `out/_fix22-prefix-bundle/analysis` → **`pass=false`**，`seqRefDangling=8`、`actionKindMismatches=2`：
  - `flows[0].steps[1].submit.seq=21`、`…resultEvidence.submitSeq=21`、`…bySubmitSeq=21`、`correlation.forward[0/1].actionSeq=21`、`chains[0].actionSeq=21`、`endpoints[2/3].triggeredBy[0].actionSeq=21`（8 处全指向缺失的 seq 21）
  - `flows step2.actions.change`（声明 1/包内 0）、`.actions.submit`（声明 1/包内 0）
- 对**本轮新包** `.../bundle/analysis` → **`pass=true`**，悬空 0、计数不符 0、宿主路径 0。
- 修复前**旧版断言**对旧包判 **PASS**（盲区证据留存 `out/_fix22-selftest/_orig-assert-14.js`）。

日志：`out/_fix22-selftest/r2-reverse-prefix-FAIL.log`、`r2-after-fixed-PASS.log`。**结论：断言可 FAIL吗？可——反向失真用例被抓住。**

---

## 3. 首轮 FAIL 项在本轮的状态

| 首轮判定 | 本轮实测 | 状态 |
|---|---|---|
| **F1** `ACTION_KINDS` 漏 change/submit/action.note → 包内 seq21 被 5–8 处引用 | `bundle/analysis/evidence/actions.ndjson` kinds= page-open1/nav5/focus5/input5/**change1**/click14/**submit1**/route2/**action.note1**；seq18/seq21/seq79 均在包内；数字 seq 引用悬空 0 | **已消除** |
| **S1** A3 断言盲区（只查 evidencePack/actionPack/reqPack） | 14 断言新增 B2（数字 seq 引用可达）+ B3（flows.actions{} 计数一致），并纳入 pass 汇总；本轮 87 引用悬空 0 | **已消除** |
| **S7** 宿主绝对路径泄漏（manifest.outRoot / verify-report detail） | 包内 `manifest.outRoot`=`〈宿主路径已脱敏〉`；`verify-report` A.evidence-index-exists detail=`evidence\index.json`（相对）；`bundle/` 内宿主盘符路径 grep **0**（含否定后顾正则，无误伤 `http://`）；外层 run 根 manifest.outRoot 仍为真实路径（过程记录、未进包，符合 21 定案） | **已消除** |
| **F2** coverage 缺 discovery/reportView/runs | `coverage.json` 顶层键 = v/kind/runId/**stats/gaps/knownBlindSpots（09 冻结保留）**+ **discovery(28)/reportView(7 键)/runs(1)/discoveryStats/unmatchedInteractions**；organize 日志亦报 `coverage 扩展: discovery=28，七类键=7` | **已消除** |
| **F5** §14-④ 截图目视 | 本轮仍**未验证**（无视觉能力）——见 §7.1 | **未消除（非脚本可代答）** |
| **S3** A5 恒 N/A 逃逸口 | 已硬化：无视频段且无 manifest 降级声明 → FAIL；有声明 → DEGRADED。本轮视频启用，A5 PASS（合成用例日志 `out/_fix22-selftest/r4-a5-synthetic.log`） | **已消除** |
| **S8** A10 判据弱（早期崩溃空档） | 已硬化：强杀点改为 `snap.mark≥3` 或 `业务事件≥8` 或 30s 兜底；判据加入 `analysisNonEmpty`。本轮强杀于 30 行、analysis 非空档 | **已改善**（绝对值受 demo 节奏限制，见 §8） |
| **S6** 报告数值与机器报告矛盾 | 本报告所有数值均取自本轮 `a1-a12-report.json`（同源）；A10 runId/行数一致 | **已消除** |

---

## 4. 采集通道清单 / video 是否启用

来源：`manifest.json → capture.channels`（`headless=false`）。

| 通道 | 状态 | 实测 |
|---|---|---|
| action | ✅ | click14 / input5 / change1 / focus5 / submit1 / route2 / nav5 / action.note1 |
| network | ✅ | request8 / response7（status 全 200）/ body1 / whitelisted2 |
| video | ✅ **启用** | screencast 1280×720 q80；1 段 657,693B；覆盖 98.7% |
| snapshot | ✅ | snap.mark 9 张（nav×2、route、after-response、dialog-open、dialog-close、expand-open、manual-save、after-action；拍 9 跳 2） |
| struct | ✅ | 9 个 struct-v0.1，ref 可达 0 悬空 |
| download | ✅ | 2 行（started/finished），triggerSeq/requestSeq 可回指 |
| console/storage | ✅ | console.entry 9；storage.snapshot 8；storage.cookies 1（含 HttpOnly） |
| 结果态保护（19） | ✅ | trigger=BC / dedup=D1 / guards=on；after-response 快照 1 |
| 13 capture-time 抑制 | ✅ | 指纹 16；raw 原值命中 0 |
| meta.* | ✅ | meta.session 首行 / meta.stop / meta.seal（末行） |

**video 是否启用：是。** 未降级（`degrade[]` 未落，见 §8）。

---

## 5. Automated GUI rehearsal 标注

- 主 run 与辅 run 的操作脚本**全部由 Playwright CDP 驱动**（`--demo-actions` / `--demo-public`），即 **Automated GUI rehearsal**。
- **不是** Human usability PASS；**不得**当作真人 HITL 结论。真人一次操作留待用户本人执行。
- 未使用 Cua；GUI 机械操作执行器 = Playwright CDP。

---

## 6. 附带复核五项（§14 顺带项 + issue 22）

| 项 | 本轮 | 证据 |
|---|---|---|
| **跨域 iframe（frames/frameRef）** | **本次未验证** | 靶场跨域 iframe 只挂在「关于」页（`target/server.js:237-239`），demo 脚本**未访问**「关于」；所有 struct 的 `frames=[]`、`tree` 无 iframe 节点 → 无实测 |
| **Canvas 降级标注 + 截图互补** | **已验证（机器侧）** | `raw/blobs/struct/snap-00031.json` 含 `canvas` 节点：`{tag:'canvas',path:'canvas#chart',w:560,h:220,fallback:0,note:'canvas 无可访问内容，视觉语义见同 snap 截图'}`；legend 有 canvas/svg 释义；snap-00031/66/71/75 均含 canvas 节点且同 snap 有截图 → 互补成立 |
| **WS / SSE 帧级** | **部分覆盖；帧级未验证** | `eventsource` 请求 2 条（seq30/64，`/api/stream`，status 200）已录 `net.request`；但 `net.sse.msg` 帧级行**未实现**、`bundle/analysis/evidence/net-ws.ndjson` **0 行** → 帧级未验证（02 KEEP） |
| **多 run 补漏 / 五类转移** | **本次未验证** | 本轮只跑一次主 run（`runs:[{runId, role:'base'}]`），未跑第二轮 gap-fill → 五类转移无法呈现（11 Q3） |
| **多标签归属** | **本次未验证** | `page-open=1`、无第二标签；且本 harness 各行 `page.pageId` 字段未落（17 Q1 归属键），多标签预演未做 |

---

## 7. §14-④ 截图目视 + §14-⑪ 七类覆盖抽验（T5）

### 7.1 §14-④ / §2.4② T1 截图目视 —— **未验证（诚实标注）**

- **本执行/复核模型无视觉能力**，**不能**代替人或具视觉能力模型判"画面内容与当时页面一致"。
- 本轮只做了**程序化非视觉核验**：9 张 raw 截图 PNG 头合法、分辨率均 3828×1892、字节非空（47–90KB）——**这只是"文件可打开"，不是"画面正确"**。
- `bundle/analysis/redaction/review-checklist.md` 状态仍为「待人工复核（外传前逐条确认画面内无敏感信息）」，复核结论栏为空。
- **结论：Q3「页面看起来怎样」保持"无法判定"；需具视觉能力复核者或真人补做抽样目视（≥3 张：起始页 / 一个重要态 / 结束前最后一屏）并回填清单。**

### 7.2 §14-⑪ / §2.11 七类覆盖 —— **七类齐备；T5 抽验结果如下**

`coverage.json` 七类 `reportView` 均在场且形状正确：

| 视图 | 内容 |
|---|---|
| menus | `{visited:[], discoveredNotVisited:[]}`（本 demo 未把菜单识别为 menuitem 类，见下"语义边界"） |
| buttons | clicked=5（登 录/实时推送/查 询/导 出/关 闭）；appearedNotClicked=4 |
| links | `{visited:[], discoveredNotVisited:[]}`（无 a 链接） |
| formControls | used=4（用户名/密码/订单号/客户）；appearedNotUsed=7 |
| pagesVisited | 5（pg-001..005，直接引用 pages.json） |
| dialogsOpened | 8（dialogOpen 身份组） |
| unexploredEntries | 4 |

其他：`discovery` 28 条（`interacted` 9 / `discovered-only` 19）；`runs=[{runId, role:'base'}]`；`gaps`（resultUnobserved=[]、unattributedEndpoints 2、unclassifiedPages 3、greyZonePairs=[]）；`knownBlindSpots` 4 条（如实声明"DOM 里不存在发现不了"）。

**T5 抽验（≥3 项"发现未交互"对照真实操作）**：

| 抽验项 | 真实操作 | 判定 |
|---|---|---|
| `select#q-region`（区域） | raw 无任何 select 操作 | **正确**（确实未交互） |
| `tab 视图一` | demo 仅点 `data-tab="view2"`（seq53） | **正确**（视图一确实未点） |
| `tab 视图二` | demo **实际点了** seq53（`div.tab`），却被列为 discovered-only | **保守漏报**：对齐未命中（`unmatchedInteractions` 记 `seq53 reason=region-click-no-interactive-ancestor`，因 struct 路径与 01 点击路径方言未拉平）——附因码、非误报 |
| `button 查 询 / 导 出`（pg-004/pg-005） | 实际在 pg-003 点过 | **身份语义边界**：09「身份独立于 URL」使同 URL 另一身份重复列为未交互，与真人记忆会不一致（属 09 分类语义，已如实暴露） |

**判据②误报方向（未点过却算"已交互"）未触发**：9 条 `interacted`（用户名/密码/登 录/实时推送（SSE 演示）/订单号/客户/查 询/导 出/关 闭）**均为真实操作**。另有 `collectorUiExcluded=4`（采集器自身悬浮控件被正确排除）。

> 结论：七类视图齐备、无误报；但存在**对齐漏报**（视图二）与**同 URL 多身份重复**两处可读性/精确性问题，已用 `unmatchedInteractions` 原因码如实暴露（11 Q1 五级对齐链的已知覆盖边界），不构成 22 机器判据 FAIL。列为 V2 候选。

---

## 8. 未验证项诚实清单 / Known Limitations / V2 Candidates

### 8.1 本次未验证（不得计为 PASS）

| 项 | 原因 |
|---|---|
| **§14-④ / §2.4② T1 截图目视** | **执行/复核模型无视觉能力**；仅做 PNG 程序化核验，未判画面内容；`review-checklist.md` 仍「待人工复核」 |
| **§5 盲读八问判分（P2）** | 需独立读档子代理 + 真人对照真值；不归本轮（主/辅均未做盲读） |
| **真人 HITL 一次操作（A9 真人口径 / start.cmd 双击）** | 本 run 为 Automated GUI rehearsal；真人路径本次仍未执行 |
| 跨域 iframe（frames/frameRef） | demo 未访问「关于」页；所有 struct `frames=[]` |
| WS / SSE 帧级（`net.sse.msg`） | 仅 eventsource 请求级已录；帧级未实现（net-ws.ndjson 0 行） |
| 多标签归属（17） | 未开第二标签；且 `page.pageId` 字段未落 |
| 多 run 补漏 / 五类转移（11 Q3） | 未跑第二轮 gap-fill |
| `manifest.params` / `manifest.degrade[]` | 本 harness 未落这两项（`undefined`；20/18 定案属 V1 实现期） |

### 8.2 Known Limitations（沿用第 2 轮认定，本轮无新证据改变分类）

1. **裸 kind 未前缀化**：沿用 19/21/14/09 互通裸 kind，schema D2 `action.*` 前缀化留 V1。
2. **struct 需 harness 侧补抑制**（`sanitizeStructValues`）：13 引擎不覆盖 struct 介质；V1 应纳入官方拦截点（→13 §CHANGELOG / ADR-0002）。
3. **浏览器内置页需过滤**：V1 页面接线须排除非 http(s)/file scheme。
4. **document 型表单提交无 after-response**：19 白名单为 xhr/fetch；辅靶场登录场景（document POST）可能报 resultUnobserved（本轮辅靶场实测 `submit步=0`，未复现，但边界成立）。
5. **A10 强杀点**：本轮触发于「业务事件≥8」（30/85 行、1 张 snap），未达「≥3 张 snap.mark」；判据已用「analysis 非空档」硬化，绝对值前移程度受 demo 采集节奏限制。
6. **A10 非字面 `kill -9`**：Windows 用 `taskkill /F /T`（SIGKILL 级等价），语义可接受但非字面。
7. **覆盖对齐漏报**：01 点击路径（`child < parent`）与 07 struct 路径（`parent>child`、去 class）方言未完全拉平，导致 region-click 未命中 → 真实点过的 tab 落入 discovered-only（已附因码）。
8. **同 URL 多身份**使同元素按 pageId 重复计入 discovery/reportView（与真人"一次记忆"不一致）。

### 8.3 Ticket 22 机器 blocker

- **无**。A1–A12 全部 PASS，首轮 F1/S1/S7/F2 均已闭环。剩余未达项均属"需人/具视觉能力复核"或 V1/V2 实现期，非 harness 链路缺陷。

### 8.4 V2 Candidates

- 把 `document`/表单 POST 导航纳入 19 结果态保护考察（辅靶场登录场景）。
- `net.sse.msg` 帧级记录（02 KEEP）在 SSE 靶场补验证。
- 跨域 iframe / canvas（已机器验）/ 多标签 / 多 run 补漏四项各补一次专用 run。
- 覆盖对齐：拉平 01/07 路径方言，减少 `region-click-no-interactive-ancestor` 漏报；discovery 按元素身份（跨 pageId）提供去重视图。

---

## 9. 辅靶场（公开站 saucedemo）

| 项 | 值 |
|---|---|
| 站点 | `https://www.saucedemo.com/`（表格 + 排序下拉 + 汉堡菜单 + 多页面） |
| runId | `run-2026-09-10T11-59-19-041c` |
| 驱动 | Playwright CDP `--demo-public`（Automated GUI rehearsal），headful |
| 步骤 | **5/5 成功**（登录页 → 登录 → 排序改值 → 汉堡菜单 → 商品详情往返） |
| 采集 | 94 行；action(click5/input2/change1/submit1/nav6/route4/focus3)、net.request 30、net.response 24、snap.mark 3、struct 3、video 1（561,660B）、console 6、storage 4 |

- **P1（一次操作多路采集）：PASS** —— 单 run 同时落 action + net + snap(含 struct) + video + console + storage。
- **P4（高危秘密零明文）：PASS** —— `secret_sauce` 在 raw/analysis/bundle 命中 **0**；raw 中 `<password>` 占位符 3 处；`standard_user`（非秘密用户名）raw 2 / bundle 1，非秘密，不判失败。
- **P2（外发包让无源 AI 讲明白）：仅机器侧确认** —— `bundle/analysis` 七清单齐备、verify-lite `result.pass=true`；**盲读判分未执行**（属独立读档子代理/人，不归本轮）。
- 说明：该 run 中 `submit步=0`（登录在采集期被判为 document 导航型，flows 未切出 submit 步），`coverage.gaps.resultUnobserved=[]`。

---

## 10. 交付物落点

| 交付物 | 路径 |
|---|---|
| 主 run 档案 | `out/run-2026-09-10T11-57-14-fe51/`（raw + analysis + bundle + zip） |
| 断言报告（txt/json） | `out/run-2026-09-10T11-57-14-fe51/a1-a12-report.txt` / `.json` |
| A10 独立 run | `out/run-2026-09-10T11-57-44-9ad1/` |
| 辅靶场 run | `out/run-2026-09-10T11-59-19-041c/` |
| 第 2 轮历史报告（保留） | `prototypes/22-vertical-slice/RUN-REPORT-round2.md` |
| 本报告（最新，第 3 轮） | `prototypes/22-vertical-slice/RUN-REPORT.md` |
| 反向用例/自证日志 | `out/_fix22-selftest/`（旧包 FAIL、新包 PASS、A5 合成、原版断言盲区）<br>`out/_fix22-prefix-bundle/analysis`（修复前旧包副本） |

> 纪律声明：本轮未新增 Ticket / ADR / prototype；未改写 01–21 原型（仅只读 require）；未写 ADR；结论逐条由证据支撑，FAIL/未验证如实标注。

---

## 11. 放行结论

- **机器硬断言侧**：A1–A12 全 PASS（FAIL=0）；首轮三项 FAIL（A3 悬空 / 宿主路径泄漏 / coverage 七类缺口）**均已闭环**；A3 反向用例证明断言非真空。
- **完成度侧**：**放行闸仍未整体完成**，因 §14-④ 截图目视（F5，需具视觉能力者）与 §5 盲读八问判分、五项附带复核（iframe / WS-SSE 帧级 / 多 run 补漏 / 多标签）未验证，A9 真人双击路径未执行。
- 建议：由**具视觉能力复核者或真人**补做截图目视 + 盲读八问（另起干净子代理），并按需补跑四项附带复核专用 run；其余无 harness 阻断项。
