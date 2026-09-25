# 票 20（V1 端到端验收）A 半 · **独立复审报告**

- 复审人：独立复审子代理（**未参与**本批改动实现）
- 基线：`a9bbdbd`（已推送）
- 待审 delta：`package.json`（+1 行）、`src/verify/verify-sample.ts`（+33 −10）、新增 `docs/v1-acceptance-runbook.md` / `docs/v1-acceptance-record-sheet.md`、线索文件 `.scratch/t20-rehearsal/REPORT.md`
- 复审纪律：只读为主；未改 `src/**` `tests/**` `package.json` `docs/**` `README.md`；未 `stash/checkout/reset/restore`；未 `commit/push`。旧版本一律用 `git show a9bbdbd:<path>` 取。
- 复审环境：Windows 11 + Git Bash；`dist/` 保持原样（未重建、未变异；实测 `dist/src/verify/verify-sample.js` 已含 `forward`/`reverse`，与工作树一致）。

---

## 0. 结论

### **PASS WITH NON-BLOCKING NOTES**

理由：

1. **三个缺陷（B-1/B-2/B-3）全部为真**，且不是"测试凑数"式的伪缺陷——我用基线代码 + 真实产物双向独立复现（见 §1）。
2. **B-1 修复正确且必要**；入口全表对照后确认**没有第二个登记入口缺失**（见 §3）。
3. **B-3 修复诚实**，不掩盖真实空值（见 §2.4）。
4. **B-2 的"假空"判断正确**，但**修复本身引入了一处口径错误**：把 `reverse`（反向信号源分类）与 `forward`（正向归因）**合并成一个 T3 计数**，导致条数虚高与语义混淆。该问题**在真实产物中已经兑现**（公开站 run R3 的"T3 实际 2 条"= 0 正向 + 2 反向；历史 run 的"17 条"里 12 条是反向、其中 2 条 `src=excluded`），并且这 12 条**全部无 `evidence`**，违反清单 §2.8「`evidence` seq 可回 raw 核到行」。
5. **未越过阻塞线**：所有已观测 run 中，即使剔除全部反向条目，正向链路数仍 ≥3（R2 6 条、历史 5 条）或两种口径都 <3（R3），**没有出现"靠反向条目把 T3 抬过 ≥3 阈值"的假通过**；且每行都带 `basis=`/`src=` 标签、章节尾明确写「脚本只导出清单，不代替人判断」。故定为**非阻塞**，但**必须在真人 run 前修正计数口径**（只提方案，未改代码）。

---

## 1. 真实性核查：三个缺陷是真的吗？

### 1.1 基线与 delta（原始输出）

```
$ git diff a9bbdbd --stat
 package.json                |  1 +
 src/verify/verify-sample.ts | 42 ++++++++++++++++++++++++++++++++----------
 2 files changed, 33 insertions(+), 10 deletions(-)
```

（注意：`src/verify/verify-sample.ts` 的 `git diff --stat` 显示 42 行变更 / +33 −10，与票面一致。）

### 1.2 B-1：入口缺失 —— **属实**

```
$ git show a9bbdbd:package.json | sed -n '15,40p'
    "verify:archive": "node dist/src/verify/verify-archive.js",
    "verify:evidence": "node dist/src/verify/verify-evidence.js",
    "verify:sample": "node dist/src/verify/verify-sample.js",
    "verify:report": "node dist/src/verify/verify-report.js",
    "verify:v1": "node dist/src/verify/verify-v1.js",
```
→ 基线 `scripts` 中**确实没有** `verify:sensitive`；而 `docs/v1-acceptance-checklist.md` §3 入口表与 `README.md:170` 都登记了它。**缺陷成立**。

### 1.3 B-2：T3 关联链路恒为 0 —— **属实**

旧实现（`git show a9bbdbd:src/verify/verify-sample.ts`，第 55-57 行）：

```ts
  for (const key of ['links', 'entries', 'correlations']) {
    if (Array.isArray(doc[key])) arrays.push(...(doc[key] as unknown[]));
  }
  if (arrays.length === 0 && Array.isArray(doc)) arrays.push(...(doc as unknown[]));
```

独立统计**全部 130 个 `analysis/correlation.json`**（`out/**` + `.scratch/t20-rehearsal/**`）的顶层键：

```
top-level keys frequency (of 130 files):
   v 130 / kind 130 / runId 130 / forward 130 / reverse 130 / chains 130
   vocabulary 122 / schema 8 / generatedAt 8 / rawCompletedAt 8 / params 8 / summary 8
=== links/entries/correlations key present? ===
   links 0   entries 0   correlations 0
```

且顶层**从无裸数组**形态（130/130 均为 dict）→ 旧代码两条路都进不去 → **T3 恒 0**。**缺陷成立，且是 100% 必然的假空**。

真实条目字段（生产形态）：

```
=== forward item shapes ===
 128  keys=actionSeq,alts,basis,causality,deltaMs,reqSeq
  60  keys=actionPack,actionSeq,alts,basis,causality,deltaMs,reqPack,reqSeq
  36  keys=actionKind,actionName,actionPack,actionSeq,alts,basis,causality,deltaMs,evidence,evidencePack,evidencePackTotal,reqPack,reqSeq,requestId
  28  keys=actionSeq,alts,basis,causality,deltaMs,reqPack,reqSeq
=== reverse item shapes ===
 478  keys=candidates,cls,snapSeq,why
   8  keys=candidates,cls,evidence,evidencePack,evidencePackTotal,snapSeq,snapshotId,windowStart,wsFrames
```
→ **正向无 `seq` 字段（用 `reqSeq`）；反向无 `seq` 字段（用 `snapSeq`）**——这正好解释修复为何必须加 `seqOf`。

同 run 修复前后对照（R2 = `run-2026-09-25T142908-c6bd`）：

```
$ cat .scratch/t20-rehearsal/before-fix/correlation.sample.json
[]
$ cat .scratch/t20-rehearsal/out2/run-2026-09-25T142908-c6bd/verification/samples/correlation.sample.json  (修复后)
(6 条正向 + 1 条反向，见 index.md T3 段)
```
该 run 的 `analysis/correlation.json` 实际 `forward n= 6  reverse n= 1` → 修复后 `T3=7`。**"0 → 7"数字属实**。

### 1.4 B-3：T5 `name` 恒为空 —— **属实**

旧实现：`const names = Array.isArray(d.names) ? ... : '';`

独立统计**全部 130 个 `analysis/coverage.json` 的 506 条 `discovery[]` 条目**：

```
=== discovery item shapes ===
456 disc keys=... name,normPath,... nameType=str namesType=NoneType
 50 disc keys=... name,normPath,... nameType=str namesType=NoneType
```
→ **`name` 100% 是字符串，`names` 100% 不存在（`NoneType`）**。旧代码读数组 `names` → **恒空串**。**缺陷成立**，且同样是 100% 必然。

修复前后对照：

```
before-fix/coverage.sample.json :  [{ "kind":"link", "name":"",       "pagePath":"/lab" }]
修复后（同 run）                :  [{ "kind":"link", "name":"返回首页", "pagePath":"/lab" }]
真实 coverage.json discovery   :  {"kind":"link","name":"返回首页","pagePath":"/lab","status":"discovered-only"}
```
公开站 R3 三例亦对上：`input/Username`、`input/Password`、`input/Login`。**"name 空串 → 返回首页"属实**。

### 1.5 形态稳定性小结（要求 ≥3 个不同 run）

| 产物 | 观察面 | 形态 | 稳定性 |
|---|---|---|---|
| `correlation.json` | **130 文件 / 5 个根（`out/`、rehearsal `out/out2/out3/hist`）** | 顶层 `forward`+`reverse`+`chains` | **稳定一致（130/130）**；仅 8 个新 run 多带 `schema/generatedAt/rawCompletedAt/params/summary` |
| `coverage.json` | 130 文件 | 有 `discovery` 的四类形态（见下） | 形态**不唯一但 `name` 字段恒定** |
| `discovery[]` 条目 | 506 条 | `name` 字符串 / 无 `names` | **稳定一致（506/506）** |

`coverage.json` 的**多种形态**（已列全）：
1. `gaps,kind,knownBlindSpots,runId,stats,v`（98 文件，**无 `discovery`**）
2. `discovery,discoveryStats,gaps,kind,knownBlindSpots,reportView,runId,runs,stats,unmatchedInteractions,v`（19）
3. `discovery,gaps,generatedAt,kind,knownBlindSpots,rawCompletedAt,reportView,runId,runs,schema,stats,v`（8）
4. `discovery,discoveryStats,downloads,downloadsNote,gaps,...,unmatchedInteractions,v`（5）

→ **`discovery` 不是所有 run 都有**（98/130 没有），这属正常的版本演进，非本次缺陷。

**§1 判读：三个缺陷均属实，无一是"误判写成缺陷"。**

---

## 2. 修复是否引入误报 / 口径错误（本轮最重要）

### 2.1 `reverse` 计入「T3 关联链路抽验」条数 —— **语义不对，已构成口径错误（非阻塞但必修）**

**我的裁定：合并计数不合适。** 清单原文：

- `docs/v1-acceptance-checklist.md:202`：「正向：basis 三档 + 候选列表 + alts；**反向：`src` 信号源分类 single / multi:N / ws / other**」
- `:203`：「抽样 **≥3 条**真实链路，每条都能在 `correlation.json` 里找到正向候选（带 basis 标注）**与/或**反向 `src` 分类，且 `evidence` seq 可回 raw 核到行」
- `:324`：「T3 | ⑧ 关联链路抽验 | 抽样条数 | **≥3 条真实链路** | 08 演示以 baidu 2611 行 / **正向 20 条**为样本，抽 3 条可覆盖 basis 三档」

即：清单把**正向候选**与**反向信号源分类**当两类信息**并列登记**（"与/或"），但**阈值计数的单位是"真实链路"**，且示例样本取自**正向**。

修复用 `basis` 与 `src` 两个字段区分——**是否够？不够。** 理由是：

**(a) 条数虚高：已在真实产物中兑现（不是假设）**

```
# 公开站 run R3 (run-2026-09-25T145433-0273)
R3 forward n= 0  reverse n= 2
  rev {"snapSeq":6,  "cls":"single", "evidence":[6,5]}
  rev {"snapSeq":19, "cls":"single", "evidence":[19,5]}
summary= {"actions":0, ..., "requests":{...,"attributed":0, ...}, "reverse":{"participating":2,...}, "chains":{"assembled":0,...}}
```
而 `index.md` 写的是：

```
## T3 关联链路抽验（阈值 ≥3 条）— 实际 2 条
- [seq 6]  basis=— src=single evidence=[6,5]
- [seq 19] basis=— src=single evidence=[19,5]
```
→ **该 run 正向链路 = 0 条、`requests.attributed=0`，但章节仍报"实际 2 条"**。复核人按手册 §8 第⑧条「抽验 ≥3 条**真实链路**」去读，会把 2 条"反向信号源分类"当成 2 条链路。**这正是 (a)+(b) 两个风险同时兑现**。

```
# 历史 run 5b96 (run-2026-09-10T15-44-34-5b96) 修复后
## T3 关联链路抽验（阈值 ≥3 条）— 实际 17 条
- [seq 24] basis=url-evidence evidence=[]
- [seq 26] basis=last-of-many evidence=[]
- [seq 48] basis=window evidence=[]
- [seq 60] basis=window evidence=[]
- [seq 65] basis=window evidence=[]
- [seq 9]  basis=— src=single   evidence=[]
- [seq 32] basis=— src=single   evidence=[]
- [seq 36] basis=— src=other    evidence=[]
- [seq 41] basis=— src=other    evidence=[]
- [seq 51] basis=— src=single   evidence=[]
- [seq 54] basis=— src=other    evidence=[]
- [seq 57] basis=— src=other    evidence=[]
- [seq 72] basis=— src=other    evidence=[]
- [seq 74] basis=— src=other    evidence=[]
- [seq 88] basis=— src=other    evidence=[]
- [seq 92] basis=— src=excluded evidence=[]
- [seq 95] basis=— src=excluded evidence=[]
```
17 条里 **12 条是反向**（占 71%），其中 **2 条 `src=excluded`（明确"被排除"的信号源）也被计为"关联链路"**——语义上明显说不通。

**(b) 语义混淆：`basis`+`src` 只能做到"逐行可辨"，做不到"计数可辨"。** 章节标题与"实际 N 条"这个聚合数字**只有一份**，没有区分正向/反向；单行标签救不了聚合数字。

**(c) 额外发现（同一处口径问题）：12 条反向条目 `evidence=[]`（空）**，直接违反清单 §2.8「每条……且 `evidence` seq 可回 raw 核到行」。历史 run 的 5 条正向 `evidence` 亦为 `null`（见 §2.2）。

**我认为正确的口径 + 最小改法（只提方案，不改代码）**：

1. **计数分离**（首选，改动最小）：`index.md` 的 T3 段与 `SampleManifest.thresholds` 之外的展示层改为
   `## T3 关联链路抽验（正向链路 N 条 / 反向信号源 M 条；阈值 ≥3 条真实链路，**仅正向计**）`；
   或保持合并展示但把标题改为中性词（如「T3 关联链路与信号源抽验」），并**显式写明阈值只对正向链路计**。
2. **`excluded` 应排除或单列**：`src=excluded` 属"被排除的信号源"，与 T3 无关；至少应单列并注明「不计入链路」。
3. **无 `evidence` 的条目应显式降级标注**：渲染 `evidence=[]` 时追加 `（无 evidence，不能回 raw 核行）`，避免复核人误认为"有链路可核"。
4. **（可选，建议登记）** `correlation.json` 另有 `chains[]` 字段（61 个 run 非空，max 2 条），其条目形如
   `{"actionSeq":22,"actionKind":"submit","reqSeq":25,"respSeq":29,"respStatus":200,"snapSeq":31,"complete":1}`——
   这才是**字面意义上的"操作-请求-结果完整链路"**，而修复选的 `forward`（归因候选）+`reverse`（信号源分类）都不是"完整链路"。
   本次不算修复缺陷（旧代码也不认 `chains`），但**建议单列登记**：T3 若要贴字面，应优先/同时采 `chains`。

> 与"清单允许与/或"的辨析：清单的"与/或"约束的是**每条样本的可核对性**（能否找到正向候选或反向分类），**不是**允许把反向条目当作链路**计入条数**。修复把两件事混了。

### 2.2 `seqOf()` 用 `reqSeq`/`snapSeq` 兜底 —— **与 §2.8 不够一致，但危害轻微；渲染措辞有歧义**

```
  const seqOf = (o: Record<string, unknown>): number => {
    for (const k of ['seq', 'reqSeq', 'snapSeq'] as const) if (typeof o[k] === 'number') return o[k] as number;
    return -1;
  };
  ...
  ...correlationLinks.map((c) => `- [seq ${c.seq}] basis=${c.basis ?? '—'}${c.src ? ' src=' + c.src : ''} evidence=${JSON.stringify(c.evidenceSeqs)}`)
```

- **`- [seq N]` 指向哪个字段？** 生产形态下 `reqSeq`（正向）/ `snapSeq`（反向）——**不是** `evidence` 的 seq，也不是 `evidence[0]` 的语义别名。代码只保证"是个数"，**不保证 `N ∈ evidenceSeqs`**。
- **会不会让复核人误以为它是 `evidence` 的 seq？** **会**：标签写的是裸 `[seq N]`，而同一行尾部又有 `evidence=[...]`；手册 §8 第⑧条又要求「回 `raw` 用 seq 核到行」，复核人很容易把 `[seq N]` 当成"该链路的 evidence seq"。
- **实际巧合（已验证，但不构成保证）**：在 R2（新形态）中 `N` 恰好 == `evidence[0]`——正向 `[seq 3]/[15]/[18]/[30]/[38]/[72]` 对应 `evidence=[3,…]/[15,…]/[72,…]`；反向 `[seq 62]` 对应 `evidence=[62,32,41]`。在历史形态中 `evidence=[]`，`N` 与 evidence 无对应关系。
- **与"evidence seq 可回 raw 核到行"一致吗？** **部分一致**：`reqSeq`/`snapSeq` 本身也是 raw 时间线的 seq，能核到行（即"能核到**请求行/快照行**"），但核到的**不是 `evidence` 那一行**。清单要求的是后者。

**建议最小改法（只提方案）**：把定位字段名显式化并区分来源，例如渲染为
`- [reqSeq 3] basis=… evidence=[3,10,8,9]` / `- [snapSeq 62] src=multi:2 evidence=[…]`；
或在 `SampleManifest.correlationLinks` 上增加 `locator: 'reqSeq' | 'snapSeq' | 'seq'` 字段供渲染使用。

### 2.3 键名宽松匹配 —— **我的裁定：不算"为通过测试而放宽判据"，属如实兼容**

理由：
1. 生产形态 130/130 使用 `forward`/`reverse`，`links`/`entries`/`correlations` 出现 **0 次**（§1.3 实测）。新增三个键是**修复"看不见真实数据"**，不是放宽阈值。
2. **保留**旧键（`links`/`entries`/`correlations`/裸数组）是**向后兼容**：`tests/verify-sample.test.ts` 的合成 fixture 用的是老键；保留它们使测试无需改写即可通过——但这**不构成"放宽"**，因为判据本身（条数/阈值）没有被改松，改的只是**数据发现层**。
3. 真正值得警惕的"放宽"发生在 §2.1（把 `reverse` 计入条数），与本条是两件独立的事。

→ **本条判读：如实兼容，可接受。** 唯一提示：裸数组分支 `if (arrays.length === 0 && Array.isArray(doc))` 在生产中不可达（130/130 是 dict），保留无害。

### 2.4 `name` 优先级（先 `name`，再 `names`）是否掩盖真实空值？—— **不掩盖**

```
        const nm =
          typeof d.name === 'string'
            ? d.name
            : Array.isArray(d.names)
              ? (d.names as unknown[]).map(String).join('/')
              : '';
```
- 若真实 `name` 是**空字符串** `""`（合法的"空值"），`typeof "" === 'string'` 为真 → `nm = ""` → **如实暴露，不被 `names` 兜底掩盖**。
- 若 `name` 是 `null`/`undefined`（缺失）且 `names` 存在 → 回退到 `names`。实测 **`names` 在 506/506 条目中不存在**，故该分支在生产中不可达，只服务合成 fixture。
- 唯一理论盲点：若生产者**同时**给出 `name:""` 与 `names:["x"]`，会显示空串（`name` 优先）——这是"优先生产形态"的正确取舍，且该形态未观测到。

→ **本条判读：诚实，无误报风险。**

### 2.5 附带发现（供登记，不改代码）

- `last-of-many` **不在**清单 Q3 的「四档词表」（`url-evidence`/`window`/时间邻近/multi）字面里，但它是生产端正式词表（`src/organize/correlation.ts:49` `export type Basis = 'url-evidence' | 'window' | 'last-of-many' | 'none'`；`correlation.ts:242` 赋值）。修复**如实透传**，无问题；但这意味着 R2 的 T3=7 里 **5 条 basis 都是 `last-of-many`**，**并不能"覆盖 basis 三档"**（清单 §5 注期望抽 3 条覆盖三档）。这是**数据面事实**，不是修复缺陷，建议在票 20 报告里如实登记。
- `src` 的值在历史 run 中出现 **`excluded`**，超出清单 §2.8 列举的 `single / multi:N / ws / other` 四类 → **生产者侧词表漂移**，建议登记（本次修复如实透传，反而把它暴露出来了，这是好事）。
- R2 的 `correlation.json` 顶层 `vocabulary` 为 **`null`**（122 个老 run 为非 null 字符串），属版本演进差异，非本次缺陷。

---

## 3. 入口缺失（B-1）的范围核查

### 3.1 全表对照（我独立对了一遍，不只 1 个入口）

| 文档登记的入口 | 出处 | `package.json` scripts（修复后） | 实测可跑 |
|---|---|---|---|
| `npm run verify:v1 -- <runId>` | checklist §3 / README:174 / runbook §7 | `verify:v1` ✓ | ✓ |
| `verify:archive` | checklist §3 / README:169 | `verify:archive` ✓ | ✓ |
| **`verify:sensitive`** | **checklist §3 / README:170** | **修复前缺失 → 现 `✓`** | **✓（实测 exit 0）** |
| `verify:evidence` | checklist §3 / README:171 | `verify:evidence` ✓ | ✓ |
| `verify:sample` | checklist §3 / README:172 | `verify:sample` ✓ | ✓ |
| `verify:report` | checklist §3 / README:173 | `verify:report` ✓ | ✓ |
| `npm start` / `npm start -- --url <URL>` | runbook §3/§5 | `start` ✓ | ✓（REPORT §4.2 实测） |
| `npm run build` / `typecheck` | runbook §2 | ✓ / ✓ | ✓ |
| `npm run demo -- --out <dir>` | README:180 | `demo` ✓ | ✓（REPORT R1/R2 实测） |
| `npm run fixture` | runbook §4.1 / README:167 | `fixture` ✓ | ✓（REPORT §4.1 实测 HTTP 200） |
| `npm run organize -- <x> --gap-fill-for <y>` | runbook §5.5 | `organize` ✓ + `--gap-fill-for` 解析见 `organize-cli.ts:1036,1042,1049` | 静态核对成立（见 §4.2） |
| `npm run export` / `npm run capture` | README:168 | ✓ / ✓ | 非本票范围 |
| `node scripts/crash-drill.js` | runbook §7 / README:175 | 文件存在（27144 B） | 静态核对成立 |

**逐字提取对照**（docs + README 中出现的全部入口 vs scripts 键）：

```
文档引用入口统计：npm start / npm run build / typecheck / demo / fixture / capture / organize /
export / verify:v1 / verify:archive / verify:sensitive / verify:evidence / verify:sample /
verify:report / node scripts/crash-drill.js
package.json scripts：build typecheck pretest test test:unit test:headful start capture
organize export verify:archive verify:sensitive verify:evidence verify:sample verify:report
verify:v1 demo fixture
```
→ **除 `verify:sensitive` 外，无任何登记入口缺失。实现方"只发现 1 个"是准确的，没有漏报。**

### 3.2 实测（原始输出 + 退出码）

```
$ ls -la dist/src/verify/verify-sensitive.js
-rw-r--r-- 1 翁晓菊 197609 9903 Sep 25 23:19 dist/src/verify/verify-sensitive.js

$ npm run verify:sensitive -- ".scratch/t20-rehearsal/out2/run-2026-09-25T142908-c6bd"
> intranet-web-capture@0.1.0 verify:sensitive
> node dist/src/verify/verify-sensitive.js .scratch/t20-rehearsal/out2/run-2026-09-25T142908-c6bd

[verify:sensitive] run=run-2026-09-25T142908-c6bd
  ① B 类文本介质：扫 16 文件，原始值命中=0（PASS）
  ② raw 全量字节：扫 8 文件，原始值命中=0（PASS）
[verify:sensitive] 结论：PASS（两项命中均为 0）
EXIT=0
```
→ **实现文件存在、script 生效、命令可跑、退出码 0。B-1 修复有效。**

---

## 4. 文档一致性核查

### 4.1 零预勾选 —— 确定性计数（含变体）

| 文件 | `- [ ]`（空框） | `- [x]`/`- [X]` | 全角 `［x］`/`[Ｘ]`/`[×]` | `☑`/`✓`/`✔` |
|---|---|---|---|---|
| `docs/v1-acceptance-runbook.md` | **0**（该手册不使用勾选框语法，已用 `☐\|□\|\[ \]\|（ ）` 全量扫描确认无任何框） | **0** | **0** | **0** |
| `docs/v1-acceptance-record-sheet.md` | **63** | **0** | **0** | **0** |
| `verification/report.md`（R2，脚本产物） | **36** | **0** | **0** | **0** |
| 同上 PASS/DEGRADED/FAIL 三档各 | 12 / 12 / 12 | — | — | — |
| 同上 `^### §14-` 标题 | **11** | — | — | — |

→ **零预勾选成立**。手册是"操作指引"（不含勾选），记录表 63 个框全空，报告 36 个框全空。

### 4.2 命令真实性对照表

| 手册中的命令 | 出处 | 核实方式 | 裁定 |
|---|---|---|---|
| `npm start` | runbook:82 | `scripts.start` 存在；`run-session.ts:79` 未给 `--url` 时拉起 fixture | **成立** |
| `npm start -- --url <URL>` | runbook:43,229 | `resolveTargetUrl` ①`argValue(args,'url')`（`cli-args.ts:55`） | **成立** |
| `npm start --url <站点>`（无 `--`） | runbook:282 | 临时 npm 探针实测：`npm run probe --url http://example.com` → `npm_config_url="true"` + `ARGV=["http://example.com"]`；命中 `resolveTargetUrl` **③ 裸位置参数分支**（`cli-args.ts:60-61`） | **成立**（但走的是 ③，不是代码注释宣称的 ②；见下） |
| `npm run build` / `npm run typecheck` | runbook:58,62 | script 存在 | **成立** |
| `npm run verify:v1 -- <runAId>` | runbook:301,335 | 单参位置参数；`verify-v1.ts:87` 取第一个非 `--` token | **成立**（默认 `out/` 根；非默认根须传目录，runbook:49 已预警 ✓） |
| `npm run verify:archive/sensitive/evidence/sample/report -- <runAId>` | runbook:309-313 | 五个 script 均存在（含修复后的 `verify:sensitive`） | **成立** |
| `npm run organize -- <runCId> --gap-fill-for <runAId>` | runbook:264 | `organize-cli.ts:1036` 解析 `--gap-fill-for`、`:1042` resolveRunDir、`:1049` 用法串同形 | **成立** |
| `node scripts/crash-drill.js` | runbook:327 | 文件存在；手册 §9 引 `scripts/crash-drill.js:382`「A analysis 非空档（A10）」 | **成立**（行号 382 **精确命中**） |
| `npm run verify:sample -- <runBId>` | runbook:246 | script 存在 | **成立** |
| runbook 引 `.scratch/v1-roadmap/vertical-slice-plan.md` §4 | runbook:372 | 文件存在，§4 确为「断言清单（A1–A12）」 | **成立** |
| runbook 引 `fixture/server.js:404-440`（快照实验台控件） | runbook:146 | 实测 404-440 覆盖 `打开弹窗(416)`/`切换菜单(417)`/`切换折叠面板(418)`/`标签一·二(424,425)`/下拉甲乙丙/富文本 | **成立** |
| runbook 引 `fixture/server.js:35-36`（登录凭据） | runbook:95 | 实测 :35-36 = `'use strict'; const http = require('http');`；真实凭据在 **:40-41** | **❌ 不成立（行号错误，应为 40-41）** |
| runbook 提的靶场路由 `/login / /query /about /lab /snap-lab /dl-lab /frame-lab /net-lab`、`/ws` `/sse` | runbook §3/§4/§5 | `fixture/server.js:1490-1650` 逐条命中 | **成立** |
| runbook 引 `src/paths.ts:14-18`、`verify-v1.ts:70,109`、`verify-report.ts:112-113,127-140,150-159`、`organize-cli.ts:1049` | 多处 | 逐条 `sed` 核对命中 | **成立** |

**不成立/不准确项（点名）**：
1. **`docs/v1-acceptance-runbook.md:95`** —— 登录凭据行号 `fixture/server.js:35-36` **错**，应为 `:40-41`。（该手册自称"控件文字均取自该文件，已逐条核对"，此处属于自述与事实不符。）
2. **（代码注释、非本票改动）`src/cli-args.ts:51-52`** 宣称「npm 会把 `--url` 吸成配置并以 `npm_config_url` 环境变量交给脚本」——实测 `npm start --url <v>`（空格形态）下 `npm_config_url="true"`（**不是 URL**），URL 走的是位置参数；只有 `--url=<v>`（等号形态）才会让 `npm_config_url` 等于 URL。**结论不受影响**（文档形态仍可跑通），但注释与 `.scratch/t20-rehearsal/REPORT.md:158` 对该机制的描述**不准确**。

### 4.3 冻结文档零改动 —— `git diff a9bbdbd --stat` 原文

```
$ git diff a9bbdbd --stat
 package.json                |  1 +
 src/verify/verify-sample.ts | 42 ++++++++++++++++++++++++++++++++----------
 2 files changed, 33 insertions(+), 10 deletions(-)
```
→ **只出现票面登记的两项已跟踪文件**。`docs/v1-acceptance-checklist.md`、`docs/schema-v0.1.md`、`内网业务平台完整信息采集器_开发计划.md`、`docs/adr/`、`.scratch/v1-implementation/issues/`、`README.md` **零改动** ✓。

未跟踪项（`git status --short`）仅为：`.scratch/t20-rehearsal/`、`docs/v1-acceptance-record-sheet.md`、`docs/v1-acceptance-runbook.md`——**均在本票允许范围（新增文档 + scratch 产物）**。

```
$ git status --short
 M package.json
 M src/verify/verify-sample.ts
?? .scratch/t20-rehearsal/
?? docs/v1-acceptance-record-sheet.md
?? docs/v1-acceptance-runbook.md
```

### 4.4 诚实性 —— **未发现"把预期写成既成事实"**

- 关键词扫描 `已通过|已验证|已实测|已跑通|确认成立|已经过|PASS 了|测试通过` 在 runbook/record-sheet 中**唯一命中**是 runbook:6 的**否定式声明**：
  > 「**诚实性声明**：本手册**不含任何已验证结论**。凡属预期而非实测的地方，一律写「预期 / 需确认」。」
- runbook 中「预期」出现 5 次、「未验证」6 次，均用在"预期看到 / 未验证"语境。
- §5.2 公开站候选**明确标注**「**未验证其当前可达性与形态**」；§10 全部为"已登记现象"；§13 为开放项；**没有任何一处暗示公开站 run 已通过**。runbook §5/§8 反而明确「十一条判据的证据仍须来自真人操作 run」。
- **逐处点名：无。** 诚实性合格。

### 4.5 双向一致性 —— 抽查 ≥3 个字段

| 字段 | runbook 侧 | record-sheet 侧 | 裁定 |
|---|---|---|---|
| **页面切换次数/顺序** | §6 第 2 项「实际页面切换次数与顺序（逐跳）」 | §1.3「实际页面切换顺序（逐跳）」+「合计切换次数」行 | **同名同义 ✓** |
| **主要点击清单** | §6 第 3 项「主要点击清单（控件文字）」 | §1.4「主要点击清单（按**实际顺序**）」+ 口径「悬浮控件不要记」 | **同名同义 ✓**（record-sheet 更细，不冲突） |
| **重要态清单** | §6 第 4 项「实际出现过的重要态清单（弹窗 / 菜单 / 折叠 / Tab / 下拉 / 编辑态）」 | §1.5「实际出现过的重要态清单」＋6 行同类 + 「提交前」+ 2 行「其它」 | **同名同义 ✓**（record-sheet 多 3 行，属扩展不属矛盾） |
| 结束方式 | §6 第 8 项「结束方式与时点」 | §1.9「结束方式（三选一）」 | 一致 ✓ |
| T5 阈值 | §8 ⑪「抽验 ≥3 项」 | §2.4 标题「阈值：**≥3 项**」 | 一致 ✓ |

**发现 1 处交叉引用不一致（minor）**：
- runbook §6 **第 9 项**写作「**run B** 的「我确实没点过的东西」清单（≥3 项）」；
- 而 record-sheet **§1.10** 标题为「**run A**：我确实**没点过**的东西（≥3 项；**手册 §6 第 9 项**）」。
- → record-sheet §1.10 把 run **A** 的清单挂到手册只描述 run **B** 的第 9 项上。**§3.3 另有 run B 清单**，故两处内容都在，只是**交叉引用指错**。建议 runbook §6 第 9 项改为「run A / run B 各自的『没点过』清单」。

---

## 5. 实现方自述数字抽验（trust but verify）

从 `.scratch/t20-rehearsal/REPORT.md` 抽取 **10 个具体数字**独立复现：

| # | 自述数字（出处） | 我的实测值 | 裁定 |
|---|---|---|---|
| 1 | 「T3 **0 → 7**」（REPORT:97,191,207） | 修复前 `correlation.sample.json = []`；修复后 `index.md` T3 = **7 条**；`analysis/correlation.json` forward=6/reverse=1 | **如实 ✓** |
| 2 | 「report.md 预勾选 **36 / 已勾 0**」（REPORT:119-120） | `grep -c -- '- \[ \]'` = **36**；`grep -cE -- '- \[[xX]\]'` = **0**；PASS/DEGRADED/FAIL 各 12；`^### §14-` = 11 | **如实 ✓** |
| 3 | 「samples 落盘 **6 件**」（REPORT:59,128） | R2/R3 各 6 件（screenshots/structs/correlation/coverage/video/index.md） | **如实 ✓** |
| 4 | 「历史 run archive **FAIL 3/10**」（REPORT:137,221） | `logs/31` 3 个 ❌（`meta.session.startedAt`、`manifest.params`、`manifest.degrade[]`） | **如实 ✓** |
| 5 | 「历史 run 修复后 **5 正向 + 12 反向 = 17**」（REPORT:141） | forward=**5**、reverse=**12**、T3=**17** | **如实 ✓** |
| 6 | 「T5 修复后 = `返回首页`；R3 = Username/Password/Login」（REPORT:208） | 真实 coverage.json `discovery` 逐字命中 | **如实 ✓** |
| 7 | 「`verify:v1 <runId>` 非默认根 exit **2**；默认根 exit **0**」（REPORT:99,102,110） | `logs/20-target.txt` + `logs/27`/`logs/37` 原文一致；`verify-v1.ts:29` 写死 `out/` | **如实 ✓** |
| 8 | 「R1 驱动 **16/16**，耗时 11.5/0.4/0.5 s，exit 0」（REPORT:81） | `logs/10` 驱动数组 16 项全 `ok:true`；耗时行逐字一致 | **如实 ✓** |
| 9 | 「公开站出包 **19 文件**；采集 25 行」（REPORT:162） | `find bundle -type f` = **19**；`logs/60`「共捕获 25 条事件」 | **如实 ✓** |
| 10 | 「`grep -rni "fixture" src/` → **14**，**全部为注释/纪律声明**，唯一运行时代码 `run-session.ts:79`」（REPORT:173） | **实测 = 18**；其中 **9 行是运行时代码**（`run-session.ts:76,79,80,82,83,124,138,173,174`），非仅 :79 | **❌ 失实（数字 14≠18；描述不准确）** |

### 5.1 失实清单（单列点名）

| 编号 | 位置 | 自述 | 实测 | 性质 |
|---|---|---|---|---|
| **R-1** | `.scratch/t20-rehearsal/REPORT.md:173`（§4.3 表「`fixture` 引用」行） | `grep -rni "fixture" src/` 命中 **14**；「**全部为注释/纪律声明**；**唯一运行时代码** `run-session.ts:79`」 | 命中 **18**；运行时代码 **9 行**（:76/:79/:80/:82/:83/:124/:138/:173/:174） | **失实 + 描述夸大**（数字对不上，"唯一"不成立）。**结论方向不受影响**——这些代码是「未给 `--url` 时默认拉起本地靶场」的便利路径，**确非**目标站选择器/URL 特判；故 §4.3 的**总判定"命中数=0（靶场特判）"仍成立**，但该行原始数字与"唯一"措辞必须更正 |
| **R-2** | `REPORT.md:158`（§4.2 代码判据） | 暗示 `npm start --url <v>` 经 `npm_config_url` 传递 | 实测 `--url <v>`（空格）→ `npm_config_url="true"`，URL 走位置参数（③ 分支）；`npm_config_url=<URL>` 仅 `--url=<v>`（等号）时成立 | **描述不准确（机制层面）**；命令本身**仍可跑通**，不影响结论 |

> 未发现"把误判写成缺陷"的情况：B-1/B-2/B-3 三条我**逐条独立复现为真**（§1）。也未发现"自称 N 个用例实为 M"式的用例数灌水——`logs/44` 的 `# tests 15 / pass 14 / fail 1` 与我独立复跑**完全一致**（见 §6）。

### 5.2 门禁数字的独立复现（超出要求的额外抽样）

```
$ node --test dist/tests/verify-archive.test.js
  error: 'spawnSync C:\Users\lyx37\.workbuddy\binaries\node\versions\22.22.2-3\node.exe EBUSY'
    at execFileSync (node:child_process:945:15)
    at TestContext.<anonymous> (dist/tests/verify-archive.test.js:186:5)
# tests 15 / # pass 14 / # fail 1
```
→ **与 `logs/44` 完全一致（14/15，EBUSY，`verify-archive.test.js:186`）**。E-1（`stdio:'pipe'` 同步 spawn 恒 EBUSY）**独立复现为真**，属本机环境条件、与被测代码无关。
`logs/45` 的 `# tests 7 / # pass 6 / # fail 1`、`error: '视频覆盖会话主体必须 ≥90%，实际 89.14%'` 亦与自述一致（未独立复跑 headful 用例——**未验证，原因：需真实浏览器会话，成本高且非本票改动面**）。

---

## 6. 必须修的项 vs 可登记的项

### 必须修（真人 run 之前）

| # | 项 | 位置 | 理由 |
|---|---|---|---|
| **M-1** | **T3 计数口径分离**：正向链路与反向信号源分开计数/分行；阈值只对正向链路计；`excluded` 单列或排除；`evidence=[]` 的条目显式标注"无 evidence，不能回 raw 核行" | `src/verify/verify-sample.ts`（展示层 + 可选 manifest 字段） | §2.1：已在 R3/历史 run 中兑现为"0 正向却报 2 条""17 条里 12 条无 evidence 且含 2 条 excluded"。真人 run 的复核人据此会误判 ⑧ |
| **M-2** | `runbook:95` 的 `fixture/server.js:35-36` → 改为 `:40-41` | `docs/v1-acceptance-runbook.md` | 凭据行号错误会让操作者找不到口令，直接卡住 run A 第一步 |

### 可登记（不阻塞）

| # | 项 | 说明 |
|---|---|---|
| N-1 | `- [seq N]` 定位字段名显式化（`reqSeq`/`snapSeq`/`seq`） | §2.2；清单只要求"能核到行"，当前能核（核到请求/快照行），但标签有歧义 |
| N-2 | `correlation.json` 的 `chains[]`（61 run 非空）才是字面"完整链路"，建议纳入或单列 | §2.1 建议 4；旧代码亦不认，非本票引入 |
| N-3 | `src=excluded` 超出清单 §2.8 四类词表；`basis=last-of-many` 不在 Q3 四档词表（但属生产正式词表） | 生产者侧词表漂移，本次修复如实透传反而暴露之，建议登记 |
| N-4 | R2 的 T3 里 5/6 正向 basis 均为 `last-of-many`，**不能"覆盖 basis 三档"** | 数据面事实（R2 无 `window` 样本），建议在票 20 报告如实登记 |
| N-5 | runbook §6 第 9 项（run B）与 record-sheet §1.10（run A）交叉引用错位 | §4.5；两处内容都在，仅引用指错 |
| N-6 | `.scratch/t20-rehearsal/REPORT.md:173` 的"14 / 唯一运行时代码 :79"须更正为 18 / 9 行 | §5.1 R-1 |
| N-7 | `src/cli-args.ts:51-52` 注释对 `npm --url` 机制的描述不准确 | §5.1 R-2；预存问题，非本票改动 |
| N-8 | 实现方已自行登记的 N-1~N-6 / P-1~P-3（报告路径漂移、runId 写死 out、历史 run 兼容、截图收尾竞态、外发清洁、视频 90% 线） | 我**未推翻**其中任何一条；P-1（截图通道竞态 → 档案断链）我认可其**真阳性**性质（`logs/63`/`61` 的 archive FAIL 与 R3 断链一致） |

---

## 7. 实现方结论被推翻的条目

| # | 实现方结论 | 我的裁定 |
|---|---|---|
| 1 | （隐含）「修复 B-2 只需扩键名即可，T3 计数语义不变」 | **部分推翻**：扩键名是必要的，但**不足以**让 T3 口径正确——合并 `reverse` 计数引入新的口径错误（§2.1）。实现方在 §7 改动表里把 `src` 说成"如实单列、不冒充 basis"，**逐行层面做到了**，但**聚合计数层面没有**，且报告未登记该风险 |
| 2 | `REPORT.md:173`「`fixture` 引用 14 / 全部为注释 / 唯一运行时代码 :79」 | **推翻**：实测 18 命中、9 行运行时代码（§5.1 R-1） |
| 3 | `REPORT.md:158` 对 `npm start --url` 走 `npm_config_url` 的机制描述 | **推翻机制描述**（空格形态实为位置参数分支），命令可用性结论保留 |
| 4 | B-1/B-2/B-3 三个缺陷的真伪 | **未推翻，全部支持为真**（§1） |
| 5 | 「入口只缺 1 个」 | **未推翻，支持**（§3 全表无遗漏） |
| 6 | 「修复严格 additive、老断言继续通过」 | **未推翻**（`git diff` 确为 additive；旧键 `links/entries/correlations` 与 `names` 分支保留） |
| 7 | 「零预勾选 / 冻结文档零改动」 | **未推翻，支持**（§4.1/§4.3 确定性计数） |

---

## 8. 复审动作的只读性证明

- 未执行 `git stash` / `checkout` / `reset` / `restore` / `commit` / `push`。旧版本一律 `git show a9bbdbd:<path>`。
- 复审前后 `git status --short` **完全一致**（唯一差异是我新增的 `.scratch/t20-review-2/` 报告目录，见交付物）。
- 临时 npm 探针建在 `/tmp/npmurl-probe*`（仓库外），已 `rm -rf` 清理。
- `dist/` 未重建、未变异（复审后 `git status` 无新增变更；`npm run typecheck` 因 tsc 拒绝混合 `-p` 与源文件而**未产生任何输出**）。

**未验证项（如实登记）**：
1. `npm start -- --url <公开站>` 的端到端真人流程——**未验证，原因：需真实浏览器 + 人工操作，本复审只读且不消耗 run**。
2. `video-budget.test.js` 的 88–89% 覆盖失败——**未独立复跑，原因：headful 真实浏览器用例，成本高**；仅核对了 `logs/45` 自述与自洽性。
3. `crash-drill.js` 实跑——**未验证，原因：真实强杀 + headful 浏览器，明确要求单独跑且耗时**。
4. 记录表 §1.2–§1.10 等**填写栏语义**是否完全覆盖清单 §2.1–§2.11 的每一项判据——**只抽查 5 个字段（§4.5），未做全量逐条映射**。

---

## 9. 证据索引（本报告用到的命令）

```bash
git diff a9bbdbd -- package.json src/verify/verify-sample.ts
git show a9bbdbd:src/verify/verify-sample.ts | sed -n '50,95p'
git show a9bbdbd:package.json | sed -n '15,40p'
git diff a9bbdbd --stat
git status --short
python -c "…遍历 130 个 correlation.json 顶层键…"
python -c "…遍历 130 个 coverage.json / 506 条 discovery 条目…"
ls -la dist/src/verify/verify-sensitive.js
npm run verify:sensitive -- ".scratch/t20-rehearsal/out2/run-2026-09-25T142908-c6bd"   # EXIT=0
node --test dist/tests/verify-archive.test.js                                          # 14/15, EBUSY
grep -cE -- '- \[[xX]\]' docs/v1-acceptance-runbook.md docs/v1-acceptance-record-sheet.md
grep -c -- '- \[ \]' docs/v1-acceptance-record-sheet.md                                 # 63
grep -rni "fixture" src/ | wc -l                                                        # 18（自述 14）
grep -n "demo_user\|Demo@Passw0rd" fixture/server.js                                    # 40,41（手册引 35-36）
npm run probe --url http://example.com / --url=http://example.com（临时项目探针）
```
