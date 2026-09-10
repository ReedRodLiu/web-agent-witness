# Ticket 22 第 2 轮 FAIL · 最小修复报告（FIX-REPORT-2）

> 角色：修复子代理（第 2 次，在既有工单 14 / 22 接线范围内做最小修复 + 定向自证）
> 日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：**不新开 Ticket / ADR / prototype**；只改 14 `build-evidence.js` + `assert-evidence-reachable.js`、22 `export-bundle.js` / `scripts/assert-a1-a12.js`；不改写 01–21 其他原型（只读 require）；不重跑完整 22 主靶场（下一个干净重跑子代理的职责），只做定向重出包 + 断言复跑 + 反例。
> 依据：`.scratch/v1-roadmap/issues/15`（下载定案）、`…/14`（证据包定案）、`…/22`（硬断言③）、`docs/adr/0003`、`docs/v1-acceptance-checklist.md` §2.3 判据⑤、`docs/schema-v0.1.md`（`download.record` 追记）。

---

## 0. 结论速览

| 项 | 内容 | 状态 |
|---|---|---|
| D1 | 14 把 `download.record` 纳入可外发包（新介质 `evidence/downloads.ndjson` + `media` 表 + `seqIndex` 映射） | ✅ 成功 |
| D2 | 六清单/入口可解析指向下载（`coverage.json.downloads[]` + `flows.steps[].downloads[]`，均 additive） | ✅ 成功（2 处引用，零悬空） |
| D3 | 14 新增 H 项「raw→包 kind 覆盖」断言；22 A3/A6 透出与扩检 | ✅ 成功（旧包 FAIL 且点名 `download.record`） |
| D4 | 对主 run `fe51` 定向重出包 + 断言复跑 | ✅ 成功（A1–A11 全 PASS，悬空=0，零明文=0，H PASS） |
| D5 | 网络层「成功下载记为 `net.failed`」如实记录、不修 | ✅ 已记录（V2 候选） |
| **核心判据** | 包内能找到下载记录（started/finished，回指 triggerSeq/requestSeq）；**所有指向时间线 seq 的引用悬空=0**；扩展断言在旧包上因 `download.record` 缺失而 **FAIL** | ✅ **达成** |

**额外发现（同类、一并修）**：H 项首跑即在**新包**上抓出第二个同类缺陷——`page-states.ndjson` 行**不带 `kind` 字段**，导致 raw 的 9 条 `snap.mark` 在包内无法被识别为 `snap.mark`（kind 归属丢失，与 F1/F2 同一家族）。已补 `kind:'snap.mark'`（一次字段补齐，见 §3）。

主 run 重出包路径：`out/run-2026-09-10T11-57-14-fe51/bundle/analysis`（就地覆盖，旧包已先复制为反例夹具）。

---

## D1 [14 · 修 F2 — 把 `download.record` 纳入可外发包]

**现象**：主 run `run-2026-09-10T11-57-14-fe51` 的 `raw/timeline.ndjson` 有 2 行 `download.record`（seq57 `state=started`、seq58 `state=finished` size=136；`sourceType=token-url`、`triggerSeq=54`→click、`requestSeq=55`→net.request），但 `bundle/analysis/`（及 `analysis/`）任何文件都没有 `download` 字样：六个清单无下载字段，`evidence/` 介质表只有 actions/network/net-ws/body-digests/page-states/structs/screenshots。外部 AI 只看到 `GET /api/export → net.failed(ERR_ABORTED)`，无 `download.record` 对冲 → 误判「导出失败」，无法回答「用户是否下载了文件」。

**根因**：接线缺陷。`build-evidence.js` 的 `buildSeqIndex()` / `seqIndexRanges()` / evidence 写盘三处均无 `download.record` 分支；`media` 介质表无对应条目。raw 记录的事实，被可外发包丢弃——与首轮 F1（`action.submit` 被丢）**同类**。非契约缺陷（契约早就要求元数据外发，工单 15 定案明确「下载文件内容默认不进外发包，**只保留 `download.record` 元数据**」）。

**改了什么**（`build-evidence.js`，全部 additive、只读 raw）：
1. `buildSeqIndex()` 与 `seqIndexRanges()` 各加一行分支：`download.record → evidence/downloads.ndjson`（**独立介质**，不混进 `ACTION_KINDS` 白名单）。
2. 新增 `buildDownloadRows()`：收录 raw 中**全部** `download.record` 行（started/finished/failed/interrupted/canceled 各态），字段沿用 15 定案——`downloadId / url / suggestedFilenameRedacted / sourceType / state / triggerSeq / requestSeq / requestResourceType / size / sha256 / magicBytes / follows / stage / textHeadSample / error`，**raw 有的一并保留，缺失不强造**；另显式 `contentIncluded:false`（文件内容不入包）。
   - 脱敏：URL 走 `eng.redactUrl`（`?token=` 实测 `jwt:sha256:86842aab → sha256:20967a6b`，与 network.ndjson 同口径）；文件名走 `eng.redactText(...,'action')`（10 值规则掩码），**只输出脱敏后值**；同名文件名/来源类型跨态回填（finished 行通常省略，只搬同一 `downloadId` 已存在的值，不新造）。
3. 写 `evidence/downloads.ndjson`（与既有介质同风格 NDJSON）。
4. `evidence/index.json`：`media` 新增 `downloads.ndjson:{rows:2, required:'必选含下载时…'}`；`seqIndex` 新增 `downloads.ndjson:{kinds:['download.record'], seqRange:[57,58]}`；`navigation` 增补该介质说明。`evidence/<file>#<seq>` 现可解析。

**自证（主 run fe51）**：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| `evidence/downloads.ndjson` | 不存在 | **2 行**（seq57 started / seq58 finished） |
| `index.media['downloads.ndjson'].rows` | 无 | **2** |
| `index.seqIndex['downloads.ndjson']` | 无 | `{'download.record'}, [57,58]` |
| 包内 `download` 字样命中文件数 | 0 | downloads.ndjson + coverage.json + flows.json + index.json（4） |
| 下载 URL 明文鉴权参数 | 0（本来就没有） | 0（`sha256%3A20967a6b`） |

包内 downloads 行（节选）：
```json
{"seq":57,...,"suggestedFilenameRedacted":"DEMO_orders.xlsx","sourceType":"token-url","state":"started","triggerSeq":54,"requestSeq":55,"requestResourceType":"document","contentIncluded":false}
{"seq":58,...,"suggestedFilenameRedacted":"DEMO_orders.xlsx","sourceType":"token-url","state":"finished","size":136,"magicBytes":"44454d4f5f4558504f525409e8aea2e5","follows":57,"contentIncluded":false}
```
四件套（`sourceType=token-url` / `triggerSeq=54` / `requestSeq=55` / `state=finished`）齐备，兑现验收清单 §2.3 判据⑤与 22 硬断言③。

**是否成功**：✅

---

## D2 [14（出包期）· 让六清单/入口可指到下载]

**问题**：仅把行放进 `downloads.ndjson` 还不够——外部 AI 的检索入口是六清单/`index.json`，必须有可解析引用，才能顺着走到下载证据。

**方案选择（侵入最小）**：**选 14 出包期 additive 合并**（在 `build-evidence.js` 生成包内副本时改写），**不动 09 `buildArchive` 冻结语义**，与 R5 coverage-extract 先例一致；09 冻结输出保持原样（`run/analysis/` 未改）。
- `applyDownloadCoverage()`：在包内 `coverage.json` additive 增 `downloads[]`（1 条，含 `downloadId/sourceType/triggerSeq/requestSeq/requestResourceType/suggestedFilenameRedacted/states/state/terminal/size/sha256/seqs/evidencePack`）+ 说明键 `downloadsNote`。`evidencePack = ["evidence/downloads.ndjson#57","… #58"]`。
- `applyDoubleWrite().flows` 分支：把 `triggerSeq` 落在该步 seq 窗口内的下载挂到 `flows.steps[i].downloads[]`，并把下载 ref 合并进该步 `evidencePack`（additive；不改 `snaps/actions/submit/…` 既有字段语义）。

**自证**：
- `coverage.json.downloads` = 1 条，`evidencePack` 2 个 ref，**全部可解析（dangling=0）**。
- `flows.json` 有 1 个步被标注（segment1 step5，即导出点击所在片段）：`steps[4].downloads` 1 条；该步 `evidencePack` 由 2 → **4**，新增 `evidence/downloads.ndjson#57/#58`。
- 顶层 `index.json.evidence.mediaSummary` 现含 `downloads.ndjson:2`。
- 外部 AI 因此可从 `index.json → coverage.downloads / flows.step.downloads → evidence/downloads.ndjson#58` 两跳内读到「finished，size=136」，对冲 `net.failed`。

**是否成功**：✅

---

## D3 [断言盲区 · 系统性堵「raw 有、包内缺」]

**问题**：原 B 项只校验「清单引用能否解析」——若某 kind 在 raw 存在、包内**整类**缺失，且恰好无人引用，则断言仍 PASS（首轮 F1 与本次 F2 都是这个盲区）。

**改了什么**：
1. `build-evidence.js` 导出 `ACTION_KINDS` 与 `REQUIRED_KIND_FILE`（契约必发集单一来源）：`action.*`（全部 ACTION_KINDS）→ `actions.ndjson`；`net.request/response/failed` → `network.ndjson`；`snap.mark` → `page-states.ndjson`；`download.record` → `downloads.ndjson`。
2. `assert-evidence-reachable.js` 新增 **H 项** `checkRawKindCoverage(rawTimeline, bundleSeqKinds)`：
   - **枚举 raw 中全部 kind**（本次 22 种）；
   - 对契约必发集逐一断言：raw 中存在 ⇒ 包内必须存在（≥1 行）**且 raw 的每个 seq 都能在包内解析**；
   - 缺失即 FAIL，列出 kind、应落文件、raw 行数、raw seq 样例；`finalize` 汇总纳入 `pass`；`printReport` 打印明细。
   - 新增 `--raw <path>` CLI；`opts.rawTimeline` 未提供时该项 **SKIP（pass=null，不判 FAIL）**，保证 14 自身 `negative-cases.js`（单参调用）等旧用法不回归。
3. `export-bundle.js` verify-lite 传 `{ rawTimeline: <runDir>/raw/timeline.ndjson }`，并把 `rawKindMissing/rawKindMissingSeqs` 写进包内 `verify-report.json`。
4. 22 `scripts/assert-a1-a12.js`：`runEvidence` 传 `rawTimeline` 并透出 H 明细；A3 标题加「+ raw→包 kind 覆盖」。**A6 扩检** `checkDownloadInBundle()`：raw 有下载 ⇒ 包内必须有 `downloads.ndjson` 行（各态）+ coverage 至少一条可解析引用（逐 ref 打开文件核 seq），并把结果并入 A6 通过条件。

**反向用例证据（关键：证明断言非真空）**：修复前旧包已先复制为夹具 `out/_fix2-oldbundle-fe51/analysis`（原始 `out/run-2026-09-10T11-57-14-fe51/bundle/analysis` 的逐字副本，34 文件）。

| 用例 | 包 | H 项结果 | 是否点名 download.record |
|---|---|---|---|
| 修复后新断言 | **旧包** `out/_fix2-oldbundle-fe51/analysis` | **FAIL**（契约必发 kind 缺失 2） | ✅ `- kind=download.record 应落=evidence/downloads.ndjson raw行数=2 rawSeq样例=[57,58]`（另附 `snap.mark`） |
| 修复后新断言 | 新包 `…/bundle/analysis` | PASS（raw kind=22，缺失/seq 缺失=0） | — |

日志留存：`out/_fix2-assert/14-assert-OLDbundle-FAIL.txt`（旧包 FAIL）、`out/_fix2-assert/14-assert-NEWbundle-PASS.txt`（新包 PASS）。

**额外发现（同一家族，一并修）**：H 项**首跑在新包上即 FAIL**，报 `snap.mark` 缺失——真因是 `page-states.ndjson` 行不带 `kind` 字段（raw 的 9 条 `snap.mark` 在包内无法识别为该 kind）。已在 `build-evidence.js` 给每行补 `kind:'snap.mark'`（§见 D1 改点 5）。**这印证 H 项不是空断言**：它在尚未修好的包上立刻抓到第二类「raw 有、包内 kind 归属缺」。

**是否成功**：✅

---

## D4 [定向重出包 + 断言复跑]

复现命令（顺序）：
```
# 1) 复制旧包做反例夹具（在改动前）
cp -r out/run-2026-09-10T11-57-14-fe51/bundle/analysis out/_fix2-oldbundle-fe51/analysis
# 2) 定向重出包（复用 22 export-bundle：14 build → verify-lite → manifest → zip；不重跑采集）
cd prototypes/22-vertical-slice && node src/export-bundle.js run-2026-09-10T11-57-14-fe51
# 3) 断言复跑（跳过 A10 独立强杀，属另一条独立 run，与本修复无关）
node scripts/assert-a1-a12.js run-2026-09-10T11-57-14-fe51 --skip-a10 \
  --json D:/development/网页采集/out/_fix2-fe51-a1-a12-report.json
```

**成功判据达成情况（主 run fe51）**：

| 判据 | 数值 | 状态 |
|---|---|---|
| `download.record` 出现在包内 | `evidence/downloads.ndjson` = 2 行（started seq57 / finished seq58） | ✅ |
| 六清单/coverage 有可解析引用 | coverage.downloads=1 条、evidencePack 2 ref 全可解析；flows 1 步被标注（evidencePack 4 ref） | ✅ |
| 悬空 = 0 | B 项 51 ref 悬空 0；B2 项 89 数字 seq 引用解析不到 0；B3 计数不符 0 | ✅ |
| 零明文 = 0 | A1 raw 独立全量扫描 0；A2 analysis(7 文件)+bundle(27 文件) 全量 0 | ✅ |
| H 项（raw→包 kind） | raw kind=22，契约必发缺失/seq 缺失 = 0 | ✅ |
| 断言全 PASS | A1–A9、A11、A12 PASS；A10= N/A（`--skip-a10`，本修复不涉）；**硬断言 FAIL 数=0，放行=是** | ✅ |
| 包内 verify-lite | `verify-report.json.result.pass=true`，checks A–H 全 true | ✅ |

关键数值：`zipBytes=392183`、`bundleBytes=675035`、`bundle/analysis` 37 文件；A6.bundle = `{bundleRows:2, bundleStates:["started","finished"], coverageDownloads:1, coverageRefsResolvable:2, coverageRefsDangling:0, flowsAnnotatedSteps:1, pass:true}`。A3.H = `{rawKindsEnumerated:22, rawKindMissing:0, rawKindMissingSeqs:0}`。

> 口径说明：A10（kill -9 独立 run）本次以 `--skip-a10` 跳过，属既有的独立实验、与本下载修复无关；主靶场采集未重跑（下一干净重跑子代理职责）。本次仅对既有 `fe51` 的 `analysis/` 做「重出包 + 重跑机器断言」，raw 未改动。

**是否成功**：✅（核心判据全部达成）

---

## D5 [如实记录，不修 — 网络层把成功下载记为 `net.failed`]

**现象**：`GET /api/export` 在 raw 与包内都是 `net.failed`（`failureText=net::ERR_ABORTED`，`byActionSeq=54`），**没有** `net.response`。这是 Chromium 把该 `document` 导航请求交给下载管理器后主动 abort 的正常语义，不是导出失败。

**处置**：本次**未改 02 网络层**（违反最小修复纪律）。在包内 `network.ndjson` 如实保留 `net.request`(seq55) + `net.failed`(seq56)，并把「成功」结论改由 `downloads.ndjson` 承担。

**D1 修复后外部 AI 是否有足够信息正确理解**：**是**。读档方现在有两跳可达的 `download.record` 元数据：
- `coverage.downloads[0].state = "finished"`、`size=136`、`triggerSeq=54`（命中 `click` 行）、`requestSeq=55`（命中 `net.request` 行）；
- `flows.steps[4].downloads[0]` 同结论 + `evidence/downloads.ndjson#57/#58`；
- `downloads.ndjson` 的 finished 行带 `magicBytes`（xlsx 前缀 `44454d4f5f4558504f5254` = `DEMO_EXPORT`），佐证真实落盘 136B。
据此可判定「请求被下载管理器接管 → 下载成功」，`net.failed(ERR_ABORTED)` 只是该链路的伴生噪声。

**评估为 V2 候选**：网络层可对「已配对 `download.record` 的 aborted 请求」标注 `expectedDownload:true`（或改记 `net.aborted`），使单看 network 介质也不误读；届时需 02 网络层与 08 关联口径联动，**不在本工单范围**。

---

## 附：改动文件清单（未新开 Ticket/ADR/prototype）

| 文件 | 改动 |
|---|---|
| `.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js` | D1（downloads 介质/汇总函数/写盘/media/seqIndex/navigation）、D2（coverage.downloads + flows.downloads 合并）、`page-states` 行补 `kind`、导出 `REQUIRED_KIND_FILE` |
| `.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js` | D3（H 项 `checkRawKindCoverage` + `--raw` CLI + 汇总/打印）、B 项 gather 增 `coverage.json` evidencePack |
| `prototypes/22-vertical-slice/src/export-bundle.js` | D3（verify-lite 传 rawTimeline，透出 rawKindMissing*） |
| `prototypes/22-vertical-slice/scripts/assert-a1-a12.js` | D3（A3 传 rawTimeline/透出 H；A6 增 `checkDownloadInBundle` 包内下载与引用核查） |

**未改**：01–21 其他原型（只读 require）、09 `buildArchive` 冻结输出、生产 `run/analysis/`（仅读写包内副本）、`downloads.ndjson` 之外无新目录。
