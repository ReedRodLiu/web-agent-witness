# Ticket 22 · 收尾修复报告 3（F-1 ～ F-5）

> 依据：`prototypes/22-vertical-slice/REVIEW-REPORT-round4.md`（终轮独立审查 · PASS WITH NOTES）
> 范围纪律：改动仅限 14 `build-evidence.js` + `assert-evidence-reachable.js`、22 `scripts/assert-a1-a12.js`；
> 未改写 01–21 其他原型，未写 ADR，未新开 Ticket，未重跑主靶场采集（只重建 bundle + 重跑断言）。
> 工作目录：`D:\development\网页采集` ｜ 日期：2026-09-10 ｜ 语言：简体中文

---

## 0. 结论速览

| 项 | 判定 | 一句话 |
|---|---|---|
| F-1（N-1）证据包补回 net 失败原因 | **成功** | 包内 `net.failed` seq56 恢复 `failureText:"net::ERR_ABORTED"`，全包可搜到 |
| F-2（S-1）断言扫描清单补齐 | **成功** | B2 数字 seq 引用总数 89→123，新覆盖 coverage/snapshots/index；反向用例 99999 → **FAIL** 并点名 |
| F-3（N-3）清理硬编码矛盾措辞 | **成功** | `body-digests` 说明改为数据驱动，rows=1 时不再声称「零行/未落任何 net.body」 |
| F-4（S-9）清理 stale 示例 seq | **成功** | 包内不再出现 `#159`；示例 seq 取自本 run 首个 page-states 行（974a=15、fe51=17） |
| F-5（S-2）A6 包内终态一致性 | **成功** | 正常包 `downloadStateMismatches=[]`；合成 finished→started → **FAIL** |

复核底线：**悬空仍 0、零明文仍 0、A1–A12 仍全 PASS**（A10 为独立实验 run，见 §6）。

---

## F-1 [N-1 · 必做] 证据包补回 net 失败原因

### 现象
raw seq56 为 `net.failed`，带 `failureText:"net::ERR_ABORTED"`；但包内 `evidence/network.ndjson` 同一行**没有**成败原因，全包 grep `ERR_ABORTED` **零命中**。外部只读包的 AI 只见一个无理由的 `net.failed`（终轮盲读亦独立抱怨「net.failed#56 无 error 文本」）。

### 根因
`build-evidence.js` 的 network 行构造只搬 `r.errorText`（第 278 行），而 capture 实际落盘字段名是 **`failureText`** → 字段名不匹配，raw 事实在包内静默丢失。

### 改动
`.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js`（network 行构造处，紧随 `errorText` 之后）新增：

```js
if (r.failureText) row.failureText = eng.redactText(r.failureText, 'netBody', `seq:${r.seq}.failureText`);
```

与 `errorText` 同策略：存在才搬、过既有 `netBody` 脱敏引擎；`net.request/response` 无此字段则自然跳过。

### 自证（重建 fe51、974a 两 run 的 bundle 后实测）

| run | raw seq56 `failureText` | 包内 seq56 `failureText` | 全包 grep `ERR_ABORTED` |
|---|---|---|---|
| 974a | `"net::ERR_ABORTED"` | `"net::ERR_ABORTED"` | 命中 `evidence/network.ndjson` |
| fe51 | `"net::ERR_ABORTED"` | `"net::ERR_ABORTED"` | 命中 `evidence/network.ndjson` |

包内 seq56 行（974a，截断）：

```json
{"seq":56,"ts":1789042610715,"kind":"net.failed","page":{"url":"http://127.0.0.1:2174/query"},"url":"http://127.0.0.1:2174/api/export?token=sha256%3A20967a6b&format=xlsx","failureText":"net::ERR_ABORTED","byActionSeq":54}
```

zip 层同步验证（解 zip 内 `analysis\evidence\network.ndjson`）：`ZIP-HAS-ERR_ABORTED` / `ZIP-HAS-failureText`。

### 是否成功
**成功。**

---

## F-2 [S-1 · 必做] 断言扫描清单补齐

### 现象
`assert-evidence-reachable.js` 的 B2（`checkTimelineSeqRefs`）只扫 `['flows.json','correlation.json','endpoints.json','pages.json']`；`coverage.json`、`snapshots.json` 的**数字 seq 引用完全不在扫描范围**。构造反例（把 `coverage.downloads[0].triggerSeq/requestSeq/seqs` 改成 9999/8888/7777-7778）断言仍 PASS。而 `coverage.downloads[].triggerSeq/requestSeq` 正是 D2 新增、盲读方判定「成功下载」的必经交叉引用。

### 根因
扫描文件清单写死为四份；且 `seqs[]` 这类数字数组键未纳入 `SEQ_ARRAY_KEY`。

### 改动
`.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js`：

1. `SEQ_ARRAY_KEY` 增补 `seqs` 键（覆盖 `coverage.downloads[].seqs[]`）：
   ```js
   const SEQ_ARRAY_KEY = /^(evidence|snaps|candidates|seqs)$/;
   ```
2. `checkTimelineSeqRefs` 增加形态示例豁免：节点带 `demo:true`（`evidence/index.json.shapes…demoRow`）不是真实引用，跳过。避免误伤 14 自己写的 demo 行、也避免人为塞假 seq。
3. B2/B3 调用处扫描清单扩为**全部六清单 + 顶层入口 + 证据包入口**：
   ```js
   const seqScanFiles = [
     'flows.json', 'correlation.json', 'endpoints.json', 'pages.json',
     'coverage.json', 'snapshots.json',
     'index.json', 'evidence/index.json',
   ];
   ```

新覆盖的引用载体：`coverage.discovery[].interactions[].seq`、`coverage.unmatchedInteractions[].seq`、`coverage.downloads[].triggerSeq/requestSeq/seqs[]`、`snapshots.groups[].repSeq/members[].seq`。

### 自证 · 正例（974a / fe51 重建后）

| run | B2 数字 seq 引用总数 | 包内解析不到 | 判定 |
|---|---|---|---|
| 974a | 89 → **123** | 0 | PASS |
| fe51 | 89 → **123** | 0 | PASS |

### 自证 · 反向用例（**关键**）

把 package 内 `coverage.json` 的 `downloads[0].triggerSeq` 改成不存在的 `99999`（仅改副本，不动真包）：

```
（改前正常包）
  [PASS] B2.timeline-seq-refs-reachable  数字 seq 引用总数=123，包内解析不到=0
  结论: PASS

（triggerSeq=99999 的合成副本）
  [FAIL] B2.timeline-seq-refs-reachable  数字 seq 引用总数=123，包内解析不到=1
  时间线数字 seq 悬空明细（前 10）:
    - coverage.json.downloads[0].triggerSeq → seq=99999（seq 在证据包任何 ndjson 中都不存在）
  结论: FAIL
```

补充 snapshots 反向用例（`groups[0].repSeq=99998`、`members[0].seq=99997`）：B2 **FAIL**，解析不到=2，分别点名 `snapshots.json.groups[0].repSeq` 与 `snapshots.json.groups[0].members[0].seq`。

改回原值后重新 PASS（上表正例即还原态）。前后日志均已保留（见 §5 产物路径）。

### 是否成功
**成功。** 目标达成：`coverage.downloads[].triggerSeq/requestSeq/seqs[]` 这类引用一旦指向包内不存在的 seq，断言必 FAIL 并点名。

---

## F-3 [N-3 · 必做] 清理包内硬编码矛盾措辞

### 现象
包内 `evidence/index.json` 同一声明里 `media['body-digests.ndjson'].rows = 1`，而 `required` 文本写「本样例 capture 期未落任何 net.body——…本站未命中」、`shapes.note` 写「本样例零真实 net.body 行」。与自身 `rows:1` 直接打架（本 run 确有 1 条真实 `net.body`，seq46 `/api/list` 响应 330B）。

### 根因
14 从 211e 样本硬编码的说明文字，未随本 run 实际数据走。

### 改动
`build-evidence.js`：

1. `media['body-digests.ndjson'].required`、`media['net-ws.ndjson'].required` 改为**中性、数据无关**措辞（「02 白名单 xhr/fetch 命中时落行…行形态见 shapes」），不再写死「本站未命中」「日志/推送通道」等样本结论。
2. 新增 `bodyDigestShapes`，由 `bodyDigests.length` 驱动：
   - `rows === 0`：保留形态示例（demo 行，带 `demo:true`），note 写「本 run 无 net.body 行」；
   - `rows > 0`：note 写「本 run 有 N 条真实 net.body 行…」，**不再**给 demo 行。
3. `shapes['body-digests.ndjson']` 指向该动态对象。

### 自证（重建后实测）

| run | `media.body-digests.rows` | `shapes.note` | 是否仍称「零行/未落任何」 |
|---|---|---|---|
| 974a | 1 | 本 run 有 1 条真实 net.body 行… | 否 |
| fe51 | 1 | 本 run 有 1 条真实 net.body 行… | 否 |

全包文本 grep `本样例` / `零真实` / `未落任何 net.body` / `本站未命中`：**NONE**（仅剩源码注释里对本修复的说明文字）。

### 是否成功
**成功。** `rows` 与措辞一致，rows=1 时不再声称「零行」。

---

## F-4 [S-9 · 必做] 清理 stale 示例 seq

### 现象
`evidence/index.json.navigation` 硬编码示例 `evidence/page-states.ndjson#159`（源自 baidu 样本），而本 run page-states 实际区间 [15,75]，`159` 不存在 → 越界 stale 文档。另 `generatedAtBasis`（index.json / verify-report.json / evidence/index.json）指向「run 根目录 manifest.json 的 organize 段」，该文件不在包内。

### 根因
navigation 示例 seq 写死；`generatedAtBasis` 文案由 22 `determinism.js` 注入，属说明性引用。

### 改动
`build-evidence.js`：

1. navigation 首条示例改为**本 run 实际数据驱动**：取本 run 第一条 `page-states` 行 seq（`examplePsSeq = pageStates.length ? pageStates[0].seq : null`），无快照时回退为无具体数字的 `<seq>` 占位。
2. 在 `evidence/index.json.note` 追加自包含澄清：「正文若提及采集现场的过程记录…均属说明性引用，本包内不含该等包外文件，也不构成可打开的包内路径」——**不**去改 22 `determinism.js`（超出本工单允许改动范围），仅就 14 自己的入口说明消除「包外可打开路径」错觉。

### 自证（重建后实测）

| run | 包内 `#159` | navigation[0] 示例 seq | 该 seq 在本 run 范围内 |
|---|---|---|---|
| 974a | 无 | `evidence/page-states.ndjson#15` | 是（page-states 区间 [15,75]） |
| fe51 | 无 | `evidence/page-states.ndjson#17` | 是 |

全包 grep `#159`：**none**。

### 是否成功
**成功。** 包内不再出现 `#159`；示例 seq 落在本 run 范围。

---

## F-5 [S-2 · 应做] A6 包内终态一致性

### 现象
22 `checkDownloadInBundle` 只查 `bundleRows >= rawDl.length` + `coverage.downloads>0` + evidencePack 串引用可解析；把包内 finished 行改成第二个 `started`（删 size/magic/follows），A6 bundle 检查仍 PASS（states=[started,started]）。

### 根因
A6 包内核查未校验「包内终态与 raw 一致 / started→finished 不得颠倒」。

### 改动
`prototypes/22-vertical-slice/scripts/assert-a1-a12.js` 的 `checkDownloadInBundle`（22 侧，不动 14 语义）：

- 新增 `downloadStateMismatches`；
- 按 `downloadId` 比对 raw 与包内状态序列：① 包内每个 downloadId 必须有行；② 终态须与 raw 一致（raw finished ⇒ 包内也须 finished）；③ 包内 `started` 不得晚于终态；
- `pass` 追加 `downloadStateMismatches.length === 0`；
- 导出 `checkDownloadInBundle` 以便定向自证。

### 自证

| 用例 | bundleStates | mismatches | pass |
|---|---|---|---|
| 974a 正常包 | `["started","finished"]` | `[]` | **true** |
| 合成反例（包内 finished→started） | `["started","started"]` | `[{"downloadId":"dl-56-mtvhs17j","reason":"终态不一致：raw=finished 包内=started","rawStates":["started","finished"],"bundleStates":["started","started"]}]` | **false** |
| fe51 正常包 | `["started","finished"]` | `[]` | **true** |

### 是否成功
**成功。**

---

## 5. 回归底线（重建 bundle 后）

### A1–A12（参数：`--skip-a10`，A10 见 §6）

| run | 汇总 | 硬断言 FAIL 数 | 放行 |
|---|---|---|---|
| 974a | A1=A2=A3=A4=A5=A6=A7=A8=A9=A11=A12=PASS，A10=N/A | 0 | 是 |
| fe51 | 同上 | 0 | 是 |

关键数值（两 run 一致）：A1 raw 14 文本/10 二进制、原值命中 0；A2 analysis 7 / bundle 27 文件、命中 0；A3 B 引用 51/悬空 0、B2 数字 seq 123/解析不到 0、H raw kind 22/缺失 0。

### 14 自包含断言（974a 全量）

```
[PASS] A.selfContained-true / A.entries-evidence / A.evidence-decl / A.evidence-index-exists
[PASS] B.double-write-reachable      引用总数=51，悬空=0
[PASS] B2.timeline-seq-refs-reachable 数字 seq 引用总数=123，包内解析不到=0
[PASS] B3.flows-action-counts-consistent 计数不符=0
[PASS] C.page-state-anchors / D.review-checklist-covers
[PASS] E.no-raw-pointers   实指 raw 路径命中=0，宿主绝对路径命中=0
[PASS] G.redaction-completeness  JWT/Bearer/sugsid 原值形态命中=0
[PASS] F.seq-index-consistent / H.raw-kind-coverage
结论: PASS
```

### 底线核对

- 悬空：B 串引用 0、B2 数字引用 0；
- 零明文：A1/A2 原值命中 0（含 JWT/Bearer/session cookie/api key）；
- 宿主路径：`E.no-raw-pointers` 0；
- `verify-report.json` 内 B2 detail 亦同步为「引用总数=123，解析不到=0」。

---

## 6. A10 独立实验说明

A10 为独立强杀 run，与本次 4 处出包/断言层修复无耦合。本轮跑 974a 全量断言时 A10 已跑通（runId `run-2026-09-10T12-37-24-3874`：organize exit 0、analysis 非空档 1/1/1、seal-repaired-crash、PASS）。fe51 回归用 `--skip-a10`（避免重复起采集）。

---

## 7. 产物路径

- 改动源码：
  - `.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js`（F-1/F-3/F-4）
  - `.scratch/v1-roadmap/prototypes/14-evidence-bundle/assert-evidence-reachable.js`（F-2）
  - `prototypes/22-vertical-slice/scripts/assert-a1-a12.js`（F-5）
- 重建后包：`out/run-2026-09-10T12-16-36-974a/bundle/`、`out/run-2026-09-10T11-57-14-fe51/bundle/`
- 回归 JSON：`out/_fix3-neg/a1-a12-run-2026-09-10T12-16-36-974a-final.json`、`out/_fix3-neg/a1-a12-run-2026-09-10T11-57-14-fe51-final.json`
- F-2 反向夹具：`out/_fix3-neg/neg-coverage`（triggerSeq=99999）、`out/_fix3-neg/neg-snap`（repSeq/member seq 越界）
- F-5 反向夹具：`out/_fix3-neg/neg-a6`（包内 finished→started）

---

## 8. 诚实声明 / 未做项

1. 未重跑主靶场采集；按工单「出包/断言层修复」口径，对既有 run（fe51、974a）重建 bundle + 重跑断言即为有效自证。
2. F-4 的 `generatedAtBasis` 文案源头在 22 `src/determinism.js`，**不在本工单允许改动范围**，故未改其文件；仅在 14 `evidence/index.json.note` 内加了一句自包含澄清。该文案为「说明性引用」（描述原始记录推导依据），按审查 §7.2 第 4 条可保留。
3. F-3 检查中发现的 `index.json.redaction.sourceNote` 仍含「09 样例」「工单22」等内部流程术语（审查 S-9 提到的轻度上下文外溢）。此为 14 刻意保留的**诚实标注**（B1 修复要求不回退为「未脱敏」字样消失），本次未改，如需中性化属另一议题。
4. 未触碰 F-5 之外的 22 A 系列语义；未新开 Ticket / ADR。
