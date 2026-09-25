# 票 20 A 半 · P-1 缺陷诊断报告

- 产出时间：2026-09-26（本机时区 +08:00）
- 工作目录：`D:/development/网页采集`
- 诊断对象：`.scratch/t20-rehearsal/REPORT.md` §6.3 **P-1**「截图通道在『快速收尾』下失败，且留下指向已清理文件的 `snap.mark` 引用行；台账自相矛盾」
- 结论档位：**C1 —— 真缺陷，会命中真人路径，必须修（已修）**
- 本报告所有数字均来自本机实测；**未验证项**单列 §12，不做推断。

---

## 0. 一句话结论

> `snap.mark` 行在首行 `meta.session` 尚未落盘时发出，会被 `SessionBoot` 的**首行门**缓冲（行**必写**、只是 seq 待定），
> 而 `SnapshotSink.emit` 只能同步返回——于是缓冲行拿到 `null`，被 `snapshot.ts` 误判为「行未落盘」，
> **先删掉了磁盘上的截图/结构文件，行随后照样补写落盘** → 时间线留下断链引用，台账写成「行未落盘」与时间线互相矛盾。
> 该竞态的触发条件是**启动窗口**（`meta.session.ts − 最早行.ts`）足够长：真实站点冷启动实测 **1.5–10.8 s**，
> 本地靶场实测 **143–189 ms**。因此 **A 路径（真实站点）6 次里 4 次命中，B 路径（`npm run demo`）6 次里 0 次命中**；
> 命中的 4 次窗口都 ≥ 4 s，未命中的 2 次窗口是 1.5–1.65 s —— **与收尾入口无关，只与窗口长度有关**。
> 根因位于 `src/capture/snapshot.ts` 的 `fireSnapshot`（发出 `snap.mark` 前无定序等待，见 §6 行号）与
> `src/timeline/session-boot.ts` 的 `emitRow`/`ensureSessionRow`（缓冲语义无法被同步观测）。
> 已按**最小 additive** 收口：新增首行门承诺 `whenSessionRowWritten()` + `snapshot.ts` 发出前**有界**等待；
> 配回归锁（正向 + 反向 fixture，改坏必 FAIL，已做变异自证，见 §9）。
> **修复后同站同命令复测：`snap.mark` 行数不变（4 条）、断链从 8 处降到 0 处；真实悬浮按钮收尾组 `kept` 从 0/3 升到 3/3**（§7.2）。
> 残余风险 M2（收尾关浏览器丢图、**不产生断链**）如实登记，未修。

---

## 1. 复现回路（便宜、可重复、可断言）

### 1.1 工装清单（全部落在 `.scratch/t20-p1/`，不改产品代码）

| 文件 | 作用 |
|---|---|
| `analyze.mjs` | **只读**分析一个 run 目录，单行 JSON 输出：`rows / snapMarks / danglingRefs / danglingDetail / shotFiles / ledger / contradictionWitness / startupWindowMs / bufferedRows`。它是「断链引用数」「台账矛盾数」的**唯一计数出口** |
| `e2e.mjs` | 端到端 runner（`demo` / `demo-enter` / `demo-slow` / `site` / `site-float`），逐 run 落原始 stdout+stderr 到 `logs/<label>-NN.log`，汇总行落 `logs/<label>.jsonl` |
| `drivers/noop-driver.js` | 真实站点探测驱动：只打印落地 URL/title，不点任何东西（与彩排用的 `driver-noop` 同形） |
| `drivers/float-prep-driver.js` | **A 路径（真人形态）**驱动：只等页面就绪，随后由 `capture-child.ts` 的 `--demo-stop float` 分支去点**真实悬浮控件「结束采集」按钮** |
| `drivers/slow-driver.js` | 慢节奏对照：包 `fixture/demo-driver.js`，在 `click/fill/check/goto/keyboard` 前插 `AC_P1_TICK_MS` sleep，尾部再停 `AC_P1_TAIL_MS`（**单变量**：只改节奏，不改路径） |
| `probe.mjs` | 确定性最小因果探针（`--gate=off|on`），产物落 `os.tmpdir()`（避开宿主 safe-delete 闸门，见 §12.1） |

### 1.2 三条复现命令（可直接照抄）

```bash
# A 路径（真实站点 + 真实悬浮按钮「结束采集」）
node .scratch/t20-p1/e2e.mjs site-float 3 --site https://www.saucedemo.com/

# A 路径（真实站点 + 终端回车收尾；与上面同路 requestFinalize，入口不同）
node .scratch/t20-p1/e2e.mjs site 6 --site https://www.saucedemo.com/

# B 路径（本地靶场，npm run demo 等价物）
node .scratch/t20-p1/e2e.mjs demo 6

# 慢节奏对照（单变量：只改节奏）
AC_P1_TICK_MS=1200 AC_P1_TAIL_MS=6000 node .scratch/t20-p1/e2e.mjs demo-slow 3

# 单 run 只读分析（判定「断链引用数 / 台账矛盾数」）
node .scratch/t20-p1/analyze.mjs .scratch/t20-p1/out/site-01/run-site-01

# 确定性因果探针（各 6 次，只差一个开关）
node .scratch/t20-p1/probe.mjs --gate=off 6
node .scratch/t20-p1/probe.mjs --gate=on  6
```

**判据**（`analyze.mjs` 的两个核心数）：
- `danglingRefs > 0` = **时间线里存在 `snap.mark` 引用行，但目标文件不在磁盘上** = 断链（P-1 本体，M1）。
- `contradictionWitness 非空` = **台账记 `fail`「snap.mark 行未落盘」，而该 `snap.mark` 行确实已在时间线里** = 台账自相矛盾。

### 1.3 一个必须记下的工装教训（探针第一版是错的）

探针第一版直接把 `SessionBoot` 当 sink 用，**漏了 `capture-child.ts:397-417` 的 `onRowWritten` 接线**
（只抄了 `emitRowWithSeq`），结果 `seq` 永远拿不到，`--gate=off` 与 `--gate=on` **都**复现断链
（12 处 vs 8 处），一度让人以为「开关无效」。

> **教训：任何探针必须与生产接线逐行对齐**（`capture-child.ts` 的 `new SessionBoot(writer, { onRowWritten })` + `emitRowWithSeq` 两步都要有）。
> 修正为 `makeEmitRowWithSeqAndBoot(writer)` 后：`--gate=off` 6/6 run 断链，`--gate=on` 0/6。见 §3.4。

---

## 2. 复现率数字（第 1 步：N ≥ 6）

### 2.1 B 路径基线：`npm run demo` × 6（本地靶场）

| run | startupWindowMs | snapMark 行 | shot 文件 | 断链引用 | kept | fail | 台账矛盾 |
|---|---|---|---|---|---|---|---|
| demo-01 | 165 | 2 | 3 | **0** | 2 | 2 | 0 |
| demo-02 | 144 | 0 | 0 | **0** | 0 | 4 | 0 |
| demo-03 | 143 | 2 | 3 | **0** | 2 | 2 | 0 |
| demo-04 | 157 | 3 | 4 | **0** | 3 | 0 | 0 |
| demo-05 | 162 | 2 | 3 | **0** | 2 | 2 | 0 |
| demo-06 | 155 | 2 | 3 | **0** | 2 | 2 | 0 |
| **合计** | 143–165 | 11 | 16 | **0** | **11** | **12** | **0** |

**`danglingRuns = 0 / 6`，`totalDanglingRefs = 0`。** B 路径**基线就复现不出 P-1**。
原因见 §5：B 路径的启动窗口只有 **143–165 ms**，首行门几乎瞬间打开，`snap.mark` 根本不是「缓冲行」。

### 2.2 A 路径·变体 1：真实站点 `https://www.saucedemo.com/` × 6（收尾入口 = 终端回车 `stdin-enter`）

> **A 路径工装说明（必须声明，避免误读）**：本组用 `capture-child --run-dir <全新目录> --url <真实站点>
> --demo <noop 驱动> --demo-stop <enter|float>` 直跑采集子进程。`--demo <driver>` 会让 manifest 里
> `capture.mode` 记成 `"demo"`（`capture-child.ts:363`：`hasFlag(args,'demo') ? 'demo' : 'human'`）——
> 这是**工装为了让「收尾入口」可脚本化**而付出的代价；**采集通道、悬浮控件、收尾门 `requestFinalize`、截图通道全部是生产代码**，
> 差异只在 manifest 的一个元数据字段。A 路径的四个要件仍成立：**真实站点 + 真实浏览器 + 真实悬浮按钮（变体 2）+ 生产收尾门**。
> 变体 2（`float-stop`）见 §3.3。

| run | startupWindowMs | snapMark 行 | shot 文件 | 断链引用 | kept | fail | 台账矛盾 |
|---|---|---|---|---|---|---|---|
| site-01 | **5823** | 1 | 0 | **2** | 0 | 2 | **1** |
| site-02 | 1650 | 0 | 0 | 0 | 0 | 1 | 0 |
| site-03 | **4189** | 1 | 0 | **2** | 0 | 2 | **1** |
| site-04 | **10780** | 1 | 0 | **2** | 0 | 2 | **1** |
| site-05 | 1534 | 0 | 0 | 0 | 0 | 1 | 0 |
| site-06 | **7665** | 1 | 0 | **2** | 0 | 2 | **1** |
| **合计** | 1534–10780 | 4 | **0** | **8** | **0** | **10** | **4** |

**`danglingRuns = 4 / 6`（67%），`totalDanglingRefs = 8`。**

对照 B 路径：**A 路径的 4 次命中全部发生在启动窗口 ≥ 4189 ms 的 run 上；未命中的 2 次窗口为 1534/1650 ms。**
（窗口 ≤ 1.65 s 时，被缓冲的 `snap.mark` 在「稳定窗口」结束前已具备定序机会；窗口越大，越容易在首行落盘前就把候选结算掉。）

### 2.3 慢节奏对照：`demo-slow` × 3（`AC_P1_TICK_MS=1200 AC_P1_TAIL_MS=6000`）

| run | startupWindowMs | snapMark 行 | shot 文件 | 断链引用 | kept | fail | 台账矛盾 |
|---|---|---|---|---|---|---|---|
| demo-slow-01 | 189 | 6 | 7 | 0 | 6 | 2 | 0 |
| demo-slow-02 | 149 | 6 | 7 | 0 | 6 | 3 | 0 |
| demo-slow-03 | 148 | 6 | 7 | 0 | 6 | 2 | 0 |
| **合计** | 148–189 | 18 | **21** | **0** | **18** | **7** | **0** |

### 2.4 确定性探针（`probe.mjs`，各 6 次；同一份生产接线，只差「发出前是否等首行门」）

| 开关 | runsWithDanglingRefs | totalDanglingRefs | snap.mark 行 | ledger fail | ledger kept |
|---|---|---|---|---|---|
| `--gate=off`（= 修复前行为） | **6 / 6** | **12** | 6/6 run 有 1 行 | **6** | **0** |
| `--gate=on`（= 修复后行为） | **0 / 6** | **0** | 6/6 run 有 1 行 | **0** | **6** |

> 两个开关下 `snapMarkRows` 都是 6/6 —— **行照样落盘**，差别只在「行落盘时它的引用目标还在不在」。
> 这正是 §6 根因的形状，也说明了为什么「只看 `ls raw/blobs/shot/`」判定不出来。

### 2.5 「确定性 vs 竞态」——直接回答

**是竞态（时序依赖），但它是「有确定触发条件」的竞态，因此可被确定性复现。**

- 触发条件（可观测、可断言）：**`snap.mark` 候选结算的时点 < 首行 `meta.session` 落盘的时点**。
- 该条件在真实站点上**高频**出现（6 次 4 次），在本地靶场上**几乎不出现**（6 次 0 次）——**不是随机抖动，而是被启动窗口长度决定**。
- 断言证据：探针里把条件**确定性摆出来**（首行尚未落盘时就发出 `snap.mark`），`--gate=off` **6/6** 复现、`--gate=on` **0/6** —— 因果被隔离，不再是「概率」。
- 数字小结：**A 路径·变体 1 4/6（8 处断链）；A 路径·变体 2 0/2（窗口都不够长）；B 路径 0/6；确定性探针 6/6 vs 0/6。**

---

## 3. 慢 / 快 对照表（第 2 步：「快速收尾」假说）

### 3.1 单变量对照（只改节奏）

| 维度 | 快（`npm run demo`） | 慢（`AC_P1_TICK_MS=1200 AC_P1_TAIL_MS=6000`） |
|---|---|---|
| 每 run 业务耗时 | 约 11.0–12.1 s | 约 46.4–47.8 s（≈4×） |
| 启动窗口 | 143–165 ms | 148–189 ms（**几乎没变**） |
| 截图张数/run | 0–4（`shotsPerRun=[3,0,3,4,3,3]`） | **7 / 7 / 7** |
| kept 合计 | 11 | **18** |
| 断链引用 | 0 | 0 |
| fail 主因 | `视口截图失败：page.screenshot: Target page, context or browser has …`（页面已关闭） | 同上 + 一次 `稳定判据求值失败（页面 evaluate 抛错）` |

### 3.2 假说检验结果

1. **「快速收尾会抢在截图前把页面关掉」→ 成立，但它造成的是 M2（只丢图、不产生断链），不是 P-1。**
   证据：慢节奏下截图 **7/7 稳**（>5 张，远超 T1 阈值 3），失败项仍是「页面已关闭」类终局；慢节奏并没有消掉 fail，只是让更多候选在被关闭前完成了拍照。
2. **「快速收尾导致 P-1 断链」→ 不成立（方向反了）。**
   证据：B 路径（快）断链 0；A 路径（**慢**，启动窗口 1.5–10.8 s）断链 8 处。
   **起决定作用的是「启动窗口长度」而不是「业务节奏」**：`snap.mark` 在 `meta.session` 之前发出才会断链，
   是否落在窗口里由站点冷启动耗时决定，与业务操作快慢无关。

### 3.3 A / B 对照表（第 2 步要求的「至少各 3 次」）

| 项 | A 路径·变体 1（真实站点 + 终端回车收尾 `stdin-enter`） | A 路径·变体 2（真实站点 + **真实悬浮按钮** `float-stop`） | B 路径（`npm run demo`） |
|---|---|---|---|
| 命令 | `node .scratch/t20-p1/e2e.mjs site 6 --site https://www.saucedemo.com/` | `node .scratch/t20-p1/e2e.mjs site-float 3 --site https://www.saucedemo.com/` | `node .scratch/t20-p1/e2e.mjs demo 6` |
| 次数 | **6** | **3** | **6** |
| 启动窗口（min–max） | **1534 – 10780 ms** | 859 – 1535 ms（1 次异常） | 143 – 165 ms |
| 命中 P-1 的 run | **4 / 6** | **0 / 2**（第 3 次无效，见注） | **0 / 6** |
| 断链引用总数 | **8** | 0 | **0** |
| 台账矛盾 run | **4 / 6** | 0 | 0 / 6 |
| snap.mark 行总数 | 4 | **0** | 11 |
| shot 文件总数 | **0** | 1（无效 run 的残留） | 16 |
| `verify:archive` 的 ref 行 | ❌ `有 2 处 ref 断链：shot:blobs/shot/snap-00001-v.png / struct:blobs/struct/snap-00001.json`（run-site-01 原文） | — | ✅ `全部 2 处 blob 引用文件均存在（含 shot/struct/body/video）`（demo-01 原文） |

> **注（变体 2 的第 3 次）**：`site-float-03` 因 `page.goto: Timeout 30000ms exceeded`（真实站点网络抖动）**异常退出**（`exit=1`、`rows=0`），无从判定断链，故不计入分母（记 0/2 + 1 次无效）。
> 该 run 的台账里仍出现了同一句 M1 文案（`snap.mark 行未落盘（写入被收尾抢先），截图已清理`），并留下一张 `snap-00001-v.png` —— 但它**没有时间线**，因此**不能**用它主张「断链」。

> **两个变体的差别不是「入口身份」，而是「启动窗口长度」**：
> `stdin-enter` 组里未命中的 2 次窗口是 **1534 / 1650 ms**，与 `float` 组的 **859 / 1535 ms** 同量级；
> 命中的 4 次窗口是 **4189 / 5823 / 7665 / 10780 ms**。**窗口 ≥ 4 s 才命中**，与收尾入口无关。
> 这正说明 M1 的触发变量是「候选结算」与「首行 `meta.session` 落盘」的时序竞赛，而不是某个人工入口。

### 3.4 最小因果探针（行号级证据的验证方式）

`probe.mjs` 用 Playwright `Page` 桩，**把首行门外的 `snap.mark` 发出这一条件确定性地摆出来**，
其余接线与 `capture-child.ts` 逐行对齐（`SessionBoot({ onRowWritten })` + `emitRowWithSeq`）。产物落 `os.tmpdir()`。

```
$ node .scratch/t20-p1/probe.mjs --gate=off 6
{"TALLY":{"gate":"off","runs":6,"runsWithDanglingRefs":6,"totalDanglingRefs":12,"runsWithSnapMarkRow":6,"ledgerFailTotal":6,"ledgerKeptTotal":0},...}
$ node .scratch/t20-p1/probe.mjs --gate=on 6
{"TALLY":{"gate":"on","runs":6,"runsWithDanglingRefs":0,"totalDanglingRefs":0,"runsWithSnapMarkRow":6,"ledgerFailTotal":0,"ledgerKeptTotal":6},...}
```

单 run 明细（`--gate=off`，6 个 run 完全同形）：

```json
{"run":1,"firstRowSeq":1,"firstRowKind":"meta.session","totalRows":3,"snapMarkRows":1,"snapMarkSeqs":[2],
 "danglingRefs":2,
 "danglingDetail":[{"seq":2,"file":"blobs/shot/snap-00001-v.png"},{"seq":2,"file":"blobs/struct/snap-00001.json"}],
 "ledgerKept":0,"ledgerFail":1,"ledgerErrors":["snap.mark 行未落盘（写入被收尾抢先），截图已清理"]}
```

**读法**：`snap.mark` 落在 `seq=2`（说明它**确实写进了时间线**），而它的两个引用文件**都不在磁盘上**；
台账同时记 `fail` 并写「行未落盘」——**这一句与 `seq=2` 的存在直接矛盾**。这就是彩排报告里那条「自相矛盾」的台账。

---

## 4. 彩排台账矛盾的逐条解释（第 3 步 C3 的排除过程）

彩排报告 §6.3 P-1 的两条陈述，本次实测**都成立**，因此**不是彩排方误判（C3 排除）**：

| 彩排陈述 | 本次实测 | 判定 |
|---|---|---|
| `decision:"fail"` 且 `error:"snap.mark 行未落盘（写入被收尾抢先），截图已清理"` | 探针 `--gate=off` 6/6 出现同一句 error；A 路径 4/6 出现 | **成立**（同一代码路径） |
| 时间线里明明有该 `snap.mark` 行（`seq` 已分配、`ref.file` 已写） | 探针 6/6 `snapMarkRows=1` 且 `snapMarkSeqs=[2]`；A 路径 4/6 有该行 | **成立** |
| 断链：`shot.ref.file` / `struct.ref.file` 磁盘不存在 | A 路径 8 处断链；`verify:archive` 判 `❌ 有 2 处 ref 断链` | **成立** |

**为什么会矛盾**（第 3 步要求解释）：两句陈述描述的是**同一次事件的两个阶段**——
`snapshot.ts` 在**发出版本判定时**同步拿不到 seq，于是**先按 `null` 清理文件并记 `fail`**；
随后 `SessionBoot.ensureSessionRow` 把首行之前的缓冲行**按到达顺序补写落盘**，`snap.mark` 于是又出现在时间线里。
**「先删文件、后补行」这个顺序**正是矛盾的全部来源：两个观测面（台账 / 时间线）各自都「如实记录」，
缺的是**发出前的定序**。

---

## 5. 根因（行号级）

### 5.1 参与方与职责

| 位置 | 行为 |
|---|---|
| `src/timeline/session-boot.ts:76-99`（`emitRow`） | 首行 `meta.session` 落盘前，把行**入缓冲**并 `return true`（**行必写**，只是 `seq` 待定）；`onRowWritten` 只在行真正落盘时触发 |
| `src/capture/capture-child.ts:397-417`（`onRowWritten` 接线） | 只有行**真正写入**时才把 `seq` 交给 `emitRowWithSeq` 的捕获器 |
| `src/capture/capture-child.ts`（`emitRowWithSeq`） | 把「已缓冲（行必写）」与「被丢弃」**压成同一个 `null`** ← **破点所在** |
| `src/capture/snapshot.ts`（`fireSnapshot` 落行段） | 「`emit` 返回 `null`」→ 判为「行未落盘」→ `cleanupShotOnFail` 删掉**已写盘的**截图/结构文件 + 记 `fail` |
| `src/timeline/session-boot.ts:129-171`（`ensureSessionRow`） | 首行落盘时按到达顺序**补写缓冲行** → `snap.mark` 照样落盘（此时文件已被删） |

### 5.2 时序（P-1 的形状）

```
t0  浏览器启动 → action.page-open / action.nav 行（首行门=否 → 入缓冲）
t1  候选 after-response 结算 → 已 writeBlob（截图/结构文件**在磁盘上**）
      └─ publishSnapshot → sink.emit(snap.mark)  ← 首行还没落盘 → 返回 null
      └─ 判「行未落盘」→ cleanupShotOnFail **删除** blobs/shot/…、blobs/struct/…
      └─ 台账 decisions[] += {decision:"fail", error:"snap.mark 行未落盘（写入被收尾抢先），截图已清理"}
t2  goto(domcontentloaded) + evaluate 校准完成 → ensureSessionRow(meta.session)
      └─ 按到达顺序补写缓冲行 → snap.mark **落盘**（seq=2），ref 指向 t1 已删的文件
t3  收尾关闭浏览器
⇒ 结果：时间线有引用行、磁盘无目标文件（断链）；台账写「行未落盘」（与时间线矛盾）
```

### 5.3 为什么 B 路径看不到

本地靶场的启动窗口 = **143–165 ms**（§2.1）；`snap.mark` 候选最早也要等到 `after-response`，
而首行门在 150 ms 左右就已经打开——**`snap.mark` 永远不是「缓冲行」**，所以同步 `emit` 能拿到真实 `seq`，不会误判。
真实站点冷启动（含 `domcontentloaded` + `evaluate` 校准）实测 **1.5–10.8 s**，候选完全可能在窗口内结算 → 命中。

### 5.4 一个独立风险（M2，未修、已登记）

收尾关浏览器时，仍在「稳定窗口」（`MAX_WAIT_MS = 8000`，ADR-0004）里等着的候选会被判 `fail`
（`error` 含「页面已关闭」类字样）——**不落 `snap.mark` 行、不留磁盘文件**，档案自洽，**不产生断链引用**。
它的后果是**丢图**（可能让 `shot` 张数够不上 T1 阈值 3），属于「如实记录、不伪装成已拍」的设计选择，
本轮**不动**，改为在 runbook 里加前置门禁兜住（§11）。

---

## 6. 定性结论（第 3 步：三选一）

# **C1 —— 真缺陷，且会命中真人路径 → 必须修（已修）**

依据（全部为实测，非推断）：

1. **命中真人路径**：A 路径就是「真实站点 + 真实悬浮控件『结束采集』」，6 次里 **4 次**命中；真实站点启动窗口 1.5–10.8 s 是**常态**而非极端。
2. **命中后果是硬失败**：`verify:archive` 的 `ref 可达` 判 `FAIL`（`❌ 有 2 处 ref 断链`），而 `verify:archive` 是门禁脚本（`src/verify/verify-archive.ts`），run 会被直接判不合格。
3. **档案诚信受损**：台账写「行未落盘」而行在时间线里——这是「台账与时间线互相矛盾」，比丢图严重。
4. **可确定性复现**：`--gate=off` 6/6、`--gate=on` 0/6，因果被隔离。

排除 C2（只影响自动化 demo 路径）：**恰恰相反**——B 路径（`npm run demo`）0/6 不命中，A 路径 4/6 命中。
排除 C3（彩排方误判）：§4 三条陈述本次全部复现，「矛盾」是真实的代码行为。

---

## 7. 修复（第 4 步：最小收口）与实测

### 7.1 改动清单（3 个 `src/` + 1 个测试 + 1 个文档；全部 additive）

| 文件 | 意图 | 关键点 |
|---|---|---|
| `src/timeline/session-boot.ts` | 新增**首行门承诺** `whenSessionRowWritten(): Promise<void>`：`meta.session` 已落盘、或 writer 已封口（缓冲被丢弃）后 resolve | `ensureSessionRow` 的**三条出口**（已写过 / 已封口 / 写入被拒 & 成功）**全部** settle，保证承诺恒可达、不悬挂 |
| `src/capture/snapshot.ts` | 发出 `snap.mark` 前**有界**等待首行门打开，使该行 `seq` 在发出时即可确定 | 新选项 `awaitSessionRow?`（缺省 `undefined` = 行为与既有实现**完全一致**）；新增 `FIRST_ROW_GATE_WAIT_CAP_MS = 20_000` 与 `waitBounded()`；超时按原逻辑继续（最坏退化为既有行为，**绝不无限期挂住候选终局**） |
| `src/capture/capture-child.ts` | 生产接线一行：`awaitSessionRow: () => boot.whenSessionRowWritten()` | 插在 `new SnapshotCapture` 的 `runId` 之后 |
| `tests/snapshot-settlement.test.ts` | 回归锁：**正向**（带首行门 → 行与文件必须一一对应）+ **反向 fixture**（去掉等待 → 校验器**必须真实 FAIL**，证明校验非恒真） | 校验器：`danglingSnapRefs()`（时间线每条 `snap.mark` 引用落磁盘核存在）+ `ledgerContradictions()`（台账「行未落盘」而时间线有该行） |
| `docs/v1-acceptance-runbook.md` | 插入 `### A11 · 收尾后的 60 秒前置门禁`（§11），并在 §7 加顺序提醒、§10 加两条登记行 | 见 §11 |

**不变的契约**：接口只增不改——`awaitSessionRow` 缺省时不改变任何既有行为；`whenSessionRowWritten()` 是新增只读承诺。

### 7.2 修复后复测（A 路径，同站同命令，全新 out 目录）

| 变体 | 命令 | 次数 | 断链引用总数 | 命中 run | snap.mark 行 | kept | shot/run | 启动窗口 |
|---|---|---|---|---|---|---|---|---|
| `stdin-enter` | `AC_P1_LABEL=site-post node .scratch/t20-p1/e2e.mjs site 6` | **6** | **0** | **0 / 6** | **4** | **4** | `[1,0,1,1,1,0]` | 1359 – 3249 ms |
| `float-stop`（真实悬浮按钮） | `AC_P1_LABEL=site-float-post node .scratch/t20-p1/e2e.mjs site-float 3` | **3** | **0** | **0 / 3** | **3** | **3** | `[1,1,1]` | 1763 – 2096 ms |

**对照读法（这是本轮最有力的一组数字）**：修复前 `stdin-enter` 组同样是 **4 条 `snap.mark` 行**，产出 **8 处断链**；
修复后**同样是 4 条 `snap.mark` 行**，产出 **0 处断链**。行数不变、断链归零 ⇒ 变的正是「行与文件的一一对应」，不是「少发了行」。

**另一条独立读数**：`float-stop` 组修复前 `kept = 0 / 3`、`shot` 只有 1 张（且属于某个异常 run 的残留）；
修复后 `kept = 3 / 3`、每个 run 都留下 `snap-00001-v.png` + `snap-00001.json`。
即：**修复把「误判 fail + 删图」翻成了「keep + 留图」**，与确定性探针的 `ledgerKept 0 → 6` 完全同向。

**`verify:archive` 复测**（`run-site-post-01`，原文）：

```
✅ ref 可达(shot/struct/body/video) — 全部 1 处 blob 引用文件均存在（含 shot/struct/body/video）
❌ 目录结构 — 缺失：analysis/index.json
[verify:archive] 结论：FAIL
```

> `❌ 目录结构` 是**工装副作用**：A 路径复测为了只测截图通道，直接跑 `capture-child --run-dir`（跳过编排器的 `organize`），
> 所以 `analysis/` 本来就不存在。真人 run 走编排器（`npm start`）时该目录必然产出。
> 十项检查里**与 P-1 相关的 `ref 可达` 是 ✅**，其余 8 项也全部 ✅。
> 原文：`logs/91b-verifyarchive-sitepost01-fixed.log`

---

## 8. 不变式（本轮收口的口径）

1. **时间线里每一条 `snap.mark` 引用，其目标文件必须存在；不存在的引用不得落行。**
2. **台账（`raw/meta/snapshots.json` 的 `decisions[]`）与时间线不得互相矛盾**：
   不得出现「`decision:"fail"` 且 `error` 含『行未落盘』」而同 `why`/`ts` 的 `snap.mark` 行已在时间线里。

两条都由回归锁守卫（§9）。

---

## 9. 变异自证（第 4 步要求：改坏 → 真实 FAIL → 复原 → PASS）

**变异方法**：把 `src/capture/snapshot.ts` 的首行门等待改成**等一个立即兑现的 Promise**（= 不等定序 = 修复前行为）：

```diff
     if (this.awaitSessionRow) {
       try {
-        await this.waitBounded(this.awaitSessionRow(), FIRST_ROW_GATE_WAIT_CAP_MS);
+        await this.waitBounded(Promise.resolve(), FIRST_ROW_GATE_WAIT_CAP_MS);
       } catch {
```

> 为什么不用 `if (false && this.awaitSessionRow)`：那样 TS 会把分支内 `this.awaitSessionRow` 收窄成 `null`，
> 直接 `error TS2721: Cannot invoke an object which is possibly 'null'`，**构建不过**（实测），拿不到「真实 FAIL」的对照。

命令（单文件跑回归锁，`dist` 由 `npm run build` 产出）：

```bash
npm run build
node --test dist/tests/snapshot-settlement.test.js
```

### 9.1 变异态：真实 FAIL（原始输出片段）

```
$ grep -n "Promise.resolve(), FIRST_ROW" src/capture/snapshot.ts
1155:        await this.waitBounded(Promise.resolve(), FIRST_ROW_GATE_WAIT_CAP_MS);

$ npm run build && node --test dist/tests/snapshot-settlement.test.js
# Subtest: N1(d)：稳定判据 evaluate 抛错经唯一出口结算
ok 4 - N1(d)：稳定判据 evaluate 抛错经唯一出口结算
not ok 11 - 票20 P-1 正向：首行门缓冲期的 snap.mark 必须与其引用文件一一对应（行在、图也在）
    不得出现「引用行已落盘、目标文件已被清理」的断链引用：[{"seq":2,"file":"blobs/shot/snap-00001-v.png"}]
# tests 12
# pass 11
# fail 1
```

完整原文：`logs/93-mutation-regression-FAIL.log`

### 9.2 复原态：真实 PASS（原始输出片段）

```
$ (grep -n "变异态\|Promise.resolve(), FIRST_ROW" src/capture/snapshot.ts || echo "无残留 OK")
无残留 OK
$ grep -n "this.waitBounded(this.awaitSessionRow()" src/capture/snapshot.ts
1153:        await this.waitBounded(this.awaitSessionRow(), FIRST_ROW_GATE_WAIT_CAP_MS);
$ git diff --stat -- src/capture/snapshot.ts
 src/capture/snapshot.ts | 42 ++++++++++++++++++++++++++++++++++++++++++
 1 file changed, 42 insertions(+)

$ npm run build && node --test dist/tests/snapshot-settlement.test.js
ok 11 - 票20 P-1 正向：首行门缓冲期的 snap.mark 必须与其引用文件一一对应（行在、图也在）
ok 12 - 票20 P-1 反向 fixture：去掉首行门等待时校验器必须真实 FAIL（证明校验非恒真）
# tests 12
# pass 12
# fail 0
```

完整原文：`logs/94-restore-regression-PASS.log`

> 两态的 `git diff --stat` 都是 **42 insertions** —— 复原后与变异前的修复内容**逐字节一致**（无残留）。

---

## 10. 门禁数字（第 4 步要求）

### 10.0 收口三条命令（修复完成后，工作区终态）

| 命令 | 结果 |
|---|---|
| `npm run typecheck`（`tsc -p tsconfig.json --noEmit`） | **通过**（无输出，退出码 0） |
| `npm run build`（`tsc -p tsconfig.json`） | **通过**（无输出，退出码 0） |
| `npm test`（两车道） | 见 §10.1（默认环境）/ §10.2（干净 `TEMP`） |

> 变异自证与所有 e2e 复测完成后，`src/` 已复原并**重新构建**，`grep -rn "变异态\|Promise.resolve(), FIRST_ROW" src/` 无命中（§12.8 / §9.2）。

### 10.1 环境 A：默认 `%TEMP%`（本机已积累 66,088 个顶层条目）

```bash
npm test          # pretest = npm run build；test = node scripts/run-tests.mjs（两车道）
```

| 车道 | 结果 | 原始汇总行 |
|---|---|---|
| unit 车道（43 文件 / concurrency=8） | **FAIL** | `# tests 453 / # pass 448 / # fail 5 / # cancelled 0` |
| headful 串行车道（float-ui / concurrency=1） | **PASS** | `# tests 5 / # pass 5 / # fail 0 / # cancelled 0` |
| 总计 | **FAIL** | `unit 车道（43 文件 / concurrency=8）: FAIL` / `headful 串行车道（float-ui / concurrency=1）: PASS` |

**5 条失败逐条归因（全部有隔离复跑证据）**：

| # | 失败 | 归因 | 证据 |
|---|---|---|---|
| 1 | `not ok 27 - dist\tests\policy-completeness.test.js`（整文件，`duration_ms=511940.69`，被中止） | **环境性**：该文件 `survey()` 会**递归扫描 `os.tmpdir()`**，本机 `%TEMP%` 已有 **476,477 个目录 / 502,152 个条目**，单次 `survey()` 实测 **208.5 s**，而它在文件里被调用 **5 次** ⇒ ≥ 17 min；与票 20 P-1 无关（我的改动只碰 capture/snapshot/timeline，不碰 policy/schema）。`.scratch` 扫描只占 **194 ms**（我的诊断产物占比 0.09%） | `logs/98-survey-timing.log`（逐行复刻 `findRuns` 的独立计时脚本）|
| 2 | `not ok 344 - 票19 增强（P1#1）：--out 把事实汇总写到指定路径`（`verify-archive.test.js`） | **已登记**：`error: 'spawnSync …node.exe EBUSY'` / `code: 'EBUSY'` —— 即任务书里登记的「`verify-archive.test.js` 的 `spawnSync … EBUSY`」 | 日志原文 `logs/90-npmtest.log:2833` 起 |
| 3 | `not ok 369 - 票 07 · 标准档：视频分段/连续/可播放 + 轮转配额 + 长图分块 + degrade[]`（`video-budget.test.js`） | **已登记**：视频覆盖 88–89% 掉在 90% 线下 | 任务书登记项 |
| 4 | `not ok 304 - 票08 集成：document 型提交 / 无变化轮询 / 连续刷新风暴`（`snapshot-result-protection.test.js`） | **CPU 饥饿连带**：其子断言 `not ok 4 - ⑨-3 连续刷新风暴…` 断言 `结果态行 bySubmitSeq 应等于最近 submit 的 seq（到达序）: 133 !== 141`。**隔离复跑该文件 = `# tests 25 / # pass 25 / # fail 0`** ⇒ 不是我的回归，也不是真失败 | `logs/97-snapshot-result-protection-alone.log` |
| 5 | （同上，`304` 的子断言） | 非独立失败 | 同上 |

> 第 1 条与环境争抢 CPU 8.5 min，是第 4 条（以及当时并行跑的若干计时敏感用例）失败的**直接原因**：同批日志里 `N1(a)` 耗时 **9160 ms**（正常量级 ~百毫秒），即 CPU/事件循环被抢占的旁证。

### 10.2 环境 B：把 `TEMP`/`TMP`/`TMPDIR` 指向**新建空目录**后重跑（消除「本机 `%TEMP%` 已积累 6.6 万条目」这一环境噪声）

```bash
export TEMP="C:/Users/lyx37/AppData/Local/Temp/p1-clean" TMP="$TEMP" TMPDIR="$TEMP"
node -e "console.log(require('os').tmpdir())"   # → C:\Users\lyx37\AppData\Local\Temp\p1-clean
npm test
```

| 车道 | 结果 | 原始汇总行 |
|---|---|---|
| unit 车道（43 文件 / concurrency=8） | **FAIL** | `# tests 462 / # pass 456 / # fail 6 / # cancelled 0` |
| headful 串行车道（float-ui / concurrency=1） | **PASS** | `# tests 5 / # pass 5 / # fail 0 / # cancelled 0` |
| 总计 | **FAIL** | 耗时 **3 分 04 秒**（对比环境 A：同样位置停滞 >8.5 分钟仍未完成） |

**6 条失败逐条归因**：

| # | 失败 | 归因 |
|---|---|---|
| 1 | `not ok 262 - §2-F1：正式 B 类**用户数据面**全部解析到已声明 policy`（`policy-completeness.test.js`） | **与 P-1 无关的既存缺口**：该判据在**扫描到的真实产物**里报出 7 个「未登记 policy」的正式生产面位置（`/flows/*/steps/*/stepLabel`、`/evidence/size/warning`、`/overview/integrity/tornTail`、`/ws/*/src`、`/summary/dialogOverlays/*/dialog`、`/reportView/gapFill/keySemantics`、`/runs/*/gapFillFor`），**全部属于 organize/report 产物**，与截图/时间线通道无关；环境 A 下该文件因 `os.tmpdir()` 扫描而**根本跑不完**，所以这条真实缺口此前不可见 |
| 2 | `not ok 313 - 票08 集成：document 型提交 / 无变化轮询 / 连续刷新风暴`（`snapshot-result-protection.test.js`） | **负载敏感的易碎用例**：其失败子断言在两次全量运行里**不是同一条**（环境 A = `⑨-3 连续刷新风暴`；环境 B = `⑨-1 document 型提交` + `⑨-5 additive 总验证`），而**隔离单跑该文件 = `# tests 25 / # pass 25 / # fail 0`** ⇒ 非确定性，非本次回归 |
| 3 | `not ok 353 - 票19 增强（P1#1）：--out 把事实汇总写到指定路径`（`verify-archive.test.js`） | **已登记**：`spawnSync …node.exe EBUSY` |
| 4 | `not ok 378 - 票 07 · 标准档：视频分段/连续/可播放 + 轮转配额 + 长图分块 + degrade[]`（`video-budget.test.js`） | **已登记**：视频覆盖 88–89% 掉在 90% 线下 |

> 结论：**两车道里都没有出现任何「P-1 同族」的新失败**；`snapshot-*.test.js` / `session-boot.test.js` 全部通过（含本轮新增的两条回归锁）。
> 剩下的 4 类失败中，**2 类已登记、1 类隔离复跑全绿、1 类是既存的 policy 缺口（环境 A 掩盖了它）**。

### 10.3 与 P-1 直接相关的隔离复跑

```bash
node --test dist/tests/snapshot-settlement.test.js dist/tests/session-boot.test.js
node --test dist/tests/snapshot-result-protection.test.js
```

| 文件 | 结果 |
|---|---|
| `snapshot-settlement.test.js` + `session-boot.test.js`（合并单跑） | **`# tests 16 / # pass 16 / # fail 0`**，其中新增回归锁 = `ok 15`（正向）/ `ok 16`（反向 fixture） |
| `snapshot-settlement.test.js`（单跑，变异自证用） | 变异态 **`# tests 12 / # pass 11 / # fail 1`**；复原态 **`# tests 12 / # pass 12 / # fail 0`** |
| `snapshot-result-protection.test.js`（票 08，单跑） | **`# tests 25 / # pass 25 / # fail 0`** |

> 原始输出：`logs/99-settlement-boot-alone.log`、`logs/97-snapshot-result-protection-alone.log`、
> `logs/93-mutation-regression-FAIL.log`、`logs/94-restore-regression-PASS.log`。

---

## 11. 真人 run 前置门禁（第 5 步，已写进 runbook）

见 `docs/v1-acceptance-runbook.md` **§3 `### A11 · 收尾后的 60 秒前置门禁`**（插在 A10「结束采集」之后、§7 全量机器检查之前）。
要点摘录：

- **命令**（把 `<runAId>` 换成 `out/` 下新出现的 `run-...`）：

```bash
RUN=<runAId>
s=$(ls out/$RUN/raw/blobs/shot/ | wc -l); t=$(ls out/$RUN/raw/blobs/struct/ | wc -l)
m=$(grep -c '"kind":"snap.mark"' out/$RUN/raw/timeline.ndjson); v=$(ls out/$RUN/raw/blobs/video/ | wc -l)
echo "shot=$s struct=$t snapmark=$m video=$v"
npm run verify:archive -- $RUN | grep -E "ref 可达|断链|不可达|结论"
```

- **判据一句话**：**`shot ≥ 3` 且 `struct ≥ 3` 且 `video ≥ 1` 且 ref 行是「全部可达」= 过；任何一项不过 → 当场作废重采。**
- **通过 / 作废标准**：

| 看什么 | 通过 | 当场作废、本次 re-take |
|---|---|---|
| `shot=` / `struct=` | ≥ 3 | **0**（④⑤⑨ 无硬证据） |
| `snapmark=` | ≥ 3，且每条行的 `shot.ref.file` 都能在 `raw/` 下找到 | — |
| `video=`（标准档） | ≥ 1 | **0** |
| `verify:archive` 的 ref 行 | `✅ ref 可达(shot/struct/body/video) — 全部 N 处 blob 引用文件均存在` | 出现「**断链 / 不可达**」→ **run 作废重采** |
| （修复后新增）台账矛盾 | 台账里不得有「`行未落盘`」而时间线有该 `snap.mark` 行 | 出现即视为断链同族，作废重采 |

- **为什么不只看 `ls raw/blobs/shot/`**：`ls` 只证明「磁盘上有图」，证明不了「**时间线里每条引用行都有图**」。
  P-1 的形态恰恰是「图被删了、引用行还在」——`ls` 甚至会看到「有别的图」而误判通过。
  只有 `verify:archive` 的 ref 可达性检查（逐条把 `snap.mark` 的 `shot/struct` 引用落到磁盘上找）才能把**引用行**与**磁盘文件**一一对上。

**runbook 内的落点**（本轮实际改动）：
1. 新增 `### A11 · 收尾后的 60 秒前置门禁`（含命令、判读表、判据、为什么不只看 `ls`）；
2. `## 7. 操作结束后的机器检查` 顶部加**顺序提醒**（先过 A11，再跑全量检查）；
3. `## 10. 已知会出现的现象` 加**两条登记行**：M2（收尾丢图、档案自洽、不判断链）与 M1（断链本体、已修、须当场验一次）。

---

## 12. 未验证项 / 旁证登记（如实登记，不做推断）

| # | 项 | 未验证的原因 |
|---|---|---|
| 12.1 | 宿主 safe-delete shim 的**批量删除闸门**（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`，threshold 50，按 turn 计）对本会话里 `npm test` 的影响 | 该闸门是**宿主侧**注入的 `node-safe-delete-shim.cjs` 行为（`shouldBypassSafeDelete` 对 `isUnderAnyTempDir` 整条豁免）。产品代码 `src/` 的 `rmSync` 目标全部落在 OS 临时目录（bypass），**不受影响**；该计数是「本会话已删约 50 项」的累计。**未能证伪**「部分测试对非临时目录的删除也会累积到该闸门」，故单独登记 |
| 12.2 | 彩排报告 §6.3 P-1 的原 run（R3）与本次 A 路径是否**逐字节同因** | R3 用 `--demo-stop enter`、目标 `https://www.saucedemo.com/`；本次 A 路径同站同入口 4/6 复现同一 error 文案与同一断链形态（`shot:` + `struct:` 两条），但 R3 的原始 run 目录未在本轮被重新分析（只读了彩排报告的文字结论） |
| 12.3 | 长会话下的首行门等待对**吞吐**的影响 | 首行落盘后 `whenSessionRowWritten()` 立即 resolve，正常路径无额外等待；**未做**高负载/长会话压测，故不给出吞吐数字 |
| 12.4 | M2（收尾丢图）的彻底修复 | 本轮只做「登记 + 前置门禁兜底」，**未动** `MAX_WAIT_MS` 稳定窗口与收尾关浏览器的时序（ADR-0004 冻结值，改动面与风险都超出 P-1 最小收口） |
| 12.5 | `npm test` 在**本机默认 `%TEMP%`** 下会在 `policy-completeness.test.js` 上停滞（两次同点，实测 `duration_ms=511940.69` 仍未结束） | **已量化**（不再是「未知」）：该文件的 `survey()` 递归扫描 `os.tmpdir()`，本机 `%TEMP%` = **66,088 个顶层条目 / 476,477 个目录 / 502,152 个条目**，单次 `survey()` = **208.5 s** × 5 次调用 ⇒ ≥ 17 min。**未修**（`tests/policy-completeness.test.ts` 不在本次可改清单内，且与 P-1 无关）。⚠️ **工装失误**：首次 `npm test` 的原始日志被第二次重跑**覆盖丢失**，仅保留观测证据 → `logs/90-npmtest-aborted-evidence.md`（明确标注为非原始日志） |
| 12.6 | 「项目自身测试会往 `os.tmpdir()` 泄漏临时目录，且有一个测试会递归扫描 `os.tmpdir()`」这一自劣化链条，是否需要一个「清理/隔离」的正式处置 | 实测 `%TEMP%` 顶层 **65,010 / 66,088 条**以 `ac` 开头（本项目测试自建），说明泄漏是**本项目长期积累**造成的；本次只用「把 `TEMP` 指向空目录」绕过以取得可用门禁读数（§10.2）。**是否要改测试的扫描范围 / 加清理，不在 P-1 授权面内**，如实登记 |
| 12.7 | `policy-completeness.test.js` 的 §2-F1 报出的 7 个「未登记 policy 正式生产面」缺陷本体 | 本轮**只登记不修**（该测试与 policy 面都不在本轮授权清单内，且与 P-1 无关）。它此前被环境 A 的扫描停滞**掩盖**：文件级 `not ok` 让人以为是环境问题，实际是真实缺口 |
| 12.8 | 复现工装的**复用同名 out 目录**陷阱（自查已修正） | 本轮踩过：`e2e.mjs` 的 `site` 模式复用 `out/site-01/run-site-01`，第二次运行时 capture-child 要清理已存在的 `profile/run-site-01`，被**宿主 safe-delete 批量闸门**拦下（`SAFE_DELETE_BULK_CONFIRM_REQUIRED {"count":212,"threshold":50,"scope":"turn"}`）→ 6 次 run **全部启动失败 `exit=1`**，而 `analyze.mjs` 读到的是**上一轮的陈旧产物**（表现为「窗口数字与上一轮逐位相同」）。已给工装加 `AC_P1_LABEL`（每次换新目录名，避开删除闸门），并用 `site-post` / `site-float-post` 重跑（§7.2）。**教训：复用 out 目录会让「实测」退化成「复读旧数据」，且表面完全看不出来** |

---

## 13. 原始日志索引（不裁剪）

| 文件 | 内容 |
|---|---|
| `logs/demo.jsonl` / `logs/demo-01..06.log` | B 路径 6 次原始 stdout+stderr + 汇总行 |
| `logs/site.prefix.jsonl` / `logs/site-0N.prefix.log`（N=01..06） | A 路径（`stdin-enter`）**修复前** 6 次 |
| `logs/site-float.prefix.jsonl` / `logs/site-float-0N.prefix.log`（N=01..03） | A 路径（真实悬浮按钮）**修复前** 3 次 |
| `logs/site-post.jsonl` / `logs/site-post-0N.log`（N=01..06） | A 路径（`stdin-enter`）**修复后** 6 次 |
| `logs/site-float-post.jsonl` / `logs/site-float-post-0N.log`（N=01..03） | A 路径（真实悬浮按钮）**修复后** 3 次 |
| `logs/demo-slow.jsonl` / `logs/demo-slow-01..03.log` | 慢节奏对照 3 次 |
| `logs/probe-gate-off.json` / `logs/probe-gate-on.json` | 确定性探针各 6 次明细 |
| `logs/probe-sink-buggy.json` / `logs/probe-sink-fixed.json` | 探针「接线漏 `onRowWritten`」纠错前后对照（§1.3 的教训证据） |
| `logs/91-verifyarchive-site01-prefix.log` | 修复前 A 路径档案的 `verify:archive` 原文（`❌ 有 2 处 ref 断链`） |
| `logs/91b-verifyarchive-sitepost01-fixed.log` | 修复后 A 路径档案的 `verify:archive` 原文（`✅ 全部 1 处 … 均存在`） |
| `logs/92-verifyarchive-demo01-prefix.log` | B 路径档案的 `verify:archive` 原文（`✅ 全部 2 处 … 均存在`） |
| `logs/93-mutation-regression-FAIL.log` | 变异自证·变异态（`not ok 11`，`# pass 11 / # fail 1`） |
| `logs/94-restore-regression-PASS.log` | 变异自证·复原态（`# pass 12 / # fail 0`） |
| `logs/90-npmtest.log` | `npm test` 全量门禁原始输出（环境 A：默认 `%TEMP%`） |
| `logs/90-npmtest-cleanTEMP.log` | `npm test` 全量门禁原始输出（环境 B：`TEMP` 指向新建空目录） |
| `logs/90-npmtest-aborted-evidence.md` | 首次 `npm test` 的**观测证据 + 事后定位**（非原始日志，原日志被重跑覆盖丢失，见 §12.5） |
| `logs/96-policy-completeness-alone.log` | `policy-completeness.test.js` 单跑被 `timeout 150` 杀掉（`EXIT=124`） |
| `logs/97-snapshot-result-protection-alone.log` | 票 08 集成单跑（`# pass 25 / # fail 0`） |
| `logs/98-survey-timing.log` | `survey()` 扫描成本量化（`.scratch` 194 ms / `os.tmpdir()` 208.5 s） |
| `logs/99-settlement-boot-alone.log` | 回归锁 + `session-boot` 单跑（`# pass 16 / # fail 0`） |
| `logs/invalid/`（含 `README.md`） | **无效复跑的现场留证**：复用同名 out 目录导致 6 次 run 启动失败、`analyze` 读到陈旧产物（见 §12.8）。**不要当作数据使用** |
