# T15 dynamic-key security patch — 第六轮独立复审报告

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（不作为结论依据，仅如实注明）。

**审查方**：全新独立审查子代理（第六轮；未参与本补丁任何实现；未采信实现方与前五轮自述，全部结论以本机亲手实测为准）
**审查对象**：主仓 HEAD `f9893c4`
**日期**：2026-09-17
**沙箱**：`D:/development/dynkey-review6`（HEAD，`npx tsc` EXIT=0）、`D:/development/dynkey-review6-old`（修复前基线 `39c9332`，EXIT=0），均 `git worktree add --detach` + node_modules junction。全部实验在沙箱与 `.scratch/dynkey-review6/`；**主仓工作树零触碰**（末尾自查）。

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

五轮 23 类向量**已全部真修复**（引擎级 57 向量 0 泄漏、旧构建对照 6 文件泄漏 → HEAD 仅 1 处残面），核心不变量（确定性 / 幂等 / raw 只读 / 表示与 provenance / 碰撞 fail-closed / structural 保护 / 递归主路径 / 派生视图 queryKeys）**全部达标**，仓库变异 **31/32 独立复跑属实**，全量门禁 **389/389**，自写生产 E2E 的 `assertEvidenceReachable` 仍全 PASS（抓不到本轮向量）。

**但「名字位」缺陷类在第五轮收口后仍有 4 类 B 类明文可达**，且全部落在**实现自己在 schema/PROGRESS 里声明已覆盖的语法族**内（同族相邻形态），全部经**生产入口 `runOrganize`** 亲手复现、落点均含 bundle 副本。共 **4 组 BLOCK 级发现（含 6 个具体形态）**、**8 项 NOTE / S2 边界**。

---

## R1. 五轮 23 类 BLOCK 向量是否真修复 — **真修复（引擎级 57/57 clean；生产级 1 处残面）**

**方法**：自写 `rev6/probe-r1prior.js`——单一合成 raw 同时承载 23 类向量，分别过旧构建（`39c9332`）与 HEAD（`f9893c4`）的**生产入口** `runOrganize`，扫 `analysis/` 全量文本；另以引擎级逐向量（57 项）复核判据与代理在位。

| 对照 | 结果 |
|---|---|
| 旧构建（`39c9332`）同 raw | **6 个文件明文泄漏**：`coverage.json`、`endpoints.json`、`evidence/actions.ndjson`、`evidence/net-ws.ndjson`、`evidence/network.ndjson`、`evidence/structs/snap-00001.json` |
| HEAD（`f9893c4`）同 raw | **仅 1 个文件残面**：`evidence/net-ws.ndjson`（见下） |
| HEAD 代理在位 | 8 个文件含确定性代理 `sha256:21a920d4`（非真空） |
| 引擎级逐向量 | **57/57 clean**（含 r1 嵌套/根级/截断/socket.io 前缀/三编码变体、r2 名字位 8 类、r3 分隔符·分段·语法面、r4 name 位/queryKeys/fragment/语法族、r5 七清单名字位/嵌套 URL/单字符段/相邻语法族） |

**唯一残面（真实）**：文本路径里**含 CJK 前缀的段式形态**在**内联**通道漏网。

```
HEAD runOrganize → analysis/evidence/net-ws.ndjson
  {"seq":23,…,"payload":{"text":"expr data.配.Rk11Zq7xT2mVp"}}     ← 明文
```
机制（亲手读编译产物 + 差分）：JSONPath 族规则 `([#$.][A-Za-z0-9_]*\s*\.\s*)([A-Za-z_][A-Za-z0-9_]{5,200})` 要求段以 `[A-Za-z_]` 起始，`配` 起始段不被匹配；`genericNameTokenRule` 的段切分集 `[\[\]\._\-$:\s]+` 不含 CJK，故整串既非单一不透明词、也无法按段命中。**对象路径与名字位两条路径的同一形态已修复（第五轮 BLOCK-D 收口），仅内联文本路径未同步** → 与第五轮 BLOCK-E 同类（同族相邻形态）。此项并入 BLOCK-A（见 R2）。

**结论**：不存在「换个位置整类复现」的现象；23 类向量的**对象路径 / URL / 头名 / 七清单 / 证据包**各面均已真修复。

---

## R2. 第六轮绕过尝试（新角度，共 **15 组 106 项**）— **发现 4 组 B 类明文 → BLOCK**

判据 = B 类全量文本（`analysis/` + `bundle/`）零明文 + **capture-time 门控**（生产链两段：`suppressText`/`suppressUrl` 先行，export-time 其后）+ 代理在位。**先做落点枚举**（见下方落点表），再按「名字位 vs 值位」分类，最后逐个过**双门控**筛掉假阳性。

### 2a. 落点枚举表（用户点名要求；我搜出的全部用户文本承载字段 × 是否受保护 × 实测）

| # | 落点（B 类文件#字段） | 值来自 | 名位/值位 | HEAD 实测 |
|---|---|---|---|---|
| 1 | `evidence/structs/*.json#tree.kids[].name`（可访问名） | 页面 DOM | 名位 | clean（代理在位） |
| 2 | `evidence/structs/*.json#tree.kids[].value` | 控件值 | 值位 | clean（具名走键名规则；匿名走值形态） |
| 3 | **`evidence/structs/*.json#tree.kids[].path`（CSS 路径内元素 id）** | 页面 DOM（`id`） | **名位** | **LEAK = BLOCK-C** |
| 4 | `evidence/structs/*.json#tree.kids[].{t,options,table,sample,svg.text,caption}` | 页面文本 | 值位 | LEAK（不透明串）→ 已登记值位边界（NOTE-1） |
| 5 | `evidence/structs/*.json#title` | `page.title()` | 值位 | LEAK（不透明串）→ NOTE-1 |
| 6 | `evidence/structs/*.json#landmarks[].name` | 页面 DOM | 名位 | clean |
| 7 | `evidence/structs/*.json#url / frames[].url` | 页面 URL | 值位(URL) | clean（netUrl 通道） |
| 8 | `evidence/actions.ndjson#rows[].target.name` | 页面 DOM | 名位 | clean |
| 9 | **`evidence/actions.ndjson#rows[].target.path`（含元素 id）** | 页面 DOM | **名位** | **LEAK = BLOCK-C** |
| 10 | `evidence/actions.ndjson#rows[].target.href` | 页面 | 名位(URL) | clean |
| 11 | `evidence/actions.ndjson#rows[].{key,ctxText,note,value}` | 页面/用户 | 值位 | LEAK（不透明串）→ NOTE-1 |
| 12 | `evidence/actions.ndjson#rows[].fields[].name` | 表单字段名 | 名位 | clean |
| 13 | `evidence/actions.ndjson#rows[].fields[].value` | 用户输入 | 值位 | clean（pair-aware） |
| 14 | `evidence/actions.ndjson#rows[].page.title` | 页面标题 | 值位 | LEAK（不透明串）→ NOTE-1 |
| 15 | `evidence/network.ndjson#rows[].headers.*`（头名+头值） | HTTP | 名位+值位 | clean（KR01–KR05 + 裸 `key`） |
| 16 | `evidence/network.ndjson#rows[].url`（query 名/值、路径段、fragment） | 页面 URL | 名位+值位 | 名位 clean；**路径段值位** LEAK → NOTE-2（登记边界） |
| 17 | `evidence/body-digests.ndjson#digest.{keys[],sample,sampleText}` | raw body 副本 | 名位+值位 | clean（代理在位、无「代理的代理」） |
| 18 | `evidence/net-ws.ndjson#rows[].payload.text`（含截断） | WS 帧 | 名位+值位 | 名位主形态 clean；**4 类未覆盖相邻形态 LEAK = BLOCK-A/B/D** + 值位 LEAK → NOTE-1 |
| 19 | `evidence/downloads.ndjson#suggestedFilenameRedacted` | 服务端文件名 | 名位(文件名) | LEAK（不透明串）→ **已声明能力边界（NOTE-3，`redactFilename` 仅 10 值规则）** |
| 20 | `evidence/downloads.ndjson#textHeadSample` | 响应体 | 名位+值位 | clean（键名规则 + 值形态） |
| 21 | `evidence/page-states.ndjson#rows[].page.title` | 页面标题 | 值位 | LEAK（不透明串）→ NOTE-1 |
| 22 | `evidence/index.json#session.targetUrl / .navigation / media[].note / notIncluded[].reason` | 会话 / 静态 | 值位/静态 | clean（**静态文案实测未被改写，未被误伤**） |
| 23 | `coverage.json#discovery[].name` | 页面 DOM | 名位 | clean（第五轮 BLOCK-A 已修） |
| 24 | **`coverage.json#discovery[].path / .normPath`（含元素 id）** | 页面 DOM | **名位** | **LEAK = BLOCK-C** |
| 25 | `coverage.json#discovery[].href` | 页面 | 名位(URL) | LEAK（不透明串）→ NOTE-2（值位 URL 路径段） |
| 26 | `coverage.json#reportView.*.names[]` | 页面 DOM | 名位 | clean |
| 27 | `coverage.json#reportView.*.pagePath / normPath` | 页面 | 值位 | LEAK → NOTE-2 |
| 28 | **`coverage.json#gaps.unmatchedInteractions[].target.path`** | 页面 DOM | **名位** | **LEAK = BLOCK-C** |
| 29 | `coverage.json#gaps.unmatchedInteractions[].target.name` | 页面 DOM | 名位 | clean |
| 30 | `coverage.json#knownBlindSpots[].*` | 静态文案 | 静态 | clean（未被误伤） |
| 31 | `correlation.json#forward[].actionName` | 页面 DOM | 名位 | clean |
| 32 | `endpoints.json#endpoints[].endpoint / .pathPattern` | 网络 URL | 值位 | LEAK → NOTE-2 |
| 33 | `endpoints.json#endpoints[].paramKeys[].key` | URL query 名 | 名位 | clean |
| 34 | `endpoints.json#endpoints[].triggeredBy[].action / .actionName` | 页面 DOM | 名位 | clean |
| 35 | `pages.json#pages[].title` / `snapshots.json#groups[].title` | 页面标题 | 值位 | LEAK（不透明串）→ NOTE-1 |
| 36 | `pages.json#pages[].{path,repUrl}`（路径段） | 页面 URL | 值位 | LEAK → NOTE-2 |
| 37 | `pages.json#pages[].urlPattern.queryKeys[]` | URL query 名 | 名位 | clean（第五轮 BLOCK-B 真形态已修） |
| 38 | `flows.json#flows[].steps[]`（标签 = 身份 id / enterVia 枚举） | 派生枚举 | 静态 | clean |
| 39 | `snapshots.json#groups[].{repUrl,path,title}` | 页面 URL/标题 | 值位 | LEAK → NOTE-1/2 |
| 40 | `index.json#overview.targetUrl / firstNav.{url,title}` | 会话/页面 | 值位(URL) | clean |
| 41 | `index.json#vocabulary`（61 键释义）/ `entries` / `schema` 等静态文案 | 静态 | 静态 | clean（**实测未被键名规则误伤**） |
| 42 | `index.json#redaction.sourceNote / sourceNoteAmendment / stats / downloads.*` | 静态文案 | 静态 | clean（原文逐字保留，`sourceNoteAmendment` 独立字段） |
| 43 | `redaction/rules.json`（规则快照） | 静态 | 静态 | clean（含秘密检查 = false） |
| 44 | `redaction/log.json#entries[].{medium,where,rule,action,valueFp}` | 派生 | — | clean（**where 用脱敏后键段、零原键**，`resolveRedactionWhere` 全解析） |
| 45 | `redaction/review-checklist.md`（表格列：ref / 包内路径 / snapshotId / 命中行） | raw 派生文件名 | 值位 | LEAK（合成注入的截图/视频文件名）→ **合成不可达（NOTE-4：真实文件名由 capture 生成 `snap-NNNNN-v.png`/`seg-NNNNN.webm`）** |
| 46 | `manifest.json`（run 根，**出包复制进 bundle**） | 会话 | 值位(URL) | **`targetUrl` 明文 LEAK → NOTE-5**（capture 侧不阻断、organize 侧不处理；但 manifest 非 `analysis/`，见 NOTE-5 定性） |
| 47 | `evidence/screenshots/*`、视频二进制 | 视觉介质 | — | 不自动脱敏（工单 10 裁定），走人工复核清单 |

**落点表结论**：名位落点共 **14 处**，其中 **4 处仍明文（BLOCK）**、10 处 clean；值位落点多处明文但**全部属已登记边界**（见 NOTE-1/2/3）；静态文案字段（`vocabulary`/`knownBlindSpots`/`navigation`/`sourceNote`）**零误伤**（R3 复核）。

### 2b. 成功穿透（BLOCK 级，全部生产入口复现 + bundle 命中 + capture 放过）

| # | 最小反例（生产 fixture） | 落点（B 类 + bundle） | 机制（亲手读编译产物 + 差分） |
|---|---|---|---|
| **A** | **CJK 前缀段的内联文本形态**：`expr data.配.<S>`（第五轮 BLOCK-D 的对象/URL/头名同名形态**已修**，内联未同步） | `evidence/net-ws.ndjson`（`payload.text`） | JSONPath 族规则两端锚定 `[#$.]` 与 `[A-Za-z_]` 起始 → CJK 起始段不匹配；`genericNameTokenRule` 段切分集无 CJK → 整串不判 |
| **B** | **JSON Pointer 多段**：`{"$ref":"#/defs/<S>"}` 与 `{"$ref":"#/<S>/x"}`（第四轮测试只锁了单段 `#/<S>`） | `evidence/net-ws.ndjson` | `(#\/)([A-Za-z0-9_.~/-]{5,200})` 把**整条指针体**当单一 token；`genericNameTokenRule` 的段切分集 `[\[\]\._\-$:\s]+` **不含 `/`** → 永不按段判定 |
| **C** | **元素 `id` = 秘密**：`<div id="<S>">` → `struct.path` / `action.target.path` / `coverage.discovery[].path+normPath` / `gaps.unmatchedInteractions[].target.path` | **`coverage.json`、`evidence/actions.ndjson`、`evidence/structs/*.json`（三文件同命中；bundle 3 份）** | 段切分集含 `. _ - $ : [ ] 空白` 但**不含 `>` 与 `#`**（CSS 路径分隔符）→ `body>div#<S>` / `body < div#<S>` 恒为单段 → `seg === k` 分支直接跳过 |
| **D** | **INI/TOML 名字位**：`[<S>]`（section/table 名）、`"<S>" = 1`（带引号键） | `evidence/net-ws.ndjson` | `[section]` 形态无任何规则；带引号键规则要求 `"key":`（冒号），`=` 分隔形态不匹配；`<S> = 1`（未加引号）**已覆盖**（第四轮）→ 同族相邻形态 |

**生产实测输出（节选，HEAD 构建 `f9893c4`）**：

```
# A（probe-r1prior / probe-r2fin）
net-ws :: {"seq":23,…,"payload":{"text":"expr data.配.Rk11Zq7xT2mVp"}}      ← 明文（旧构建同）

# B（probe-r2b / probe-r2fin）
net-ws :: {"$ref":"#/defs/Cd8pLd9wXc2Q"}                                    ← 明文；单段形态 "{"$ref":"#/<S>"}" 对照 = clean + 代理在位
net-ws :: {"$ref":"#/Ef2rNy4yUi8O/x"}                                       ← 明文（首段即秘密）

# C（probe-r2h / probe-r2fin）——同一节点、同一文件内自相矛盾
evidence/structs/snap-00001.json :: tree.kids[0].name = "sha256:db27b2fc"   ← 名位已代理
                                    tree.kids[0].path = "body>div#Mn7kNq7zWs5L"  ← id 明文
evidence/actions.ndjson :: "target":{"tag":"div","name":"sha256:db27b2fc","path":"body < div#Mn7kNq7zWs5L"}
coverage.json :: gaps.unmatchedInteractions[0].target.path = "body < div#Mn7kNq7zWs5L"
bundle 命中：bundle/analysis/{coverage.json,evidence/actions.ndjson,evidence/structs/snap-00001.json}

# D（probe-r2b / probe-r2fin）
net-ws :: "[Gh5zNc7mLk3J]\nuser = sa"                                       ← 明文；对照 "Gh5zNc7mLk3J = 1"（无引号）= clean + 代理在位
net-ws :: "\"Ij8xSf8nQa6D\" = 1"                                            ← 明文
```

**capture-time 门控实测（`rev6/probe-gate.js`）**：上述 A/B/D 在 **capture 期全部 pass-through**（`suppressText` 不改写），export-time 亦不改写 → **生产链两段都放过**，非合成不可达。C 为行内结构化字段（`path`），capture 的 `suppressRow` 只清洗 `url`/`page.url`/`target.href`/`target.value`/`target.name`/`note`/`ctxText`/`fields[].value`，**不触碰 `path`**。

### 2c. 未成功（修复有效，如实登记；共 12 组 74 项）

同一秘密 ×4/×5 多位置组合（URL 名+头名+字段名+body 键+文本名位）、单段 JSON Pointer、无引号 TOML 键、YAML 带引号键（`"<S>": 1`，被引号键规则兜住）、`filename*`、`name=`（带/不带引号）、`boundary=`、`Content-ID: <<…>>`/`<…>`、XML 元素名（带属性/PI/闭标签）、CSS `@media/@supports`、JS `Reflect.set`/`defineProperty`/`Map.set`、`${…}`/`{…}` 解构、`el.dataset['…']`、`{['…']:1}`、protobuf 声明位、裸 form 项、`?<S>`/`#<S>`/`;<S>=`/`|<S>=`/`~<S>=`/`%20<S>=`、`data[sessionMap][<S>]`（编码/未编码）、头名不透明串/手机号、`headers.key` 裸头名、单字符前缀段（对象/URL/头名三路径）、七清单 name/actionName/names[]、queryKeys[]（string[]）、嵌套 URL 单层编码、11/12 字符边界、零宽字符 ZWSP/BOM/ZWJ、大小写混用、全角半角混用、`\u`-转义**值**（值位键锚定正常命中）、代理幂等（无「代理的代理」）。

### 2d. 判定为「已登记边界 / 合成不可达」而非 BLOCK 的项（如实登记，不重复计为缺陷）

| 项 | 为何不判 BLOCK |
|---|---|
| 值位不透明串自由文本（`digest.sampleText`、`{t}` 文本块、`note`/`ctxText`/`key`、页面标题、`options`/`table` 单元格、`svg.text`） | **项目刻意不拦**：工单 13 Answer ② 高置信值形态**不含**裸随机串（防误伤订单号/UUID/时间戳），票 11/13/suppress.ts 头注释/schema 追记⑤ 三处如实声明；第五轮报告 NOTE-2 已登记 |
| URL **路径段**值位（`pages[].path`、`repUrl` 路径、`endpoints[].endpoint/pathPattern`、`discovery[].href`、`reportView.pagePath`） | 同上（值位）；第五轮 NOTE-2 已登记「URL path 段」 |
| `suggestedFilenameRedacted` 不透明串 | **实现方已声明能力边界**：`index.redaction.downloads.capability = "engine.redactFilename（10 值规则…）"`；`redactFilename` 只跑值规则，无键名/熵判据 |
| `review-checklist.md` 合成文件名 | 真实文件名由 capture 生成（`snap-00001-v.png`、长图 `-full-N.jpg`、视频 `seg-NNNNN.webm`），**不含页面内容**；我方注入的 secret 落在 `shot.ref.file` 属合成形态 |
| 8 层及以上序列化（`DEEP_SCAN_MAX=6`）、文本面键量词 `{1,120}`（121+ 字符键）、跨对象代理碰撞无检测 | schema 追记⑥/⑪㈥ + PROGRESS S2 表**已登记**（第五轮已就此校正过定性措辞） |
| `\u`-转义的 **ASCII** 键（`jses\u0073ionid`）、`\x` 十六进制转义键 | 合成形态：主流序列化器不会对 ASCII 字符加 `\u` 转义（Java Gson 仅转义 `<>&='`）；CJK 键转义属真实形态但**无任何规则覆盖 CJK 键词表**（规则面边界，非 dynamic-key 缺陷）→ NOTE-6 |
| 双重百分号编码的嵌套 URL 内层参数名 | 「仅 canonical 整串解码一层、不建通用 decode 链」为**已声明边界**（schema 追记④）→ 列为最高优先 S2（NOTE-7） |
| `manifest.json#targetUrl`（含 query token）明文 | **定性为 NOTE-5 而非 BLOCK**：manifest 不在 `analysis/`（B 类交付单元）内，但 `exportBundle` **会把 manifest 复制进 bundle 根**——是外发面泄漏，但根因属**票 10/11 的 `meta.session.targetUrl` 未过 capture 阻断**（`suppressRow` 覆盖 `row.url`/`page.url`/`target.href` 却漏 `row.targetUrl`），跨票归属、非 T15 引入 |

---

## R3. structural / user-data 边界 + 派生视图一致性 — **PASS**

- **schema 结构键零改写**：`pages.json` 顶层 7 键 / `pages[0]` 15 键 / `urlPattern` 3 键 / `summary` 9 键**零缺失**（实测键集逐字对比）；引擎级 `{v,kind,rows}` 结构键在 `redactDoc` 后逐字不变。
- **安全键零误伤**：`regionsMap.{beijing,shanghai}`、`page.{url,method,steps,evidence}`、`message`/`items[].{name,count}`/`total`/`code` 共 **14/14 全部保留**（`lost/renamed = []`）。
- **派生视图一致性**（第五轮点名的 `queryKeys[]` 专项）：`pages[].urlPattern.queryKeys` → `["sha256:84a7f0bb","a"]`（**与 `paramKeys[].key` 同一代理**，安全键 `a` 保留）；`repUrl` 的 query 名 → 同一代理。**单层代理、无「代理的代理」**（`digest.keys[]` 实测 `双重哈希 = false`、结构键 `data`/`sessionMap`/`page` 逐字保留、`原键残留 = false`）。
- **命中面 checklist**（同一秘密 → 19 个名字位字段）：clean = `discovery[].name`、`reportView.names[]`、`paramKeys[].key`、`triggeredBy[].action`、`correlation.actionName`、`urlPattern.queryKeys[]`；**LEAK = `discovery[].{path,href,normPath}`、`reportView.pagePath`、`gaps…target.path`、`endpoints[].{endpoint,pathPattern}`、`pages[].{title,path,repUrl}`、`urlPattern.path`、`groups[].{title,repUrl,path}`**（→ BLOCK-C + NOTE-1/2）。

---

## R4. 过度改写量化 — **NOTE（口径与登记一致；反向风险可控）**

同一份典型业务响应（35 键名，含 4 个 id 型映射键 + 1 个 16-hex traceId）：

| 作用域 | 总键名 | 键位被改名 | 比例 | 被改名者 |
|---|---|---|---|---|
| 结构作用域（七清单式 `redactDoc` 无 opts） | 35 | **0** | **0.0%** | — |
| user-data 作用域（内容副本语义） | 35 | **7** | **20.0%** | `device-8f3a1b`、`device-9c2d4e`、`tok-xyz789`、`sess-abc123`、`traceId`… |

**裁定 = NOTE**：与 schema 追记⑤/PROGRESS 登记的「67 键改名 9 = 13.4%」**同量级**（样本差异）；误伤仅落在键名表示（值/结构/`valueFp` 关联不动）。安全键与结构键零误伤，取安全侧可接受，**不构成 BLOCK 依据**。

---

## R5. 碰撞安全 — **PASS（3/3 路径 fail closed，独立构造）**

**自写暴力搜索**（13 万键）真实 sha256-8 碰撞对：`K00000061514` / `K00000064653` → `sha256:52d0599c`（两键均 ≥12 且字母+数字，确会被判为不透明键 → 非假阳性）。

| 场景 | 抛错 | 错误信息含原键 | 抛错后对象 | 台账 |
|---|---|---|---|---|
| 对象路径（声明式入口，同对象两碰撞键） | **THREW** | **false** | **逐字节不变** | **0 条** |
| 头名路径（`headerKeys`，两碰撞头名） | **THREW** | false | 逐字节不变 | — |
| 植入既有兄弟代理名（`{[S1]:…, [fp(S1)]:…}`） | **THREW** | false | 键集不变 | — |

`renameKeysInObject` 的计划-应用两段式实测成立（先全量判定、任一冲突即抛、零半完成写入）。

---

## R6. 表示与 provenance — **PASS**

- **确定性/不合并**：同键同代理；两敏感键并存 → 两个不同代理（`fp(S1)≠fp(S2)`）不合并；跨引擎实例、跨轮次结果**逐字节一致**（`跨实例确定性 = true`）。
- **where 可解析**：全部条目的 `where` 唯一、形如 `<file>#/<pointer>/…`（含**脱敏后键段**，如 `…/payload/text/sessionMap/sha256:84a7f0bb`）；`resolveRedactionWhere` 在 R10 的 6 类 where 上全解析。
- **日志零原键/原值**：`日志含原键/原值 = false`；`where 含原值 = false`。
- **valueFp 语义**：键位命中 `valueFp = fp8(原键)`（逐条核验 true）；量词命中 `100%` 符合 `^sha256:[0-9a-f]{8}$`。
- **rule/action 如实性**：不透明名 → `KEY-OPAQUE`/`hash`；手机号形名 → `VR01`/`mask`（值位语义按自身动作就地替换，如 `呼叫 139****2222`）。
- **七清单名字位的 rule/action 如实**：`endpoints.triggeredBy[].action` 走 action 通道补充（`stats.byMedium.action > 0` **未被劫持**）。

---

## R7. 递归边界 10 项（用户 §5）— **8/10 PASS + 2 项已登记边界**

| 项 | 结果 |
|---|---|
| ① 第一层 map 键（串内 JSON） | **PASS** |
| ② 三层对象嵌套 | **PASS** |
| ③ 声明式入口（`digest.sample`） | **PASS**（代理在位、where 可解析） |
| ④ 多层序列化 | **1–7 层 PASS；第 8 层 LEAK**（`DEEP_SCAN_MAX=6`，已登记边界） |
| ⑤ `digest.keys[]` | **PASS**（单层代理、无双重哈希） |
| ⑥ `digest.sample` | **PASS** |
| ⑦ safe 键不误伤 | **PASS** |
| ⑧ structural 不改写 | **PASS** |
| ⑨ 两敏感键并存不合并 | **PASS** |
| ⑩ 同键多次稳定 | **PASS**（同代理出现 2 次） |

---

## R8. Negative proof — **仓库 31/32 属实；自设计 7 组 6 杀 1 跳过（另 2 组 FIX 探针证明回归盲区）**

### 仓库变异（`.scratch/dynkey/mutate2.js` 32 组 patch 体**逐字复制**、仅把 `ROOT` 重定向到沙箱）

`node rev6/mutate-repo.js all` → **`killed 31/32`**，与实现方自述**一致**（唯一未杀 = `s5_segment_len_guard`，实现方已如实标注为**等价变异**；我独立复核其等价性：第五轮已移除段数整支守卫，过滤 1 字符段对判定无行为差异）。逐次 `sha256` 字节级复原，**零失败**。基线 `verify = pass 15 / fail 0`。

### reviewer 自设计 7 组（机制与仓库 32 组不重复；注入沙箱 `dist/`，逐次复原）

| # | 名称 | 机制 | 结果 |
|---|---|---|---|
| r6_1 | `inline_key_rename_drop_quote_prefix` | 内联键位改名前缀 `(^|[{,]\s*)` → `(^|\s)`（放宽） | **KILLED**（复核锁⑲ FAIL） |
| r6_2 | `field_key_rename_drop_prefix` | 字段键改名前缀 `([{,])` → `(^|\s)`（过度改写方向） | **KILLED**（主回归 + ㉕ + ㉖ FAIL，4 失败） |
| r6_3 | `name_value_uses_keyname_not_valueform` | `redactNameValue` 改为键名判据优先（丢掉值位语义） | **KILLED**（3 失败，含票15 通道用例） |
| r6_4 | `header_scope_off_for_json_docs` | `headers` 容器不再进入头名靶层 | **KILLED**（9 失败） |
| r6_5 | `querykeys_branch_off` | 关闭 `queryKeys[]` 派生视图支 | **KILLED**（㉖ FAIL） |
| r6_6 | `opaque_threshold_13` | `isOpaqueKey` 阈值 12 → 13（静默收窄） | **KILLED**（㉔/㉕ FAIL） |
| r6_7 | `scope_inherit_text_path_off` | 深递归路径禁用作用域继承 | **SKIP（锚点未命中：编译产物该表达式已被 TS 降级重写）** |

### FIX 方向探针（把本轮发现**修好**再跑全套 → 证明回归无此输入）

| # | 名称 | 修的是什么 | 结果 |
|---|---|---|---|
| r6_F1 | JSON Pointer 多段按段判定 | **BLOCK-B** | **SUITE-BLIND**（389/389 全绿 —— 修复对回归不可观测） |
| r6_F2 | `"<quoted>" = <v>` 与 `[section]` 判据 | **BLOCK-D** | **SUITE-BLIND** |
| r6_F3 | 嵌套 URL 双层解码 | NOTE-7 | SUITE-NOTICES（1 失败，`console-storage` 相关，非本向量） |
| r6_F4 | `name*=` 纳入 MIME 参数清单 | **BLOCK-A** | SUITE-BLIND |

**复原验证**：32（仓库）+ 11（自设计）+ 基线各轮，全部 `sha256` 字节级复原一致（脚本内建 `restore=true` 断言 + 末次 `final restore check: true`，哈希 `b4336e3b…`）。

---

## R9. 幂等与确定性 + raw 只读 — **PASS**

- 同一 raw **两轮 `runOrganize`**：`analysis/` **19 文件全字节一致**（含代理名）。
- **raw 逐字节只读**：5 文件哈希前后一致。
- 同内存文档**二次 `redactDoc` pass**：文本逐字节稳定、台账 **1→1 不增**（幂等护栏生效，无「代理的代理」）。

---

## R10. T15 既有回归 + T15→T16 contract + 自写生产 E2E — **回归全绿而 BLOCK 仍可达**

- **受影响测试文件**（沙箱实跑）：`redaction-dynamic-key` **15/15**、`organize-redaction`、`redaction-consumer-contract`、`organize-evidence` 合计 **67/67 PASS**。
- **自写生产 E2E**（`runOrganize` + `exportBundle` + `assertEvidenceReachable`）：

| 组 | ① B 类零明文 | ② bundle 零明文 | ③ 日志零原键 | ④ where 解析 | ⑤ assertEvidenceReachable | ⑥ 代理在位 | ⑦ raw 只读 |
|---|---|---|---|---|---|---|---|
| 落点枚举（47 落点，25 secret） | **false**（26 明文命中） | 同命中 | true | 全解析 | **true（pass=true, secretShapedHits=[] 抓不到）** | true | true |
| BLOCK A/B/D（名字位语法族） | **false**（net-ws ×5） | **false** | true | 6/6 | **true（抓不到）** | false（真空） | true |
| BLOCK C（元素 id 路径段） | **false**（coverage/actions/structs） | **false**（3 份） | true | — | **true（抓不到）** | true（name 代理在位） | true |

- **判别性**（非工具假阳性）：同一判据下，单段 JSON Pointer / 无引号 TOML / `name=` / `filename*` / `discovery[].name` **clean 且代理在位**，而相邻形态 **LEAK 零代理** → 判据非恒真。
- **结论**：现有 15 用例 + 受影响 67 项断言面**全绿而缺陷可达**；`assertEvidenceReachable` 的 8 项（含 `secretShapedHits`）**抓不到**本批向量。**回归通过 ≠ 缺陷关闭**。

---

## R11. 全量 `npm test` — **389/389 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：**tests 389 / pass 389 / fail 0 / `not ok` 0**，EXIT=0（duration 79.4s）。本次**未出现** runner flake。`npx tsc -p tsconfig.json` EXIT=0（HEAD 与旧基线两个沙箱均 EXIT=0）。

---

## R12. 文档一致性 + S0/S1/S2 分类表复核

| 声称（`docs/schema-v0.1.md` 2026-09-17 追记 / `PROGRESS §1.6` / commit） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **15 用例** | `grep -c '^test('` = 15；沙箱实跑 15/15 | **属实** |
| 变异 **31 杀 + 1 等价** | 沙箱重定向复跑 **31/32 KILLED**、逐次复原 | **属实** |
| 全量门禁 389 | 沙箱 389/389 | **属实** |
| 追记 ⑪㈤「语法族相邻形态（XML 带属性/PI、CSS 条件规则、JS 名位实参、无 `=` 裸 form 项）」 | 列名形态全部成立（我方 74 项未成功清单复核） | **属实（就该清单而言）** |
| 追记 ⑩㈣「文本名字位语法族（multipart 无引号 `name=` / `filename*=` / … / YAML·TOML 键 / … / JSON Pointer·JSONPath 段 / …）」 | **`name*=`、多段 JSON Pointer、`[section]`、带引号 TOML 键四形态仍明文** | **不完整（过度声称）= BLOCK-A/B/D 的依据** |
| 追记 ⑪㈠「七清单承载的控件/操作名」已修 | `name`/`actionName`/`names[]` 实测 clean | **属实**；但**派生路径字段**（`discovery[].path` 等）未列入 | **BLOCK-C** |
| 追记⑥/S2 表「边界残余」条目（`DEEP_SCAN_MAX=6`、文本键量词、跨对象碰撞） | 实测第 8 层泄漏、121+ 字符内联键泄漏 | **属实（已登记）**；唯「对象/头名路径 128 字符已覆盖」措辞不精确——实测**对象路径与头名路径均无长度上限**（120/128/200/500 全 clean），唯一上限在文本面 `{1,120}` |
| 追记⑥「`paramKeys[].key` 等**派生视图**只覆盖已列举落点（新增派生字段须同列）」 | `discovery[].path`/`normPath`、`gaps…target.path` 属未列落点且明文 | **该维护纪律未被遵守**（支持 BLOCK-C 定级） |
| `PROGRESS §1.6`「**当前无未处理 S0；S1 项为零**」 | 本轮 4 组新 B 类明文（全部落在声明已覆盖的族内） | **不成立** |
| `index.json` 的 `sourceNote` 原文逐字保留 + `sourceNoteAmendment` 独立字段 | 实测 `sourceNote` 未被改写、`sourceNoteAmendment` 存在、`stats.files` 15 条 | **属实** |
| 静态文案字段（`vocabulary` 61 键、`knownBlindSpots` 6 条、`navigation` 4 条、`entries`）未被脱敏引擎误伤 | 实测零改写 | **属实（诚实性正面证据）** |

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | **A** | **CJK 前缀段的内联文本形态**（`data.配.<S>`）——第五轮 BLOCK-D 的对象/URL/头名同名形态已修，**内联文本路径未同步**；`evidence/net-ws.ndjson` 明文、零台账 | **是** |
| **BLOCK** | **B** | **JSON Pointer 多段**（`#/defs/<S>`、`#/<S>/x`）——整条指针体被当单一 token，段切分集不含 `/`；`evidence/net-ws.ndjson` 明文 | **是** |
| **BLOCK** | **C** | **元素 `id` 经 CSS 路径进 B 类**（`coverage.discovery[].path/normPath`、`gaps…target.path`、`evidence/actions.ndjson` `target.path`、`evidence/structs/*.json` `tree…path`）——段切分集不含 `>`/`#`；**同一节点 `name` 已代理而 `path` 明文（同文件自相矛盾）**；bundle 3 份同命中 | **是** |
| **BLOCK** | **D** | **INI/TOML 名字位**（`[<S>]` section/table 名、`"<S>" = 1` 带引号键）——同族未加引号形态已覆盖、加引号与 section 形态漏网 | **是** |
| NOTE | 1 | 值位不透明串（页面标题 / `{t}` 文本块 / 表格单元格 / `options` / `svg.text` / `note` / `ctxText` / `key`）不覆盖 —— **项目刻意不拦**（票 11/13 定案 + schema 追记⑤），建议读档口径写明 | 否 |
| NOTE | 2 | 值位 URL 路径段（`pages[].path`、`endpoints[].endpoint/pathPattern`、`repUrl` 路径、`discovery[].href`、`reportView.pagePath`）——第五轮 NOTE-2 已登记 | 否 |
| NOTE | 3 | `suggestedFilenameRedacted` 仅值规则（实现方已在 `index.redaction.downloads.capability` 声明）；不透明文件名不可恢复性不成立 | 否（已声明） |
| NOTE | 4 | `review-checklist.md` 列出的 raw 派生文件名——真实文件名由 capture 生成、不含页面内容（我方注入属合成形态） | 否 |
| NOTE | 5 | **`manifest.json#targetUrl` 明文（含 query token），且 `exportBundle` 会把它复制进 `bundle/manifest.json`**——根因在 capture 侧 `suppressRow` 覆盖 `row.url`/`page.url`/`target.href` 却漏 `row.targetUrl`（跨票归属，非 T15 引入）；analysis/ 内同名值（`index.overview.targetUrl`、`evidence/index.json#session.targetUrl`）**已正确代理** → **同一属性两个落点两个标准** | **否（跨票）但建议随 T17 一并收口** |
| NOTE | 6 | CJK 键名无词表覆盖（`\u5bc6\u94a5` = 密钥）、`\u`/`\x` 转义 ASCII 键不匹配——规则面边界；后者属合成形态 | 否 |
| NOTE | 7 | **双重百分号编码的嵌套 URL 内层参数名**（`u=https%253A…%253F<S>%253D1`）——「仅 canonical 整串解码一层」为已声明边界；**本轮最高优先 S2**（重定向链常态） | 否（登记）但建议下一轮收口 |
| NOTE | 8 | 文本面键量词 `{1,120}`（121+ 字符键泄露）vs 对象/头名路径无上限 —— schema ⑪㈥ 措辞需校正为「对象/头名路径无长度上限；唯一上限在文本面」 | 否 |

---

## S0/S1/S2 分类表的独立复核结论（用户 §8 / §13 放行条件）

| 分类表行 | 原分类 | 我的独立复核 | 结论 |
|---|---|---|---|
| dynamic JSON key（对象键位） | S0 → 已修复 | 证据包面 + 七清单面实测全清（R1/R10） | **成立** |
| 裸 `key` 头名 | S0 → 已修复 | 独立复现 clean（KR03 `^(key)$`） | **成立** |
| 三类编码变体（键位+值位） | S0 → 已修复 | 独立复现 clean（单引号/无引号/canonical 百分号） | **成立** |
| 秘密作 JSON 属性名 | S0 → 已修复 | 对象路径成立；**名字位语法族多形态仍残（A/B/D）** | **部分成立** |
| `paramKeys[].key` 等派生视图 | S2 / 不阻塞 | `paramKeys[].key`、`queryKeys[]` 已修；**`discovery[].path/normPath`、`gaps…target.path` 仍未列且明文（BLOCK-C）** | **该行「不阻塞」不成立，应升格 S0** |
| 五轮新发现 A–F | S0 → 已修复 | 五轮列名形态全部真修复；**同族相邻形态仍有 4 类明文（本轮 A/B/C/D）** | **部分成立；新增 4 组 S0** |
| 长度量词 / `DEEP_SCAN_MAX` / 跨对象碰撞 | S2 / 非明文逃逸 | 定性基本成立（已登记），唯「对象/头名路径 128 字符已覆盖」措辞不精确 | **成立（措辞待校正）** |
| VR04 `10/8`、KR11–13 介质追认 | S2 | 非本轮对象，无异议 | 保留 |

### **是否有未处理 S0？——有。**

独立复核判定为**未处理 S0（新）**：BLOCK-A（CJK 前缀段内联形态）、BLOCK-B（JSON Pointer 多段）、BLOCK-C（元素 id 经 CSS 路径进 B 类 + 同文件自相矛盾）、BLOCK-D（INI/TOML `[section]` 与带引号键）。
**S1 项**：原表声称「S1 为零」——我判 **NOTE-7（双重编码嵌套 URL）为 S1**（是否处理会实质改变泄密边界、Spec 未明确编译深度），但按「可登记边界」处理亦可，故不改变裁定。
**S2 项**：NOTE-1/2/3/4/6/8 及既有登记项。

### 能否支撑 T17 RELEASE GATE？

**不能。** §13 放行条件第 1 条（dynamic-key patch PASS）**不满足**：4 类 name-position 明文可达，全部落在实现声明已覆盖的语法族内、全部经生产入口复现、bundle 副本同样命中，且**现有 15 用例 + 389 项门禁 + `assertEvidenceReachable` 均抓不到**（FIX 方向探针 SUITE-BLIND 为直接证据）。第 5 条（无未处理 S0）亦不满足。

**建议收口顺序**（按可利用性）：BLOCK-C（同文件自相矛盾、三文件命中）→ BLOCK-A（第五轮同类形态未同步）→ BLOCK-B/D（族内相邻形态，修法均为在既有保守判据内扩展，无新架构）。

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（`src/` `tests/` `config/` `docs/` 及全部受版本控制文件零改动）。
- 全部实验在 `D:/development/dynkey-review6`（HEAD）、`D:/development/dynkey-review6-old`（`39c9332`）与 `.scratch/dynkey-review6/`（探针、变异、报告）。变异注入对象为**沙箱 `dist/` 编译产物**，逐次 `sha256` 字节级复原（32+11+多轮基线全通过）。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review6 f9893c4
git worktree add --detach D:/development/dynkey-review6-old 39c9332
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review6/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review6-old/node_modules','junction')"
(cd D:/development/dynkey-review6 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review6-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review6
node probe-lp.js        # 落点枚举 + 全量泄漏扫描（47 落点）
node probe-loc.js       # 精确 JSON Pointer 定位
node probe-b1.js        # 引擎级 9 组 59 项（含转义/头块/语法族/派生视图）
node probe-b2.js        # 声明族相邻形态 42 项
node probe-r1prior.js   # 23 类向量 57 项 + 旧 vs HEAD 生产对照
node probe-r1new.js     # 新向量旧/新生产对照
node probe-r2d.js       # 生产 E2E + bundle + assertEvidenceReachable
node probe-r2fin.js     # BLOCK A/B/C/D 生产终证（含 capture 门控）
node probe-gate.js      # capture-time 双门控筛查（剔假阳性）
node probe-r2h.js       # 同节点 name/path 自相矛盾
node probe-misc.js      # R3/R4/R5/R6/R7/R9 汇总
node probe-final.js     # 长键量词 + 静态字段 + 派生视图一致性总表
node probe-r2e.js       # manifest / bundle 面落点扫描（NOTE-5）
node mutate-r6.js verify && node mutate-r6.js all   # 自设计 7 组 + 4 组 FIX 探针
node mutate-repo.js verify && node mutate-repo.js all  # 仓库 32 组（31 杀 + 1 等价）
(cd D:/development/dynkey-review6 && node --test dist/tests/{redaction-dynamic-key,organize-redaction,redaction-consumer-contract,organize-evidence}.test.js)
(cd D:/development/dynkey-review6 && npm test)      # 389/389
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A/B/C/D 均为 name-position B 类明文、全部经生产入口 `runOrganize` 复现、bundle 副本同样命中、capture-time 两段门控均放过；NOTE-1…8 附属，其中 NOTE-5 为跨票外发面问题、NOTE-7 建议升格 S1）。
