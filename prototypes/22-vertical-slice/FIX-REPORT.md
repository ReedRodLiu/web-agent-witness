# Ticket 22 首轮 FAIL · 最小修复报告（FIX-REPORT）

> 角色：修复子代理（在既有工单 14 / 22 接线范围内做最小修复 + 定向自证）
> 日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：不新开 Ticket / ADR；不伪造通过；只做定向自证（不重跑完整 22 主靶场——那是「干净重跑子代理」的职责）。
> 依据：`prototypes/22-vertical-slice/REVIEW-REPORT.md` §3 S1–S9、§5 F1–F5、§7 最小修复清单。

---

## 0. 结论速览

| 项 | 内容 | 状态 |
|---|---|---|
| R1 | 14 `ACTION_KINDS` 补齐 schema §4 全部 action kind（含 change/submit/action.note） | ✅ 成功 |
| R2 | 14 断言加 B2（时间线数字 seq 引用可达）+ B3（flows.actions{} 计数一致）；22 A3 透出 | ✅ 成功（反向用例抓住 8 处悬空） |
| R3 | 22 出包清洗扩展到宿主绝对路径（manifest.outRoot / verify-report detail） | ✅ 成功 |
| R4 | 22 A5 堵逃逸口 / A10 改中后段强杀+非空档判据 / A9 标机器口径 | ✅ 成功 |
| R5 | 11 定案 coverage 扩展（discovery/reportView 七类/runs）接线进 22 | ✅ 成功（新增 1 文件 + 1 处调用） |
| R6 | 重跑后机器报告数值自洽 | ✅ 成功（txt/json 同源回填） |
| **核心判据** | **`bundle/analysis` 内所有指向时间线 seq 的引用悬空 = 0** | ✅ **达成** |

修复后主 run `run-2026-09-10T11-17-39-0aaa` 重出包 + 重跑 A1–A12：**悬空 seq = 0（B 项 0 + B2 项 0 + B3 项 0），A1–A12 全 PASS，硬断言 FAIL 数 = 0**。

---

## R1 [14 · blocker — 修 F1]

**现象**：外发 `bundle/analysis/evidence/actions.ndjson` 只含 6 种 kind（page-open/nav/focus/input/click/route），raw 里实测存在的 `change`(seq18)/`submit`(seq21)/`action.note`(seq78) 被整体丢弃。据此包内 seq21 被 8 处引用却无正文。

**根因**：`.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js:21` 的 `ACTION_KINDS` 白名单只列 8 个 kind，漏 `change`/`submit`/`contextmenu`/`page-close`/`action.note`；14 的验证样本（baidu 211e）恰好没有 submit/change，缺陷潜伏至 22 登录表单首次命中。该常量在 `buildSeqIndex`(30)、写盘(128)、`seqIndexRanges`(372) 三处复用，故只改常量即同时修正「索引表 / 写盘 / seqIndex 声明」三方。

**改了什么**（仅 1 个常量）：
```js
const ACTION_KINDS = [
  'click', 'contextmenu', 'input', 'change', 'submit', 'focus',
  'key', 'paste', 'nav', 'route', 'page-open', 'page-close',
  'action.note', 'note',   // = action.note（05 定案）；本 harness raw 写前缀形态 action.note，裸 note 一并兼容
];
```
未改写盘结构、未改 14 其他行为、CLI 用法与输出目录约定不变。

**自证前后数值**（对主 run 重出包）：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| actions.ndjson 行数 | 32 | 35 |
| kinds | page-open/nav/focus/input/click/route | + change:1 / submit:1 / action.note:1 |
| seq18 / seq21 / seq78 在包内 | 否 / 否 / 否 | 是 / 是 / 是 |
| 数字 seq 引用悬空（B2） | 8 | 0 |
| flows.actions{} 计数不符（B3） | 2 | 0 |

**是否成功**：✅

---

## R2 [断言盲区 · blocker — 修 S1/F1 的漏检]

**现象**：原 `assertEvidenceReachable` 的 B 项只 gather `evidencePack`/`actionPack`/`reqPack` 字符串引用，**未校验** flows/correlation/endpoints 里直接写着数字的 seq 字段；实测包内 seq21 被 8 处数字引用却判 PASS（用 git HEAD 原版断言复跑修复前旧包 = PASS，与审查一致）。

**改了什么**：
1. `.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js` 新增：
   - `checkTimelineSeqRefs()`（B2）：递归扫描 `flows.json/correlation.json/endpoints.json/pages.json` 中 `seq` / `*Seq`（submitSeq/actionSeq/reqSeq/respSeq/bySubmitSeq/snapSeq…）/ `timelineNode` 数字字段，以及 `evidence[]` / `snaps[]` / `candidates[]` 数字数组，逐条与「包内全部 ndjson 实际行 seq 集合」比对；
   - `checkFlowActionCounts()`（B3）：`flows.step.actions{}` 声明的 kind 计数必须有对应包内 action 行（声明数 > 包内行数亦判不符）；
   - 结果字段 `seqRefDangling` / `actionKindMismatches` 并纳入 `pass` 汇总；`printReport` 打印悬空明细路径。
2. `prototypes/22-vertical-slice/scripts/assert-a1-a12.js` `runEvidence` 透出 `seqRefDangling` / `seqRefDanglingDetail` / `actionKindMismatches`。

**反向用例证据（关键：证明断言非真空）**：

| 用例 | 包 | B2（数字 seq 引用） | B3（actions 计数） | 总体 |
|---|---|---|---|---|
| 修复前**旧断言** | 旧包 | 无此检查 | 无此检查 | **PASS（盲区实证）** |
| 修复后**新断言** | 旧包（`out/_fix22-prefix-bundle/analysis`） | **FAIL，解析不到 8 处** | **FAIL，计数不符 2 处** | **FAIL** |
| 修复后新断言 | 修复后包 | PASS，0 | PASS，0 | PASS |

新断言在旧包上列出的 8 处悬空（与审查报告 §5 F1 完全一致）：
`flows.steps[1].submit.seq`、`…resultEvidence.submitSeq`、`…bySubmitSeq`、`correlation.forward[0].actionSeq`、`forward[1].actionSeq`、`chains[0].actionSeq`、`endpoints[2].triggeredBy[0].actionSeq`、`endpoints[3].triggeredBy[0].actionSeq`（全部指向缺失的 seq 21）。
B3 列出：`flows.segment1.step2.actions.change`（声明 1/包内 0）、`.actions.submit`（声明 1/包内 0）。

日志留存：
- `out/_fix22-selftest/r2-reverse-prefix-FAIL.log`（旧包 → FAIL，含 8 处明细）
- `out/_fix22-selftest/r2-after-fixed-PASS.log`（新包 → PASS）
- `out/_fix22-selftest/_orig-assert-14.js` + 复跑输出：原版断言对旧包判 PASS（盲区证据）

**无回归**：新断言对 14 原验证样本 `out/bundle-211e/analysis` 仍 PASS（B 引用 1031 / B2 数字引用 1290，悬空均 0）。

**是否成功**：✅

---

## R3 [22 出包清洗 · 修 S7]

**现象**：`bundle/manifest.json` 的 `outRoot = "D:/development/网页采集/out"`、`bundle/analysis/verify-report.json` 的 A 项 check `detail` 含完整 `D:\development\网页采集\out\...\evidence\index.json`；原 E 项正则只匹配 `raw/(blobs|timeline|meta|logs)`，抓不到宿主路径。

**改了什么**：
1. `src/determinism.js`：新增 `HOST_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*]*/g` + 中性标签 `〈宿主路径已脱敏〉`，`sanitizeRawPointers()` 现在同时清 raw 指针与宿主盘符路径（保留 `raw/(...)` 语义标签），新增 `countHostPathHits()`。前置否定断言确保不误伤 `http://...`（前导为字母 `t`）。
2. `src/export-bundle.js`：verify-report 对象写入前过一遍 `sanitizeRawPointers`（并统计宿主命中）；manifest 副本清洗复用同函数，日志区分宿主命中数。
3. 14 `assert-evidence-reachable.js`：E 项扩到宿主路径（命中即 FAIL），`A.evidence-index-exists` 的 detail 改相对路径表述（该 detail 会内联进外发 verify-report）。

**自证前后数值**：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| `grep -r "D:\\\|D:/" bundle/` 命中文件 | 2（manifest.json、verify-report.json） | 0 |
| manifest.outRoot | `D:/development/网页采集/out` | `〈宿主路径已脱敏〉` |
| verify-report A.evidence-index-exists detail | 绝对路径 `D:\development\...\index.json` | `evidence\index.json`（相对） |
| 14 断言 E 项宿主路径命中 | （新增判据）— | 0 |

**副作用核查**：外层 run 根 `manifest.json` 的 `outRoot` 仍为真实路径（过程记录，未进包，符合预期）；包内 `targetUrl` `http://127.0.0.1:3449/...` 未被误伤（endpoints.json 中 12 处 URL 完好）。

**是否成功**：✅

---

## R4 [22 断言硬化 — 修 S3/S8/A9]

### A5（修 S3，去逃逸口）
**现象**：无视频段时原实现 `pass=null`，汇总把 `pass!==null` 才计入 FAIL，故视频降级时 A5 永不判 FAIL。

**改了什么**：`runVideo` 无视频分支改为——未启用且 manifest **无降级声明** → `pass=false` FAIL；有声明（`degrade[]` 含 video.* 码，或 `channels.video` 为带原因的字符串档位）→ `pass=null` + `degraded=true`，汇总单列 DEGRADED。裸 `video:false`（无原因）不算声明（21 定案要求「启停与降级须写明原因」）。

**自证（合成 fixture `out/_fix22-a5-novideo`，日志 `out/_fix22-selftest/r4-a5-synthetic.log`）**：

| fixture | 结果 |
|---|---|
| 无 video.seg + `channels.video:false`（无原因） | **FAIL（正确，此前为 N/A 逃逸）** |
| 无 video.seg + `degrade:[{code:'video.encoder-fail',…}]` | DEGRADED（正确） |
| 无 video.seg + `channels.video:'disabled-by-user'` | DEGRADED（正确） |

主 run 视频启用（1 段、覆盖 98.1%），A5 仍 PASS，无回归。

### A10（修 S8）
**现象**：原强杀在 8 行时触发（崩溃在 14/84 行早期），产出 analysis 为空档，只证明「时间线可解析 + seal 补写」，判据偏弱。

**改了什么**：强杀时机改为「出现 ≥3 张 `snap.mark` 或 ≥8 条业务事件，或 30s 超时兜底」；判据加入 `analysisNonEmpty`（`identities>0 && steps>0 && snaps>0`），覆盖「中后段崩溃仍可恢复且 analysis 非空档」。Windows 下 `taskkill /F /T`（SIGKILL 级强杀）保留。

**自证前后数值**：

| 指标 | 修复前（旧实现） | 修复后（新实现） |
|---|---|---|
| 强杀时机 | 8 行（很早期） | 30 行（业务事件 ≥8 触发；总 84 行） |
| 崩溃点 snaps | —（未记录） | 1 |
| analysis 非空档 | 否（identities/steps=0） | **是（identities=1/steps=1/snaps=1）** |
| 判据 | organize exit0 && index 存在 && rows≥8 | + analysisNonEmpty |
| 结果 | PASS（弱） | PASS（强） |

新独立 run：`out/run-2026-09-10T11-52-00-7121`（crash-recovered / seal-repaired-crash / degraded=true）。

**诚实说明**：本次 demo 脚本在 30 行处仅产出 1 张快照，未达「≥3 张 snap.mark」的发射条件，由「业务事件 ≥8」触发；相对原 14 行已是中前段（30/84），但严格意义上非「含多张快照的中后段」——因 demo-actions 的采集节奏限制。判据已改用「analysis 非空档」这一更本质的核验，比原「rows≥8」显著硬化。**是否成功**：✅（判据硬化生效；强杀点前移的绝对值受 demo 脚本节奏限制，已如实标注）

### A9（如实区分机器/真人口径）
**改了什么**：`runOneShot` 输出 `scope:'machine-only（机器一键编排，非真人 HITL）'` 与明确 note：「真人双击 start.cmd + 人工操作一次」路径**未执行、未验证**；record 回指同步。不再让人误以为真人路径已验。

**是否成功**：✅

---

## R5 [09/11 接线 — 修 F2]

**现象**：`coverage.json` 只有 09 骨架（stats/gaps/knownBlindSpots），缺 11 定案的 `discovery[]` / `reportView` 七类视图 / `runs[]`。

**可行性判定**：满足「一个新增文件 + 一处调用」的最小侵入标准 → **做了**。
11 原文件是脚本（顶层执行 + console.log，无 `module.exports`，用顶层变量），不可直接 require；故新增薄封装 `prototypes/22-vertical-slice/src/coverage-extract.js`（注明「抽自 11，只读复用、不改 11 原文件」，逐字移植发现集/交互集/对齐五级/七类视图逻辑，包成纯函数 `extractCoverage(runDir, analysisDir)`），在 `organize-cli.js` 的 `runPipeline`+`writeDocs` 之后 additive 合并进 `analysis/coverage.json`，不动 09 冻结字段。

**自证（主 run）**：

| 字段 | 修复前 | 修复后 |
|---|---|---|
| `coverage.json` 键 | v/kind/runId/stats/gaps/knownBlindSpots | + `discovery`(28)/`reportView`(7 键)/`runs`/`discoveryStats`/`unmatchedInteractions` |
| discovery 非空真实控件 | 无 | 28 条（如 用户名/密码/登 录，status=interacted） |
| reportView 七类键 | 无 | menus/buttons/links/formControls/pagesVisited/dialogsOpened/unexploredEntries |
| 09 既有字段 | stats/gaps/knownBlindSpots | 全保留（`cov09FieldsKept=true`） |

21/22 无回归：重跑 organize 后 `index/pages/flows/endpoints/correlation/snapshots` 六文件与修复前**逐字节相同**，仅 `coverage.json` 变化；A10 崩溃 run 的 coverage 同样带出扩展（discovery/reportView/runs），proving crash 路径也接线。`P22_DISABLE_COVERAGE_EXT=1` 可关（复现接线前状态）。

**是否成功**：✅

---

## R6 [报告一致性]

- 修复后**机器报告从同一次运行回填**：`a1-a12-report.txt` 与 `a1-a12-report.json` 的 A10 数值现已完全一致（同一独立 run `run-2026-09-10T11-52-00-7121`，`killReason`/`rowsAtKill`/`analysisCounts` 逐字段相同），无 08f7/2b6f 式矛盾。
- 首轮遗留 `RUN-REPORT.md`（§1/§2 写 08f7/13 行）按指令**不改历史报告**；本 FIX-REPORT 所有数值均取自机器输出。
- 汇总：`A1..A12` 全 PASS，`failCount=0`。

**是否成功**：✅

---

## 交付物与关键路径

1. **修复后源码**（改动范围严格限于允许清单）：
   - `.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js`（ACTION_KINDS）
   - `.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js`（B2/B3/E 扩展）
   - `prototypes/22-vertical-slice/src/determinism.js`（宿主路径清洗）
   - `prototypes/22-vertical-slice/src/export-bundle.js`（verify/manifest 清洗接线）
   - `prototypes/22-vertical-slice/scripts/assert-a1-a12.js`（A3 透出 / A5 / A9 / A10）
   - `prototypes/22-vertical-slice/src/coverage-extract.js`（**新增**，R5 薄封装）+ `src/organize-cli.js`（1 处调用）
2. **修复后重出的包**（已就地覆盖主 run）：`out/run-2026-09-10T11-17-39-0aaa/bundle/analysis/` + `bundle/run-...-bundle.zip`
   - 悬空数：B=0，B2（数字 seq 引用 87 条）=0，B3=0；`bundle/` 内宿主路径 grep=0
   - 断言：A1–A12 全 PASS（`failCount=0`）
3. **反向/自证日志**：`out/_fix22-selftest/`（旧包 FAIL 日志、新包 PASS 日志、A5 合成用例、原版断言盲区证据）；旧包副本 `out/_fix22-prefix-bundle/`，旧 analysis/manifest/report 备份 `out/_fix22-prefix-*`。
4. 本报告：`prototypes/22-vertical-slice/FIX-REPORT.md`。

## 卡点与诚实声明

- **F5（视觉目视）未修**：需具视觉能力（或真人）的复核者补做截图目视抽样并回填 `review-checklist.md`；本修复子代理无视觉通道，不能代答。属下一「干净重跑/盲读」子代理职责。
- **A10 强杀点**：受 demo 脚本采集节奏限制，触发于「业务事件 ≥8」（30/84 行），未达「≥3 张 snap.mark」；判据已用「analysis 非空档」硬化，绝对值前移程度已如实标注。
- **A9 真人路径**：未执行，已明确标为机器口径。
- **R5 未做站点级跨 run rollup**：仅落地单 run 的 `runs:[{runId, role:'base'}]` 与 discovery/reportView；§2.11 的「多 run 补漏/五类转移」需第二轮采集，属 V1 实现期。
- 未重跑 22 完整主靶场（避免既修又判）；所有结论基于对现有主 run 的定向重出包与断言复跑。
