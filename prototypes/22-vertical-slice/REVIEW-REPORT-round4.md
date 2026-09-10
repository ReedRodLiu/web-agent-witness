# Ticket 22 独立审查报告（Standards + Spec 双轴 · 第 4 轮干净重跑）

> 审查角色：独立审查子代理（终轮，只读）。不修改任何被审文件，仅新增本报告。
> 审查对象：Ticket 22 Vertical Slice 放行闸，第 4 轮主 run `run-2026-09-10T12-16-36-974a`（+ A10 独立 run `b818` + 辅靶场 `a35b` + 终轮盲读 read3）
> 审查日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：结论由证据支撑；无法判定即写明；区分「harness 缺陷」与「设计/契约缺陷」；不照抄主会话结论，全部复算。

---

## 1. 结论

**Ticket 22 = PASS WITH NOTES（机器硬断言侧闭环真实成立；放行闸整体仍未完成，缺口全部集中在「人/视觉」与「已披露的覆盖质量」两类）。**

一句话理由：我自写脚本（不跑执行方 harness）独立复算 A1/A3/A4/A6/A8 与 H 项，**数值与报告一致、悬空 0、零明文 0、宿主路径 0、download 包内闭环成立、H 项反向用例真能 FAIL 并点名缺失 kind**——首轮 F1、第二轮 download/kind 两类「raw 有、包内缺」缺陷确已消除；但本轮**新发现 3 处未被任何断言覆盖的残留**（`net.failed` 失败原因在包内丢失、`coverage.json`/`snapshots.json` 数字 seq 引用在 B2 盲区内、`reportView.menus/links` 空视图使 §14-⑪「菜单覆盖」名存实亡），且 §14-④ 视觉目视 / A9 真人路径 / 五项附带复核仍为**未验证**。故机器/契约侧可判闭环，放行闸整体按 plan §5 尚不能宣告「已完成」。

---

## 2. 独立复算数值 vs 报告数值（我自写 `out/_r4-review/review-verify.js`，未调用执行方任何断言脚本）

| 断言 | 执行方报告值 | 我的独立复算 | 结论 |
|---|---|---|---|
| A1 raw 零明文 | 14 文本/10 二进制；5 类原值命中 0；指纹 16 | raw 14 文本/10 二进制；**5 类原值 + JWT 头片段 `eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0` 命中全 0**；analysis 7 / bundle 27 文件亦 0 | **一致 PASS** |
| A1 业务反证 | 39/18/14 | raw 全文本命中 39/18/14 | **一致 PASS** |
| A3 双写可达 | 引用 51 / 悬空 0 | 包内串引用 **51 / 悬空 0**（此前我自写 walker 有 bug 得 17，修正后与 harness 一致） | **一致 PASS** |
| A3 数字 seq | 89 / 解析不到 0 | 我的正则口径 77 / 悬空 0（口径差异：harness 含 SEQ_ARRAY_KEY 的 `evidence/snaps/candidates` 数字数组） | **一致 PASS**（悬空同为 0） |
| A3 H 项 | raw kind=22、缺失 0 | raw kind=22，**全部 seq 在包内解析得到**；`page-states` 9/9 带 `kind` | **一致 PASS** |
| A3 宿主路径 | 0 | 包内文本 `(?<![A-Za-z0-9])[A-Za-z]:[\\/]…` 命中 **0 文件** | **一致 PASS** |
| A4 | 85 行、坏 0、seq 1..85、ref 19/0、首 meta.session 末 meta.seal | 完全一致 | **一致 PASS** |
| A5 | 1 段 645,826B、span 21450、session 21754、98.6% | 完全一致 | **一致 PASS** |
| A6 | 2 行、trigger 54→click、request 55→net.request、finished size 136 | 完全一致；包内 downloads 2 行、coverage 1 条、refs 2 可解析/0 悬空、`contentIncluded:false` 全为真 | **一致 PASS** |
| A8 | seal 85/count 84/末行、organize ok、zip 391,844 | 完全一致；`statSync(zip)=391844 == manifest.export.zipBytes`；指纹 `2154b6b49ebb3d3d` | **一致 PASS** |
| A12 | timeline 31789 / shot 618201 / struct 37769 / video 645826 / raw 1346228 / bundle 1063757 | 逐桶字节完全一致 | **一致（记录）** |

**差异说明**：唯一数值差异是 A3「数字 seq 引用总数」（harness 89 / 我 77），系正则口径不同，**悬空数两套均为 0**，结论不受影响。此外我发现**执行方自己的独立脚本 `out/_r4-independent/verify-independent.js` 与 harness 也不完全同口径**（其 packRefs 39、numeric 77 vs harness 51、89），执行方已在 RUN-REPORT §2.2 如实披露——这一点是诚实的。

---

## 3. Standards 轴问题清单

> 严重度：blocker（数据/契约真坏）｜major（有实质缺口，当前 run 未必受害）｜minor（措辞/元数据/文档）｜note。

### 3.1 断言脚本审计：A1–A12 与 A–H 是否「真断言」

**结论：基本为真断言，H 项确会在「再丢一个 kind」时 FAIL。** 我逐项做了逃逸口测试：

| # | 现象 | 依据 | 严重度 | 回指 |
|---|---|---|---|---|
| **S-1** | **B2（数字 seq 引用可达）存在载体盲区**：`checkTimelineSeqRefs` 只递归 `['flows.json','correlation.json','endpoints.json','pages.json']`（`assert-evidence-reachable.js:240`）。**`coverage.json` 与 `snapshots.json` 的数字 seq 字段完全不在扫描范围**。我构造反例：把 `coverage.downloads[0].triggerSeq/requestSeq/seqs` 改成不存在的 9999/8888/7777-7778，断言仍 **PASS**（`B2 … 解析不到=0`、总 PASS）。同理把 `snapshots.groups[].repSeq/members[].seq` 改成 99999/99998 也 PASS。讽刺的是，`coverage.downloads` 的 triggerSeq/requestSeq **正是 D2 修复新增的交叉引用**，是盲读方判定「成功下载」的必经路径。 | ADR-0003 决策②「仅保留不可达 seq 视为不合格」；验收清单 §2.10 判据⑦「悬空 seq 指针数=0」 | **major（harness，当前 run 数据干净）** | 14 `assert-evidence-reachable.js` `checkTimelineSeqRefs` 的文件清单 |
| **S-2** | **A6 包内核查不校验终态与 raw 一致**：`checkDownloadInBundle` 只查 `bundleRows >= rawDl.length` + `coverageDownloads>0` + evidencePack 串引用可解析。我构造反例：把包内 finished 行改成第二个 `started`（删 size/magic/follows），**A6 bundle 检查仍 PASS**（states=[started,started]）。raw 侧 A6 仍能凭 raw 判终态，故当前结论不假；但「包内下载事实」未被独立核验。 | 22 硬断言③、15 定案 | **minor（harness，当前数据干净）** | 22 `assert-a1-a12.js` `checkDownloadInBundle` |
| **S-3** | **H 项确为真断言（非真空）**：我在 3 个反例上实测——删 `downloads.ndjson` → FAIL 且点名 `download.record`；删 actions 中 `change` 行 → FAIL 且点名 `change`；抹掉 page-states 的 `kind` → FAIL 且点名 `snap.mark`。并在执行方fixture `out/_fix2-oldbundle-fe51/analysis` 上复跑，得到 `缺 kind=snap.mark,download.record` 的 FAIL，与 FIX-REPORT-2 声明一致。**H 项可 FAIL、有反向证据，应予肯定。** | 本轮复核 | **PASS** | 14 `checkRawKindCoverage` |
| **S-4** | **H 项仍有契约级盲区（非缺陷但需登记）**：H 只断言 `REQUIRED_KIND_FILE`（action.* / net.request|response|failed / snap.mark / download.record）。`video.seg`、`console.entry`、`storage.snapshot`、`meta.*` **既不入包也不被声明「哪些 kind 不入包」**。故「再丢一个非必发 kind」H 抓不到（依 14 Answer 这些确为「按需/形态预留」，不算违约，但包内无显式豁免清单）。 | 14 Answer 第 1 条；本轮 `timelineRows=85` vs 包内文本行 63 | **minor** | 14 `REQUIRED_KIND_FILE`；包内缺「未外发 kind 声明」 |
| **S-5** | **A5 / A10 逃逸口已按前轮修复硬化**：A5 无视频且无降级声明 → FAIL（我在合成 fixture 上已由执行方前轮验证，本轮视频启用无需复测）；A10 加了 `analysisNonEmpty` 判据。**但 A5 的 `degrade[]` 声明依赖 manifest 未落该字段的 harness**，本轮视频启用故不触发。 | 前轮 S3/S8 | **note** | 22 `runVideo` / `runKill9` |
| **S-6** | **A7 语义模糊（老问题仍在）**：A7 通过条件是 `submitSteps>0 && unobserved===0 && afterRespSnaps>0`。本轮 `submitSteps=1` 是**登录提交 seq22**，其 `resultEvidence.snapSeq=31 why=nav`——报告把登录链当成了「结果态证据」。真正的查询结果快照是 `snap47 why=after-response`（另有独立存在）。判定结果不算假，但 A7 透出的 evidence 指向登录而非查询，**读起来像「查询后有独立结果态」，实际锚在登录**。 | 19/23 定案；验收清单 §2.8⑥ | **minor** | 22 `runResultObserved`；flows step2 |
| **S-7** | **自测自证风险**：执行/修复/断言有同源面——`assert-a1-a12.js` 直接 `require` 13/14 的断言脚本，而 F1/D1/D3 修改的正是 14 的 `build-evidence.js` 与 `assert-evidence-reachable.js`。修复者同时扩展了「判定自己修复成果」的断言。**缓解事实**：① 我另写脚本复算，结论一致；② H 项有独立反向夹具（旧包）证明非真空；③ 盲读方是独立子代理且只读包。**但执行方自写的 `out/_r4-independent/verify-independent.js` 由同一执行代理编写**，「独立」仅指不 require harness，不指独立主体——方法同源风险仍在。 | `/code-review` 自证标准 | **major（治理，非数据）** | 22/14 断言脚本 + FIX-REPORT |
| **S-8** | **包内自带「答案」`verify-report.json`**：外发包内含 `verify-report.json`（`danglingRefs:0`、`H raw kind 数=22`、13 条 check 明细）。盲读方读的是同一 `analysis`，等于**把被审包的自评结论一并交给盲读方**（Q7「悬空 0」的答案就写在包里）。本轮盲读方未盲信、仍独立走查，故未污染结论；但机制上削弱 Q7 的独立性。 | 盲读独立性（plan §5） | **minor** | 14 `export-bundle` 写 verify-report 进包 |
| **S-9** | **盲读包无上下文泄漏（除已知项）**：`p22-blind-read3/analysis` 与 `bundle/analysis` 文件清单**逐一相同**，无 raw/manifest/答案外溢。残留两处「指向包外」：① `evidence/index.json.navigation` 示例写 `evidence/page-states.ndjson#159`（page-states 实际区间 [15,75]，159 不存在）——**stale 示例，源自 baidu 样本硬编码，仍在本轮包内**；② `generatedAtBasis`（index.json / verify-report.json / evidence/index.json）指向「run 根目录 manifest.json 的 organize 段」，该文件不在包内。另 `index.json.redaction.sourceNote` 含「工单22/工单10」「harness」等内部流程术语，属轻度上下文外溢。 | 21 定案「包内文字不含路径字面量」 | **minor** | 14 `build-evidence.js:389` navigation 硬编码示例；`generatedAtBasis` |

**未发现**：断言脚本没有「只打印不判定」的恒真项；A1/A2/A4/A5/A6/A7/A8/A9/A10/A11 均具备可 FAIL 路径（A12 记录）。

### 3.2 我新发现的实质残留（前几轮未点名）

| # | 现象 | 证据 | 严重度 |
|---|---|---|---|
| **N-1** | **`net.failed` 的失败原因在包内丢失（字段名不匹配）**：raw seq56 有 `failureText:"net::ERR_ABORTED"`；但 `build-evidence.js:278` 只搬 `r.errorText`，而 capture 写的是 `failureText` → 包内 network 行**没有**失败原因。我 grep 全包，`ERR_ABORTED` 在 `bundle/analysis` **零命中**。而 RUN-REPORT §4 写「在 network 中为 … net.failed seq56（net::ERR_ABORTED…）」——**这是把 raw 字段当成包内事实描述**。后果：外部 AI 单看 network 介质只见一个无理由的 `net.failed`（终轮盲读也独立抱怨「net.failed#56 无 error 文本」），D5 声称的「如实记录」在**包内**并未兑到「原因」层面。 | raw timeline seq56 vs `bundle/…/evidence/network.ndjson` seq56；`build-evidence.js:278` | **major**（数据通道丢字段 + 报告不实） |
| **N-2** | **`coverage.json` 的菜单/链接覆盖视图是空的**：`reportView.menus = {visited:[],discoveredNotVisited:[]}`、`links` 同为空。但靶场有左侧菜单（首页看板/业务查询/关于），且 demo **确实点击**了 `div.menu-item`（seq33→route /query、seq61→回 /），struct 的 `aside` name 也含三项文字；这些点击落进 `unmatchedInteractions`（`region-click-no-interactive-ancestor`）。故 §14-⑪ 要求回答的「哪些菜单访问过 / 发现未访问」在包内**得不到答案**（`业务查询` 明明访问过却不在 `menus.visited`）。RUN-REPORT §7.2 已如实披露该「方言未拉平」，但**七类齐备≠七类有内容**，判据①「七类视图齐备」形式上满足、实质上菜单/链接两类为空壳。 | `bundle/analysis/coverage.json` reportView；raw seq33/61；struct snap-00031 landmarks | **major（spec，已披露）** |
| **N-3** | **body-digests 元数据与实际自相矛盾（硬编码旧样本措辞）**：包内 `evidence/index.json` 同一声明里 `media['body-digests.ndjson'].rows = 1`，而 `required` 文本写「**本样例 capture 期未落任何 net.body**…本站未命中」，`shapes.note` 写「**本样例零真实 net.body 行**」。事实：raw/bundle 都有 1 条真实 `net.body`（seq46，`/api/list` 响应 330B，digest 已入包）。这是 14 从 211e 样本**硬编码**的说明文字，对本 run 为假，且**与自身的 rows=1 直接打架**——违反「框架配置不得针对样本硬编码」纪律的元数据变体。 | `bundle/analysis/evidence/index.json` media/shapes；`bundle/…/evidence/body-digests.ndjson` | **minor**（元数据文本，非数据） |
| **N-4** | **`timelineRows=85` 与包内行数 63 无对账声明**：85−63=22 为 console/storage/meta/video 等**不随包外发**介质。包内没有任何「哪些 kind 未外发」的显式清单（见 S-4）。盲读方把 22 行差额列为「档案未说明的缺口」。 | `index.json.summary.timelineRows`；包内 6 ndjson 行数合计 63 | **minor** |
| **N-5** | **raw 侧 snapshotId 与截图文件名错位（手工保存）**：raw seq72 的 `snapshotId=snap-00072`，但其 `shot.file=raw/blobs/shot/snap-00071.png`、struct 亦 `snap-00071.json`（off-by-one）。bundle 按 `snapshotId` 重命名副本（bundle 内 `snap-00072.png` 内容即 raw `snap-00071.png`），故**包内自洽、无悬空**；这是 raw 侧命名瑕疵，不构成 A3/A4 FAIL。struct `snap-00071.json` 与 `snap-00075.json` 内容同尺寸（3854B）亦属可疑同源，但无视觉无法判定。 | raw timeline seq72；`capture-child.js:470-475` | **note** |

**被主会话点出、我复核确认的 2 处误报**：
- 盲读称 `snap-00047` 与 `snap-00059`「字节与 MD5 完全相同」——**误报**。我实测 raw 与 bundle 中 47/59 的 MD5 均不同（47=`b02c5120…`、59=`89170a44…`），仅 size 同为 70240B 造成巧合。**主会话判断正确。**
- 盲读称 `#159` 越界——那是 `evidence/index.json.navigation` 的**硬编码示例 seq**（源自 baidu 样本），确为 stale 文档 bug，不指向真实数据。**主会话判断正确**，唯应登记为 N/S-9 的 minor（本轮仍未清）。

---

## 4. Spec 轴逐条判分

### 4.1 plan §1 P1–P8

| 命题 | 判定 | 依据 |
|---|---|---|
| P1 一次操作多路采集 | **PASS（机器口径）** | 单 run 同时落 action/net/snap+struct/video/console/storage；真人一次未做 |
| P2 外发包让无源 AI 讲明白 | **PASS（盲读实质偏差 0）**，但含 1 项「无法判定」（Q3 视觉） | 见 §4.5 |
| P3 证据不悬空 | **PASS** | 我独立复算 51 串引用 + 77 数字引用，悬空 0 |
| P4 高危秘密零明文 | **PASS** | 我独立字节扫描 raw/analysis/bundle 全 0（含 JWT 头片段） |
| P5 下载完整记录 | **PASS** | 包内 downloads 2 行 + trigger/request 回指 + finished 136B |
| P6 结果态拍到 | **PASS** | `after-response` 快照 seq47 在包内；`resultUnobserved=0` |
| P7 结束即出包 | **PASS（机器口径）** | run-session 单次调用完成 capture→organize→export |
| P8 崩溃不毁档 | **PASS（带 note）** | A10 `b818`：seal-repaired-crash + organize ok + analysis 非空档（1/1/1）；但杀点仅 30/85 行、1 张 snap，非「含多张快照的中后段」 |

### 4.2 plan §4 A1–A12

A1 PASS｜A2 PASS｜A3 PASS（+H）｜A4 PASS｜A5 PASS｜A6 PASS（包内终态核验偏弱，见 S-2）｜A7 PASS（语义模糊，见 S-6）｜A8 PASS｜A9 **机器口径 PASS / 真人与双击路径未验证**｜A10 PASS（note：杀点偏早、非字面 kill -9，Windows `taskkill /F /T`）｜A11 PASS｜A12 记录（N/A）。

### 4.3 Ticket 22 六硬断言 + 五附带复核

| 硬断言 | 判定 |
|---|---|
| ① 高危秘密零明文 | **PASS**（独立复算） |
| ② 外发包自包含（无 raw 环境可答八问） | **PASS**（悬空 0；但 Q3 视觉不可答 → 见完成度） |
| ③ 下载链路 | **PASS**（包内闭环；N-1 失败原因字段丢失为附带瑕疵） |
| ④ 结果态 | **PASS** |
| ⑤ 一键体验（含 Windows 双击路径） | **部分验证**：机器一键编排 PASS；**真人双击 `start.cmd` 未执行** |
| ⑥ 崩溃兜底 | **PASS**（note：强杀点偏早） |

| 五附带复核 | 判定 |
|---|---|
| 跨域 iframe（frames/frameRef） | **未验证**（demo 未访问「关于」页；全部 struct `frames=[]`） |
| Canvas 降级标注 + 截图互补 | **已验证（机器侧）**（struct 含 canvas w/h/fallback/note；同 snap 有截图） |
| WS/SSE 帧级（`net.sse.msg`） | **未验证**：仅 eventsource 请求级（seq30/64）；包内 `net-ws.ndjson` 0 行 |
| 多 run 补漏 / 五类转移 | **未验证**（仅单 run；`runs=[{role:'base'}]`） |
| 多标签归属 | **未验证**（`page-open=1`；`page.pageId` 未落） |

### 4.4 《开发计划》§14 十一条覆盖

| 条 | 判定 | 说明 |
|---|---|---|
| §14-① 起始页 | ✅ | 首行 meta.session + manifest.targetUrl 一致 |
| §14-② 页面顺序 | ✅（note） | flows 7 步；pg-004 标 `detail`（09 图论规则正确但语义误导） |
| §14-③ 点击控件 | ✅ | raw 与包内均含 click/change/submit/action.note；35 行 |
| §14-④ 页面当时什么样 | **❌ 未验证** | 无任何一方目视截图（F5 未消除）；`review-checklist.md` 结论栏空、状态「待人工复核」 |
| §14-⑤ 主要文字/组件 | ✅ | struct 9 个可解析 |
| §14-⑥ 重要弹窗/状态 | ✅ | why 命中 dialog-open/close、expand-open、manual-save、after-response |
| §14-⑦ 主要网络请求 | ✅ | 6 端点、status 齐；WS 无 |
| §14-⑧ 操作-请求-结果对应 | ✅（候选级） | correlation/chains 诚实标 candidate；2 条完整链 |
| §14-⑨ 视觉兜底（视频） | ✅ | 1 段 645,826B、覆盖 98.6% |
| §14-⑩ 敏感信息处理 | ✅（文本）/ 视觉待人工 | 三件齐备、零原值（我复算）；截图走人工复核 |
| §14-⑪ 未探索功能 | **形式 ✅ / 实质部分 ❌** | 七类键齐备，但 `menus`/`links` 为空壳（N-2）；discovery 28、unmatched 6 齐 |

本轮**覆盖**：§14-①②③⑤⑥⑦⑧⑨⑩ + ⑪（形式）。**漏**：§14-④（视觉，必须真人/视觉）；⑪（菜单/链接内容质量）。

### 4.5 盲读八问判分（以 read3 答卷为准）

| # | 问题 | 判定 | 依据 |
|---|---|---|---|
| Q1 | 访问了哪些页面 | **正确** | 重建 pg-001..005 + 回访，path/title/category 对 |
| Q2 | 点击/输入/提交了什么 | **正确** | actions 35 行（含 change/submit/action.note）逐条读出 |
| Q3 | 页面看起来怎样 | **无法判定** | 盲读模型无图像输入；执行方亦无视觉；只能做文件层核验 |
| Q4 | 主要组件 | **正确** | struct + coverage 28 元素 |
| Q5 | 网络发生了什么 | **正确** | network 16 行 + endpoints 6 |
| Q6 | 操作-结果关系 | **正确**（附「step 级 action 归属无法单独确证」的不确定性披露） | chains 2 条、endpoints triggeredBy candidate |
| Q7 | 证据在哪里 | **正确** | 实测 4 条引用逐跳成功，未发现悬空；另发现 `#159` 示例越界 |
| Q8 | 哪些内容未覆盖 | **正确（增值）** | knownBlindSpots/gaps + 自增缺口 |

**计数：实质偏差 = 0；无法判定 = 1（Q3）。** 对照 plan §5 放行线「实质偏差 ≤1 且 A1–A10 硬断言全过」——**盲读轴满足**；但 Q3 未判分属**放行完成度缺口**（需视觉/真人），不等于通过。

**特别复核（任务点 4）**：
- 终轮盲读对**下载**的结论「**成功下载**（`DEMO_orders.xlsx`，136B，finished）」——**正确**。依据 `downloads.ndjson.finished(size>0,magicBytes)` + `coverage.downloads.terminal:true` + `sourceType=token-url/document` 机制，并正确指出 `net.failed#56` 是导航型下载的假阴性；我还额外确认该结论在包内可达（2 跳）。
- 首轮 F1（8 处悬空）、路径泄漏、coverage 缺口：**均确实闭环**（见 §5）。
- 盲读对下载的**唯一不足**是它自己点出的「endpoints 不交叉标注成功下载」，而这与 N-1（包内丢失 `ERR_ABORTED` 原因）叠加，使「只读 network/endpoints 的读者」仍可能误读——**结论正确但表述链路有洞**。

---

## 5. 历史 FAIL 闭环确认（逐条）

| 历史缺陷 | 判定 | 我核验到的事实 |
|---|---|---|
| **F1** 包内丢 change/submit/action.note → seq21 被 8 处悬空引用 | **✅ 已闭环** | actions.ndjson 35 行含 `change:1/submit:1/action.note:1`；seq18/21/79 在包内；B 串引用 51/悬空 0；B2 数字引用悬空 0 |
| **S7** 宿主绝对路径泄漏 | **✅ 已闭环** | `bundle/` 全文本盘符路径命中 0（我独立正则复算）；`manifest.outRoot=〈宿主路径已脱敏〉`；verify detail 相对路径；外层 run manifest 仍为真实路径（过程记录、未进包，符合 21 定案） |
| **F2** coverage 缺 discovery/reportView/runs | **✅ 已闭环** | `coverage.json` 含 discovery 28、reportView 7 键、runs 1、discoveryStats、unmatchedInteractions 6；09 冻结字段 stats/gaps/knownBlindSpots 全保留（`analysis/` 与 `bundle/analysis/` 同） |
| **第二轮新增** 包内丢 `download.record` | **✅ 已闭环** | downloads.ndjson 2 行；coverage.downloads 1 条 2 ref 零悬空；flows step5 挂载；index.media/seqIndex 登记 |
| **第二轮新增** `page-states.ndjson` 丢 `kind` | **✅ 已闭环** | 9/9 行 `kind='snap.mark'`；seqIndex.page-states.kinds=['snap.mark']；H 项不再报 snap.mark 缺失 |
| **S1** A3 断言盲区 | **✅ 部分闭环** | B2/B3 已补，覆盖 flows/correlation/endpoints/pages；**但 coverage/snapshots 仍在盲区（S-1）** |
| **S6** 报告数值与机器报告矛盾 | **✅ 已闭环** | 本轮 A10 runId `b818`、行数 30/31 在 txt/json/RUN-REPORT 三处一致 |
| **F5** §14-④ 截图目视 | **❌ 未闭环（非脚本可代答）** | 执行方实测无视觉能力；review-checklist 结论栏空 |

---

## 6. 被忽略 / 被话术掩盖的项

1. **A9「一键体验」**：仍标 PASS，但实为 `run-session.js --demo-actions`（Playwright 自动驱动）。issue 22 / §14 明文「测试人员只人工操作平台一次」「含 Windows 双击路径」——**真人路径本轮仍未执行**。RUN-REPORT §8.1 已如实标注，故非「掩盖」，但计入放行未达。
2. **§14-④ 视觉**：A 系列不含视觉检查，overall 结论不得给人「§14-④ 已过」的印象。RUN-REPORT 处理正确（§7.1 明确未验证）。
3. **§14-⑪ 菜单/链接覆盖**：七类齐备被当成 PASS，但两类为空壳（N-2），RUN-REPORT §7.2 已披露。
4. **N-1 `net.failed` 原因丢失**：RUN-REPORT §4 的表述把 raw 的 `ERR_ABORTED` 说成包内事实，**属报告与包实际不符**（前几轮均未发现）。
5. 五项附带复核全未验证（未计为 PASS，处理正确）。

---

## 7. 放行建议

**不建议直接宣告放行闸完成，也不建议直接进 `/to-spec` 宣称「22 已完成」。**
可按以下分层处置：

### 7.1 可直接判「机器/契约侧闭环」
- A1–A12 机器断言、三处历史 FAIL + 两处新增缺陷、H 项非真空——均已闭环，**无 harness/契约 blocker**。

### 7.2 机器可补（无需真人/视觉，建议修复后重出包即可）
1. **[N-1 · major]** `build-evidence.js` 网络行补搬 `failureText`（与 `errorText` 兼容）；或在 `endpoints.json`/`coverage` 对已配对 `download.record` 的 aborted 请求加 `expectedDownload:true` 交叉标注。→ 兑现 D5 的「包内可辨」。（回指 02/08/15）
2. **[S-1 · major]** `checkTimelineSeqRefs` 扫描清单扩到 `coverage.json` + `snapshots.json`（或改为「扫描全部包内 json/ndjson 的数字 seq 字段」），堵住「coverage.downloads 引用悬空不被发现」的同类盲区。（回指 14 断言）
3. **[N-3 · minor]** 清掉 `evidence/index.json` 中 body-digests 的 211e 硬编码措辞（`required`/`shapes.note`），改为按实际行数生成。
4. **[S-9 · minor]** 清掉 `navigation` 示例 `#159`（改为引用本 run 真实存在的 seq），并消除 `generatedAtBasis` 指向包外 manifest 的措辞或补一句「该字段仅在 A 类可用」。
5. **[N-4/S-4 · minor]** 包内显式声明「本次未外发的 kind 及原因」清单，使 85 vs 63 行可对账。
6. **[S-2/S-6 · minor]** A6 包内核查加「终态与 raw 一致」；A7 明确区分「登录结果态」与「查询结果态」。
7. **[N-2 · major]** 覆盖对齐：拉平 01 点击路径与 07 struct 路径方言，使菜单项进入 `reportView.menus`。

### 7.3 必须真人 / 具视觉能力者完成（不可脚本代答）
1. **§14-④ / T1 截图目视**：抽样 ≥3 张（起始页 / 一个重要态 / **结束前最后一屏**——注意本包未含 seq75 末屏截图），回填 `redaction/review-checklist.md`。
   - 附带：本包 screenshots 仅 8 张（缺 seq75 末屏），T1 要求的「结束前最后一屏」在包内不可得，需补出或改抽 seq72。
2. **A9 真人 `start.cmd` 双击一次操作**（issue 22 明文路径）。
3. **§5 盲读 Q3**：需具视觉能力复核者补判（本轮已由独立子代理完成 Q1–Q8 文字部分，实质偏差 0）。

### 7.4 机器可跑但本轮未跑（补专用 run）
- 跨域 iframe、WS/SSE 帧级、多 run 补漏（五类转移）、多标签归属——四项各补一次专用 run；本轮均「未验证」，不是 PASS。

### 7.5 进 `/to-spec` 的条件
- 若 `/to-spec` 的语义是「把 22 的机器机制结论固化」，**可以进**，但须在 spec 中显式写明：放行闸整体状态 = **PASS WITH NOTES**，§14-④ 视觉、A9 真人路径、四项附带复核为 **carry-over 未验证项**，不得记为已通过。

---

## 8. 诚实声明（我无法验证的部分）

1. **视觉**：本审查模型不支持图像输入，**不能**对任何截图判「画面对不对、含不含敏感信息」。Q3/§14-④/T1 的「无法判定」是事实陈述，我未代答。
2. **真人 HITL**：我未双击 `start.cmd`、未做人工操作，A9 真人路径只能记「未验证」。
3. **运行时行为**：我只读磁盘产物，未重跑采集；A10 强杀过程为读 manifest/目录推断，未亲跑 `taskkill`。
4. **N-5 同源 struct**：`snap-00071.json` 与 `snap-00075.json` 同尺寸，是否同内容/是否截图与结构错配，**无视觉无法判定**。
5. **14 之外消费端**：我抽查 09/14/22 接线与包内载体，未穷举全部原型是否同样漏 kind/丢字段。
6. **执行方独立脚本**：`out/_r4-independent/verify-independent.js` 我通读确认未 require harness（代码层独立），但其作者与执行方同源，故「独立主体」不成立——我以自写脚本对冲。

---

## 附：本审查新增证据路径

- 我的独立复算脚本与结果：`out/_r4-review/review-verify.js`、`out/_r4-review/review-verify-result.json`
- 反例夹具（B2/A6/H 逃逸测试）：`out/_r4-review/neg`（删 downloads）、`neg2`（删 change）、`neg3`（抹 kind）、`neg4`（finished→started）、`neg5`（coverage 假 seq）、`neg6`（snapshots 假 seq）
- 关键回指：`bundle/analysis/evidence/index.json`（body-digests 矛盾、#159）、`bundle/analysis/evidence/network.ndjson` seq56（丢 failureText）、`bundle/analysis/coverage.json` reportView（menus/links 空）、`raw/timeline.ndjson` seq72（shot 文件错位）
- 断言源：`prototypes/22-vertical-slice/scripts/assert-a1-a12.js`、`.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js:240`、`build-evidence.js:278`
