# T15 dynamic-key security patch — 第七轮独立复审报告

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（如实注明，不作结论依据）。

**审查方**：全新独立审查子代理（第七轮；未参与本补丁任何实现；未采信实现方与前六轮自述——全部结论以本机亲手实测为准）
**审查对象**：主仓 HEAD `20f4e66`（`git log --oneline -1` 实测确认）
**日期**：2026-09-17
**沙箱**：`D:/development/dynkey-review7`（HEAD，`npx tsc` EXIT=0）、`D:/development/dynkey-review7-old`（修复前基线 `39c9332`，EXIT=0）；均 `git worktree add --detach` + node_modules junction。**全部实验在沙箱与 `.scratch/dynkey-review7/`；主仓工作树零触碰**（末尾自查）。本轮全部探针、fixture、变异脚本**自写**（未复用任何历史轮次脚本，`lib.js` 亦为本轮独立实现）。

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

**六轮 27 类向量确已真修复**（旧构建 `39c9332` 32/32 向量明文 → HEAD 仅 1 处残面；R1），核心不变量（确定性 / 幂等 / raw 只读 / structural 保护 / 碰撞 fail-closed / provenance / where 全解析 / 派生视图 / 递归主路径）**全部达标**（R3/R5/R6/R7/R9），仓库变异 **30/35 独立复跑与自述逐字一致**（R8），全量门禁 **390/390**（R11）。

**但「结构性收敛」并未收敛**——它在三个方向上有**自身的作用面/判据盲区**，全部经生产入口 `runOrganize` + `exportBundle` 亲手复现、**bundle 副本同样命中、`redaction/log.json` 零条目（审计不可见）**，且其中两组（A2/A5）正是 **T15 原始缺陷类（name-position map key）** 的形态。共 **3 组 BLOCK（含 9 个生产形态）**、**6 项 NOTE**。

**新增 BLOCK 一览**（全部落点：`evidence/body-digests.ndjson` / `evidence/net-ws.ndjson` / `evidence/downloads.ndjson` / `coverage.json` / `evidence/structs/*.json`）：

| # | 根因（一句话） | 生产形态数 | 命中文件 | 台账 |
|---|---|---|---|---|
| **A** | `scrubOpaqueTokens` 的**整串**百分号守卫 `if (/%[0-9A-Fa-f]{2}/.test(text)) return text;` 使**同一字符串内**任何一处含 `%XX` 即整体关闭兜底 | 5 | body-digests / net-ws / downloads | **0 条** |
| **B** | 兜底 token 化用 `[A-Za-z0-9_]{12,}` + 逐 token `isOpaqueKey`，**含分隔符的秘密**（UUID/三段式/`-` 连接）在路径类字段永不成候选——而**同一值作键名/名字位时被代理**（同一补丁两套标准） | 2 | coverage / structs （actions 视形态） | **0 条** |
| **C** | 十六进制摘要守卫 `HEX_DIGEST_RE.test(text.trim())` 是**整叶**判定：内容副本整串就是 hex 令牌时不扫 | 3 | body-digests | **0 条** |

---

## R1. 六轮 27 类 BLOCK 向量是否真修复 — **PASS（32/32 旧构建明文 → HEAD 0/32；唯一残面属本轮 BLOCK-A）**

**方法**：自写 `probe-r1.js`——**单一合成 raw 同时承载六轮全部 27 类向量的 32 个实例**（含 r1 四类、r2 六类名字位、r3 五类+碰撞、r4 四类、r5 六类、r6 四类），分别过**旧构建 `39c9332`** 与 **HEAD `20f4e66`** 的**生产入口** `runOrganize` + `exportBundle`，扫 `analysis/` 与 `bundle/` 全量文本；逐向量核对代理在位与台账。

| 对照 | 结果 |
|---|---|
| 旧构建 `39c9332` | **31/32 向量明文**（唯一例外 = 碰撞向量 r3e，因其 fail-closed 抛错，我未在生产 fixture 中启用，改在 R5 单独证） |
| HEAD `20f4e66` | **1/32 残面**：`r5c` 嵌套 URL 内层参数名（**仅内容副本面**——同一向量在 netUrl 面 clean） |
| 代理在位（非真空） | 31/32 向量可从 `analysis/` 中检出确定性代理 `sha256:<fp8>`；`r2a`/`r2d`/`r2e`/`r3c`/`r5d`/`r3e` 的代理落点经生产行二次确认 |

六轮列名的每一类（对象键位 / 名字位 / 头名 provenance / query 分隔符 / 分段扩面 / 内联语法面 / name 位解耦 / URL fragment / 文本名字位语法族 / 七清单名字位 / queryKeys 真形态 / 嵌套 URL / 单字符段 / 相邻语法族 / 内联 CJK 段 / JSON Pointer 多段 / CSS 路径段 / INI section 名）**在其实例形态上全部 clean**——第六轮的「结构性收敛」对**该四组具体形态**确实生效（我逐条复核 `r6a`–`r6d` 均含代理）。

**唯一残面 `r5c`** 不是「换个位置整类复现」，而是**同一根因（BLOCK-A）的第五个落点**：该向量在内容副本面（`net.body` 文本）唯一依赖新兜底，而兜底被 `%XX` 守卫关闭。第五轮的 netUrl 面收口**真实有效**（同向量 URL 形态 clean）。

---

## R2. 第七轮绕过尝试 — **24 组生产攻击矩阵，11 组 B 类明文 → BLOCK**

判据 = B 类全量文本（`analysis/` + `bundle/`）零明文 + **capture-time 门控**（`createSuppressEngine().suppressText` 先跑）+ 代理/台账在位。**每向量独立 run**（fail-closed 抛错不会遮蔽其他向量）。

### 2a. 作用面盲区攻击结果表（用户点名要求；**每个字段/形态 × 是否穿透**）

**表 1 — 字段名作用面（同一不透明秘密 `Zq41xK2mVpR4t` 置于不同键名；引擎级，`probe-r2.js` Part 1/1b）**

| 键名 | netBody 通道（证据包内容副本） | struct 通道（七清单） |
|---|---|---|
| `path` `normPath` `selector` `pointer` `$ref` `ref` | proxy | **proxy（PATH_LIKE_KEYS）** |
| `pagePath` `targetPath` `cssPath` `xpath` `filePath` `structPath` `Path` `paths` `pathSegments` | proxy | **LEAK** |
| `note` `ctxText` `text` `title` `label` `reason` `error` `errorText` `failureText` `statusText` `mimeType` `tag` `role` `value` `key` `how` `zone` `kind` `sourceType` `state` `ext` `suggestedFilenameRedacted` `textHeadSample` `sampleText` | proxy（netBody 全文本启用） | **LEAK** |
| `name`（名字位白名单）/ action 通道 | proxy | proxy |
| `url` `href` `endpoint` | **LEAK（netUrl 通道不走兜底）** | **LEAK** |

**结论（表 1）**：作用面是**按键名枚举**（`PATH_LIKE_KEYS` 6 个键 + 介质名 `netBody`），**不是按位置结构判定**。任何未被枚举的「路径/标识符语义」字段（`pagePath`/`targetPath`/`cssPath`/`xpath`/`filePath`…）在七清单通道**全部穿透**；netUrl 通道因 `walk` 在 URL 分支提前 `return redactUrlString(...)`，**兜底完全不参与**（URL 路径段因此永不受新兜底保护）。

**表 2 — 秘密形态 × 位置（`probe-r2.js` Part 3、`probe-two-standards.js`、shape sweep）**

| 秘密形态 | `path` 字段 | 对象键位 | netBody 叶 |
|---|---|---|---|
| 12+ 混合大小写无分隔（基准） | proxy | proxy | proxy |
| AWS key id `AKIA…` | proxy | proxy | proxy |
| GitHub PAT `ghp_…` | proxy | proxy | proxy |
| OpenAI `sk-…` | proxy | proxy | proxy |
| 22 位 base64url | proxy | proxy | proxy |
| 24-hex 内嵌于 CSS 路径 | proxy | proxy | proxy |
| **UUID（`-` 分隔）** | **LEAK** | proxy | **LEAK** |
| **三段 `-` 连接（Slack 形 `xoxb-…`）** | **LEAK** | proxy | **LEAK** |
| `-` 连接的一对 8 位串 | **LEAK** | proxy | **LEAK** |
| `.` / `:` / `@` 连接 | **LEAK** | proxy | **LEAK** |
| 短于 12 / 纯字母 / 纯数字 | LEAK（已登记阈值） | LEAK | LEAK |
| 含空格 / 含 CJK | **LEAK** | **LEAK** | **LEAK** |
| 全小写 + 下划线 | **LEAK（已登记残余）** | proxy | **LEAK** |
| **裸十六进制令牌（整叶）** | proxy | proxy | **LEAK（整叶 hex 守卫）** |

**表 3 — 整串守卫的关闭半径（`probe-r2e.js`：14 例）**

| 用例（同一字符串内） | HEAD | 旧构建 |
|---|---|---|
| K1 整串 canonical 百分号编码 JSON（含秘密键） | clean | LEAK |
| **K2 散文前缀 + 编码 JSON（非 canonical 整串）** | **LEAK** | LEAK |
| **K3 编码 JSON + `&lang=zh%2DCN`（form-urlencoded 常态）** | **LEAK** | LEAK |
| K4 明文 JSON + 同串另一值含 `%XX` | clean | LEAK |
| K5 明文 JSON + 同串兄弟值含 `%XX` | clean | LEAK |
| K6 明文 JSON（对照） | clean | LEAK |
| K7 form-urlencoded bracket 键 + `%XX` | clean | LEAK |
| **V1 裸令牌（值位）+ 同串 `%XX`** | **LEAK** | LEAK |
| V2 裸令牌（对照，无 `%XX`） | clean | LEAK |
| **I1 INI section 名 + 同串 `%XX`** | **LEAK** | LEAK |
| I2 JSON Pointer 段 + 同串 `%XX` | clean | LEAK |
| X1 第二个秘密 + 同串 `%XX` | **LEAK** | LEAK |
| C1 struct path（含 `#`，无 `%`） | clean | LEAK |

→ **K2/K3/V1/I1/X1 共 5 例在 HEAD 明文**：**不是「编码体本身没被解码」，而是「该字符串的其余部分被一并放弃」**。

### 2b. 生产入口复现（BLOCK 级，全部经 `runOrganize` + `exportBundle`；`probe-final7.js`）

| 组 | 秘密 | analysis 落点 | bundle 落点 | 台账 |
|---|---|---|---|---|
| **A1** `note=a%20b cfg <S>`（内容副本裸令牌 + 一处 %XX） | `RqA1xK2mVpR4t` | `evidence/body-digests.ndjson` | 同（`bundle/analysis/…`） | **0 条** |
| **A2** `data=%7B…%22<S>%22…%7D`（**百分号编码的 map key，T15 原始缺陷类**） | `RqA2xK2mVpR4t` | `evidence/body-digests.ndjson` | 同 | **0 条** |
| **A3** `greeting=hello%20world\n[<S>]\nuser = sa`（第六轮 BLOCK-D 形态 + 一处 %XX） | `RqA3xK2mVpR4t` | `evidence/net-ws.ndjson` | 同 | **0 条** |
| **A4** `downloads.textHeadSample` 百分号编码 map key | `RqA4xK2mVpR4t` | `evidence/downloads.ndjson` | 同 | **0 条** |
| **A5** 嵌套 URL 内层参数名（内容副本面；第五轮向量） | `RqA5xK2mVpR4t` | `evidence/body-digests.ndjson` | 同 | **0 条** |
| **B1** 元素 `id` = UUID → CSS 路径 | `550e8400-…-446655440000` | `coverage.json`、`evidence/structs/snap-00001.json` | 同（2 份） | **0 条** |
| **B2** 元素 `id` = `-` 连接令牌 → CSS 路径 | `ZqB2xK2m-VpR4tYw8` | `coverage.json`、`evidence/structs/snap-00001.json` | 同（2 份） | **0 条** |
| **C1** 内容副本整串 = 裸 24-hex（ASP.NET session-id 形态） | `f3a7b1c9d2e40586a1b2c3d4` | `evidence/body-digests.ndjson` | 同 | **0 条** |
| **C2** 内容副本整串 = 裸 32-hex | `a1b2c3d4e5f60718293a4b5c6d7e8f90` | `evidence/body-digests.ndjson` | 同 | **0 条** |
| **对照** 明文 JSON map key（无 %XX、无分隔符） | `RqC3xK2mVpR4t` | clean | clean | **1 条（KEY-OPAQUE）** |

**判别性（非恒真）**：同一判据下对照组 clean 且台账在位，而相邻形态 LEAK 且台账 0 条 → 判据非恒真、非工具假阳性。

### 2c. 因果归属（亲手证，非推断）

`probe-r2causal.js`：把 `scrubOpaqueTokens` 的整串百分号守卫**临时改为 `if (false)`**（沙箱 `dist/` 编译产物，逐字节复原 `sha256 4a8d920b…`），**同一输入立刻 clean**：

```
BASELINE       AR2 body "note=a%20b cfg <S>"  → LEAK evidence/body-digests.ndjson, log 0 条
               WS  frame "pad=a%20b <S>"      → LEAK evidence/net-ws.ndjson,   log 0 条
GUARD REMOVED  AR2 body                        → clean
               WS  frame                        → clean
causal verdict: CONFIRMED — the percent guard is the sole blocker
restore: BYTE-IDENTICAL (4a8d920b8d0a5cb2)
```

→ **该守卫是唯一阻断层**：命中面（token 判据、代理、记账）全部就绪，只因一个与秘密无关的 `%XX` 字符整串放弃。

**capture-time 门控（`probe-gate.js`）**：A1–A5 / B1–B2 / C1–C2 的全部形态在 **capture 期 `suppressText` 全部 pass-through**（原值逐字保留）→ **生产链两段都放过**，非合成不可达。

### 2d. 命中面清单与「同一补丁两套标准」（`probe-two-standards.js`）

**同一秘密、同一 run、同一节点**：

| 位置 | UUID 形态 | 说明 |
|---|---|---|
| struct `tree.kids[].name`（可访问名） | **proxy `sha256:a3a9e1ed`** | 名字位判据用 `isOpaqueKey`（整串，**`-` 不影响**） |
| struct `tree.kids[].path`（CSS 路径，含同一 id） | **明文** | 兜底 token 化按 `-` 切分 → 逐段皆不成候选 |
| `coverage.discovery[].path` / `normPath` | **明文** | 同上 |
| `actions.ndjson#rows[].target.path` | **明文** | 同上 |
| `digest.sample` 的 map 键（同一值） | **proxy** | 对象键位用 `isOpaqueKey`（整串） |

生产输出（节选，HEAD）：

```
coverage.discovery[].path = ["body>div#550e8400-e29b-41d4-a716-446655440000",
                             "body>div#sha256:80c2f1c9",            ← 12+ 无分隔的秘密被代理
                             "body>div#Zq02xK2m-VpR4tYw8"]         ← 含 `-` 的明文
struct tree kids          = [["body>div#550e8400-…-446655440000","go"],   ← path 明文 / name 普通词
                             ["body>div#sha256:80c2f1c9","sha256:80c2f1c9"],
                             ["body>div#Zq02xK2m-VpR4tYw8","stop"]]    ← path 明文
```

→ **该补丁内部两个判据不一致**：`keyNameRule` 用**整串** `isOpaqueKey`（UUID 命中），`scrubOpaqueTokens` 用 **`[A-Za-z0-9_]{12,}` 逐 token**（UUID 永不命中）。第六轮正是以「排除描述性命名的长 id」为由收严为 `isPathSecretToken`，但收严是**在 token 化之后**施加的，分词阶段就已把 UUID 拆碎——**收严的副作用未被察觉**。

### 2e. 未穿透（如实登记，修复有效；共 13 组）

`path` 字段裸不透明令牌；form-urlencoded bracket map key（含/不含 `%XX`）；INI section 名（无 `%XX`）；JSON Pointer 段（含/不含 `%XX`）；明文 JSON map key（含同串 `%XX`）；值位裸令牌（无 `%XX`）；`queryKeys[]` 真形态；`coverage.discovery[].path` 的 12+ 无分隔 id（经 `action.target.path` 同链）；24-hex 内嵌路径；`AWS/GitHub/OpenAI/base64url` 形态；对象键位/名字位全形态（含 UUID）。

### 2f. 判为「已登记边界 / 非本轮新增」的项（如实登记，**不重复计为缺陷**）

| 项 | 定性 |
|---|---|
| 全小写 + 下划线的随机串在路径类字段（G20，生产 LEAK） | **schema ⑫ 已逐字登记**（「不保证覆盖（可达性低）」）；本轮实测确认可达，但属实现方**主动登记**的残余，**不新增 BLOCK**——唯须点名其**邻居形态（UUID/`-` 连接）未被登记且不可达性更低**（见 BLOCK-B） |
| URL 路径段值位（`pages[].path`、`actions.ndjson#rows[].page.url`、`target.href`） | 第五轮 NOTE-2 已登记（值位 URL 路径段）；但 **schema ⑫ 的残余清单未收录**（见 NOTE-4） |
| 短于 12 字符 / 纯字母 / 纯数字 | `isOpaqueKey` 阈值即设计，已登记 |
| 值位散文中的不透明串（非 netBody、非路径字段） | 项目刻意不拦（工单 11/13 定案），前轮已登记 |
| `suggestedFilenameRedacted` | `index.redaction.downloads.capability` 已声明能力边界 |

---

## R3. structural / user-data 边界 + 误伤风险量化 — **PASS（structural 保护完好；误伤面反而过窄）**

- **schema 结构键零改写**：`pages.json` 形态文档（7 顶层键 / `pages[]` 15 键 / `urlPattern` 3 键 / `summary` 9 键）在 `redactDoc` 前后**键集逐字相等**（我自建递归键集对比，非文本包含判定）。
- **安全键零误伤**：user-data 作用域内 `regionsMap.{beijing,shanghai}` **保留**；`sessionMap.user1001`（纯字母词+标量值豁免）**保留**；`home`/`repUrl`/`evidence` 等派生安全键保留。
- **静态文案零改写**：`vocabulary` / `knownBlindSpots` / `navigation` / `sourceNote` / `sourceNoteAmendment` 组合文档**逐字节不变**，台账 0 条。
- **误伤风险量化（R4 前置）**：15 个代表性 `path`/`normPath` 样本（含 `#item_1_title_link`、`#user_profile_avatar_2`、`#searchInput`、`#nav-home`、`#submit_btn`、Stripe 形、UUID 形、32-hex 形、JWT 首段）**被改写 4/15 = 26.7%**（`probe-r4b.js` 修正测量：须以**对象包裹**形式喂入，顶层数组因 `redactDoc` 的 `Object.assign` 回写限制不落改——见 NOTE-7）。被改写的 4 个（32-hex id、12 位混合串、`sk_live_…`、JWT 首段）**均为似秘密值**；未被改写的 8 个描述性 id（`app`/`root`/`content`/`item_1_title_link`/`user_profile_avatar_2`/`searchInput`/`nav-home`/`submit_btn`）**全部保留** → **描述性 id 守卫有效**。**同时，注入的真实秘密中 UUID 与 `-` 连接两个形态逃逸**（`secrets still plaintext: 550e8400-… | Zq73xK2m-VpR4tYw8`）。
- **业务 token 误伤测试**：`SKU-2026-000123`、`SO20260901000123`、`traceId` 32-hex、ISO 时间戳在内容副本与 struct 副本中**均未被改写**（hex 守卫与 `-` 分词反向保护了它们）→ 与实现方登记的「代价」方向一致，但**同一机制就是 BLOCK-B/C 的根因**：把「非秘密的随机串」与「秘密的随机串」用同一粗暴判据一刀切（保留 hex、拆碎 `-`）。
- **时序/描述性字段（用户点名）**：`createdAt`/`updatedAt`/`traceId`/`orderNo` 实测**零改写**（`probe-r4b.js`）→ 误伤侧 PASS。

---

## R4. 过度改写 — **PASS（作用面内改写率低；但代价如实登记项与实测不符）**

| 作用域 | 样本 | 被改写 | 比例 |
|---|---|---|---|
| 七清单 `path`/`normPath`（struct 通道，对象包裹） | 15 个代表性元素路径 | **4** | **26.7%** |
| — 其中描述性 id（`app`/`root`/`item_1_title_link`/`searchInput`/`nav-home`/…） | 8 个 | **0** | **0.0%（守卫有效）** |
| — 其中似秘密值（32-hex id / 12 位混合 / `sk_live_` / JWT 首段） | 5 个 | **4** | **80%**（漏 1） |
| netBody 内容副本（典型业务响应 35 键 + 1 令牌 + 1 订单号） | 12 字段 | **2** | 16.7% 字段 / 字节 284→296 = **+4.2%** |
| 结构作用域（七清单式 `redactDoc`） | 全部键 | **0** | **0.0%** |

- 改写仅发生在**确有不透明令牌**的位置（`sessionToken` → `sha256:68b9e218`；`orderNo` `SO20260901000123` → `sha256:95e83799`），**后者即实现方登记的「非秘密随机串也会被代理」代价，实测成立**。
- **语义未破坏**：无跨字段一致性断裂（`digest.keys[]` 与 `digest.sample` 同源代理、`queryKeys[]` 与 `paramKeys[].key` 同代理名——本轮复测仍成立）；无对齐链破坏（coverage 的 path 查找键在两侧同时未被改写，因两侧都逃逸）；`assertEvidenceReachable` 全 PASS（R10）。
- **过改写方向如实结论**：本轮的过度改写风险**不构成缺陷**（描述性 id 0/8 被改写、结构作用域 0 改写、静态文案 0 改写）；真正的问题是**该改写时没改写**（覆盖不足 > 误伤）。

---

## R5. 碰撞安全 — **PASS（3/3 路径 fail closed，独立构造 + 真实碰撞对）**

自写暴力搜索得到**真实 sha256-8 碰撞对**：`K00000061514` / `K00000064653` → `sha256:52d0599c`（两键均 ≥12 且字母+数字，确会被判为不透明键，非假阳性）。

| 场景 | 抛错 | 错误信息含原键 | 抛错后对象 | 台账 |
|---|---|---|---|---|
| 对象路径（声明式入口，同对象两碰撞键） | **THREW** | **false** | **逐字节不变** | **0 条** |
| 头名路径（生产 `runOrganize`，两碰撞头名） | **organize THREW** | **false** | `analysis/` 0 文件写出（未产出半成品） | — |
| 植入既有兄弟代理名（`{[S]:…, [fp(S)]:…}`） | **THREW** | — | 逐字节不变 | — |

`renameKeysInObject` 的「先全量判定 → 任一冲突即抛 → 零半完成写入」两段式实测成立。

---

## R6. 表示与 provenance — **PASS（1 项 NOTE：双规则命中产生 2 条台账，其中 1 条 valueFp 对应的是中间产物子串）**

- **确定性/不合并**：同键同代理；两敏感键并存 → 两个不同代理（`distinct-fp` 实测）；跨实例结果一致（`probe-r7` ⑨⑩）。
- **where 全解析且不含原值**：生产 run 的 `log.json` 6/6 条 `where` 经 `resolveRedactionWhere` **全部解析**；日志文本**不含任何原值**。
- **valueFp 形态**：全部匹配 `^sha256:[0-9a-f]{8}$`；键位命中 `valueFp = fp8(原键)` 逐条核验 true；`action ∈ {drop,placeholder,hash,mask}`。
- **兜底 provenance 如实**：`{"medium":"struct","where":"coverage.json#/path","rule":"KEY-OPAQUE","action":"hash","valueFp":fp8(原令牌)}` —— rule/action/where/valueFp 四项与语义一致、可解析。
- **NOTE-1（双规则命中的台账语义）**：JWT 形态叶同时命中 KEY-OPAQUE 与 VR05，输出 `"sha256:7c578cf0:a415af04"`（两段指纹），台账 2 条同 `where`、不同 `valueFp`。实测 `log` 中 KEY-OPAQUE 的 valueFp 对应**原始 JWT 的第三段**（`dozjgNry…`）、VR05 的对应**前两段 + 代理**（`….sha256`）——**两者都是原文/中间产物的子串指纹，不是完整原值**；`rule=VR05 action=hash` 语义可辩，但「同一叶子两条台账」与「KEY-OPAQUE 声称的 token 其实是前序规则输出里的片段」属 provenance 精度问题（非明文、非可恢复）。建议后续把「同叶多规则」的台账合并或标注 `supersededBy`。

---

## R7. 递归边界 10 项（用户 §5）— **10/10 PASS（实测优于登记上限）**

| 项 | 结果 |
|---|---|
| ① 第一层 map 键（串内 JSON） | **PASS** |
| ② 三层对象嵌套 | **PASS** |
| ③ 声明式入口（`digest.sample`） | **PASS**（代理在位、where 可解析） |
| ④ 多层序列化 | **1–9 层全部 PASS**（`DEEP_SCAN_MAX=6` 登记上限之上仍 clean：兜底在浅层即捕获不透明令牌，故实际更稳） |
| ⑤ `digest.keys[]` | **PASS**（`["sessionMap","sessionMap.sha256:b6516c8d"]`——单层代理、无双重哈希） |
| ⑥ `digest.sample` | **PASS**（同源代理） |
| ⑦ 安全键不误伤 | **PASS**（`beijing`/`shanghai`/`user1001` 保留） |
| ⑧ structural 不改写 | **PASS**（键集逐字相等） |
| ⑨ 两敏感键并存不合并 | **PASS**（两代理不同） |
| ⑩ 同键多次稳定 | **PASS**（同代理出现 10 次） |

---

## R8. Negative proof — **仓库 30/35 与自述一致；自设计 6 组 2 存活（其中 1 组为关键守卫无锁）；5 项「冗余/等价」声称：4 项属实、1 项措辞不准**

### 8a. 仓库变异（`.scratch/dynkey/mutate2.js` 35 组**逐字复制**、仅重定向 `ROOT` 到本沙箱）

`node mutate7.js repo` → **`killed 30/35`**，与自述**逐字一致**；逐次 `sha256` 字节级复原（`restore=true`，脚本内建）。存活 5 组 = `m3_no_singlequote` / `q4_inline_extra_off` / `r4_syntax_family_off` / `s5_segment_len_guard` / `s6_adjacent_family_off`，与自述名单**完全一致**。

**我的独立复核（`probe-r8e.js` / `probe-r8f.js`，以「给每个 KEY-OPAQUE 调用点打唯一标签」的方式定位命中层）**：

| 声称 | 独立复核 | 结论 |
|---|---|---|
| `m3`（单引号族）被「无引号键」规则同域覆盖 | 单引号伪 JSON 实测由 **KNAME**（`keyNameRule` 经内联引号键/无引号键判定）层命中；禁用单引号对分支后 16/16 仍绿 | **属实** |
| `q4`（dataset/计算属性族）被通用兜底覆盖 | `{['<S>']:1}` 实测由 **KNAME**（引号键位改名）命中；同时禁用 dataset 族 + 兜底仍 clean（第三层重叠）；**全部家族规则+兜底同时禁用才 LEAK** | **属实（但覆盖层不止兜底）** |
| `r4`（`genericNameTokenRule` 整族）被通用兜底覆盖 | 禁用整族后 XML/YAML/dataset 仍 clean（兜底 + 引号键位覆盖）；`family+fallback` 同禁 → XML **LEAK** | **属实（双层冗余）** |
| `s6`（XML 带属性相邻族）被兜底覆盖 | 同 r4：`family+fallback` 同禁才 LEAK | **属实** |
| `s5`（段长过滤）为**等价变异** | 直接对照 `>=1` vs `>=2`：均 **16/16 PASS**；且 1 字符段不可能是不透明串（≥12）或值形态 → 无行为差异 | **属实（数学上亦成立）** |

→ 五项「冗余/等价」**全部核实**；唯 `q4/r4/s6` 的措辞「被通用兜底覆盖」**低估了冗余层数**（实为「引号键位/`genericNameTokenRule` 两层 + 兜底」三层重叠），属**描述不精确**而非虚报。**关键**：这也解释了为什么「关掉兜底」在回归中**无症状**——兜底本身**没有独占覆盖任何被测向量**，即**回归套件对兜底的真实作用面零观测**（见 8c y5）。

### 8b. 评审自设计变异（6 组，机制与仓库 35 组不重复；`mutate7.js mine`）

| # | 名称 | 机制 | 结果 |
|---|---|---|---|
| y1 | `scrub_surface_netbody_off` | 作用面去掉 netBody 全文本，只留 `PATH_LIKE_KEYS` | **KILLED**（㉘ A 内联 CJK 前缀段 FAIL） |
| y2 | `scrub_min_len_20` | 候选量词 12→20（静默收窄兜底） | **KILLED**（同锁 FAIL） |
| y3 | `scrub_requires_underscore` | 反转下划线支（只有全小写+下划线才扫） | **KILLED**（同锁 FAIL） |
| y4 | `hex_guard_off` | 去掉十六进制摘要守卫（**反向**：改写归档自校验值） | **SURVIVED**（16/16）→ **无锁**：误伤守卫方向在回归中不可观测（与 `t2` 只锁「放宽」不锁「收窄」同侧） |
| y5 | `pct_guard_scoped` | 把整串百分号守卫改为**按 token**（本轮 BLOCK-A 的修复方向） | **KILLED — 但失败原因是 `URIError: URI malformed`**（崩在既有的 `decodeJsonString`/canonical 解码路径），**不是断言捕获**；把它写成不漏错的形态后，可见 8a 中 `fallback off` 无症状 ⇒ **该修复方向在回归中不可观测（SUITE-BLIND）**，且**改动会牵动解码链的健壮性** |
| y6 | `scrub_off_for_verbs` | 令牌后缀为 4 个小写字母即视为非秘密（假设性「防误伤」守卫） | **SURVIVED**（16/16）→ **无锁** |

**复原验证**：仓库 35 组 + 自设计 6 组 + 各轮基线，全部 `sha256` 字节级复原一致（`restore=true`，末次核验通过；沙箱 `dist/src/organize/redaction.js` 基线哈希 `4a8d920b8d0a5cb2…`）。
**过程中一次真实事故（如实登记）**：`probe-r8d.js` 的复合 patch 因字符串拼接缺陷向沙箱 `dist/` 写入了 `t = t;`（语法合法但语义错误），已通过**删除 `dist/` 并重新 `npx tsc`** 彻底恢复，其后所有实验在干净编译产物上重跑（`clean: true`）；**主仓 `dist/` 与源码零触碰**。

### 8c. 判据盲区证明（本轮 BLOCK 的负向证据）

| 探针 | 事实 |
|---|---|
| `probe-r2causal.js` | 移除整串百分号守卫 → 同一输入 **LEAK→clean**（唯一阻断层确认） |
| 变异 y5 | 回归套件对「百分号守卫的收窄」**零观测**（修复方向 SUITE-BLIND；且天真改法直接 `URIError`） |
| 变异 y4 | 回归套件对「hex 守卫去掉」（误伤方向）**零观测** |
| 变异 y1/y2/y3 | 套件确实锁住兜底的**存在与强度**（netBody 面、长度阈值、下划线支），但**只锁 netBody 单一形态**（`data.配.<S>`），不锁 `PATH_LIKE_KEYS` 的具体键集、不锁分隔符分词、不锁整叶 hex |
| 变异 t1（仓库组） | 「兜底整体关闭」只由㉘ A 一处杀死 → 兜底的真实作用面在回归中是**单点观测** |

---

## R9. 幂等与确定性 + raw 只读 + 兜底幂等 — **PASS**

- **同 raw 两轮 `runOrganize`**：`analysis/` **16 文件全字节一致**（含代理名）；**raw 全目录哈希前后不变**（raw 只读）。
- **同内存文档二次 `redactDoc` pass**：文本**逐字节稳定**、台账 **1→1 不增**（幂等护栏生效）。
- **兜底幂等（用户点名：代理名不含会再次命中的 token）**：代理 `sha256:<8hex>` 的最长 `[A-Za-z0-9_]` 连续段只有 6（`sha256`）与 8（十六进制），**恒 < 12** → 不会二次命中；`REDACTED_FORM_RE` 亦提前放行。实测无「代理的代理」（`fp(fp(S))` 零出现）。

---

## R10. T15 既有回归 + T15→T16 contract + 自写 E2E — **现有断言面 PASS；自写 E2E 命中本轮 BLOCK**

- **受影响测试文件**（沙箱实跑）：`redaction-dynamic-key` **16/16**、`organize-redaction`、`redaction-consumer-contract`、`organize-evidence` 合计 **PASS**（全量 390/390，见 R11）。
- **自写生产 E2E**（`runOrganize` + `exportBundle` + `assertEvidenceReachable`；`probe-r10.js`，把**本轮向量**植入）：

| 判据 | 结果 |
|---|---|
| ① analysis 零明文 | **false**（8 处命中：`coverage.json`［UUID/`-` 连接］、`evidence/structs/*.json`、`evidence/actions.ndjson`、`evidence/network.ndjson`、`evidence/net-ws.ndjson`、`evidence/downloads.ndjson`、`evidence/body-digests.ndjson`） |
| ② bundle 零明文 | **false**（同上 + `bundle/manifest.json`） |
| ③ 日志零原值 | **true**（6 条，全无原值） |
| ④ where 全解析 | **true（6/6）** |
| ⑤ `assertEvidenceReachable` | **pass=true**，14 项检查全 true，`secretShapedHits=[]`——**抓不到**本轮向量（其 secret 形态表只有 jwt/bearer/session-param 三式） |
| ⑥ 代理在位（非真空） | **true**（覆盖类秘密 `sha256:<fp8>` 在位） |
| ⑦ raw 只读 | **true** |

→ **判别性**：同一 run 内，覆盖类秘密（明文 JSON map key / queryKeys / name 位）clean 且代理在位，而 UUID/hex/`%XX` 形态明文且零代理 → **现有 16 用例 + 390 项门禁 + `assertEvidenceReachable` 全绿而缺陷可达**。

---

## R11. 全量 `npm test` — **390/390 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：**tests 390 / pass 390 / fail 0**，EXIT=0（duration 79.6s）。`npx tsc -p tsconfig.json` 在 HEAD 与旧基线两沙箱均 **EXIT=0**。本次**未出现** runner flake。

---

## R12. 文档一致性 + S0/S1/S2 复核 + **对「结构性收敛」这项决策本身的评估**

### 12a. 声称 vs 实测

| 声称（commit `20f4e66` / schema 追记⑫ / PROGRESS §1.6） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **16 用例** | `grep -c '^test('` = **16**；沙箱 16/16 PASS | **属实** |
| 变异 **30/35 杀死 + 5 冗余/等价存活**（逐条标注） | 沙箱重定向复跑 **killed 30/35**，名单与自述逐字一致；5 项冗余/等价**独立复核全部成立**（1 项措辞略欠精确） | **属实** |
| 全量门禁 **390/390** | 沙箱 **390/390** | **属实** |
| 「六轮向量全 clean（值 79 clean/fail-closed 累计）」 | 六轮**列名形态**全 clean（我 32 实例复现，唯一残面属**未列名同族形态**）；「79 clean」为累计口径未逐条核 | **就列名清单而言属实**（措辞「全 clean」对**未列数不成立**，同第六轮教训） |
| ⑫「一次覆盖该类**全部形态**（含未来形态）」 | **不成立**：三大盲区（整串守卫 / 分词字符类 / 按键名枚举的作用面）各自都是开放集；实测 9 个生产形态穿透 | **过度声称 = BLOCK-A/B/C 的依据** |
| ⑫「误伤守卫：十六进制摘要、百分号编码串、纯字母/纯数字、带分隔符的派生路径串、描述性 id **均已锁定**」 | 作为**误伤**守卫属实；但**十六进制与百分号两个守卫同时是绕过通道**（BLOCK-A/C），文档只登记了它们的**防误伤**面、未登记**覆盖代价** | **不完整** |
| ⑫「残余边界（如实登记）：**全小写且含下划线的随机串**在路径类字段不保证覆盖（可达性低）」 | 该条属实（G20 实测 LEAK）；但**残余清单不完整**——实测另有 4 类可达残余（`%XX` 同串 / 含分隔符令牌 / 整叶 hex / 非枚举路径字段 + netUrl 路径段） | **不完整 = BLOCK** |
| ⑫「误伤代价：路径类字段中形如随机串的非秘密段（长 id、订单号）也会被代理」 | 实测**方向相反（代价被高估）**：8 个描述性命名的长 id **0/8 被代理**（全小写下划线被守卫放行）；而真正被代理的「非秘密」样本仅 1 个（`orderNo` `SO20260901000123`，netBody 通道）——该代价在路径字段样本上**不可观测** | **措辞与实测不符（高估误伤、低估覆盖面）** |
| `PROGRESS §1.6`「六轮 BLOCK 发现全部收口；**当前无未处理 S0**」「**S1 项为零**」 | 六轮**列名**收口属实；但本轮 3 组新 B 类明文（含 T15 原始类的 `%XX` 变体）**未被登记** | **「无未处理 S0」不成立** |
| 「复核锁㉘」三类误伤守卫（描述性 id / 编码串 / 普通散文） | 前两类守住；**第三类断言与 BLOCK-A 直接冲突**：㉘ 断言 `normPath: '%2Fa%20b%2Fc'` **必须逐字保留**——该锁**把「整串含 %XX 一律不扫」的行为固化为契约**，修复时必须同步改写该锁（其原意是「不破坏转义序列」，非「放弃同串其余内容」） | **锁与 BLOCK-A 冲突（须一并修订）** |

### 12b. S0/S1/S2 分类表独立复核

| 表行 | 原分类 | 我的独立复核 | 结论 |
|---|---|---|---|
| dynamic JSON key（对象键位） | S0 → 已修复 | 对象/名字/头名/URL/fragment/七清单面**列名形态全清**；**但 `%XX` 同串变体（A2/A5）与 URL 路径段仍明文** | **部分成立；新增未处理 S0** |
| 裸 `key` 头名 | S0 → 已修复 | 独立复现 clean（KR03 `^(key)$`） | **成立** |
| 三类编码变体（键位+值位） | S0 → 已修复 | canonical 整串、单引号、无引号三形态 clean；**非 canonical（散文/多参数包裹）编码体仍明文** | **部分成立（新面另计 = BLOCK-A）** |
| 秘密作 JSON 属性名 | S0 → 已修复 | **列名形态成立**；`%XX` 变体不成立 | **部分成立** |
| 第五轮新发现 A–F | S0 → 已修复 | 列名形态全 clean（含 queryKeys 真形态、嵌套 URL **netUrl 面**） | **成立** |
| 第六轮新发现 A–D | S0 → 已修复 | 列名形态全 clean（我 32 实例复现含四组）；**同族相邻形态（含 `%XX`/分隔符）仍穿透** | **成立（就该四组而言）** |
| 描述性命名的长 id 在路径类字段 | S2 | **属实且已登记**（G20 实测 LEAK）；唯**邻居形态（UUID/`-` 连接）未登记** | **成立（清单待补）** |
| `paramKeys[].key` 等派生视图 | S2 | `paramKeys[].key`、`queryKeys[]` 实测 clean（第五轮真形态锁有效） | **成立** |
| keys/values 长度量词、`DEEP_SCAN_MAX=6`、跨对象碰撞无检测 | S2 | 定性成立（已登记）；`DEEP_SCAN_MAX` 实测 9 层仍 clean（兜底在浅层兜住） | **成立** |
| **（新增）十六进制摘要守卫的覆盖代价** | **未登记** | 内容副本整叶为 hex 令牌 → 明文（C1/C2） | **应为 S0** |
| **（新增）`%XX` 同串导致的兜底整体关闭** | **未登记** | 5 个生产形态明文、台账 0 条、bundle 同命中 | **应为 S0** |
| **（新增）含分隔符令牌（UUID 等）在路径类字段** | **未登记** | 2 个生产形态明文；同一值在键名/名字位被代理（两套标准） | **应为 S0** |

### 12c. **对「结构性收敛」这一决策本身的评估**（用户点名）

**结论：方向正确，但本轮实现尚未收敛——它把「按语法族枚举」换成了「按位置/形态枚举」，开放集并未关闭。**

- **做对的部分（给足信用）**：把「枚举十六进制/引号/section 等语法族」换成「在受控作用面上对不透明 token 一律代理」，确实是**方向性的正确降维**——实测它一次性关掉了第六轮四组形态，且**对未来的语法族（新前缀、新分隔符、新键形态）天然生效**（我特意构造的 CJK 前缀、`#`/`>`、INI、Pointer 多段全部 clean，未列出的新语法族也会被覆盖）。
- **没有收敛的三处（各自仍是开放集）**：
  1. **「整串先行否决」守卫**：`if (%XX) return`、`if (整叶是 hex) return` 都是**以整个字符串为单位**的开关。它们是**为防误伤而写**、方向合理，但**淘汰半径远大于其理由**——理由只需要「不要改坏转义序列 / 不要改摘要字段本身」，实际却放弃了**同串内所有其它位置**。这一类的变体是开放集（今天是 `%XX` 与 hex，明天可能是 `+`/`+`‑form、base64 填充、URL 合法字符集里的任意子集）。**这是本轮最主要的 BLOCK 根因**。
  2. **分词字符类**：`[A-Za-z0-9_]` 与 `isOpaqueKey`（整串）不一致。秘密的**书写形式**（分隔符集合）是开放集；只要分词器与判据不在同一粒度上，就必然存在「判据能认、分词器看不见」的形态（本轮 UUID / `-` 连接即证）。修复只需**让 token 化与判据同源**（或先按整串判、再回退到分段），属可收敛的工程问题。
  3. **作用面的按键名枚举**：`PATH_LIKE_KEYS = {path, normPath, selector, pointer, $ref, ref}` 是**6 个名字的白名单**，本质仍是枚举；字段命名是开放集（`pagePath`/`targetPath`/`cssPath`/`xpath`/`filePath`/… 实测 LEAK）。更结构性的做法是按**位置语义**判定（如「B 类文档中承载页面/DOM 路径值的字段」集中登记在派生层，或对**全部 struct 通道字符串**启用兜底并把误伤面交给守卫），而非在 `walk` 里按名字散判。此外 netUrl 通道**完全绕开兜底**（`walk` 提前 return），使「URL 路径段」这一整类位置天然在面外。
- **残余边界的可达性是否被如实登记**：**部分**。已被如实登记的是「全小写下划线」（实测可达性**不低**，与「可达性低」的措辞有张力）；**未登记**的是本轮三组（`%XX` 同串 / 分隔符令牌 / 整叶 hex），而后两者的可达性**明显高于**已登记项（UUID 是元素 id 的常见形态、ASP.NET/hex 会话 id 与「返回裸令牌的接口」是常态）。因此不能认「残余边界已如实登记」。

### 12d. 能否支撑 T17 RELEASE GATE？

**不能。** §13 放行条件第 1 条（dynamic-key patch PASS）不满足：三类盲区共 **9 个生产形态**明文可达、**bundle 副本同命中**、**台账 0 条（审计不可见）**、**capture 期 pass-through**，且**现有 16 用例 + 390 门禁 + `assertEvidenceReachable` 抓不到**（变异 y4/y5 SUITE-BLIND、`secretShapedHits` 形态表只有三式）。第 5 条（无未处理 S0）亦不满足。

**收口建议（按可利用性排序）**：
1. **BLOCK-A**（`%XX` 同串）——把整串守卫改为**按 token/按段**判定：只在**确实解码失败或会破坏转义序列**的片段上让路，其余部分照常扫描；注意同步修订复核锁㉘ 的「编码串必须逐字保留」断言（其原意是保转义、不是保秘密），并处理我实测到的 `URIError` 健壮性回归（`decodeJsonString`/canonical 解码路径须 try/catch 兜底）。
2. **BLOCK-B**（分隔符令牌）——token 化与判据**同源**：先对整串跑 `isPathSecretToken`，再回退到分段；或把分词字符类扩到与 `keyNameRule` 的分段集 `[ ] . _ - $ : 空白` 对齐，并对每段复用同一判据。
3. **BLOCK-C**（整叶 hex）——把「摘要守卫」从**整叶**收窄到**语义上确属摘要的字段**（如 `sha256`/`etag`/自校验字段名），而非「值长得像 hex 就放过」。
4. **作用面**——把 `PATH_LIKE_KEYS` 换成**位置语义**判定并补齐派生字段（`pagePath`/`targetPath`/…）与 netUrl 路径段；否则每新增一个派生字段都是一次新缺口（第四/五轮的教训同型）。

---

## 新发现分级

| 级别 | 编号 | 内容 | 落点 | 影响 T17 |
|---|---|---|---|---|
| **BLOCK** | **A** | `scrubOpaqueTokens` 的**整串** `%XX` 守卫使同串内全部内容失去兜底（5 个生产形态：内容副本裸令牌 / **百分号编码 map key（T15 原始类）** / INI section 名 / downloads 样本 / 嵌套 URL 内层参数名）；台账 0 条；因果已证 | `evidence/body-digests.ndjson`、`net-ws.ndjson`、`downloads.ndjson`（+ bundle 同命中） | **是** |
| **BLOCK** | **B** | 兜底 token 化 `[A-Za-z0-9_]{12,}` 与判据 `isOpaqueKey`（整串）**粒度不一致** → 含分隔符的秘密（UUID、`-` 连接）在 `path`/`normPath`/`selector`/`$ref` 等路径类字段**永不成候选**；**同一值作键名/名字位时被代理（两套标准）** | `coverage.json`、`evidence/structs/*.json`（+ bundle） | **是** |
| **BLOCK** | **C** | 十六进制守卫是**整叶**判定：内容副本整串为裸 hex 令牌（ASP.NET/hex 会话 id、「返回裸令牌」接口的常见形态）**不扫**；该守卫的**覆盖代价未在 schema 登记** | `evidence/body-digests.ndjson`（+ bundle） | **是** |
| NOTE | 1 | 同一叶双规则命中产生 2 条台账（同 `where`、不同 `valueFp`），其中 KEY-OPAQUE 的 valueFp 对应**前序规则输出的中间串子串**（JWT 第三段）；非明文，但 provenance 精度不足 | `redaction/log.json` | 否 |
| NOTE | 2 | 作用面 `PATH_LIKE_KEYS` 为**键名枚举**：`pagePath`/`targetPath`/`cssPath`/`xpath`/`filePath` 等 struct 通道字段实测 LEAK；netUrl 通道因 `walk` 提前 return **完全绕开兜底**（URL 路径段永久在面外） | 七清单/证据包 | 否（BLOCK-B 的姊妹项，建议随收口一并结构化解） |
| NOTE | 3 | 复核锁㉘「编码串必须逐字保留」与 BLOCK-A **直接冲突**：该锁把「整串含 `%XX` 一律不扫」固化为契约；修订须保留其**原意**（不破坏转义）而非其**字面** | `tests/redaction-dynamic-key.test.ts` | 否（收口前置） |
| NOTE | 4 | schema ⑫ 残余清单不完整：已登记的只有「全小写下划线」，漏登 `%XX` 同串、分隔符令牌、整叶 hex、URL 路径段（后者第五轮曾登记、⑫ 未收录）；另「误伤代价（长 id/订单号会被代理）」在路径字段上实测**高估**（8 个描述性 id 0/8 被改写） | `docs/schema-v0.1.md` ⑫ / `PROGRESS §1.6` | 否（但影响 S0 表可信度） |
| NOTE | 5 | 回归对兜底的观测是**单点**：`t1` 仅由㉘ A 一处杀死；y4（hex 守卫去除）与 y6（令牌后缀守卫）**零锁**；y5（BLOCK-A 修复方向）**SUITE-BLIND 且天真实现触发 `URIError`** | 测试套件 | 否（收口前置） |
| NOTE | 6 | `%XX` 守卫的**健壮性副作用**：直接改「按 token 让路」会在既有解码链上抛 `URIError: URI malformed`（我实测）——修复必须同时加固 `decodeJsonString`/canonical 解码路径 | `src/organize/redaction.ts` | 否（收口风险提示） |
| 7 | **`redactDoc` 对顶层数组的改写不落回**：`walk` 会算出新数组并记账，但 `redactDoc` 末尾只在 `doc` 为**非数组对象**时执行 `Object.assign` 回写 → 顶层数组调用方拿到的是**未改写**的文档（台账却有条目，provenance 与产物不一致）。生产 13 处调用点全部传对象（脚本核实），故**当前无活体漏洞**；但属 API 契约缺口，新增数组调用点即静默失效 | `src/organize/redaction.ts:1371` `redactDoc` | 否（无活体；建议随收口补断言/改签名） |

---

## 变异列表（杀否 + 失败点）

### 仓库 35 组（重定向到本沙箱复跑）— **killed 30/35，与自述逐字一致**

| 变异 | 结果 | 失败点（节选） |
|---|---|---|
| m1_dynkey_off | KILLED 7/9 | 主回归「B 类不得保留该秘密」+ 串内 JSON dynamic key |
| m2_no_collision_fail | KILLED 14/2 | 头名碰撞 fail closed + 红键碰撞（Missing expected exception） |
| **m3_no_singlequote** | **SURVIVED 16/0** | （冗余：被无引号键/引号键位规则同域覆盖） |
| m4_no_quoted_key_rename | KILLED 15/1 | BLOCK-4c 百分号编码键位 |
| m5_no_percent | KILLED 13/3 | 主回归 + BLOCK-4c |
| m6_no_barekey | KILLED 14/2 | 主回归 + 编码变体/裸 key 头 |
| m7_evidence_no_rename | KILLED 15/1 | 主回归 |
| n1_no_scope_inherit | KILLED 15/1 | 作用域继承独立证据 |
| n2_no_opaque | KILLED 15/1 | BLOCK-2 根级 |
| n3_no_text_key_rename | KILLED 15/1 | BLOCK-4c |
| n4_keyname_rule_off | KILLED 10/6 | BLOCK-4c + URL 参数名等 6 项 |
| n5_no_dedup_guard | KILLED 15/1 | 二次 pass 键名稳定 |
| p1_no_url_param_key | KILLED 11/5 | URL 参数名三态 + 分段判据 |
| p2_no_header_key | KILLED 14/2 | 头名零明文 + 头名台账 |
| p3_no_field_name | KILLED 14/2 | 无 value 兄弟 name 位 + 七清单名字位 |
| p4_no_paramkeys_list | KILLED 15/1 | URL 参数名与 paramKeys[] |
| p6_keyname_no_segments | KILLED 13/3 | 分段判据 + 分段形态 |
| q1_header_no_collision_check | KILLED 14/2 | 头名碰撞 fail closed |
| q2_segments_narrow | KILLED 14/2 | 分段形态 + 单字符前缀段 |
| q3_query_sep_narrow | KILLED 15/1 | 分隔符 `;` 参数名 |
| **q4_inline_extra_off** | **SURVIVED 16/0** | （冗余：引号键位 + 兜底三层重叠） |
| r1_name_value_off | KILLED 14/2 | name 位 / 七清单名字位 |
| r2_querykeys_off | KILLED 15/1 | queryKeys[] 真形态 |
| r3_fragment_off | KILLED 15/1 | fragment 名字位 |
| **r4_syntax_family_off** | **SURVIVED 16/0** | （冗余：`family+fallback` 同禁才 LEAK） |
| r5_generic_widen | KILLED 14/2 | digest.keys 代理 + 派生路径串误伤 |
| s1_name_allowlist_off | KILLED 15/1 | 七清单名字位 |
| s2_action_channel_name_off | KILLED 15/1 | 七清单名字位 |
| s3_querykeys_array_off | KILLED 15/1 | queryKeys[] 真形态 |
| s4_nested_url_off | KILLED 15/1 | 嵌套 URL 内层参数名 |
| **s5_segment_len_guard** | **SURVIVED 16/0** | （等价：`>=1` 与 `>=2` 均 16/16，数学上亦无差异） |
| **s6_adjacent_family_off** | **SURVIVED 16/0** | （冗余：同 r4） |
| t1_token_scrub_off | KILLED 15/1 | ㉘ A 内联 CJK 前缀段（**唯一失败点**） |
| t2_token_rule_widen | KILLED 14/2 | 安全名位误改 + 相邻形态误伤 |
| t3_percent_guard_off | KILLED 15/1 | ㉘ A |

### 评审自设计 6 组（机制与仓库 35 组不重复）

见 8b：**y1 / y2 / y3 KILLED**（失败点均为㉘ A）；**y4 / y6 SURVIVED（无锁）**；**y5 KILLED 但属崩溃（`URIError`）而非断言**，其修复方向在回归中 SUITE-BLIND。

### 复原验证

仓库 35 组 × 逐次 + 自设计 6 组 × 逐次 + 各轮基线：全部 `sha256` 字节级复原 `true`；沙箱 `dist` 一次事故后已 `rm -rf dist && npx tsc` 干净重建并复核（`clean: true`）。**主仓 `dist/`（未跟踪）与源码零触碰**。

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（`src/` `tests/` `config/` `docs/` 及全部受版本控制文件零改动）；`git log --oneline -1` = `20f4e66`（未被移动）。
- 全部实验在 `D:/development/dynkey-review7`（HEAD `20f4e66`）、`D:/development/dynkey-review7-old`（`39c9332`）与 `.scratch/dynkey-review7/`（本轮自写探针 20 个 + 输出 8 份）。变异注入对象为**沙箱 `dist/` 编译产物**，逐次哈希复原。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review7 20f4e66
git worktree add --detach D:/development/dynkey-review7-old 39c9332
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review7/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review7-old/node_modules','junction')"
(cd D:/development/dynkey-review7 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review7-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review7
REV7_SB=D:/development/dynkey-review7 node probe-r1.js HEAD          # R1: 32 向量（HEAD）
REV7_SB=D:/development/dynkey-review7-old node probe-r1.js OLD       # R1: 旧构建对照
REV7_SB=D:/development/dynkey-review7 node probe-r2.js               # R2: 字段面/形态/守卫矩阵
REV7_SB=D:/development/dynkey-review7 node probe-attacktable.js      # R2: 24 组生产攻击矩阵
REV7_SB=D:/development/dynkey-review7 node probe-final7.js           # R2: BLOCK 三组 + bundle + 台账 + 对照
REV7_SB=D:/development/dynkey-review7 node probe-r2e.js HEAD         # R2: 14 例整串守卫半径
REV7_SB=D:/development/dynkey-review7 node probe-r2causal.js         # R2: 因果归属（改 dist 后字节复原）
REV7_SB=D:/development/dynkey-review7 node probe-two-standards.js    # R2: 同一补丁两套标准
REV7_SB=D:/development/dynkey-review7 node probe-gate.js             # capture 期门控
REV7_SB=D:/development/dynkey-review7 node probe-misc.js             # R3/R4/R5/R6/R7/R9
REV7_SB=D:/development/dynkey-review7 node probe-r4b.js              # R4 量化 + R3 边界
REV7_SB=D:/development/dynkey-review7 node probe-r10.js HEAD         # R10 生产 E2E + assertEvidenceReachable
REV7_SB=D:/development/dynkey-review7 node mutate7.js repo           # R8: 仓库 35 组（30 杀）
REV7_SB=D:/development/dynkey-review7 node mutate7.js mine           # R8: 自设计 6 组
REV7_SB=D:/development/dynkey-review7 node probe-r8e.js              # R8: 冗余层定位
REV7_SB=D:/development/dynkey-review7 node probe-r8f.js              # R8: KEY-OPAQUE 调用点打标定位
(cd D:/development/dynkey-review7 && npm test)                       # R11: 390/390
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A/B/C 均为 B 类明文、均经生产入口 `runOrganize` + `exportBundle` 复现、bundle 副本同样命中、台账 0 条、capture 期 pass-through；NOTE-1…6 附属，其中 NOTE-2/3/5/6 为收口前置条件）。**T17 RELEASE GATE 不满足。**
