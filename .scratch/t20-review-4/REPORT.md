# 票 20 · 第四轮独立复审报告（A 复审 + B T17 门禁重跑）

> 角色：**第四轮独立子代理**，未参与本批任何改动实现。
> 工作目录：`D:/development/网页采集`（Windows + Git Bash）。
> 基线：`a9bbdbd`（已推送）。工作树为**未提交**改动，全程只读复审（唯一「改动」= 临时变异，均**已复原并核验哈希**）。
> 干净 TEMP：`D:/wb-gate3`（测试）/ `D:/wb-gate4`、`D:/wb-gate5`、`D:/wb-gate6`（§2-F1 双口径）/ `D:/wb-gate7`（crash-drill 独占）。
> 报告目录：`.scratch/t20-review-4/`；日志：`.scratch/t20-review-4/logs/`。

---

## 0. 结论速览

| 项 | 结论 | 一句话理由 |
|---|---|---|
| **A1 · T3 计数口径修正** | **PASS** | `correlationLinks` 实测只含正向；反向完整单列于 `reverseSignals`/T3b 且不进 T3 计数；`reqSeq=`/`snapSeq=` 指向正确字段、`evidence=` 保留；变异改回合并计数后 **2 条用例真实 FAIL**（expected 3/actual 7；expected 0/actual 2），复原后 6/6 PASS。 |
| **A2 · P-1 首行门修复** | **PASS WITH NON-BLOCKING NOTES** | 正常路径正不变式成立（真机 18 run 零断链、零台账矛盾；等价修复前态 6 run 中 2 run 命中 4 处断链）；缺省路径逐字等价；不加重挂起。**唯一非阻塞缺陷**：`FIRST_ROW_GATE_WAIT_CAP_MS` 超时路径会**重建**断链引用，与源码注释「档案仍自洽，不会产生断链引用」相反（已直接实证）。 |
| **B · T17 RELEASE GATE（P-1 之后）** | **PASS WITH NOTES** | 八类门禁逐类重跑：Architecture/Policy/Security/Dynamic maps/Consumer/Target URL 全 PASS；Tests 车道 459/462 + 5/5，**3 处失败全部已在案**（R1-5 假 RED、verify-archive EBUSY、video-budget R1-4 族）；P-1 改动**落在 T17 原证据面内**（Tests/Security），重跑足以覆盖。 |

---

## A1 · T3 计数口径修正（`src/verify/verify-sample.ts` + `tests/verify-sample.test.ts`）

### A1-1 归类核对（逐键确认）

`src/verify/verify-sample.ts:82-87`：

```ts
for (const key of ['forward', 'links', 'entries', 'correlations']) {   // → forwardRaw
  if (Array.isArray(doc[key])) forwardRaw.push(...(doc[key] as unknown[]));
}
if (Array.isArray(doc['reverse'])) reverseRaw.push(...(doc['reverse'] as unknown[]));  // → reverseRaw
if (forwardRaw.length === 0 && reverseRaw.length === 0 && Array.isArray(doc)) forwardRaw.push(...(doc as unknown[]));
```

| 键 | 归类 | 生产是否出现 | 裁定 |
|---|---|---|---|
| `forward`（生产正向归因，`src/organize/correlation.ts:263-280`） | **正向** | ✅ 真实产物用 |
| `reverse`（反向信号源分类，`correlation.ts:284-334`） | **反向** | ✅ 真实产物用 |
| `links` / `entries` / `correlations` | 正向（兼容） | ❌ 生产 0 次（`verify-sample.ts` 是唯一引用点） | 见 A1-5 |
| 顶层裸数组 | 正向（兼容） | ❌ 生产 0 次（生产恒为对象） | 见 A1-5 |
| `chains`（`correlation.ts:339-371`） | **不采**（N-7 已登记待议） | ✅ 生产有 | 与本轮口径一致（反向亦不进 T3） |

定位 seq（`verify-sample.ts:122,127`）：正向 `['reqSeq','seq','snapSeq']` → 命中 `ForwardEntry.reqSeq`；反向 `['snapSeq','seq','reqSeq']` → 命中 `ReverseEntry.snapSeq`。与生产接口逐字吻合。
反向「信号源分类」读 `cls`（`verify-sample.ts:115`），与 `ReverseEntry.cls`（`correlation.ts:129`）一致——**不冒充 `basis`**。

`buildSampleManifest` 出口（`verify-sample.ts:207-208`）：`const { forward: correlationLinks, reverse: reverseSignals } = ...` ⇒ **`correlationLinks` 严格 = forward**，反向只进 `reverseSignals`。✅

### A1-2 真实产物复跑（3 个 run，非合成）

```
$ export TEMP=D:/wb-gate3; npm run verify:sample -- <abs runDir>
```

| run | `correlation.json` 原始计数 | T3（正向） | T3b（反向） | 自洽？ |
|---|---|---|---|---|
| `.scratch/t20-rehearsal/out/run-2026-09-25T142730-a8a7` | forward=6, reverse=0 | **6** | **0** | ✅ |
| `.scratch/t20-rehearsal/out2/run-2026-09-25T142908-c6bd` | forward=6, reverse=1 | **6** | **1** | ✅ |
| `.scratch/t20-rehearsal/out3/run-2026-09-25T145433-0273` | forward=0, reverse=2 | **0** | **2** | ✅（旧口径会误报「实际 2 条」） |
| `.scratch/t20-review-4/rawreadonly/run-rro-01`（本轮自查自采新 run） | — | **0** | **1** | ✅ |

### A1-3 渲染标签与 evidence（对照产物原文，c6bd）

```
## T3 关联链路抽验（正向链路；阈值 ≥3 条真实链路，仅正向计）— 实际 6 条
- reqSeq=3 basis=last-of-many evidence=[3,10,8,9]
- reqSeq=15 basis=last-of-many evidence=[15,22,8,9,10,11,12,13]
...
## T3b 反向信号源分类（src，供交叉核对，不计入 T3 条数）— 实际 1 条
- snapSeq=62 basis=— src=multi:2 evidence=[62,32,41]
```

对照 `analysis/correlation.json`：`forward[0].reqSeq=3`、`reverse[0].snapSeq=62`、`reverse[0].cls=multi:2` ⇒ **标签指向正确字段**；`evidenceSeqs` 与产物 `evidence` 数组逐一相等（`[3,10,8,9]` / `[62,32,41]`）⇒ **`evidence=` 保留且不丢**。
落盘侧 `correlation.sample.json` 顶层键 = `['forwardLinks','reverseSignals']`，两类信息都不丢。✅

### A1-4 变异自证（亲手复现）

**变异 A1**：把计数改回「正向+反向」（`src/verify/verify-sample.ts`）：
```ts
const { forward: __fwdM, reverse: reverseSignals } = collectCorrelationCandidates(correlation);
const correlationLinks = [...__fwdM, ...reverseSignals]; // MUTATION-A1
```
→ `npx tsc` → `node --test dist/tests/verify-sample.test.js`：

```
ok 1 - 完整 run：T1–T5 抽样清单均产出（计数达阈值），并落盘 verification/samples/
ok 2 - 截图抽样覆盖起始页 / 重要态 / 末屏 角色
ok 3 - 缺 correlation.json / coverage.json：不崩溃，对应清单为空（只出事实）
not ok 4 - T3 计数只计正向候选：forward=M / reverse=K 分开计数，反向不抬高 T3
ok 5 - T3/T3b 两节恒渲染：为 0 时也如实写 0，不省略该节
not ok 6 - T3/T3b 两节恒渲染：仅反向非空时 T3 仍写 0
# tests 6 / # pass 4 / # fail 2
   expected: 3        actual: 7          ← M=3, K=4，合并成 7
   expected: 0        actual: 2          ← 仅反向 2 条时 T3 被抬高成 2
```
→ **真实 FAIL，回归锁非真空**。复原（`cp .orig`）→ `sha256 = b03eba8a…`（与基线一致）→ **6/6 PASS**。

### A1-5 是否引入「为通过而放宽」

- `links`/`entries`/`correlations` + 顶层裸数组：**生产形态中出现 0 次**（`correlation.json` 顶层键实测恒为 `v,kind,schema,runId,generatedAt,rawCompletedAt,params,forward,reverse,chains,summary`）。它们是**历史/合成 fixture 形态**的兼容面，**比生产宽**，但**不会在生产上匹配**，也不会掩盖缺口。裁定：**非放宽**（与 review-2 §2.3 一致），但属**未被任何当前用例覆盖的兼容分支**（`tests/verify-sample.test.ts` 默认夹具用 `{links:[…]}`，裸数组分支无用例）——低优先登记项，非阻塞。
- 唯一「语义可能不成立」的点：若某日生产新增 `correlations` 键，它会被当**正向**计入（当前无此风险，已如实登记在代码注释）。

**A1 结论：PASS。**

---

## A2 · P-1 首行门修复（五问逐条）

### A2-1 正不变式：时间线每条 `snap.mark` 引用的文件必须存在 —— **成立（正常路径）**

**（a）确定性单元证据**（`tests/snapshot-settlement.test.js:411-500`）
```
ok 11 - 票20 P-1 正向：首行门缓冲期的 snap.mark 必须与其引用文件一一对应（行在、图也在）
ok 12 - 票20 P-1 反向 fixture：去掉首行门等待时校验器必须真实 FAIL（证明校验非恒真）
# pass 12 / # fail 0   —— 连续 15 次复跑全部 12/12（见 A2-5，非 flake）
```

**（b）独立探针**（自研 `.scratch/t20-review-4/probe-p1-order.cjs`，只读用 `dist/`）：
```
$ node probe-p1-order.cjs gate 3      → TALLY danglingRuns=0/3 ; [sink.emit] returned seq=2
$ node probe-p1-order.cjs nogate 6    → TALLY danglingRuns=6/6 ; dangling=[{seq:2,file:blobs/shot/snap-00001-v.png}]
```

**（c）真机（真实站 `https://www.saucedemo.com/`，自研 runner `.scratch/t20-review-4/a2-run.mjs`）**

| 变体 | 次数 | 断链引用 | 命中 run | `snap.mark` 行 | kept | 台账矛盾 | 启动窗口 |
|---|---|---|---|---|---|---|---|
| **修复态** `fixpost` | 6 | **0** | **0/6** | 4 | 4 | 0 | 882–1736 ms |
| **修复态** `fixpost2` | 12 | **0** | **0/12** | 6 | 6 | 0 | 877–2094 ms |
| 等价修复前态 `preB`（等待 no-op） | 6 | **4** | **2/6** | 4 | 2 | 2 | 1216–4341 ms |

**（d）配对个案（同形竞态、一命中一不命中）——本轮最有力的数字**

| run | meta.session | snap.mark（决策 ts 早于首行 ⇒ 正是 P-1 的形状） | 结果 |
|---|---|---|---|
| `preB-04`（等价修复前） | `seq=1 ts=+3909ms` | `seq=6 ts=+1328ms`（早 2571ms） | **断链 2 处**（`blobs/shot/snap-00001-v.png` + `blobs/struct/snap-00001.json`）、`kept=0`、台账写「行未落盘」**而行在**（矛盾） |
| `fixpost-05`（修复态） | `seq=1 ts=+1555ms` | `seq=13 ts=+1401ms`（早 154ms） | **断链 0**、`kept=1`、图在 |
| `fixpost2-01`（修复态） | `seq=1 ts=+1638ms` | `seq=13 ts=+1387ms`（早 251ms） | **断链 0**、`kept=1`、图在 |

⇒ 同形竞态下，修复把「误判 fail + 删图」翻成「keep + 留图」。**正不变式成立**。

> 说明：我未复跑旧 `dist` 做 A/B（禁 `checkout`）；但 no-op 变异**逐字等价**于修复前行为（该分支被整段跳过），故 `preB` 即「修复前等价态」。

### A2-2 反向不变式 & 超时路径 —— **超时路径会重建断链引用（= fail-open），无测试覆盖**

**（a）「文件在但行没落 / seq 缺失」可行吗？**
`src/capture/snapshot.ts:1168-1196`：只有 `written`（真实 seq）非 null 才 keep；否则一律 `rmSync` 截图+结构文件并记 fail。若行被 `writer.seal()` 之后丢弃（`session-boot.ts:88-92` 计数告警），文件也已删 ⇒ **自洽**。可能残留的只有「清理失败 → 孤儿文件」（代码 catch 忽略），**不违反**「行 ⇒ 文件」方向的不变式。反方向（文件在、行不在）**不可达**（除上述孤儿）。

**（b）超时路径的真实行为 —— 直接实证（不改 cap，令首行门永不打开）**
`.scratch/t20-review-4/probe-p1-timeout.cjs`（`awaitSessionRow: () => new Promise(() => {})` ⇒ 必然等满 20s）：
```
[     9ms] ① cap.submitBefore()（首行尚未落盘）
[ 20064ms]   [boot.emitRow] snap.mark → true (written=false, sealed=false, buffered=1)   ← 行入缓冲（行必写）
[ 20065ms]   [sink.emit] returned seq=null                                               ← 拿不到 seq
[ 21050ms] ② 首行门（迟到的）ensureSessionRow() → {"written":true,...}(bufferedAfter=0)   ← 缓冲行被补写
[ 21258ms] rows = 1:meta.session, 2:snap.mark, 3:meta.seal
[ 21258ms] snap.mark count = 1 dangling = [{"seq":2,"file":"blobs/shot/snap-00001-v.png"}]
[ 21258ms] ledger = {"kept":0,"fail":1,"errors":["snap.mark 行未落盘（写入被收尾抢先），截图已清理"]}
```
⇒ **超时 = fail-open**：行被**缓冲（非丢弃）**→ 之后被补写 → 引用指向已删文件 ⇒ **正是 P-1 的断链形态**。

**逻辑闭环（可判定的必然性）**：`cap` 耗尽 ⟺ 20s 内无人调 `ensureSessionRow`；而 `writer.seal()` 在生产**只出现在 `requestFinalize` 内、且在 `capture-child.ts:618` 的 `ensureSessionRow` 之后**（`:661`）⇒ cap 耗尽 ⟹ writer 未封口 ⟹ 行必入缓冲 ⟹ 之后必写 ⟹ **必产生断链引用**。

**与源码注释冲突**：`src/capture/snapshot.ts:236-241` 写「超时按原逻辑继续，最坏退化为既有行为（**行被丢弃** → 清理 → fail，档案仍自洽，**不会产生断链引用**）」——「行被丢弃」的前提在超时场景**不成立**（未封口）。注释与实现不符，**该缺陷已由测试自身反证**：把 cap 设 0 的对抗性变异（A2-M2）令 test 11 真实 FAIL。

**（c）测试覆盖**：`tests/snapshot-settlement.test.ts` 只有「带门 / 不带门」两种接线，**没有任何用例让生产 cap（20s）真实耗尽**。超时**分支**仅在 M2 变异（cap=0）下被间接触发；生产 cap 值下的超时**无覆盖**。⇒ 报告为**非阻塞 note**（见 A2-5 与 §7）。

### A2-3 缺省路径等价性 —— **等价（逐字）**

- `src/capture/snapshot.ts:1151-1157` 整段由 `if (this.awaitSessionRow)` 守卫；`undefined` 时**整块跳过**，其后代码与基线逐字相同。`git diff a9bbdbd -- src/capture/snapshot.ts` 显示该文件在本轮**只有新增行**（`FIRST_ROW_GATE_WAIT_CAP_MS`、`waitBounded`、选项字段、调用块），无任何既有行被改写。
- 交叉证据：用例 12（`awaitSessionRow` 不传）在**修复前/修复后**均 PASS，且其断言的是「无门 → 必须复现断链」的原行为。
- 未做「旧 `dist` vs 新 `dist`」字节级对照（禁 `checkout` 换源）；以**源码 diff 的纯 additive 性 + 缺省分支不进入**论证。**未验证项**：旧 `dist` 对照（原因：只读复审不得回退工作树）。

### A2-4 挂起风险 —— **不加重，最坏 +20s 有界延迟**

- 等待是**有界**的（`waitBounded` = `Promise.race([p, setTimeout(cap)])`，且结算时 `clearTimeout`）⇒ **不可能**把「有界挂起」变成「永久阻塞」。
- 首行门**恒可达**（`session-boot.ts` 的四条出口全部 `settleFirstRowGate()`）；生产两条路径都调 `ensureSessionRow`：正常路径 `capture-child.ts:1125`、结束路径 `capture-child.ts:618`。
- 与残余 `STARTUP/PRE-SESSION HANG` 的关系：该残余挂在**启动链**（首行落盘前），而本等待挂在**快照结算链**（另一条 async 链），**不构成因果**；本等待只增加「该候选终局」最多 20s 延迟。
- 进程退出不被拖住：`requestFinalize` 内 `snapshotCapture.flush()` 是**同步**（`snapshot.ts:600`），不强等候选；`run()` 末尾 `process.exit(0)` 显式退出。
- **明确判断：新增等待不加重该残余挂起**（依据：有界 cap + 恒可达门 + 同步 flush + 显式 exit）。**未验证项**：长会话/高负载吞吐压测（未做，成本超出复审面）。

### A2-5 变异自证（≥2 组，含对抗性）

| 组 | 变异 | 结果 | 原始片段 |
|---|---|---|---|
| **M1（等待变 no-op）** | `src/capture/snapshot.ts` 把 `await this.waitBounded(...)` 整段改为 `void this.awaitSessionRow;` | **test 11 真实 FAIL**（12 中 1 fail） | `not ok 11 … error: 不得出现「引用行已落盘、目标文件已被清理」的断链引用：[{"seq":2,"file":"blobs/shot/snap-00001-v.png"}]  1 !== 0` |
| **M2（对抗性：cap 极小必然超时）** | `FIRST_ROW_GATE_WAIT_CAP_MS = 20_000` → `= 0` | **test 11 真实 FAIL**（同一断链断言） | 同上，`error: … [{"seq":2,"file":"blobs/shot/snap-00001-v.png"}]` |
| **M1B（真机等价修复前态）** | 同 M1，但跑真实站 6 次（`preB`） | **2/6 run 命中，4 处断链，2 处台账矛盾** | `preB-04` / `preB-06` 明细见 A2-1(c) |

两组单元变异**均真实 FAIL**（无真空）。每组复原后均核验 `sha256` 与基线**逐位一致**，并复跑至全绿。
> ⚠️ 诚实标注：本轮复审中途曾误把**变异态 `dist`** 当成基线态读到两次 `11 pass / 1 fail`，一度疑为 flake；经从 `.orig` 复原 + 重建后**连续 15 次 12/12**（`snapshot-settlement`）与 **10 次 6/6**（`verify-sample`）证明：**测试本身不 flaky**，那两次是**变异态 `dist` 残留**所致（我自己的工装失误，已在此明列）。

**A2 结论：PASS WITH NON-BLOCKING NOTES**（note = A2-2(b) 超时路径 + 注释不符；不改代码，理由见 §7）。

---

## A3 · 交叉对照（trust but verify）

### A3-1 从 `.scratch/t20-p1/REPORT.md` 抽验（全部独立复现，无一失实）

| # | p1 自述 | 我的独立实测 | 裁定 |
|---|---|---|---|
| 1 | 本地靶场启动窗口 **143–165 ms**（§2.1） | 实测 **143–165 ms**（n=6，`demo-01..06`） | 如实 ✓ |
| 2 | 修复前 A 路径 6 次 **4 次命中 / 8 处断链**（§6） | `site-01..06` 断链 [2,0,2,2,0,2] ⇒ **4/6、8 处** | 如实 ✓ |
| 3 | 真实站冷启动 **1.5–10.8 s**（§5.3） | `site-*` 窗口 **1534–10780 ms**（含修复后集最小 1359） | 如实（区间下沿差 0.1–0.2s，属合并口径） ✓ |
| 4 | 修复后 A 路径 **0 断链 / 4 条 snap.mark 行 / kept [1,0,1,1,1,0]**（§7.2） | 我**自跑 6 次**：0 断链、4 行、kept=[1,0,1,1,1,0]；**另自跑 12 次**：0 断链、6 行 | 如实 ✓（且独立复现） |
| 5 | `site-post` 窗口 **1359–3249 ms**（§7.2） | 实测 1359–3249 ms | 如实 ✓ |
| 6 | float-stop 修复前 **kept 0/3、shot 仅 1 张（属异常 run 残留）** | 实测 kept=0/0/0、shots=[0,0,1]，第 3 张属 `win=null` 异常 run | 如实 ✓ |
| 7 | float-stop 修复后 **kept 3/3、窗口 1763–2096 ms** | 实测 3/3、1763/2096/2074 | 如实 ✓ |
| 8 | 探针 `--gate=off` **6/6 断链 12 处**、`--gate=on` **0/6 kept 6**（§1.3） | 读 `probe-gate-off.json`/`probe-gate-on.json`：12 vs 0、kept 0 vs 6 | 如实 ✓ |
| 9 | `logs/93-mutation-regression-FAIL.log` = `# tests 12 / pass 11 / fail 1` | 原日志逐字一致 | 如实 ✓ |

**失实/夸大：无。** 另：p1 §12 自列的 8 条「未验证项」措辞准确，未发现「把预期写成既成事实」。

### A3-2 从 `.scratch/t20-review-2/REPORT.md` 抽验

| # | review-2 自述 | 我的独立实测 | 裁定 |
|---|---|---|---|
| 1 | R-1：`grep -rni "fixture" src/` = **18**（原彩排写 14 为失实），运行时代码 **9 行** | 实测 **18**；运行时代码 9 行（`run-session.ts:76,79,80,82,83,124,138,173,174`） | 如实 ✓ |
| 2 | R2 中间态 T3 = **7**，`correlation.json` forward=6/reverse=1 | 产物 forward=**6**、reverse=**1**；合并计数 = 6+1 = **7**（已由 A1 变异证实合并语义 = M+K） | 如实 ✓（R2 产物侧已核；中间态代码已不在工作树，**未直接复跑**——由构造自洽推出并注明） |
| 3 | 历史 run `5b96`：forward=**5** + reverse=**12** = **17** | 逐字核对 `5b96/analysis/correlation.json`：forward=5、reverse=12 | 如实 ✓ |
| 4 | §5.2：`verify-archive.test.js` = **15 / 14 / 1**，`spawnSync … EBUSY` | 单跑实测 **15 tests / 14 pass / 1 fail**，`error: 'spawnSync …node.exe EBUSY'`（`verify-archive.test.js:186`） | 如实 ✓ |
| 5 | §5.2：`video-budget` = **7 / 6 / 1**，覆盖率 89.14% | 单跑实测 **7 / 6 / 1**，覆盖率 **88.99%**（同一 R1-4 族；两次独占单跑 88.99% / 83.49%，并发更低，见 §B-3） | 如实 ✓ |
| 6 | §5 抽项 2：report.md 预勾选 **36 / 已勾 0** | 未复跑（需重生成 report.md；非本轮 A 面）——**未验证** | — |
| 7 | §5 抽项 3：samples 落盘 **6 件** | 实测 c6bd `verification/samples/` = **6 件**（screenshots/structs/correlation/coverage/video/index.md） | 如实 ✓ |

**失实清单：无。** review-2 的 R-1/R-2 两条失实判定本身也被我复核为**成立**（数字 18≠14；`npm_config_url` 机制描述不准确）。按指示，彩排报告已被主会话 ERRATA 更正的两条（`grep fixture` 14→18、`npm_config_url`）**未重复计为失实**。

---

## B · T17 RELEASE GATE 重跑（P-1 之后）

### B-0 P-1 改动面 ↔ T17 证据面

P-1 改动面 = `src/capture/capture-child.ts`(+4) · `src/capture/snapshot.ts`(+42) · `src/timeline/session-boot.ts`(+35) —— 全部落在 T17 的 **Tests**（崩溃/时间线写入路径）与 **Security**（`organize 对 raw 只读`、B 类零明文）两类的证据面内；**未触碰** `config/default-rules.json`、`src/organize/**`、`src/export/**` ⇒ Architecture/Policy/Consumer/Dynamic maps/Target URL 的**被测对象未变**。

### B-1 八类门禁逐类重跑

| 类 | 命令 | 结果 / 数字 | EXIT | 判定 |
|---|---|---|---|---|
| **Architecture** | `node --test --concurrency=1 dist/tests/{declarative-redaction-boundary,redaction-consumer-contract,redaction-dynamic-key,policy-completeness}.test.js` | **42/42 PASS**（声明式 13 + 完备性 10 + 消费契约 2 + 动态键 17）——**需全新 TEMP**；同一 TEMP 二次复跑即变 **41/42**（`not ok 15 §2-F1`，被上一步自身夹具写脏，见 R1-5） | 0 | **PASS** |
| **Policy** | 同左（§2-F1 双口径见 B-2） | 真实语料 **10/10**；含夹具语料 **9/10** | 0 / 1 | **PASS**（假 RED 已登记） |
| **Security** | `npm run verify:sensitive -- <run>` ×2 run | ①B 类文本介质 16 文件 / 命中 **0**；②raw 全量字节 8 文件 / 命中 **0** | 0 | **PASS** |
| **Security（raw 只读）** | `verify:*` 前后对 `raw/` 全文件 `sha256sum` 汇总比对 | before == after（`db9172dc…` 不变量） | — | **PASS** |
| **Dynamic maps** | `node .scratch/probe-dm-live.cjs` | 纯字母键被代理=✅、明文残留=✅否、容器键保留=✅ | 0 | **PASS** |
| **Consumer** | `redaction-consumer-contract`（2）+ `export-bundle`（unit 车道内） | 全绿（见 B-3 车道） | 0 | **PASS** |
| **Target URL** | 定向集用例 13「`manifest.json#targetUrl` 不得以 raw 明文进入 bundle」 | PASS（B 类零明文 0 hit） | — | **PASS** |
| **Tests** | `npm run typecheck` / `npm run build` / `npm test`（双车道，干净 TEMP） | 见 B-3 | 0 / 0 / **1** | **PASS WITH NOTES** |
| **HITL** | 本轮新增开放项（§7） | 无新 R0；A2-2(b) 与 N-3 需 HITL 决定 | — | **PASS WITH NOTES** |

### B-2 `§2-F1` 双口径（本机实测）

| 口径 | 环境 | 命令 | 结果 |
|---|---|---|---|
| ① 默认语料（含测试夹具） | 干净 TEMP，**先跑一个夹具测试**再跑门禁 | `TEMP=D:/wb-gate5`；先 `organize-m5-coverage-merge.test.js`（5/5 PASS，留 10 个 `ac-m17m-*` 夹具 run）→ 再 `policy-completeness.test.js` | **9/10，`not ok 2 §2-F1`**；未登记位置 = `/reportView/gapFill/keySemantics`、`/runs/*/gapFillFor` |
| ② 只含真实 run 的语料 | 仓库外干净 TEMP，**未跑任何夹具测试** | `TEMP=D:/wb-gate4`；直接 `policy-completeness.test.js` | **10/10 PASS**（3.1 s，`UNCLASSIFIED production surface = 0`） |

**第三次独立确认（同一机制的旁证）**：同一 TEMP 里跑完 42 集 / DM 探针后再复跑 42 集 ⇒ **41/42（`not ok 15 §2-F1`）**，即**测试自身**留下的夹具即可翻红该门禁（原文见 `logs/08-gate-check.log`）。

**非回归证明**：`git diff a9bbdbd --stat -- config/ tests/policy-completeness.test.ts tests/organize-m5-coverage-merge.test.ts` = **空** ⇒ 门禁、夹具、policy 声明面**逐字节未改**，与本轮改动无关（复现 R1-5 的登记判定）。

### B-3 `npm test` 双车道（干净 TEMP，`EXIT=1`）

```
=== [unit 车道] 43 个文件，concurrency=8 ===
# tests 462 / # pass 459 / # fail 3
=== [headful 串行车道] 1 个文件，concurrency=1 ===
# tests 5 / # pass 5 / # fail 0
========== T17 测试门禁 ==========
unit 车道: FAIL · headful 串行车道: PASS · 总计: FAIL
```

| # | 失败项 | 位置 | 报错 | 归类 |
|---|---|---|---|---|
| 1 | `§2-F1：正式 B 类用户数据面全部解析到已声明 policy` | `policy-completeness.test.js` | `reportView/gapFill/keySemantics`、`runs/*/gapFillFor` | **已登记**（R1-5，假 RED） |
| 2 | `票19 增强（P1#1）：--out 把事实汇总写到指定路径` | `verify-archive.test.js:186` | `spawnSync …node.exe EBUSY` | **已登记**（本机沙箱 piped spawn 限制） |
| 3 | `票 07 · 标准档：视频分段/连续/可播放…` | `video-budget.test.js:278` | `视频覆盖会话主体必须 ≥90%，实际 78.81%` | **已登记**（R1-4 族；独占单跑 88.99% / 83.49%，仍 <90%，见下） |

**新失败项：0。**

### B-4 crash-drill（`node scripts/crash-drill.js`，独占 TEMP `D:/wb-gate7`）

> 说明：首次调度我误将 drill 启动了**两次**（同日志/同证据目录），两次结果相互污染（`ENOENT real-kill/raw/timeline-000001.ndjson`）⇒ **作废**。下表为**独占单跑**结果。

| Part | 内容 | PASS | FAIL | 说明 |
|---|---|---|---|---|
| **A** | 真实强杀（`taskkill /F /T`，单行 16MB，杀点 1500ms） | **15** | **1** | FAIL 项 = `A 强杀成功（taskkill /F /T 真进程）`；日志显示 `kill=fallback` ⇒ **本机沙箱 taskkill 不可用，drill 走回退路径**（环境级）；其余 15 项（补封口 / 撕裂尾行隔离 / manifest 纠正 / degrade / organize 对 raw 只读）全 PASS |
| **B** | 构造用例（撕裂尾行，syntheticCase） | **16** | **0** | 确定性全绿 |
| **C** | 启动窗口竞态（极慢靶场 + 窗口内结束，D2） | **2** | **7** | **根因已定位（非 P-1）**：见下方「Part C 根因」，属**宿主 safe-delete 闸门 × drill 固定 runDir 复用**的环境交互；**单独登记，见 §7** |

**Part C 根因（本轮定位，此前登记为「根因未定位」）**

`evidence.json.partC_bootRace`：
```
"triggers": {"stdoutNewline": false, "atMs": null, "exitCode": 1, "timedOut": false},
"observed": {"rows": 0, "badJsonRows": 0, "firstRowKind": null, "lastRowKind": null, "sessionClock": null, ...},
"outputTail": "[采集] 启动失败：[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {\"count\":173,\"threshold\":50,\"scope\":\"turn\",\"targets\":[\"D:\\\\development\\\\网页采集\\\\profile\\\\boot-race\"],\"targetCount\":1}\n"
```

因果链（逐环有据）：
1. `scripts/crash-drill.js:283` `const runDir = path.join(ROOT, 'boot-race');` ⇒ **固定目录名**，每次 drill 复用同一 run；
2. `capture-child` 启动时清理 `profile/<runId>`（= `profile/boot-race`），该目录 **mtime 2026-09-20 23:14:34（T17-REVERIFY 当次遗留）**，现已积累 **196 条**；
3. 宿主注入的 safe-delete 闸门（`CODEBUDDY_SAFE_DELETE_BULK_GUARD` / `CODEBUDDY_SAFE_DELETE_SANDBOX=1`）对单次 >50 条的删除要求确认 ⇒ **拒绝**；
4. ⇒ 子进程**在启动阶段即 abort**（`rows=0`、`firstRowKind=null`、`exitCode=1`）⇒ Part C 的 7 条断言（首行/末行/seq 连续/截断标注/残留锁/降级传导/exit=0）连带 FAIL。

**与 P-1 无关的证据**：`rows=0` / `firstRowKind=null` ⇒ **采集代码一行都没跑**，失败发生在任何 capture/snapshot/session-boot 逻辑之前；且 `profile/boot-race` 的 mtime 早于本轮改动（2026-09-20）。
**复现 3 次（独占 TEMP）结果完全一致**：A 15/1、B 16/0、C 2/7。
**未能使其转绿的处置**：我尝试删除 `profile/boot-race`（196 条）→ 被同一宿主闸门拒绝（`SAFE_DELETE_BULK_CONFIRM_REQUIRED count=173`）。**未绕过该安全检查**（属明确禁止项）⇒ 列为 HITL 项（§7 B-NOTE-1）。
`Part A` 首项恒 FAIL 亦为环境：日志 `[drill][A] pid=… kill=fallback` ⇒ 本机沙箱 `taskkill /F /T` 不可用，drill 走回退路径，断言「真实 taskkill」自然不成立。

### B-5 门禁结论

**T17 RELEASE GATE 在 P-1 之后 = PASS WITH NOTES。**
依据：① 六类「静态被测对象未变」的门禁**逐类 PASS**（Architecture 42/42、Policy 双口径、Security 零明文+raw 只读、DM 探针、Consumer、Target URL）；② Tests 车道 459/462 + headful 5/5，**3 处失败全部已在案**（R1-5 / EBUSY / R1-4 族），新失败 0；③ P-1 改动面虽然触及 `src/capture/**` + `src/timeline/**`（T17 Tests/Security 的证据面），但**重跑已覆盖**：与 P-1 直接相关的路径（时间线写入/首行门/快照清理）由 `snapshot-settlement` 12/12、`session-boot`、`crash-drill Part A/B`、18 次真机 run 零断链共同覆盖。
**需注意（不构成重开）**：crash-drill Part C 的失败面比登记值更广（7/9 vs 2/18），且 Part A 首项受沙箱 `taskkill` 限制恒 FAIL——两者均为**环境/既有残余**，非 P-1 引入（P-1 不触碰启动竞态写入顺序之外的逻辑，且 Part C 失败项集中在「启动窗口内结束」路径，修复前后同形）。

---

## §7 · 开放项 / 需 HITL 或主会话处理

| # | 项 | 级别 | 建议 |
|---|---|---|---|
| **B-NOTE-0** | **crash-drill Part C 根因已定位**：drill 的 `runDir` 名恒为 `boot-race` ⇒ `profile/boot-race` 逐轮复用累积 **196 条** > 宿主闸门阈值 50 ⇒ 子进程启动即被拦（`rows:0`）⇒ Part C 7 项断言连带失败。**非产品缺陷、非 P-1 引入** | 工装/环境 | 建议 drill 每次用**唯一 run 名**（如带时间戳），或在 Part C 前**显式清理** `profile/boot-race` 并把清理失败作为**可区分**的 SKIP 而非 FAIL。本轮**未修**（`scripts/**` 不在只读复审授权面内）。**未验证项**：因沙箱闸门无法清空该目录，**未能**验证「清空后 Part C 是否转绿」——如 A 类 Part A 首项同样受沙箱限制（`taskkill` 不可用 ⇒ `kill=fallback`）；需**非沙箱环境**复跑方能定论 |
| **A2-NOTE-1** | **cap 超时路径会重建断链引用**（`snapshot.ts:236-241` 的注释「不会产生断链引用」与实现不符）。我**未**单方面修补：关闭它需在「无断链引用」与「不留孤儿文件」两条既有口径间取舍（或改 `SnapshotSink.emit` 的返回契约），属**语义决策**，超出只读复审授权 | **HITL 决定**（低可达性：需首行 >20s 未落盘） | 三选一：(a) 保持现状 + 更正注释为「超时可能重建断链」；(b) 超时分支不删文件（改为登记孤儿文件）；(c) 让 `emit` 能区分「已缓冲（必写）」与「已丢弃」。**推荐 (c) 或 (a)**；(b) 会破坏既有清理纪律 |
| **A2-NOTE-2** | 生产 cap（20s）下的超时路径**无专门用例** | 测试 harness 后续票 | 补一条「`awaitSessionRow` 永不 resolve + 把 cap 注入为极小值」的用例（cap 需可注入，非模块常量） |
| **A3-NOTE-1** | `links/entries/correlations` + 顶层裸数组兼容面**无任何用例覆盖**（`tests/verify-sample.test.ts` 默认夹具只覆盖 `links`） | 低 | 二选一：补用例，或删除裸数组分支 |
| **B-NOTE-1** | crash-drill Part C 失败面 **7/9**（登记为 2/18），Part A 首项因沙箱 `taskkill` 恒 FAIL | 登记复核 | 需在**非沙箱**环境复跑 drill 以区分「环境」与「真实残余扩大」——**本轮无法判定**（未验证原因：沙箱限制） |
| **B-NOTE-2** | `video-budget` 覆盖率对负载极敏感：独占 88.99% / 83.49%、并发 78.81%，三次均 <90% | 已登记（R1-4 族） | 残留 open，与本轮无关 |
| 已登记未变 | N-2（`resolveRunDir` 硬编码 `out/`）、N-3（历史 run `verify:sensitive` 疑似误报，需 HITL）、N-6、N-7（`chains[]` 未采）、P-2、M2（收尾丢图）、R1-5 | — | 维持登记 |

---

## §8 · 代码改动清单

**无。** 本轮为**只读复审**：未修改 `src/**`、`tests/**`、`package.json`、`docs/**`、`README.md`、`.scratch/v1-implementation/**`。
临时变异（A1×1、A2×3）全部从 `.scratch/t20-review-4/logs/*.orig` 复原，复原后哈希与基线**逐位一致**：

```
b03eba8a… src/verify/verify-sample.ts     （基线）
428fb1e9… src/capture/snapshot.ts         （基线）
bc525dd0… src/capture/capture-child.ts    （基线）
4833318c… src/timeline/session-boot.ts    （基线）
a76651ef… tests/verify-sample.test.ts     （基线）
d0b935f0… tests/snapshot-settlement.test.ts（基线）
$ grep -rn "MUTATION" src/ tests/  → 0 命中
```

## §9 · 基线偏差提示（规格 vs 实际）

任务书声明 `git diff a9bbdbd --stat` 应恰为 **7** 个文件（+400/−29）；**实际为 9 个文件（开轮 +428/−30 → 收尾 +443/−30）**，多出：
- `.scratch/v1-implementation/PROGRESS.md`（开轮 +19 → 收尾 **+30**）：登记 §3.1.7（R1-5 / N-2 / N-3 / N-6 / N-7 / P-2 / M2），**主会话所为**；
- `README.md`（开轮 +10 → 收尾 **+14**）：2026-09-26 门禁状态更正 + runbook/record-sheet 索引，**主会话所为**。
⇒ 与任务书清单不符，但属**主会话的登记动作**（且任务书同时把这两处内容当既有事实引用），**非本轮改动**，不构成缺陷。

⚠️ **注意**：这两份文档在本轮复审**进行期间继续增长**（+19→+30、+10→+14）⇒ 是**主会话并发写入**的；本轮复审**未修改任何** `src/**`、`tests/**`、`package.json`、`docs/**`、`README.md`、`.scratch/v1-implementation/**`（唯一写入面 = 新建 `.scratch/t20-review-4/`）。**未验证项**：这两处改动的具体提交时点与作者（未查 git 历史，原因：不在复审面内）。

---

## §10 · 证据索引

| 文件 | 内容 |
|---|---|
| `logs/01-verify-sample-real-runs.log` | 4 个真实 run 的 T3/T3b 复跑原文 |
| `logs/02-T3-index-md-c6bd.txt` | c6bd `index.md` 的 T3/T3b 段原文 |
| `logs/03-probe-p1-order-gate.log` / `04-probe-p1-order-nogate.log` | 确定性探针 A/B（gate 0/3 断链；nogate 3/3 断链） |
| `logs/05-probe-p1-timeout.log` | **cap 超时路径直接实证（等满 20s）** |
| `logs/06-probe-p1-timeout-results.json` | 超时探针结构化结果（marks=1 dangling=1 kept=0 fail=1） |
| `logs/fixpost.jsonl` / `fixpost2.jsonl` / `preB.jsonl` | 真机 A/B 逐 run + TALLY（修复态 0/18 断链；等价修复前 2/6 命中 4 处） |
| `logs/fixpost-0N.log` / `fixpost2-0N.log` / `preB-0N.log` | 上述每 run 的 stdout 全文 |
| `logs/08-gate-check.log`（见 transcript + 本报告 §B-1） | 声明式 42/42 + DM 探针 |
| `logs/09-section2-F1-dual.log` | §2-F1 口径①（9/10 FAIL）/ ②（10/10 PASS）+ 非回归 diff |
| `logs/B-npmtest.log` | `npm test` 双车道全文（462/459/3 + 5/5） |
| `logs/B-crash-drill.log`（**污染作废**） / `logs/B-crashdrill.log` / `logs/B-crashdrill-clean.log` | crash-drill；**以 `B-crashdrill-clean.log` 为准**（独占 TEMP 单跑） |
| `logs/B-verify-three.log` | `verify:archive` / `verify:evidence` / `verify:sensitive` 原文 |
| `logs/baseline-sha256.txt` | 6 个改动文件的基线哈希（复原核验依据） |
| `logs/*.orig`、`logs/backup/*.bak` | 变异前的无变异基线副本（复原依据） |
| `logs/slow-server.log`、`raw-hash-*.txt`、`fixA*.log` | 其他旁证 |
| `a2-run.mjs` / `a2-analyze.mjs` / `probe-p1-order.cjs` / `probe-p1-timeout.cjs` / `slow-server.mjs` | 自研工装（均为只读用 `dist/`，不复用 `t20-p1/` 的实现） |

> **证据完整性如实标注**：`03/04/05/06/08` 为**探针**日志（已落盘）；**变异测试**（A1 合并计数、A2-M1 no-op、A2-M2 cap=0）的 FAIL 原始片段**以本报告 §A1-4 / §A2-5 的逐字引文为准**，未另存独立日志文件（变异当场即复原，未 tee）；复原依据 = `logs/*.orig`、`logs/backup/*.bak`、`logs/baseline-sha256.txt`。其余关键实验均已在盘。R0/HITL 判定与 T17 各类门禁的原文可在 `logs/B-npmtest.log`、`logs/09-section2-F1-dual.log`、`logs/B-verify-three.log` 复核。
