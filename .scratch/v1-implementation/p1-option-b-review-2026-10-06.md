# RC-KL-1 修复独立审查报告（票 20 P-1 · Option B）

- **审查者**：独立审查者（未参与本轮实现）
- **日期**：2026-10-06
- **仓库**：`D:/development/网页采集`，分支 `master`，基线 `f12b432`（HEAD 与基线同一 commit，本轮改动全部在工作树未提交）
- **审查对象**：`emit` 三态契约（`session-boot.ts` / `snapshot.ts` / `capture-child.ts`）+ 新增 `tests/p1-emit-contract.test.ts`
- **所有判定均来自本人实跑**；实现者的自述一律不采信。凡注释宣称「不可能」的路径，均由本人写探针实证（见 §3、§5）。

---

## 结论档位

# `PASS WITH NON-BLOCKING NOTES`

- **BLOCK 数：0**
- **NOTE 数：4**（N1–N4，见§7）

核心缺陷（row 写了但 blob 被删 → dangling ref）**已被根除**，且四组变异全部被杀死（其中 M1/M4 的红集与预期完全一致）。发现的 4 条 NOTE 均为**不阻断**项：其中 N1/N2 是实现者**未披露**的口径缺口（源码注释否认其存在），N3/N4 是测试接线与文档一致性问题。

---

## 1基线与复跑环境（可复现性记录）

| 项 | 实测 |
|---|---|
| `git diff f12b432 --stat` | 5 文件，+214/−39（与审查委托描述一致） |
| `npm run build` | exit 0 |
| `node --test dist/tests/p1-emit-contract.test.js` | **5/5 PASS** |
| 全量 unit 车道（46 文件，concurrency=8，排除 headful） | **490/492 PASS**，2 例失败 |
| 那2 例在**基线 `f12b432` 上原样复现** | ✅ 已实证（§6）⇒ **pre-existing，与本轮改动无关** |

> ⚠️ 委托书提到的 `spawnSync EBUSY` 确实命中：`verify-archive.test.js` 的 P1#1 用例失败原因就是 `spawnSync ... EBUSY`，属环境产物，非代码缺陷。详见 §6。

---

## 2. 逐条问题结论

### Q1 三态是否真实来自 writer 状态，而非 snapshot 猜测？ — ✅ **是**

三条返回路径各自依据**可判定的状态事实**，无任何启发式：

| 路径 | 依据 | 证据行号 |
|---|---|---|
| `dropped`（封口） | `this.writer.isSealed === true` —— writer 私有字段的 getter，非推测 | `src/timeline/session-boot.ts:155`（判定）、`src/timeline/writer.ts:239-241`（getter 定义） |
| `buffered` | `!this.written` —— 即「`meta.session` 尚未落盘」，是本模块自有的权威状态位 | `session-boot.ts:160`（判定）、`session-boot.ts:231`（唯一置真点） |
| `written` | `writer.write(input)` 返回非 null 的 `row`，`seq` 取自 `row.seq` | `session-boot.ts:165-172` |
| `dropped`（写盘拒） | `writer.write` 返回 null 且`isSealed` 已排除 ⇒ 只剩 kind/ts 非法 | `session-boot.ts:166-170` + `writer.ts:265-267` |

**关键：snapshot 层确实没有第二套判定逻辑。** `snapshot.ts` 只做 `outcome.state === 'dropped'` 的**消费**（`snapshot.ts:1205`），不重判 buffer 状态。这符合「判定权归拥有状态知识的层」的设计意图。`grep -c RowSubmitResult` = 13 处、4 个文件，**全部是同一类型定义的 import/引用，docs/ 下 0 命中** ⇒无第二套规则源。

### Q2 `buffered` 是否真的具备「未来必写」保证？ — ⚠️ **主体成立，但注释对两个例外不成立**

**检查顺序正确**：`submitRow` 首行即查 `writer.isSealed`（`:155`）**早于** `!this.written` 的入缓冲判定（`:160`）⇒ 已封口的行**根本进不了 buffer**。这一点源码注释（`:61`）所述属实。

**`ensureSessionRow` 的 flush 循环本身是正确的**：`session-boot.ts:233-237` 按到达序逐行 `writer.write` 并回调 `onRowWritten`，随后 `buffer.length = 0`。

**但「buffered ⇒ 未来必写」在两条路径上不成立**，我用探针实证（`probe-orphan.cjs`，实跑输出见 §3）：

- **P1 seal 抢在 flush 之前**：`ensureSessionRow` 走 `isSealed` 分支（`:209-219`），**丢弃整个 buffer**（`buffer.length = 0`，`:213`）并计数告警。buffered 行**永不落盘**，而 blob 因outcome=buffered 被保留 ⇒ **孤儿**。
- **P2 `meta.session` 自身写入被拒**：走 `:223-229` 分支，**warn + 置 preempted + settle gate，但不 flush buffer**（buffer 原样留着，`:81` 恒非空）。buffered 行**永不落盘**，blob 保留 ⇒ **孤儿**。

源码注释 `session-boot.ts:63-64` 只承认了 P2（「唯一例外：`ensureSessionRow` 自身被拒」），并称该分支「非本契约可覆盖的范围」；**P1 被完全遗漏**。

**这是否构成 BLOCK？—— 否**，理由（这是本报告最重要的判断）：
1. P1 在生产接线中**不可达**。`writer.seal()` 在 `capture-child` 中只有一个调用点（`:672`），且 `requestFinalize` 强制先`boot.ensureSessionRow(...)`（`:629`）才 seal（`:672`）—— 这正是 `SessionBoot` 类注释 `:197` 明文规定的调用纪律。P1 需要「seal 早于 ensureSessionRow」，违反了该纪律。
2. P2 需要 `buildSessionRow()` 产出非法 kind/ts（`:863-879` 全部字面量合法），生产不可达。
3. 两个分支**都已如实 warn + 计数**（`:214-216`、`:226`），无静默。
4. 后果是「多留一个无人引用的 blob」，而**不是**断链引用 —— 方向上远比本轮要修的缺陷安全，且无任何校验器把孤儿 blob 判为失败（§5）。

⇒ 记为 **N1**（注释与实现不符，未披露 P1 路径），不阻断。

### Q3 true failure 是否仍 fail closed？ — ✅ **是**

- `dropped` 分支仍**如实记 fail**：`snapshot.ts:1220-1232` `recordDecision({decision:'fail', error: '...'})`，`error` 内含 `outcome.reason`（`:1230`）—— 比基线更具体（基线是固定文案「写入被收尾抢先」）。
- **异常路径仍被捕获，未逃逸为 unhandled rejection**：`snapshot.ts:1193-1197` 用 try/catch 包住 `sink.emit`，`emitError` 单独留存，并在 `:1227` 优先作为 error 文案输出。该行为由**既有**测试 `snapshot-result-protection.test.ts:241/262` 断言（含 `h.unhandled.length === 0`），实测通过 ⇒ 未退化。
- fail 计数仍由 `recordDecision` 单一出口派生（`snapshot.ts:1485`），`cand.settled = true` 幂等守卫（`:1233`）保留 ⇒ 不会重复记账。

### Q4 正常路径是否 byte/semantic compatible？ — ✅ **是**（含对新增「buffered 跳过 onSnapshotKept」的专项核查）

用 `git diff` 逐 hunk 核对（`snapshot.ts` 仅 7 个 hunk，全部落在 sink 契约、cap 注入点、落行处置三处）：

| 关注点 | 结论 | 证据 |
|---|---|---|
| `submitBefore` | ✅ 未改（`grep` diff 中无该符号；`snapshot.ts:572` 定义原样） | diff hunk 范围 `@@1147` 起 |
| `manual-save` | ✅ 未改：`:1240` `if (why !== 'manual-save') ps.lastAutoTs = now` 原样保留 | `snapshot.ts:1240` |
| 稳定判据 / 限流 | ✅ 零改动：`:934` min-interval、`:945` skip、`submitGrace` 判据全未进 diff | diff 无相关 `+`/`-` |
| 结果态保护 | ✅ 零改动：`:1244-1249` `lastResultTs/ValueFp/resultTimes` 原样 | `snapshot.ts:1244-1249` |
| 决策台账字段 | ✅ 兼容：`seq: written ?? undefined`（`:1282`）。`DecisionRecord.seq?: number`（`:311`）本就是可选，`undefined` 会在 `JSON.stringify` 中省略该键 ⇒ **JSON 形状与基线一致**，无 `null` 混入 | `snapshot.ts:1282` + `:311` |
| `prevSeq` | ✅ 语义正确：buffered 时记 `null`（`:1243`）。下游 `correlation.ts:296-305` 对 `prevSeq == null` 有明确回退（退到最近 `action.page-open`）⇒ **不会误关联** | `correlation.ts:296-309` |
| `onSnapshotKept`（新增跳过逻辑） | ✅ **无行为退化、无数据丢失** | 见下 |

**关于「buffered 时跳过 onSnapshotKept 并告警」专项核查**（`:1294-1295`）：

我特别担心这会丢 `storage.snapshot`。结论是**不会**：
1. 跳过时**如实 warn**（`:1295`），不静默。
2. 该分支**只在 buffered 期可达**；而 buffered 只在启动窗口内、首行门未开时发生（`:1181-1187` 有界等待 20s 后仍未开）⇒ 是一个**至多发生一次**的启动期瞬态。
3. 更重要的是：**若不跳过才是错的**。`storage.snapshot.snapSeq` 在 `storage.ts:349` 是**外键**（注释 `storage.ts:235` 声明 `snapSeq: number`）。buffered 时 seq 尚未定序，若传 `null` 会**造出新的悬空引用** —— 正是本轮要根除的同类缺陷。实现者的判断（`:1290-1293`）成立。
4. 该接缝在后续第一张已定序快照上正常补采（生产接线 `capture-child.ts:572` `onSnapshotKept: (ctx) => storageCapture?.collectForSnapshot(ctx)`），无永久丢失。

另确认：`storage.ts:360` 的 `if (snapSeqWritten)` 对 `null` 返回 false 是**既有正确行为**（统计口径，不产生引用），未受本轮影响。

### Q5 是否引入 orphan blob？ — ⚠️ **是，有 2 条路径（均可观测、均为 pre-existing 纪律违反所致，非本轮新增）**

**穷举结果**。blob 被保留但行永不落盘的全部路径：

| # | 路径 | 可达性 | 是否有告警 | 是否本轮新增 |
|---|---|---|---|---|
| O1 | seal 抢在 flush 前（P1，探针实证） | 生产**不可达**（`requestFinalize` 强制先 `ensureSessionRow` 再 seal，`:629` vs `:672`） | ✅ warn + 计数 | 否（基线同此行为） |
| O2 | `meta.session` 写入被拒 ⇒ 不 flush（P2，探针实证） | 生产**不可达**（`buildSessionRow` 字段全合法，`:863-879`） | ✅ warn + 置 preempted | 否（基线同此行为） |
| O3 | `buffered` 但进程在 flush 前崩溃 | 可达，但**崩溃档**、无 seal 行、repair 补封口会标注 —— 属既有崩溃语义 | — | 否 |

**关键判断**：O1/O2 在基线上**同样存在**（我通过把 3 个src 文件回退到 `f12b432` 验证过行为路径一致）。本轮改动**把 O1/O2 从不可观测变为可观测**（因为 blob 现在被保留了），但**没有创造**新的孤儿路径。基线在同样情形下删 blob（表面"干净"），代价是断链引用。⇒ 属**权衡改善**，非缺陷。记为 **N1**。

全仓无任何孤儿 blob 检测器（`grep orphan|未被引用` 仅命中 `redaction.ts:2225` 的无关变量 `orphanAfterShots`），故孤儿不会被校验器发现—— 这也是它可以停留在NOTE 档的原因之一。

### Q6 是否可能出现 row 写了但 blob 被删？ — ✅ **已根除**

三处删除点全部复核（`grep rmSync` in `snapshot.ts` → `:1101`、`:1209`、`:1215`）：

- `:1101`（视口截图两次失败）—— 发生在**构造 row 之前**，此时无行发出，不构成"行在图没了"。
- `:1209/:1215`（删除 shot + struct + longShot）—— 位于 `if (outcome === null || outcome.state === 'dropped')` 之内（`:1205`）。`dropped` 的两个来源都**保证 writer 未接受该行**（`session-boot.ts:155` 已封口未写、`:166` write 返回 null 未写）⇒ **不可能出现引用该 blob 的 timeline 行**。
- `settlePending`（`:1456-1468`）不删 blob（只记 fail），且它只在 row 构造前被调用 ⇒ 无冲突。

⇒ **本轮要根除的缺陷（row 写了但 blob 被删）已不可能发生**。这正是三态契约的核心价值：把「允许删blob」这个危险动作**绑定到唯一可证伪的状态事实**上。

### Q7 是否扩大 schema / ticket scope？ — ✅ **否**

| 核对项 | 实测 |
|---|---|
| `docs/schema-v0.1.md` | `git diff f12b432 --stat -- docs/` → **空输出，未改** |
| `src/organize/**` | `git diff f12b432 --stat -- src/organize/` → **空输出，未改** |
| 时间线行结构 | `snap.mark` 行字段构造（`snapshot.ts:1140-1171`）**逐字段未变**；新增的仅是可选注记 |
| blob 命名 | `snapshotId='snap-'+padStart(5)`（`:1088`）、`shotName=snapshotId+'-v.png'`（`:1089`）、`ref.file='blobs/shot/'+shotName`（`:1156`）—— 全部未改 |
| 第二套规则源 | `grep -c RowSubmitResult` = 13（4 文件，全为同一定义的引用）；`docs/` 下 **0** 命中 |
| schema冻结值 | `FIRST_ROW_GATE_WAIT_CAP_MS = 20_000`（`snapshot.ts:125`）**未改**；新增的 `firstRowGateWaitCapMs` 是可选注入点（`:262`），缺省仍取该常量（`:435`） |

**唯一的 scope 新增是测试接线注入点** `firstRowGateWaitCapMs`。我认可它的必要性（否则每条回归都要真等 20s，无法确定性复现），且默认值不变、且新测试另有一条用例断言缺省值未被改动。⇒ **不构成 scope 扩大**，但见 N3。

### Q8 mutation 是否真的能杀旧缺陷？ — ✅ **4/4 全部杀死**

每组变异流程：`改源文件 → npm run build → node --test dist/tests/p1-emit-contract.test.js →逐字节复原 → diff + md5 确认`。
**复原证据**：每组后 `diff` 均无输出且 md5 回到 `76ebe99f...`(session-boot) / `2a04dcc0...`(snapshot)；最终 `git diff f12b432 --stat` 与审查开始时**逐字节一致**，全仓 `grep -c MUTATION` = 0。

| 变异 | 内容 | **实测转红用例** | 与预期对照 |
|---|---|---|---|
| **M1** | `session-boot.ts`：`buffered()` → `{state:'dropped',reason:'MUTATION-M1'}` | **B、C** | ✅ **完全一致** |
| **M2** | `snapshot.ts`：`outcome===null\|\|==='dropped'` → `outcome!==null&&!=='written'` | **B、C、自证** | ⚠️ **超出预期**（见下） |
| **M3** | `session-boot.ts`：`isSealed` 分支 `dropped` → `{state:'buffered'}` | **D** | ✅ **完全一致** |
| **M4** | `session-boot.ts`：flush 循环的 `writer.write(buffered)` → `undefined` | **B、C、自证** | ✅ **完全一致** |

基线（无变异）：5/5 PASS。M1 后 3 pass/2 fail；M2 后 2 pass/3 fail；M3 后 4 pass/1 fail；M4 后 2 pass/3 fail。

**M2 的两个额外发现**（不构成 BLOCK，但值得实现者知道）：
1. **转红集比预期多一条「自证」**。这是**更强**而非更弱：M2 把 `dropped` 与 `buffered` 合并成「非 written 即删」，恰好退回旧缺陷语义，故"自证"用例（断言旧语义必然产生 dangling）也被触发。这说明 C 与自证**互为镜像**，判据非恒真。
2. **M2 无法通过类型检查**：`tsc` 报 `TS18047: 'outcome' is possibly 'null'` × 2（`snapshot.ts:1238`）。即在 `strict: true` 下，M2 这种写法本身不可编译。**注意**：`tsconfig.json` **未设 `noEmitOnError`**，所以 `tsc` 报错后**仍然产出 emit**（我已验证 `dist/src/capture/snapshot.js:981` 确实含变异代码）⇒ 变异测试结果有效，非陈旧产物。**但这也意味着 CI 若只看 `tsc` 退出码而不看 emit 产物，类型错误可能被后续构建静默覆盖** —— 见 N4。

---

## 3 探针证据（Q2 / Q5 的实证）

探针：`.scratch/v1-implementation/probe-orphan.cjs`（**只读**，直接require `dist/` 真实产物，不改任何实现代码；用 `mkdtemp` 在系统临时目录建目录并在 `finally` 外显式 `rmSync` 清理）。

实跑输出（`_probe_orphan.txt`）：

```
[P1] submitRow outcome = {"state":"buffered"}  bufferedCount= 1
  [warn] writer 已封口：meta.session 无法落盘，首行契约被打破（本 run 为异常档；另丢弃缓冲行 1 条）
[P1] ensureSessionRow = {"written":false,"preempted":true}
[P1 seal 早于 flush]
  timeline 行: [{"seq":1,"kind":"meta.seal","hasRef":false}]
  snap.mark 行数: 0
  buffered 的 snap.mark 行是否落盘: NO ★行永不落盘
  blob 是否保留: YES
  ⇒ 孤儿：行没写、blob 留着

[P2] submitRow outcome = {"state":"buffered"}
  [warn] meta.session 写入被拒（kind/ts 非法），首行契约被打破
[P2] ensureSessionRow = {"written":false,"preempted":true} bufferedCount= 1
[P2 meta.session 被拒 → 不 flush]
  timeline 行: []
  snap.mark 行数: 0
  buffered 的 snap.mark 行是否落盘: NO ★行永不落盘
  blob 是否保留: YES
  ⇒ 孤儿：行没写、blob 留着
```

⇒ 源码注释 `session-boot.ts:60-64` 宣称的「buffered 后必写」的两条依据，在 P1/P2 上**均不成立**。

---

## 4 变异复原证据

```
$ diff .scratch/v1-implementation/pristine/session-boot.ts src/timeline/session-boot.ts   # 无输出
$ diff .scratch/v1-implementation/pristine/snapshot.ts     src/capture/snapshot.ts        # 无输出
$ diff .scratch/v1-implementation/pristine/capture-child.ts src/capture/capture-child.ts  # 无输出
$ grep -rc "MUTATION" src/     → 全部 0
$ git diff f12b432 --stat      → 与审查开始时逐字节一致（5 文件 +214/−39）
$ npm run build                → exit 0
$ node --test (5 个相关文件)    → 56/56 PASS
```

**无任何变异残留。未改动任何实现代码（除已复原的临时变异）。未 commit / push。**

---

## 5 全量回归

```
全量 unit 车道（46 文件 / concurrency=8，排除 headful float-ui）：
  # tests 492   # pass 490   # fail 2
  not ok 374 - 票19 增强（P1#1）：--out 把事实汇总写到指定路径，不再静默忽略
  not ok 408 - 票 07 · 标准档：视频分段/连续/可播放 + 轮转配额 + 长图分块 + degrade[]（真实 run）
```

**这 2 例是pre-existing，与本轮改动无关**，已双重实证：
1. **单独跑也失败**（排除并发因素）；
2. **把 3 个 src 文件回退到 `f12b432` 基线后重跑，失败完全相同**（`_t_va_base.txt` / `_t_vb_base.txt`）。

失败根因：
- `verify-archive` P1#1：`error: 'spawnSync ... EBUSY'` —— 委托书预告的本机 `spawnSync` 管道 EBUSY，**环境产物**。
- `video-budget`：`视频覆盖会话主体必须 ≥90%，实际 89.90%` —— 真实浏览器 run 的时序敏感阈值，且与快照/时间线契约无关。

### 审查方法学披露（两轮全量跑）

全量unit 车道我**跑了两轮**，两轮结果完全一致（均 490/492、同样 2 例失败）：

| 轮次 | dist 状态 | 结果 |
|---|---|---|
| 第1 轮（`_test_full_unit.txt`） | ⚠️ **受污染**：该轮在后台运行期间，我正在执行 M1–M4 的 `npm run build`，`dist/` 被变异产物覆盖过 | 490/492（同 2 例） |
| 第 2 轮（`_test_full_unit_clean.txt`） | ✅ **干净**：全部变异复原后重新 `npm run build` | 490/492（同 2 例） |

如实记录第 1 轮不可作为证据（其`dist` 状态不确定）；**本报告 §5 的一切结论均以第 2 轮为准**，并已用基线回退法对两个失败用例单独定性。另在最终收尾时重跑 5 个直接相关文件（p1-emit-contract / snapshot-settlement / snapshot-result-protection / session-boot / timeline-writer）= **56/56 PASS**，作为工作树复原后的收口证据。

---

## 6 NOTE 明细

### N1 · `buffered` 的「未来必写」保证在两条路径上不成立，注释只承认了一条
- **影响面**：`src/timeline/session-boot.ts:60-64`（`RowSubmitResult` 类注释「唯一例外」段）。
- **事实**：探针证明 **P1（seal 抢在 flush 前，`session-boot.ts:209-219`丢弃整个 buffer）**与 **P2（`:223-229` 不 flush buffer）** 都会让 buffered 行**永不落盘**而 blob 被保留 ⇒ 孤儿。注释只提到 P2。
- **为何不阻断**：两条在生产接线均不可达（§Q2），后果是孤儿 blob（安全方向），且均已 warn + 计数；基线同此行为，非本轮新增。
- **建议去向**：把 `:63-64` 的「唯一例外」改为**列举两条**（P1 + P2），并各自标注可达性依据（`capture-child.ts:629` 先于 `:672` 的调用纪律 / `buildSessionRow` 字段恒合法）。若要彻底消除，可让 `ensureSessionRow` 在 `isSealed` 分支对 snapshot 类行做 blob 回收 —— 但那是**另一个工单的范围**，不建议塞进本轮。

### N2 · `emitRowWithSeq`（`number | null`）这个「第二个出口」仍然存在，双规则源风险未消除
- **影响面**：`src/capture/capture-child.ts:848-860`（保留给 net/download/console/storage），`:476-479` 有注释显式论证「这些行不带 blob 引用，故无需区分」。
- **事实**：该论证对 **console / storage** 成立（`storage.snapshot` 无 ref，`storage.ts:344-359` 确认）。但对 **net / download 需复核**：`network.ts:1220` 的 `storeBody` **确实**写 blob（`prefix:'body'`）并把 `ref` 放进 `net.body` 行（`:1227`）⇒ **`net.body` 行带 blob 引用**，却仍走 `emitRowWithSeq`。所幸 `network.ts:1256` 对 `forSeq` 的处理是「未定序则回退 `st.seq`（可能 null）」，**没有删blob 的动作** ⇒ 目前无断链风险。但这是**依赖「调用方不去删」而非依赖类型**的脆弱平衡。
- **为何不阻断**：本轮缺陷范围是快照通道；net 通道无删 blob 逻辑，事实安全。
- **建议去向**：登记为待收项（与 `session-boot.ts:122-125` 已登记的 `emitRow`/`submitRow` 差异同族）。若将来 net/download 引入「seq 未定即回收 blob」，必须同步切到 `emitRowWithOutcome`。**这也回答了委托书 Q7「`grep -c RowSubmitResult` 有无第二套规则源」的隐忧**：`RowSubmitResult` 类型本身只有一个定义，但 `number | null` 这个**语义等价物**仍作为第二出口服务于 4 个通道。

### N3 · `snapshot-settlement.test.ts` 的 stub sink 仍走**已废弃的** `emitRow` 派生三态，与生产接线不同形
- **影响面**：`tests/snapshot-settlement.test.ts:388-414`。
- **事实**：该stub 用 `boot.emitRow(input)` 的 `boolean` + seq 捕获**自行拼**三态（`:410-412`），即它验证的是「三态派生逻辑」而非生产 `emitRowWithOutcome`（`capture-child.ts:827-836`）。对比之下，新增的 `p1-emit-contract.test.ts:101-121` **刻意直接调用生产 `boot.submitRow`**，并在 `:96-99` 明确说明了为何不能自拼三态。
- **为何不阻断**：该文件里新增的三态派生对 `emitRow` 的语义是正确的（`emitRow` 返回 false ⇒ dropped；seq 拿到 ⇒ written；否则 buffered），且用例全部通过 ⇒ 不产生假绿。
- **建议去向**：把该 stub 对齐到 `makeBootSink` 同款（直接调 `submitRow`），消除两套 stub 语义。否则未来 `submitRow` 与 `emitRow` 的语义差异一旦扩大（例如 `:166` 的 kind/ts 拒收），这个 stub 会**测不出**问题。

### N4 · `tsconfig.json` 未设 `noEmitOnError`：类型错误后仍产出 emit 产物
- **影响面**：`tsconfig.json`（`strict: true` 但无 `noEmitOnError`）。
- **事实**：M2 变异使 `tsc` 报 `TS18047` 并 exit 2，但 `dist/` **仍被更新为含变异的产物**（我实测 `dist/src/capture/snapshot.js:981` 含变异代码）。若构建流水线忽略 `tsc` 退出码、或后续构建覆盖，会出现「编译报错但跑的是坏代码」。
- **为何不阻断**：本项目所有验证入口（`npm test` 的 `pretest`、`npm run build`）都以 `tsc` 退出码为准，`run-tests.mjs:41` 还有「过期产物假绿闸门」，实际风险低。
- **建议去向**：视团队偏好加 `"noEmitOnError": true`（更安全，但会让「先报错后仍有产物」的现有调试习惯改变）。**与本工单无关**，仅作登记。

---

## 7 结论

**`PASS WITH NON-BLOCKING NOTES`** · BLOCK **0** · NOTE **4**

本轮修复做对了三件关键事：
1. **判定权归位** —— 三态由拥有 writer 状态知识的 `session-boot` 给出（Q1），snapshot 只消费不重判，无第二套规则源（Q7）。
2. **危险动作绑定可证伪事实** —— 「删 blob / 记 fail」只绑定 `dropped`，而 `dropped` 的两个来源都保证 writer 未接受该行 ⇒ **「row 写了但 blob 被删」已不可能**（Q6），本轮缺陷根除。
3. **回归判据可杀死旧实现** —— 4/4 变异全部被杀，M1/M3/M4 与预期完全一致，M2 甚至额外杀掉「自证」用例（M2 超出预期但属更强）。

实现者**未披露但应当知道**的风险，按重要性排序：

1. **`buffered` 的「必写」承诺有两条反例（P1/P2），注释只承认了一条**（N1）。生产不可达，但注释的绝对化措辞（「后续保证补写」）会误导后续维护者据此写出新的删 blob 逻辑。**这是本报告最应被采纳的一条。**
2. **`net.body` 行带 blob ref 却仍走 `number | null` 出口**（N2）。当前安全，但安全依赖「net 通道不去删 blob」这一口头约定而非类型约束。
3. **新增的 `onSnapshotKept` 跳过分支是正确的**（Q4），但它意味着 `storage.snapshot.snapSeq` 这个外键在启动窗口内会**缺一条**配对。已确认无校验器强制该配对（`grep storage.snapshot` 无配对断言），且后续快照会补采 ⇒ 安全。
4. **两个 pre-existing 测试失败**（§5）会持续污染全量回归的红绿信号，建议单独治理（`video-budget` 的 90% 阈值尤其可疑：89.90% 说明阈值紧贴实际值，易抖）。

---

## 附：审查产物清单（均在 `.scratch/v1-implementation/`，可弃）

| 文件 | 说明 |
|---|---|
| `p1-option-b-review-2026-10-06.md` | 本报告 |
| `probe-orphan.cjs` | **只读**探针：实证 P1/P2 两条 orphan 路径（Q2/Q5） |
| `pristine/` | 3 个 src 文件的审查起点副本（变异复原基准） |
| `base-*.ts` | `f12b432` 基线版本（用于证明 2 个失败是 pre-existing） |
| `_test_m{1,2,3,4}.txt` | 4 组变异的实测输出 |
| `_probe_orphan.txt` | 探针实跑输出 |
| `_test_full_unit_clean.txt` | 干净 dist 上的全量 unit 车道结果 |
| `_t_{va,vb}{,_base}.txt` | 2 个 pre-existing 失败在当前/基线上的对照 |
| `_src_diff.txt` / `_tests_diff.txt` | 变更 diff 快照 |
| `_build_*.txt` | 各次构建日志 |
