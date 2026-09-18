# T15 dynamic-key security patch — 第八轮独立复审报告

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（如实注明，不作结论依据）。

**审查方**：全新独立审查子代理（第八轮；未参与本补丁任何实现；未采信实现方与前七轮自述——全部结论以我亲手实测为准）
**审查对象**：主仓 HEAD `69d1813`（`git log --oneline -1` 实测）
**对照构建**：`39c9332`（票 15 原实现）/ `20f4e66`（第六轮）/ HEAD `69d1813`（第七轮）；三份 `npx tsc` EXIT=0
**沙箱**：`D:/development/dynkey-review8`（HEAD）、`D:/development/dynkey-review8-old`（39c9332）、`D:/development/dynkey-review8-r6`（20f4e66），均 `git worktree add --detach` + node_modules junction。**全部实验在沙箱与 `.scratch/dynkey-review8/`；主仓工作树零触碰**（末尾自查）。本轮全部探针/变异脚本**自写**（`lib.js` 独立实现，未复用历史轮次脚本）。

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

**七轮 31 个列名向量确已真修复**（旧构建 31/31 明文 → HEAD 31/31 clean，R1），核心不变量（structural 保护 / 安全键豁免 / 碰撞 fail-closed / provenance 与 where 全解析 / 递归 10 项 / 幂等确定性 / raw 只读 / T15→T16 指纹同源）**全部达标**（R3–R6/R8/R9），全量门禁 **391/391**（R10）。

**但「真收敛」不成立**——三个开放集只有一个真关闭：
- ㈠「整串先行否决 → 按 token 让路」= **真关闭**（x1 变异被杀、E1–E13 全 clean）；
- ㈡「分词与判据同源」= **只关了 `-` 一例**：分词集仍是 `[A-Za-z0-9_-]`，而键判据的分段集是 `[ ] . _ - $ :` + 空白——`.`/`:`/空白分隔的秘密在**值/文本位**仍不成候选（同一字符串作键位被代理、作值位明文，**两套标准复发**）；
- ㈢「作用面改判据」= **部分**：后缀判据确实关掉了枚举变体（`pagePath`/`cssPath`/`xpath`/`filePath`/`targetPath` 实测 clean），但 (a) 判据本身仍有复数/派生名空隙（`paths`/`refs`/`route`/`locator`/`xpathExpr`… engine 级 LEAK），且 (b) 新增的**摘要字段名排除会先行 return，短路掉 `PATH_LIKE_KEY_RE`**（`hashPath`/`digestPath` 不扫）。

**并且本轮新引入一处真回退**：`HEX_DIGEST_KEY_RE` 字段名排除（子串匹配、无锚定）使**对象级内容副本**中任何名为 `hash|etag|md5|digest|checksum|sha256|…`（含 `hashtag`/`fileHash`/`CacheDigest`）的字段整字段跳过兜底——同一值在第六轮构建被代理，HEAD 明文（**R6→HEAD 回归**，matrix3 实测 clean→LEAK）。

共 **3 组 BLOCK**（合计 **≥12 个生产可达明文形态**——按「秘密形态 × 位置」去重：摘要字段名 5 + 分隔符/下划线/小写 7 + 机器 token 形 2，跨 `body-digests`/`net-ws`/`downloads`，bundle 同命中）、**10 项 NOTE**。

---

## R1. 七轮向量是否真修复（旧构建 `39c9332` vs HEAD）— **PASS**

**方法**：自写 `probe-r1.js`——31 个向量（轮 1–7 全部列名形态 + 轮 7 三条收口向量），逐向量独立引擎实例分别过旧构建与 HEAD，判据 = 秘密零明文（对象/文本两路径）。`probe-r1b.js` 对「整串代理名不含原秘密」的用例做**整键代理核验**（`fp(原整键)`）与**解码核验**。

| 构建 | 结果 |
|---|---|
| 旧 `39c9332` | **31/31 明文**（全部零台账） |
| HEAD `69d1813` | **31/31 clean**：24 例整串 secret 消失且 `fp(secret)` 在位；7 例需二次核验——`r2b`/`r2c`/`r3b`/`r4b`/`r5c` 经整键代理核验（`fp(整键)` 在位）、`r5b` 嵌套 URL 内层经双层代理（`KEY-OPAQUE` + `KR12`，重编码后内层参数名=代理）、`r7e` 百分号编码体解码后键=代理 |

**七轮 30 类向量在其实例形态上全部真修复**；第六/第七轮的四组开放集形态（CJK 前缀段 / Pointer 多段 / CSS 路径段 / INI section / `%XX` 同串 / UUID / 连字符 / 整叶 hex / 未知后缀路径字段 / 编码 map key）逐类复核 clean。

---

## R2. 第八轮绕过（**≥15 组 攻击矩阵**；核心 = 真收敛是否成立）— **11 组命中 BLOCK**

判据 = B 类全量文本零明文（`analysis/` + `bundle/`）+ **capture 期门控**（`createSuppressEngine().suppressText`）+ 代理/台账在位。除注明者外全部经**生产入口** `runOrganize` + `exportBundle` 复现。

### 2a. 攻击矩阵与结果（`probe-attack.js` / `probe-2std.js` / `probe-b12.js` / `probe-prod2.js` / `probe-matrix3.js`）

| 组 | 攻击面 | 结果 |
|---|---|---|
| A-signals | 三信号空隙：16 位全小写 hex / 16 位全小写 base36 / 下划线 / 机器 token 形 / 纯字母随机串 | **LEAK**（16hex、base36、`item_…`、`dop_v1_…`、`sess_…`、30 位纯字母混合随机串；前二者与下划线项见 BLOCK-C / NOTE；纯字母项命中 `isOpaqueKey` 的「字母+数字」门槛与已登记残余） |
| B-digestkey | `HEX_DIGEST_KEY_RE` 字段名排除半径（hash/etag/md5/checksum/digest/sha256/fileHash/hashtag/CacheDigest + 混合大小写值） | **LEAK ×10**（**BLOCK-A**，生产体 `body-digests`） |
| C-surface | 后缀判据空隙（paths/refs/route/locator/xpathExpr/reference/pageUrl…） | **LEAK**（engine 级；无现网 schema 字段 → NOTE-2） |
| D-neturl | netUrl 通道（repUrl 路径段 / href / wsUrl 路径 / downloads url） | **LEAK ×5**（已登记边界，schema 仍未收录 → NOTE-1） |
| E-pct | 按 token 让路边界（E1–E13：相邻/结尾/双重编码/`%%`/非法转义/半截转义/连续转义/转义内嵌） | 12 clean（坏形态零产出）；E11「秘密内含 `%2F`」LEAK（⑬ 已登记「含 `%` 的 token 不扫」）；E4 双重编码出现**部分改写**坏形态（NOTE-8） |
| F-split | 分词开放集（连字符/前后导/连续/下划线混用/超长/Unicode 空格/全角/点/冒号/斜杠/纯字母） | **LEAK ×7**（NBSP、全角、点、冒号、斜杠/AWS 形、纯字母混合随机串；`-` 全类 clean）（**BLOCK-B** + 已登记门槛 NOTE） |
| G-machine | 机器 token 反向代价（`snap-`/`item_`/`dop_v1_` 形秘密 vs 描述性 id 对照） | 描述性 id 保留（对照）；**秘密形如机器 token → LEAK**（**BLOCK-C**） |
| H-dynkey | 对象键位回归（根级/全小写/下划线键；串内 JSON；截断串内 JSON） | 串内两路径 clean（键位仍由 `isOpaqueKey` 全量保护）；直传对象文档的键位不改写（无活体生产路径 → NOTE-6） |

### 2b. 生产入口复现（**BLOCK 级**）

| 组 | 秘密/形态 | analysis 落点 | bundle 落点 | 台账 |
|---|---|---|---|---|
| **A1** 对象级内容副本字段名 `hash`/`etag`/`fileHash`/`hashtag`/`md5`（值 = 混合大小写不透明串或 24hex） | 5 值明文 | `evidence/body-digests.ndjson`（`digest.sample`） | 同（`bundle/analysis/…`） | **0 条** |
| — 其中 3 个混合大小写值（`hash`/`fileHash`/`hashtag`）**R6 构建为 clean+代理**、HEAD 明文 = **本轮引入的真回退**；2 个 24hex 值（`etag`/`md5`）R6 亦明文（旧整叶 hex 守卫）但本轮本应修复（裸 hex 已在其它位置 clean），因同样的字段名排除而未修复 = 修复目标未达 | | | | |
| **A2** 结构上下文 `hashPath`/`digestPath`（后缀判据被先行 return 短路） | 1 形态 | `coverage.json`（engine 级） | 同 | **0 条** |
| **B1** 值/文本位分隔符秘密：点 `.`、冒号 `:`、斜杠 `/`（AWS secret 形 `wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`）、加号/等号 base64、空格、下划线（`dop_v1_<64hex>`、`sess_<…>`） | ≥6 形态 | `evidence/body-digests.ndjson`、`evidence/net-ws.ndjson` | 同（2 份） | **0 条** |
| **C1** 机器 token 形秘密 `item_9f3ka2mx7q1zb4c8d5e6`、`dop_v1_<64hex>`、`snap-<12–19 小写随机>` | 3 形态 | `evidence/net-ws.ndjson` | 同 | **0 条** |
| **D1** URL 路径段（`pages[].repUrl` 路径 / `target.href` / `wsUrl` 路径 / downloads url；混合串、UUID、24hex、下划线串） | 5 形态 | `pages.json`、`evidence/actions.ndjson`、`evidence/net-ws.ndjson`、`evidence/downloads.ndjson`、`evidence/network.ndjson`、`endpoints.json` | 同 | **0 条**（已登记边界） |
| 对照 | 同 fixture 内混合大小写无分隔秘密（键位/文本位/路径字段） | clean + 代理在位 + 台账在位 | — | 在位 |

**capture 期门控**（`probe-prod2.js`/`probe-b12.js`）：上表全部形态在 capture 期 `suppressText` **pass-through = true** → 生产链两段都放过，非合成不可达。
**判别性（非恒真）**：同一 run 内对照形态 clean 且 `sha256:<fp8>` 台账在位，而相邻形态 LEAK 且 0 条 → 判据非恒真。
**现有门禁盲**（`probe-r9.js`）：上述 LEAK 状态下 `assertEvidenceReachable` **pass=true**（15/15 检查全绿，`secretShapedHits=[]`——其形态表只有 jwt/bearer/session-param 三式）、`verifyArchive` pass=true、17 用例 + 391 门禁全绿。

### 2c. 「两套标准」复发（`probe-a.js` + `probe-b12.js` 键位 vs 文本位）

> 口径说明：键位列必须以「字符串内 JSON（parse 分支）」或声明式入口测得——**直接传入的对象文档**其键不被改名（NOTE-6），`probe-2std.js` 的「直传对象」列因此不含信息。

| 同一字符串 | 作**对象键位**（串内 JSON / 声明式） | 作**值/文本位** |
|---|---|---|
| 混合大小写无分隔 / 连字符 / UUID / 点 / 冒号 / 斜杠-AWS / 加号-base64 / 24hex | **proxy** | 混合 / 连字符 / UUID / ≥20-无下划线 → proxy |
| 点 / 冒号 / 斜杠 / 加号 | proxy | **明文**（分词集 `[A-Za-z0-9_-]` 看不见这些分隔符） |
| 空格分隔 | **明文**（`isOpaqueKey` 排除空白） | **明文** |
| 全小写 + 下划线（`sess_…`、`dop_v1_…`、`item_…`） | proxy | **明文**（信号③「无下划线」+ 无大小写混合） |
| 全小写 12–19 位（`a1b2c3d4e5f60718`） | proxy | **明文**（信号③长度门槛） |

→ 键判据 `keyNameRule`→`isOpaqueKey`（≥12 且字母+数字、无空白/CJK，**无随机性信号**）与值/文本兜底判据 `isPathSecretToken`（三信号，明显更严）**仍不一致**；第七轮 BLOCK-B 的「同一补丁两套标准」只在 `-`/UUID 两个实例上被关闭，其余分隔符/下划线/短随机串上**复发**。

### 2d. 因果归属（亲手证）

- **BLOCK-A**：把 `if (renameMedium == null && HEX_DIGEST_KEY_RE.test(key)) return valued;` 临时改为 `if (false)`（沙箱 `dist` 编译产物，逐字节复原 `sha256 7d63c305ca6a183f`）→ 同一输入 `hashPath`/`digestPath` 立即 clean 且代理在位（`probe-survivors2.js`，`x5` observable=true）→ **该 return 是唯一阻断层**。
- **BLOCK-B**：键位判据换用 `keyNameRule` 的分段集（`[ ] . _ - $ :` + 空白）时点/冒号形态立即命中（`probe-b12.js`「键位=proxy」列）→ 分词集与判据集不一致是唯一原因。
- **真收敛三条的独立复核**（定向变异注入沙箱 `dist`、逐字节复原 `7d63c305ca6a183f`）：㈠ 回退「整串 `%XX` 否决」→ `a%20b <S>` 立即 LEAK 且台账 0（**该条已真关闭，x1 被杀且定向可观测**）；㈢ 作用面回退 6 键枚举 → `pagePath` 立即 LEAK（**判据化本身有效，x4 可观测**）；㈡ 分词去掉 `-` → `x_y-<20 位>` 立即 LEAK（**只关 `-`，其余分隔符未关**，x2 可观测）。

---

## R3. structural/user-data 边界 + 误伤量化 — **PASS（边界稳固；误伤方向改善但登记仍偏差）**

- **结构键零改写**：`pages.json` 形态文档递归键集前后**逐字相等**（我自建递归键集对比），台账 0 条。
- **安全键零误伤**：`regionsMap.beijing`、`sessionMap` 内「纯字母词 + 标量值」（`type`/`alg`）保留；`home`/`repUrl` 保留；静态文案（vocabulary/knownBlindSpots）逐字节不变。
- **路径类误伤量化**：15 个代表性 `path` 样本**改写 2/15**（被改写的 2 个均为似秘密值：UUID id、混合串 id）；8 个描述性 id（`item_1_title_link`/`user_profile_avatar_2`/`searchInput`/`nav-home`/`submit_btn`…）**0/8 改写**；7 个业务 token（`SKU-2026-000123`/订单号/ISO 时间戳/`snap-00001-v.png`）**0/7 改写**。
- **典型业务响应改写率**（`probe-rewrite.js`，12 字段）：HEAD 改写 **4/12**（`traceId` 32hex、`etagValue` 24hex、`sha256sum`、`sessionToken`），R6 为 2/12——方向是「该改写时改写」的净增强（前两个为非秘密随机 id 的可读性代价，取安全侧），但**与 ⑫ 时代「误伤被高估」的登记方向相反**：现在是「摘要类/随机 id 类字段被改写」，成本可接受、登记口径须更新（NOTE-5）。

---

## R4. 碰撞安全（对象路径 + 头名路径）— **PASS（4/4 fail closed）**

真实 sha256-8 碰撞对 `K00000061514`/`K00000064653`（`fp` 实测相等 `sha256:52d0599c`）：① 对象路径（声明式入口）THREW、错误信息不含原键、对象逐字节不变；② 头名路径（`renameKeysInObject`）THREW、头集不变；③ 植入既有兄弟代理名 THREW、对象不变；④ **生产入口**（`probe-collide-prod.js`）：`runOrganize` 整体 THREW（消息不含原键），`analysis/` **文件数 0**（无半成品落盘）。两段式「先全量判定 → 任一冲突即抛 → 零半完成写入」实测成立。

---

## R5. 表示与 provenance — **PASS（兜底条目如实、where 全解析）**

- 兜底命中台账示例：`{"medium":"netBody","where":"evidence/body-digests.ndjson#/rows/0/digest/sample/sessionMap/sha256:21a920d4","rule":"KEY-OPAQUE","action":"hash","valueFp":"sha256:21a920d4"}`——`where` 用**脱敏后**键段、`valueFp` = 原键指纹、日志零原值、经 `resolveRedactionWhere`（ndjson 行数组约定）**解析成功**。
- 生产 run 台账 6/6 条 `where` 全部解析（含串内路径 `/payload/text/…` 下钻）；`^sha256:[0-9a-f]{8}$` 形态全匹配；`applyAction` 幂等护栏使已代理值不二次改写。
- **遗留**：双规则同叶（KEY-OPAQUE + VR*）两条台账的历史 NOTE 本轮未复现（未构造 JWT 叶）；兜底条目 provenance 无缺口。

---

## R6. 递归边界 10 项实测 — **10/10 PASS**（`misc.out.txt`）

① 第一层 map 键 ✅ ② 三层对象嵌套 ✅ ③ 声明式入口（`digest.sample`）✅ ④ 多层序列化 **1–9 层全部 clean**（登记上限 6 之上仍稳）✅ ⑤⑥ `digest.keys[]`/`digest.sample` 同源代理 ✅ ⑦ 安全键不误伤 ✅ ⑧ structural 不改写 ✅ ⑨ 两敏感键并存不合并（两个不同代理）✅ ⑩ 同键 10 次稳定（代理计数 10）✅。

---

## R7. Negative proof — **仓库 26/35 杀（原脚本在 HEAD NO-OP 中止，自述 30/35 不可复现）；自设计 9 组 5 杀 4 存活（其中 3 组为真盲区）**

### 7a. 仓库 35 组（`.scratch/dynkey/mutate2.js` 逐字复制、重定向 `ROOT` 到本沙箱后复跑）

**直接复跑原脚本 → 在 `t1_token_scrub_off` 处 `MUTATION NO-OP (anchor not found)` 并 `exit(3)` 中止**（`t1` 锚点 `PATH_LIKE_KEYS` 已在 HEAD 删除）→ **实现方所称「变异 30/35 杀死 + 5 冗余/等价存活」在 HEAD 上不可复现**（脚本自身跑不完整）。

我按 HEAD 代码**逐条重新锚定**后复跑（`mutate8.js`，含 `t2`/`t3` 的等价重锚）：**killed 26/35、survived 9**。与自述的差异：`m4_no_quoted_key_rename`/`m6_no_barekey`/`n3_no_text_key_rename`/`t3_percent_guard_off` 由「KILLED」变为 **SURVIVED**（`probe-survivors.js`/`m4check` 证明它们在**下划线/小写形态**上仍真实改变行为——即它们是**真盲区**，只是回归套件的秘密全是混合大小写、被兜底冗余覆盖）。

### 7b. 自设计 9 组（攻击第七轮新机制；与既有 35 组不重复）

| # | 名称 | 机制 | 结果 |
|---|---|---|---|
| x1 | `whole_string_pct_veto` | 回退为「同串任何 `%XX` 即整串放弃」（第七轮 BLOCK-A 原形态） | **KILLED**（㉙① FAIL） |
| x2 | `split_no_dash` | 去掉分词里的 `-`（第七轮 BLOCK-B 原形态） | SURVIVED（定向向量 `x_y-<20位>` 上**可观测**=真盲区：段级判定失效→明文） |
| x3 | `uuid_signal_off` | 关闭 UUID 信号支 | SURVIVED（**不可观测**：36 位 UUID 由「长度 ≥20 且无下划线」全覆盖 → 等价分支，NOTE-4） |
| x4 | `pathlike_back_to_enum` | 作用面回退为 6 键枚举（第七轮 BLOCK-C 原形态） | **KILLED**（㉙③ FAIL） |
| x5 | `digest_key_exclusion_off` | 去掉 `HEX_DIGEST_KEY_RE` 排除 | SURVIVED（定向向量可观测：`hashPath`/`digestPath` 由明文变代理）→ **回归对摘要排除零观测**（NOTE-3） |
| x6 | `digest_key_exclusion_widen` | 排除放宽到所有键 | **KILLED**（其余向量 FAIL） |
| x7 | `len_signal_12` | 长度支 20→12 | **KILLED**（机器 token 误伤锁 ㉙⑤ FAIL） |
| x8 | `case_signal_inverted` | 大小写支反转 | **KILLED** |
| x9 | `fallback_no_log` | 兜底代理但**不记账** | SURVIVED（定向向量可观测：台账 1→0）→ **回归对兜底 provenance 零观测**（NOTE-3） |

**复原验证**：仓库 35 组 × 逐次 + 自设计 9 组 × 逐次 + 各次手工 patch，全部 `sha256` **字节级复原**（`restore=7d63c305ca6a183f` / `7efe47e81874…`，脚本内建核验，末次通过）。**主仓 `dist/` 与源码零触碰**。

---

## R8. 幂等与确定性 + raw 只读 + 兜底幂等 — **PASS**

- 同 raw 两轮 `runOrganize`：`analysis/` **18 文件全字节一致**；raw 全目录哈希前后不变。
- 同内存文档二次 `redactDoc` pass：逐字节稳定、台账不增（1→1）；转义形态与 UUID 形态兜底幂等各自成立（代理名 `sha256:<8hex>` 不含 ≥12 位候选 token，`REDACTED_FORM_RE` 提前放行）。
- 生产产物**按各文件真实 opts 重放**（`probe-r9b.js`：`evidence/*` 走 `userDataKeys`；三个内容副本带 `fallbackMedium:'netBody'`；其余缺省 struct）→ **变更文件 0、重放台账 0 条**（幂等成立）。

---

## R9. T15 既有回归 + T15→T16 contract + 自写生产 E2E — **断言面 PASS；自写 E2E 命中本轮 BLOCK**

- 受影响测试文件（沙箱实跑）：`redaction-dynamic-key` **17/17**、`organize-redaction`、`redaction-consumer-contract`、`organize-evidence` 合计 PASS（全量 391/391，见 R10）。
- **自写生产 E2E**（`probe-r9.js`：`runOrganize` + `exportBundle` + `assertEvidenceReachable` + `verifyArchive` + 台账回查）：

| 判据 | 结果 |
|---|---|
| ① raw 只读 | **true** |
| ② 两轮 analysis 字节一致 | **true**（18 文件） |
| ③ analysis 零明文（阳性对照 4 例） | **true**（R7 四形态全 clean，代理在位） |
| ④ **反例（本轮形态）** | **false**：`hash` 字段名混合串、点分隔串 → `evidence/body-digests.ndjson` 明文 |
| ⑤ 台账零原值 + where 全解析 | **true**（6 条，未解析 0） |
| ⑥ `assertEvidenceReachable` | **pass=true，15/15 检查全绿，`secretShapedHits=[]`** → **抓不到**本轮形态（形态表只有 jwt/bearer/session-param 三式） |
| ⑦ `verifyArchive` | pass=true（事务性结构校验，不扫秘密形态） |
| ⑧ bundle 副本 | 19 文件，**命中 = true**（与 analysis 同命中） |
| ⑨ T15→T16 contract | 证据包 `redaction.rulesFingerprint === redaction/rules.json.rulesFingerprint`（`sha256:1f03470f`）、`captureEngineEquivalence.relation="same-source-registered"`、同一 `redactDoc` pass 调用链（`evidence.ts` 零手写脱敏） |
| ⑩ 幂等重放 | 0 变更 / 0 台账（见 R8） |

---

## R10. 全量 `npm test` — **391/391 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：**tests 391 / pass 391 / fail 0**，EXIT=0（duration 79.5s）。三沙箱 `npx tsc -p tsconfig.json` 均 EXIT=0。
**诚实登记**：首次运行出现一次 test-runner 反序列化 flake（`console-storage.test.js`：`Unable to deserialize cloned data`，Node v24.18.0 的 runner 侧问题，非被测断言失败）；重跑与后续全部运行稳定 391/391。

---

## R11. 文档一致性 + S0/S1/S2 复核 + **「真收敛」评估**

### 11a. 声称 vs 实测

| 声称（HEAD commit / schema ⑬ / PROGRESS §1.6） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **17 用例** | `grep -c '^test('` = 17；沙箱 17/17 PASS | **属实** |
| 全量门禁 **391/391** | 沙箱 **391/391** | **属实** |
| 变异 **30/35 杀死 + 5 冗余/等价存活** | 原脚本在 HEAD **NO-OP 中止**（t1 锚点失效，exit 3）；重新锚定后 **26/35 杀死，9 存活**，且 `m4`/`m6`/`n3`/`t3` 由「杀」变「存活」且**定向向量可观测**（真盲区） | **不实/已过期** |
| 「七轮向量全 clean」 | 列名形态 31/31 clean（我复核） | **就列名清单成立** |
| 「**真收敛**」（三开放集关闭） | ㈠ 真关闭；㈡ 只关 `-`（点/冒号/空格/下划线/斜杠等仍开放，生产明文）；㈢ 部分（后缀判据生效但存在空隙，且被摘要排除短路） | **不成立** |
| ⑬「按 token 让路」 | 实测成立（E1–E13 仅「秘密内含 `%XX`」一例 LEAK，属 ⑬ 已登记「含 `%` 的 token 不扫」） | **成立** |
| ⑬「分词与判据同源」 | **只在 `-` 上成立**；分词集 `[A-Za-z0-9_-]` ≠ 分段集 `[ ] . _ - $ :`+空白；键判据 ≠ 值判据 | **过度声称** |
| ⑬「摘要排除改按字段名……摘要字段值原样保留」 | 行为属实，但**覆盖代价未登记**：任何用户 payload 字段名含 `hash|etag|md5|digest|checksum|sha256|sha1|sha512`（子串，含 `hashtag`/`fileHash`/`CacheDigest`）→ 整字段跳过兜底（生产明文、0 台账、bundle 同）；并短路 `PATH_LIKE_KEY_RE`（`hashPath`/`digestPath`） | **不完整 = BLOCK-A** |
| ⑬「判据按实测收紧……机器 token 不代理」 | 收紧为真，但**反向代价未登记**：真实秘密形如机器 token（`dop_v1_<64hex>`、`item_<随机>`、`snap-<12–19小写>`）同样不代理（生产明文） | **不完整 = BLOCK-C** |
| ⑬「残余边界如实登记：全小写无下划线 12–19 位；结构上下文 schema 对象键位不在兜底面」 | 第一条属实（但可达性不低）；第二条属实。**漏登**：分隔符形态 / 下划线 ≥20 / 摘要字段名覆盖代价 / URL 路径段（且**丢失了 ⑫ 的「全小写下划线」一条**） | **不完整** |
| PROGRESS S2 行「描述性命名的长 id（全小写+下划线）——**非明文逃逸**（仅可读性）」 | **与实测矛盾**：全小写+下划线随机串在路径类字段/内容副本**实测明文**（第七轮 G20 + 本轮 A8/U24/DOP）——该形态被守卫**排除改写**，故正是明文逃逸面 | **定性错误** |
| PROGRESS「当前无未处理 S0」「S1 项为零」 | 本轮 2 组未登记 S0（BLOCK-A/B） | **不成立** |

### 11b. S0/S1/S2 分类表独立复核

| 表行 | 原分类 | 我的复核 | 结论 |
|---|---|---|---|
| dynamic JSON key（对象键位） | S0 → 已修复 | 对象/名字/头名/URL/七清单 **列名形态全清**（R1）；但值/文本位与摘要字段名两处新面明文 | **部分成立；新增未处理 S0** |
| 裸 `key` 头名 | S0 → 已修复 | 复现 clean（KR03 `^(key)$`） | **成立** |
| 三类编码变体 | S0 → 已修复 | canonical/单引号/无引号三形态 clean；双重编码仅部分改写（见 NOTE-8） | **成立** |
| 秘密作 JSON 属性名 | S0 → 已修复 | 列名形态成立 | **成立** |
| 第五/六/七轮新发现 A–F / A–D / A–C | S0 → 已修复 | 列名形态全 clean（我逐类复现） | **成立（就列名清单）** |
| 描述性命名的长 id（全小写+下划线） | S2「非明文逃逸」 | **实测明文逃逸**（A8/U24/DOP 生产 LEAK） | **定性错误（应为可达残余 S0/S1，至少登记更正）** |
| `paramKeys[].key` 派生视图 | S2 | 实测 clean（真形态锁有效） | **成立** |
| 长度量词 / `DEEP_SCAN_MAX` / 跨对象碰撞 | S2 | 定性成立；`DEEP_SCAN_MAX` 实测 1–9 层仍 clean | **成立** |
| **（新增）摘要字段名排除的覆盖代价** | 未登记 | 生产明文 5 字段 + 短路后缀判据 2 字段；R6→HEAD 回归 | **应为 S0** |
| **（新增）值/文本位分隔符与信号集开放集** | 未登记 | 生产明文 ≥6 形态（点/冒号/斜杠/加号/空格/下划线）+ 12–19 小写 | **应为 S0** |
| **（新增）机器 token 收紧的反向代价** | 仅登记「不代理」（未登记代价） | 生产明文（`dop_v1_…`/`item_…`） | **应为 S0** |

### 11c. 能否支撑 T17 RELEASE GATE？

**不能。** §13 放行条件第 1 条（dynamic-key patch PASS）不满足：本轮 **3 组 BLOCK、≥13 个生产形态**明文可达、**bundle 副本同命中**、**台账 0 条（审计不可见）**、**capture 期 pass-through**，且**现有 17 用例 + 391 门禁 + `assertEvidenceReachable` + `verifyArchive` 全绿而缺陷可达**（变异 x5/x9/n3 等 SUITE-BLIND 为直接证据）。第 5 条（无未处理 S0）亦不满足；S0/S1/S2 表存在一条与实测矛盾的定性（全小写下划线「非明文逃逸」）。

**收口建议（按可利用性排序）**：
1. **BLOCK-A**：把 `HEX_DIGEST_KEY_RE` 排除**按上下文收窄**——(a) 仅在**归档自身**摘要字段上生效（如 `!userDataKeys && renameMedium == null`，并锚定字段名：`^(sha256|sha1|sha512|md5|hash|digest|checksum|etag|filehash)$`，去掉子串匹配以免 `hashtag`/`CacheDigest` 命中）；(b) 排除**不得短路** `PATH_LIKE_KEY_RE`（先判路径类，再判摘要）；(c) 回归须为「用户 payload 内 `hash` 字段的秘密」建独立锁（当前零观测）。
2. **BLOCK-B**：把值/文本位分词集与键判据的**分段集对齐**（`[ ] . _ - $ :` + 空白全部参与分词/分段判定，或对整串先判一次 `isOpaqueKey` 再回退分段），并同步决定「下划线/小写」形态的处理口径（当前被三信号主动排除而键位判据却全量命中——须裁定统一标准）。
3. **BLOCK-C**：为「机器 token 形秘密」设计**双判据**（保留 `snap-00001-v` 类机器 id 豁免的同时，识别 `dop_v1_*`/`item_*`/`ghp_*` 等已知 token 前缀族，或对含下划线的长串恢复判定并只在**已知描述性前缀白名单**上豁免）；并把「该收紧的反向代价」写入 schema 残余清单（当前 ⑬ 丢失 ⑫ 的「全小写下划线」一条、PROGRESS S2 表更把它误定性为「非明文逃逸」）。
4. **NOTE-1/NOTE-2/NOTE-9**：netUrl 通道补兜底（URL 路径段）并把复数/派生路径字段名（`paths`/`refs`/`route`…）纳入判据或明确登记；schema ⑬ 残余清单补登（含 ⑫ 丢失的下划线一条、URL 路径段、摘要字段名代价、机器 token 反向代价、纯字母/含空白形态）。
5. **NOTE-3/NOTE-8**：补四把锁（摘要排除的存在与半径、兜底台账 provenance、文本键位在小写/下划线形态上的独占覆盖、双重编码的形态完整性）；`mutate2.js` 的 t1/t3 锚点须随 HEAD 重锚定，否则「30/35」永久不可复现。

---

## 新发现分级

| 级别 | 编号 | 内容 | 落点 | 影响 T17 |
|---|---|---|---|---|
| **BLOCK** | **A** | `HEX_DIGEST_KEY_RE` 字段名排除（**子串、无锚定、先行 return**）：对象级内容副本中 `hash/etag/md5/checksum/digest/sha256/fileHash/hashtag/CacheDigest` 字段整字段跳过不透明 token 兜底 → 混合大小写/长随机秘密明文（`probe-b12.js` 生产实测 5 字段落 `evidence/body-digests.ndjson#/rows/0/digest/sample`）；**R6→HEAD 回归**（同值 R6 代理、HEAD 明文）；短路 `PATH_LIKE_KEY_RE`（`hashPath`/`digestPath`）；bundle 同命中、**台账 0 条**、capture pass-through | `evidence/body-digests.ndjson`（`digest.sample`）、`coverage.json` 等 | **是** |
| **BLOCK** | **B** | 值/文本位的判据与分词仍与键判据不同源（(a) 分词集 `[A-Za-z0-9_-]` 看不见 `.`/`:`/空白/斜杠/加号；键判据 `isOpaqueKey` 却对含这些分隔符的整串判真）→ 点/冒号/斜杠-AWS/加号/空格形态在**值/文本位**永不成候选；生产明文（≥5 形态）、**台账 0 条**、bundle 同命中；「同一补丁两套标准」在键位 vs 值位复发 | `evidence/body-digests.ndjson`、`evidence/net-ws.ndjson`、`evidence/downloads.ndjson` | **是** |
| **BLOCK** | **C** | 收严判据的**反向代价未登记**：真实秘密形如机器 token（`dop_v1_<64hex>` 云厂商 token、`item_<随机>`）同样不代理 → 生产明文、台账 0 条、bundle 同命中；⑬ 只登记了「机器 token 不代理」的意图，未登记「秘密落在该形态即失保护」的代价；且**下划线形态**（`sess_…`/`dop_v1_…`/`item_…`）在 ⑫ 曾登记、⑬ **丢失该条**，PROGRESS S2 表更把它定性为「非明文逃逸（仅可读性）」——与实测（明文）**矛盾** | `evidence/net-ws.ndjson` | **是** |
| NOTE | 1 | **URL 路径段**（netUrl 通道 `walk` 提前 return，兜底完全不参与）：`repUrl`/`href`/`wsUrl` 路径段/`downloads.url` 生产明文（第五轮 NOTE-2 曾登记，schema ⑫/⑬ 均未收录） | 七清单/证据包 | 否（登记缺口） |
| NOTE | 2 | `PATH_LIKE_KEY_RE` 判定空隙：复数/派生名（`paths`/`pathSegments`/`pathList`/`filePaths`/`selectorList`/`refs`/`refList`/`reference`/`sourceReference`/`refId`/`route`/`locator`/`xpathExpr`）engine 级 LEAK；**现网 schema 无此类字段**（无活体生产路径），属判据开放集残余 | 七清单 | 否 |
| NOTE | 3 | 回归观测盲区（四处）：摘要字段排除（x5 定向可观测）、兜底 provenance（x9 定向可观测）、文本键位在小写/下划线形态上的**独占**覆盖（m4/m6/n3 三者定向可观测）、`isPathSecretToken` 三信号之间的等价性（x3、t3 不可观测）；且仓库 `mutate2.js` 在 HEAD **NO-OP 中止**（`t1` 锚点失效，exit 3），「30/35」不可复现；重锚定后 `m4`/`m6`/`n3` 由「杀」变「存活」 | 测试套件 | 否（收口前置） |
| NOTE | 4 | `isPathSecretToken` 的 UUID 支为**等价冗余**（36 字符 UUID 必被「≥20 且无下划线」覆盖；x3 不可观测）——保留无害，但文档「三信号」中的该支不构成独立防线 | `src/organize/redaction.ts` | 否 |
| NOTE | 5 | 误伤口径：HEAD 对典型业务响应改写 4/12 字段（`traceId`/`etagValue`/`sha256sum`/`sessionToken`），R6 为 2/12——摘要类随机 id 被代理是可读性代价、取安全侧成立，但 ⑫/⑬ 的「误伤被高估/代价方向」措辞需按现状更新 | 文档 | 否 |
| NOTE | 6 | API 契约遗留：**直接传给 `redactDoc` 的对象文档**其 map 键不被改名（键位改名只对「解析自字符串」或声明式入口生效）——我未找到活体生产路径（证据包内容副本均经 string-parse 或 `redactUserDataKeys`），建议补契约注释/断言 | `redaction.ts:redactDoc` | 否 |
| NOTE | 7 | S0/S1/S2 表一行定性错误：全小写+下划线随机串标为「**非明文逃逸**（仅可读性）」，实测为明文逃逸（引擎 + 生产双证）；⑬ 残余清单亦丢失 ⑫ 的该条 | PROGRESS/schema | 否（但影响 S0 表可信度） |
| NOTE | 8 | 双重编码（`%257B%2522token%2522…`）出现**部分改写**：产出 `%25sha256:3afde582`（转义前缀与代理粘连的坏形态）；虽无原秘密（A 类判据不破），但形态完整性存疑，且 ⑲/㉙ 未覆盖该形态 | `evidence/net-ws.ndjson` | 否（形态质量问题） |
| NOTE | 9 | `isOpaqueKey` 的「字母+数字」门槛与空白排除：**纯字母随机串**（30 位混合大小写，实测 LEAK）与**含空白秘密**（键位/值位均 LEAK）不在三信号覆盖内；源码注释已登记「纯字母/纯数字 token 不扫」，但 schema ⑬ 残余清单未收录，且「由键名/值形态规则承担」对无敏感键名的场景不成立 | `src/organize/redaction.ts` 注释 / `docs/schema-v0.1.md` ⑬ | 否（登记完备性） |
| NOTE | 10 | R4 生产面补测：头名碰撞在 `runOrganize` 内 fail closed（THREW，`analysis/` 文件数 0 = 无半成品落盘），错误消息不含原键 | 生产入口 | 否 |

---

## 变异列表（杀否 + 失败点）

### 仓库 35 组（重定向沙箱复跑）

| 变异 | 结果 | 失败点 |
|---|---|---|
| m1_dynkey_off | KILLED 8/9 | 主回归 + 串内 JSON dynamic key |
| m2_no_collision_fail | KILLED 15/2 | 碰撞 fail closed |
| **m3_no_singlequote** | **SURVIVED 17/0** | （冗余：无引号键/兜底覆盖） |
| **m4_no_quoted_key_rename** | **SURVIVED 17/0** | **真盲区**：小写/下划线形态键位失去唯一防线（定向可观测） |
| m5_no_percent | KILLED 16/1 | BLOCK-4c 编码键位 |
| **m6_no_barekey** | **SURVIVED 17/0** | **真盲区**：`headers.key` 小写/下划线值失去唯一防线 |
| m7_evidence_no_rename | KILLED 16/1 | 主回归 |
| n1_no_scope_inherit | KILLED 16/1 | 作用域继承独立证据 |
| n2_no_opaque | KILLED 16/1 | BLOCK-2 根级 |
| **n3_no_text_key_rename** | **SURVIVED 17/0** | **真盲区**（`n3` 定向可观测：`{<下划线秘密>:1}` → 明文） |
| n4_keyname_rule_off | KILLED 12/5 | 名字位 6 项 |
| n5_no_dedup_guard | KILLED 16/1 | 幂等护栏 |
| p1_no_url_param_key | KILLED 12/5 | URL 参数名三态 + 分段 |
| p2_no_header_key | KILLED 15/2 | 头名零明文 + 台账 |
| p3_no_field_name | KILLED 16/1 | 七清单名字位 |
| p4_no_paramkeys_list | KILLED 16/1 | paramKeys[] |
| p6_keyname_no_segments | KILLED 14/3 | 分段判据 |
| q1_header_no_collision_check | KILLED 15/2 | 头名碰撞 |
| q2_segments_narrow | KILLED 15/2 | 分段形态 + 单字符段 |
| q3_query_sep_narrow | KILLED 16/1 | 分隔符 `;` |
| **q4_inline_extra_off** | **SURVIVED 17/0** | （冗余：引号键位 + 兜底） |
| r1_name_value_off | KILLED 16/1 | 名字位 |
| r2_querykeys_off | KILLED 16/1 | queryKeys 真形态 |
| r3_fragment_off | KILLED 16/1 | fragment 名字位 |
| **r4_syntax_family_off** | **SURVIVED 17/0** | （冗余：族+兜底双层） |
| r5_generic_widen | KILLED 15/2 | 派生路径串误伤 |
| s1_name_allowlist_off | KILLED 16/1 | 七清单名字位 |
| s2_action_channel_name_off | KILLED 16/1 | 七清单名字位 |
| s3_querykeys_array_off | KILLED 16/1 | queryKeys[] 真形态 |
| s4_nested_url_off | KILLED 16/1 | 嵌套 URL |
| **s5_segment_len_guard** | **SURVIVED 17/0** | （等价变异） |
| **s6_adjacent_family_off** | **SURVIVED 17/0** | （冗余：同 r4） |
| t1_token_scrub_off | **原锚点 NO-OP**（脚本 exit 3）；重锚定后 KILLED 15/2 | ㉙①/㉘ A |
| t2_token_rule_widen | 重锚定后 KILLED 14/3 | 误伤守卫锁 |
| **t3_percent_guard_off** | **SURVIVED 17/0**（重锚定后） | **等价冗余**（12 个转义密集向量实测不可观测：转义片段 3 字符，任何一支都不命中判据） |

**小结**：`killed 26/35`。`SURVIVED` 九项分三类（均以专设计向量二次判定）：
- **真盲区（定向可观测）**：`m4`（截断字符串内**下划线命名**的秘密键失去唯一防线：`{<下划线秘密>:…}` 截断副本 → 明文）、`m6`（`headers.key` 持下划线/小写秘密 → 明文）、`n3`（无引号裸键 `{<下划线秘密>:1}` → 明文）；
- **等价/冗余（定向不可观测或行为无差异）**：`m3`、`q4`、`r4`、`s5`、`s6`、`t3`（`t3` 为**等价冗余**：转义片段恒为 3 字符，任何一支 `isPathSecretToken` 均不命中，故 `startsWith('%')` 守卫为死代码——我以 12 个转义密集向量实测移除后行为不可观测）。

### 自设计 9 组

见 R7b（x1/x4/x6/x7/x8 KILLED；x2/x3/x5/x9 SURVIVED，其中 x2/x5/x9 定向可观测=真盲区，x3 为等价冗余）。

### 复原验证

仓库 35 组 + 自设计 9 组 + `probe-survivors*.js`/`m4check*`/`x14` 的逐次手工 patch：全部 `sha256` 字节级复原（`7d63c305ca6a183f` = `dist/src/organize/redaction.js`；规则副本 `7efe47e81874096e`），末次核验通过（沙箱拆除前终检：HEAD `7d63c305ca6a183f` / old `58d3381be257…` / r6 `4a8d920b8d0a…`）。**LCS 前后不一致问题的成因认定：沙箱 `config/default-rules.json` 在 shell 中经 `cat`/重定向触碰后被 Git Bash 重写为 CRLF**（HEAD 沙箱实测 `CRLF_in_work=true`、blob 与工作树字节比 `sameBytes=false`），而**主仓同名文件 sha256 的差异成因相同（换行规范化，`git diff HEAD` 为空、`git hash-object` 与 index 逐字相等）**。

**过程中两次事故（如实登记）**：
1. 一次手工 patch 的字符串拼接（`(?!x)x` 片段）落入错误的引号上下文，导致某次运行 `redactDoc` 缺失（stderr 见 `undefined`）→ 由**备份整份回写**恢复并复核哈希，其后所有实验在干净产物上重跑；**未触碰主仓源码**。
2. **隔离纪律的一处偏差**：`probe-attack.js` / `probe-2std.js` 等脚本的 `REV8_SB` 环境变量在一次 `node -e` 组合命令中**未透传给子进程**，其输出实为**旧构建沙箱 `dynkey-review8-old`**（41 组「LEAK/no-proxy」与 `matrix3` 的 `newE_double_enc`/`newB_hash_obj`/`newB_hashtag_obj`/`newA_l16_content` 四行口径受此影响）。修正后重跑（`attack-HEAD.out.txt`/`two-standards.out.txt`/`b12-HEAD.out.txt`/`probe-a.js` 等均为 HEAD 沙箱产物）确定并复核了本报告采用的每一条数值；受影响行已按 HEAD 实测降级为 NOTE（E4 双重编码 = 部分改写、hash 字段名 obj 级 = BLOCK-A 而非 clean）。

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（`git diff HEAD --stat` 亦为空；`src/organize/redaction.ts` 与 `tests/redaction-dynamic-key.test.ts`、`docs/schema-v0.1.md`、`.scratch/v1-implementation/PROGRESS.md` 的工作树字节与 `HEAD:` blob **逐字节相等**）；`git log --oneline -1` = `69d1813`（未被移动）。
- **两处工作树字节差异已认定为换行规范化（`core.autocrlf=true`）而非内容改动**：`config/default-rules.json`、`src/organize/evidence.ts` 的工作树文件含 CRLF（`sameBytes=false` 仅因 CRLF）；`git diff HEAD` 为空、`git hash-object` 与 index 记录逐字相等（`37b739df4a22…` / `8c8afc178492…`）→ **内容零改动**。
- 全部实验在 `D:/development/dynkey-review8`（HEAD）、`…-old`（`39c9332`）、`…-r6`（`20f4e66`）与 `.scratch/dynkey-review8/`（本轮自写脚本 33 个 `.js` + 输出 28 份 `.out.txt`）；变异注入对象为**沙箱 `dist/` 编译产物与沙箱 `config/` 副本**，逐次哈希复原（终检见 R7 复原验证）。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）；`git worktree list` 现仅余主仓。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review8 69d1813
git worktree add --detach D:/development/dynkey-review8-old 39c9332
git worktree add --detach D:/development/dynkey-review8-r6 20f4e66
for d in dynkey-review8 dynkey-review8-old dynkey-review8-r6; do
  node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/$d/node_modules','junction')"
  (cd D:/development/$d && npx tsc -p tsconfig.json)
done

cd D:/development/网页采集/.scratch/dynkey-review8
REV8_SB=D:/development/dynkey-review8     node probe-r1.js        # R1: 31 向量（HEAD）
REV8_SB=D:/development/dynkey-review8-old node probe-r1.js        # R1: 旧构建对照
REV8_SB=D:/development/dynkey-review8     node probe-attack.js    # R2: 攻击矩阵（A–H 组）
REV8_SB=D:/development/dynkey-review8     node probe-2std.js      # R2: 键位 vs 值位两套标准
REV8_SB=D:/development/dynkey-review8     node probe-b12.js       # R2: BLOCK-A/B/C 生产复现 + bundle + 台账
REV8_SB=D:/development/dynkey-review8     node probe-prod2.js HEAD
REV8_SB=D:/development/dynkey-review8-old node probe-prod2.js OLD
REV8_SB=D:/development/dynkey-review8-r6  node probe-prod2.js R6
node probe-matrix3.js                                             # 三构建矩阵（39c9332/20f4e66/HEAD）
REV8_SB=D:/development/dynkey-review8     node probe-misc.js      # R3/R4/R5/R6/R8
REV8_SB=D:/development/dynkey-review8     node probe-r9.js        # R9 生产 E2E
REV8_SB=D:/development/dynkey-review8     node probe-r9b.js       # R8 生产产物幂等重放
REV8_SB=D:/development/dynkey-review8     node mutate8.js repo    # R7: 35 组（重锚定后 26 杀）
REV8_SB=D:/development/dynkey-review8     node mutate8.js mine    # R7: 自设计 9 组
REV8_SB=D:/development/dynkey-review8     node probe-survivors.js  # 存活组可观测性
REV8_SB=D:/development/dynkey-review8     node probe-survivors2.js
MUT_ROOT=D:/development/dynkey-review8 node repomut/mutate2-redirected.js all   # 原脚本在 HEAD NO-OP 中止（exit 3）
(cd D:/development/dynkey-review8 && npm test)                    # R10: 391/391
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A/B/C 均为 B 类明文、经生产入口 `runOrganize` + `exportBundle` 复现、bundle 副本同命中、台账 0 条、capture 期 pass-through；BLOCK-A 为 69d1813 引入的**真回退**，BLOCK-B/C 为第七轮「真收敛」未关闭/新引入的开放集；NOTE-1…8 附属，其中 NOTE-3/7 为收口前置）。**T17 RELEASE GATE 不满足。**
