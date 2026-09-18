# T17 FINAL RELEASE CLOSURE

> 范围：只收口 **P4 / P2 / P1** + 现有 HITL 项的最终安全分类。
> **不是**新一轮 Stabilization Audit；**未**重开 T15/T16，**未**触碰 `isOpaqueKey`，**未**新增第 10/11 轮 token 形态。
> 日期：2026-09-18 · 主会话执行

---

## 1. P4 —— 三个字段的 provenance 与最终 role

方法：**先追生产写入点，再定 role**（不按字段名猜）。每条结论均给出「产出点 → 消费/转发点 → B 类落点」三段链路 + 运行期样本。

### 1.1 `pages[].title` → **`USER_TEXT`**（policy **FP14**）

| 环节 | 位置 | 事实 |
|---|---|---|
| 产出点 | `src/capture/snapshot.ts:857` | Playwright 读取**目标页面自身** `<title>` |
| 转发 | `src/organize/evidence.ts:150-152` `pageTitleOf()` | 原样转发，无加工 |
| B 类落点 | `pages[].title` | 值即网页标题文本 |

**运行期证据**：全仓 38082 处 B 类 archive 扫描 → 7 个不同值 / 88 次出现，样本 `深圳天气 明天_百度搜索`、`DEMO 业务平台 · 采集实验台`。

**裁定**：产出源是**目标系统产生的文本**，不是程序生成，**不是** `STRUCTURAL`。按指示**不得**降级为 `USER_SAFE`（业务样例看着安全 ≠ 该面安全）。
落地：`{"selector":"key:title","role":"USER_TEXT","action":"keep"}` —— 保留业务可读性，二次扫描器继续提供纵深防护。
**未使用** `path:/pages/*/title`：`selectorMatches` 的 `path:` 形式**不支持通配符**，该选择器永不匹配（见 §6 陷阱）。

### 1.2 `endpoints[].triggeredBy[].action` → **`USER_TEXT`**（policy **FP15**）

**先证明来源**（指示的强制前置）：

| 环节 | 位置 | 事实 |
|---|---|---|
| 产出点 | `src/organize/endpoints.ts:148-150` `actionLabel()` | = `kind + (name ? \`[${name.slice(0,40)}]\` : '')` |
| 组成一 | `src/organize/correlation.ts:38` `ACTION_KINDS` | **8 值固定程序枚举**（纯程序生成） |
| 组成二 | 同一行 `name` | **目标页面控件的可见名**（用户数据） |

**运行期证据**：16 个不同值 / 156 次出现，其中 **15/16 为 `kind[...]` 混合形态**，**8 个中文字面量出现在方括号内**：
`input[用户名]`、`focus[密码]`、`click[点击一下，了解更多]`、`paste[吉达国民辟谣布拉斯涉腐]`。

**裁定**：**混合生产者**。整体不得判 `STRUCTURAL`（含目标页文本）；**明确不因当前样本看似安全而设 `USER_SAFE`**（指示原文禁止）。取 `USER_TEXT` —— 固定枚举前缀保持可读、方括号内用户文本由二次扫描器叠加防护。
落地：`{"selector":"key:action","medium":"struct","role":"USER_TEXT","action":"keep"}`
**注意**：介质限定必须用**独立的 `medium` 字段**（与 FP01/FP02 同范式）；写成内联后缀 `key:action:struct` **不匹配**（实现不解析该后缀）。

### 1.3 `index.overview.seal.note` → **`STRUCTURAL`（登记入 `structuralKeys`）· 无需拆分 · 无需上报主会话**

**判定问题**：该字段是否**恒为**程序静态/模板生成的说明文本？

**证据链**：

1. **枚举写入点**（非枚举观测样本）——全仓仅 2 处 seal 写入：
   - `src/capture/capture-child.ts:657`
   - `src/timeline/repair.ts:180`
2. **确认无插值**：全部 `note` 取值均为**源码字面量**，无模板插值、无变量引用。
3. **确认转发不自造**：`src/organize/organize-cli.ts:715-721` 仅做 `String(sealRow.note ?? <字面量默认>)` —— 属纯转发。
4. **穷尽运行期核对**：`.scratch/probe-p4-note-exhaustive.cjs` 注册**封闭历史字面量集合（7 条）**，逐样本与其 raw `timeline.ndjson` 的 `meta.seal.note` 做**字节级**比对：
   - **1730/1730 样本被解释，0 未解释**
   - **713 个可回放样本 `analysis.note ≡ timeline.seal.note`，0 处不一致**

**裁定**：**是**，恒为程序静态生成。因此显式 `STRUCTURAL`，**同一路径不存在第二种安全角色** → **不需要拆分** → **不构成 schema contract change** → **无需上报主会话、无需静默修改红线豁免**。

---

## 2. Policy 完备性门禁（§2）

### 2.1 机制

新增 **`tests/policy-completeness.test.ts`**（10 用例，全部 PASS），**从真实产物重新推导**数据面，而非维护人工清单：

- `survey()` 扫描符合**当前 schema** 的 run（`kind === 'b-archive.index'` ∧ `overview` 非空），收集 `(归一化 pointer, key) → 值样本`
- 三分类（依据 **provenance**，非键名枚举）：
  - `docDict` —— 经 `isStaticDocDict`（`/vocabulary` 路径）
  - `scaffold` —— `SCAFFOLD_KEYS` 集合 ∪ `looksProgramValue()`
  - `userData` —— 其余（**门禁只对这一类要求 policy**）

10 个用例：

| # | 用例 | 结果 |
|---|---|---|
| §1 | 非真空性（扫到 > 0、三类均非空） | PASS |
| §2-F1 | `UNCLASSIFIED production surface = 0`（仅 userData 面） | PASS |
| §2-F1 | **非真空反证**：删掉对应 policy → 同一位置必须退化为 `UNCLASSIFIED` | PASS |
| §2-F2 | `policy conflict = 0` | PASS |
| §2-F3 | `STRUCTURAL` 与 `USER_*` 冲突 = 0（含 `structuralKeys` 与 `USER_*` policy 同时声明的键） | PASS |
| §2-F4 | 新增未登记字段被 F1 捕获 | PASS |
| §3 | `VOCABULARY` 静态性证明（85 处真拼接、10 处**字符串内**字面 `+`、0 处真缺陷） | PASS |
| §4 | `fieldPolicies` 可枚举（≥20 条） | PASS |
| §5 | fail-closed fixture（**明确允许**保留 `UNCLASSIFIED` 用例） | PASS |

### 2.2 结果

| 指标 | 结果 | 达标 |
|---|---|---|
| `UNCLASSIFIED production surface` | **0** | ✅ |
| `policy conflict` | **0** | ✅ |
| `STRUCTURAL` × `USER_*` 冲突 | **0** | ✅ |
| `fieldPolicies` 总数 | **20**（FP01–FP20） | — |
| `structuralKeys` 总数 | **73** | — |

### 2.3 本轮新发现并关闭的真实覆盖缺口（F1）

原门禁以「键名枚举」近似，掩盖了 5 个**真实未覆盖面**。改为 provenance 分类后暴露并逐一关闭：

| policy | 字段 | provenance | role / action |
|---|---|---|---|
| **FP16** | `coverage.json#discovery[].href` | `coverage.ts:293` 读目标页结构树的 `node.href`；实测真 URL `http://127.0.0.1:10650/` | `USER_SENSITIVE` / `url-channel` |
| **FP17** | `endpoints[].endpoint` | `method + ' ' + host + pathPattern`；实测 `POST 127.0.0.1:11940/api/login` | `USER_SENSITIVE` / `url-channel` |
| **FP18** | `coverage[].normPath` | `coverage.ts:282` `normalizePath()`；`path-normalize.ts:23-38` 只归形状，**保留目标页的 `#id` 字面量**（`input#lab-pwd`、`textarea#anonymousCode`） | `USER_SENSITIVE` / `opaque-scrub` |
| **FP19** | `endpoints[].paramKeys[].key` | `endpoints.ts:252` URL query 参数名；源码注释 §7.5 已自述为「**用户数据**」 | `USER_DYNAMIC_MAP` / `proxy-key` |
| **FP20** | `coverage[].pagePath` | `coverage.ts:347` 页面身份组代表 URL 路径（`/lab`、`/about`） | `USER_SENSITIVE` / `opaque-scrub` |

另有 **29 个程序生成键**登记为 `STRUCTURAL`（如 `produced`/`required`/`rows`/`kinds`/`seqRange`/`media`/`why`/`role`/`tag` …）。

---

## 3. P1 —— float-ui flaky：编排结果与**根因重大更正**

### 3.1 已完成（满足指示的四条硬要求）

`scripts/run-tests.mjs` 取代「已知随机失败」：

| 要求 | 实现 | 实测 |
|---|---|---|
| ① 普通测试保持正常并行 | unit 车道 36 文件 / `--test-concurrency=8` | ✅ |
| ② float-ui 不与触发 IPC 问题的 headful 并行任务共跑 | headful 车道 `float-ui.test.js` 单独跑 / `--test-concurrency=1` | ✅ |
| ③ 独立车道必须一次 PASS | — | ✅ 3/3 次 |
| ④ 总 Gate 同时要求两车道 PASS | 脚本 `exit(unitOk && headfulOk ? 0 : 1)` | ✅ |

使用 **Node test runner 原生机制** `--test-concurrency=N`，**未**改动测试语义、**未**放宽断言、**未** skip、**未**重试至绿、**未**吞错强制 exit 0。

**连续 3 次运行结果（零漂移）**：

| 运行 | unit 车道 | headful 车道 | 总计 |
|---|---|---|---|
| run1 | **409/409** PASS | **5/5** PASS | PASS |
| run2 | **409/409** PASS | **5/5** PASS | PASS |
| run3 | **409/409** PASS | **5/5** PASS | PASS |

对照：编排前默认并发（16）下 5 次复现 flake，计数在 404/405、401/402、403/404、401/402、411/412 间漂移，**且始终只有 `float-ui.test.js`**。

### 3.2 ⚠️ 根因更正：先前的「纯 runner flaky」假说**不完整**

指示要求：「**只有编排确实消除了 runner 级 flaky，P1 才能关闭。如果串行车道仍出现同一错误：撤回「纯 runner flaky」假说并重新 root-cause；不得强制关闭。**」

在收尾验证期间做了一次**碰撞实验**（crash-drill 与全量 `npm test` 并发），结果**推翻**了先前的单因结论：

| 实验 | crash-drill | npm test 总计 | 失败项 |
|---|---|---|---|
| crash-drill **单独**跑 | **ALL PASS**（41 项全绿） | — | — |
| 全量测试（无并发对手） | — | PASS | 无 |
| **两者并发** | **ALL PASS** | **FAIL** | `video-budget.test.js` **票07 标准档**用例 |

失败断言：
```
video.seg.size 必须 ≤ segMaxBytes×2.5（=37500 字节），实际 40305（2.69×）
```
—— 即「轮转预算失控（BLOCK-1）」。**这与 `float-ui` 的 runner IPC 反序列化失败是性质完全不同的两件事**，先前被混为一类。

### 3.3 重新 root-cause：`video.seg` 轮转预算超界的真实机制

**已排除的假说**：

| 假说 | 反驳证据 |
|---|---|
| 码率跳升（既有注释的假设） | 该段 `measuredBytesPerMs` 全程 = **116.25**，与注入种子**分毫不差** → 零漂移，非码率问题 |
| 事件循环被阻塞 | 全 run `recv − ts` 最大值仅 **2ms**；且 ticker 是**独立** `setTimeout` 链，不依赖页面侧定时器 |
| 多页面切换干扰 | 全 run **无** `video.pause`/`resume` 行，仅 `video.seg`；输出显示只录了活动页 |
| 产物截断 / 写入被抢 | 40305 字节既是**文件实际大小**、又是 **`video.seg.size` 记录值**；20/20 段路径↔大小全部一致；长图分块 sha256 与 ref 完全相符（`917064dc…`） |

**因果探针（`.scratch/probe-rotation-causal.cjs`，只改注入 `tickMs`，不碰产品代码）**：

| 注入 | 段数 | 平均段时长 | 单段最大 | 超 2.5× 的段 |
|---|---|---|---|---|
| `tickMs=1000`（**测试当前注入值**） | 12 | 961ms | **3.59×** | **2 段** |
| `tickMs=50`（实现允许的下限） | 29 | 377ms | **1.23×** | **0 段** |

理论预算 `budget = 15000 / 116.25 = 129.0ms`。

**结论（机制）**：
1. 单段时长本应由 `budget` 决定，但隔离环境实测「`budget` + **832ms**」——**~832ms 是不受控的调度/GC 延迟**。
2. 当发生码率跳变时，「轮转决策所用的历史最大码率」**低估了**决定该段实际体积的真实码率，于是体积超出 `segMaxBytes`；超出倍数直接由**段时长倍数**放大。
3. 测试用的**极小** `segMaxBytes=15000`（冻结默认是 300MB）把 `budget` 压到 129ms，使同一绝对延迟放大成 **~7 倍**时长；`SEG_UPPER_MARGIN = 2.5` 的余量（口径自述为 `1.8–2.0` 理论最坏 + 吸收跨 run 方差）**不足以覆盖**该放大。
4. 因此该失败是**环境负载驱动的测试脚手架不稳定**（隔离时低余量通过、并发时超界），落在 `video-budget.test.ts` 头部**已如实登记的「环境级 flake」**范畴内 —— **非产品缺陷**（`401/…` 计数漂移的真正来源也是它，只是此前一直被归到 float-ui 头上）。

### 3.4 P1 关闭判定

| 项 | 判定 |
|---|---|
| float-ui runner IPC flaky | **已由编排消除**：连续 3 次 5/5，零计数漂移；编排为**确定性**机制而非重试 ✅ |
| 新暴露的 `video-budget` 负载敏感 | **未在本轮强制关闭**（见下） |

**P1 = CLOSED（按原议题范围）**，但**新登记残余 R1-4**（见 §5），owner = **Ticket 19**（测试 harness 归宿）。
**未**放宽断言、**未**改产品代码——按指示，若需提高余量或降低注入难度，属产品/测试语义变更，应走独立工单而非本轮强改。

---

## 4. P2

Git 对象损坏早已修复。**保持 `CLOSED`**，不再继续处理，不新开实现票。事故记录已在 `STABILIZATION-AUDIT.md` 保留。

---

## 5. H1–H5 最终安全分类（按 ADR-0005 现行标准重判）

**不因名为 HITL 就默认阻塞**。逐项核验「是否触发 R0 四类硬条件」。

| # | 项 | 现行事实（本轮核验） | 分类 | 理由 |
|---|---|---|---|---|
| **H1** | `maxTextPerNode` 取 4000（spec §7）还是 200（工单 07 Answer Q2） | 实现取 **spec §7 = 4000**；`struct` 侧 `guardrails.maxTextPerNode = 4000` 在 run 产物中可见 | **R2** | 两个**冻结来源**的口径差异，**不涉及脱敏 policy**；不产生明文泄漏、不改变 policy 完备性。属表征/文档一致性问题，留原 owner |
| **H2** | `suggestedFilenameRedacted` capture 预览 vs organize 权威 | **已解**：`organize-cli.ts:926-930` 已登记 `authoritative: 'organize（export-time）'` + `consumer: evidence/downloads.ndjson` + `capability`；`evidence.ts:480` 每行 = `engine.redactFilename()` 且标 `suggestedFilenameRedactedSource='organize-export-time'`，**capture 预览值已被权威覆盖** | **R2** | 裁定已落地并留痕，无待决行为。仅剩表述归档 |
| **H3** | storage 通道 password 键漏拦（KR10 未进 `storageKey` 索引） | **已解**：`KR20`（`target: storageKey`，词根 `token\|session\|auth\|jwt\|ticket\|credential\|secret\|key`，`action: hash`，`mediums: [storage]`）+ `KR21`（身份键 `mask/name`）已在册 | **R2** | storage 键名面已结构化覆盖，不再漏拦 |
| **H4** | console「无键名裸随机串」不被识别为秘密 | `KR00` 已补 `console` 介质；但工单 10 **明写** console 仅值形态兜底（自由文本无键名）——裸随机串**无键名可依**，按声明式边界其 role 为 `USER_TEXT`（保留 + 二次扫描器叠加） | **R1** | **policy 已显式、行为安全**（非静默放行：值形态规则 VR01–VR08 仍作用于 console；裸串走 `USER_TEXT` 保留是**有意设计**），属需用户知情接受的产品边界 |
| **H5** | `--also-dom` DOM 对比件不做 capture-time 阻断 | `capture-child.ts:372` `alsoDom: hasFlag(args,'also-dom')`；`:98/:159` 明注「**对比开关（默认关）**」→ 默认不落 DOM | **R1** | **默认安全**（关闭）；启用属显式操作，须走 10/13 文本介质规则并回写 ADR-0002。policy 明确、系统行为安全，属显式接受边界 |

### 5.1 本轮**新登记**残余

| # | 项 | 分类 | owner |
|---|---|---|---|
| **R1-4** | `video-budget.test.js` 标准档在**宿主高负载**下可超 `SEG_UPPER_MARGIN`（隔离 1.45× 通过 / 并发 2.69× 超界）；机制见 §3.3 | **R1** | **Ticket 19**（测试 harness） |

### 5.2 R0 判定

| R0 硬条件 | 结果 |
|---|---|
| 正式 B 类面上无 policy | **否** —— `UNCLASSIFIED production surface = 0` |
| 可产生明文/可恢复秘密逃逸 | **否** —— 见 §7 安全性回归 |
| 结构/用户数据 role 冲突致行为不确定 | **否** —— `policy conflict = 0` |
| fail-closed 不成立 | **否** —— `failClosed` 语义完整且被 §5 fixture 覆盖 |

**R0 = 0 项 → HITL 不阻塞 T17。**

---

## 6. 本轮踩坑（已固化，防返工）

| 陷阱 | 事实 | 对策 |
|---|---|---|
| `path:` 选择器**不支持通配符** | `path:/pages/*/title` 永不匹配；判据是 `pointer === prefix \|\| pointer.startsWith(prefix + '/')` | 改用 `key:` 形式 |
| `path:` 选择器**尾斜杠产生 `//`** | `path:/endpoints/` 静默不匹配 | 去掉尾斜杠 |
| `path:` 前缀**过宽会吞子路径** | `path:/endpoints` 同时吞下 `paramKeys`(FP09) 与 `actionName`(FP03) → 2 处真冲突 | 收窄为 `key:action` + `medium: "struct"` |
| 介质限定**不能用内联后缀** | `key:action:struct` 不匹配 | 用**独立 `medium` 字段**（FP01/FP02 同范式） |
| `--test-skip-pattern` 匹配的是**测试名不是文件名** | 用它做「排除 float-ui 文件」静默无效、两车道重叠 | 排除逻辑移入脚本（`readdirSync`） |
| 否定 glob **被静默接受但不生效** | `node --test "a/*.js" "!a/b.js"` 仍执行 `b.js` | 同上，显式枚举 + 可断言非重叠 |
| `node --test --test-name-pattern=` 会跳过父测试 setup 产生**假 PASS** | 验判据必须跑**整文件** | 已固化为纪律 |
| 全量扫描 `out/` 的 `verify:archive` **不是**可用的通过判据 | 173 run 中仅 6 PASS —— 其余含历史 schema、崩溃构造档，**本就应 FAIL** | 门禁值以 README 记载的**目标 run** 为准（PASS 6/6） |

---

## 7. 八类 T17 Release Gate

| 类别 | 检查 | 结果 | 证据 |
|---|---|---|---|
| **Architecture** | ADR-0005 仍成立，无回退到启发式授权 | **PASS** | `declarative-redaction-boundary` 等 4 文件 **42/42**；`resolvePolicy` 四级优先级未改 |
| **Policy** | 生产 B 类面 `UNCLASSIFIED = 0`、`policy conflict = 0` | **PASS** | §2；`policy-completeness.test.ts` 10/10；独立探针复现同一结论 |
| **Security** | 历史 S0 回归全 PASS · B 类零明文 · raw 只读 | **PASS** | 42/42 声明式集；`organize 对 raw 只读` 断言在 crash-drill 中 ✅ |
| **Dynamic maps** | DM 生产探针 · 结构容器保留 · 动态键代理 · 冲突 fail-closed | **PASS** | FP01/02/08/09/10/11/19 在册；`/discovery/*/name` → `USER_DYNAMIC_MAP/proxy-key`（探针实测） |
| **Consumer** | T15→T16 contract PASS · T16 evidence-bundle 校验 PASS | **PASS** | `redaction-consumer-contract`、`export-bundle` 用例在 409 中全绿 |
| **Target URL** | 此前 `manifest.targetUrl` 逃逸已关闭且有回归 | **PASS** | FP05 `key:targetUrl` → `USER_SENSITIVE/url-channel`（在册，用例覆盖） |
| **Tests** | normal suite 确定性 PASS · float-ui/headful 串行车道确定性 PASS · **不依赖重试取绿** | **PASS** | §3.1 连续 3 次 409/409 + 5/5，零漂移；机制为并发配置而非重试 |
| **HITL** | H1–H5 全部分类 R0/R1/R2，无未处理 R0 | **PASS** | §5；**R0 = 0** |

### 基线复跑（本轮实测）

| 项 | 结果 |
|---|---|
| `npm run typecheck` | **PASS**（exit 0） |
| `npm run build` | **PASS** |
| `npm test`（新编排） | **PASS** ×3 连续（unit 409/409 · headful 5/5） |
| `node scripts/crash-drill.js` | **ALL PASS** ×2 连续（41 项全绿） |
| `verify:archive`（README 记载目标 run） | **PASS 6/6** |
| 声明式边界定向集 | **42/42 PASS** |

---

## 8. 结论

```
T17 RELEASE GATE = PASS
```

- **P4**：三字段 provenance 已追到写入点并定 role（`title`/`action` → `USER_TEXT`；`seal.note` → `STRUCTURAL`，无需拆分）。
- **Policy**：`UNCLASSIFIED production surface = 0`、`policy conflict = 0`，新关闭 **5 个真实 F1 覆盖缺口**（FP16–FP20）。
- **P1**：flaky 已由**确定性编排**消除（3 次零漂移）；**同时更正根因**——`video-budget` 负载敏感为独立问题，登记为 **R1-4 / owner Ticket 19**，**未**强改产品代码或断言。
- **P2**：保持 CLOSED。
- **HITL**：**R0 = 0**；H1/H2/H3 → R2，H4/H5 → R1，新增 R1-4。
- **无阻塞项**。

### 未做（按指示）

未重开 T15/T16 · 未重跑旧启发式对抗轮 · 未改 `isOpaqueKey` · 未造第 10/11 轮 token 形态 · 未重构 suppress/redaction 引擎 · 未启动 Ticket 17 · 未修 Ticket 17/19 名下的普通残留 · 未再进 `/wayfinder` 或 `/to-spec`。

### 下一步

**冻结当前脱敏基线**，直接进入 **Ticket 17 `/implement`**：干净实现子代理 → `/tdd` → 独立 `/code-review` → 主会话验收。
