# T15 dynamic-key security patch — 独立审查报告

**审查方**：全新独立审查子代理（未参与实现，未采信实现方自述；一切以亲手实测为准）
**模型自检**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**
**审查对象**：`a28bffb` + `94c47c1`（主仓 HEAD `94c47c1`）
**日期**：2026-09-17
**沙箱**：`D:/development/dynkey-review`（HEAD 94c47c1）、`D:/development/dynkey-review-old`（f0a770f，补丁前）；均 `git worktree add --detach` + node_modules junction + `npx tsc -p tsconfig.json`（两构建 EXIT=0）
**探针与变异脚本**（reviewer 自写，全部位于本目录，未引用实现方任何 probe）：`probe-lib.js` `probe-e2e.js` `probe-grid.js` `probe-deep.js` `probe-min.js` `probe-r3r6.js` `probe-misc.js` `probe-r9.js` `probe-r7r10.js` `probe-evidence.js` `probe-final.js` `mutate.js`

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

修复在其**自述的最小反例（扁平 `sessionMap[<不透明秘密>]`）上确实生效**，且引擎质量（确定性 / 关联 / 碰撞 fail closed / provenance / structural 保护）多数达标；但**同一缺陷类（秘密出现在 JSON 属性名位置）在生产入口下仍有多条明文穿透路径**，其中至少两条**完全落在实现自述的作用域与判据之内**（"任意深度" / "凭证容器 ⇒ 映射键按同类数据判定"），穿透面为 B 类证据包 `digest.keys[]` / `digest.sample` / `net-ws.ndjson`，且**日志零条目**——与修复前症状同形。见 BLOCK-1…BLOCK-4。

---

## R1. 缺陷真实性（补丁前构建复现）— **成立**

- 探针：`.scratch/dynkey-review/probe-e2e.js`（生产入口 `runOrganize`），跑于 `dynkey-review-old`（`f0a770f`）。
- 实测（补丁前）：`leaks.K_MAP_A=true, K_MAP_B=true, K_NEST=true, K_MULTI=true, K_WS=true, V_HEADER=true, V_SQ=true, V_UQ=true, V_PC=true`（不透明 map 键 / 多层序列化内 / 串内 JSON / 裸 key 头 / 三类编码变体的键锚定值全部明文）。
- `digest.keys[]` 原样含 `data.sessionMap.Qz9xT2mKvR4t` / `data.sessionMap.Yh4nBp7cWd3L`；`digest.sample.data.sessionMap` 的属性名 = `["Qz9xT2mKvR4t","Yh4nBp7cWd3L"]`（原键）；`digest.sample.data.deep.nested.tokenMap` = `["Jd5wSg2nFt8B"]`。
- 日志：仅 2 条（均为值形态），**无任何 map 键命中条目**（`whereUnresolved=0 / fpIsKeyFp=[]`）。
- 交叉核对：把 HEAD 的新回归 `redaction-dynamic-key.test.js` 拷到补丁前构建上跑 → **3/6 FAIL**（主回归 / 引擎级判据 / 编码变体），与实现方"修复前 3/6 FAIL"一致。
- 结论：**动态键明文穿透是真实缺陷，非虚构**。

## R2. 修复有效性 + 绕过搜索 — **部分成立；找到 4 类仍穿透形态 → BLOCK**

### 2a. 已确认修复的部分（生产入口实测）
- 扁平 `sessionMap[<不透明秘密>]`（net.body 内容副本、WS 串内 JSON、声明式入口）：零明文，`digest.keys[]` 与 `digest.sample` 同源代理，log 有条目、`where` 可回查、`valueFp`=原键指纹。
- 数组内 map 键、30–59 层嵌套、2–7 层序列化、Unicode 键、160–300 字符超长键、`~`/`/`/Unicode 混合键（指针转义正确、4/4 可解析）、同对象两个敏感键（两代理不合并）、同键跨介质同代理、幂等（代理再入不改写、0 条新台账）。
- raw 字节只读、两轮 organize 全字节一致、`assertEvidenceReachable` PASS。

### 2b. **仍穿透的形态（生产入口 `runOrganize` 实测，B 类明文 + 日志零条目）**

| # | 形态（最小反例） | 泄漏落点 | 机制 |
|---|---|---|---|
| **BLOCK-1** | `{"sessionMap":{"user-1001":{"<不透明秘密>":{"sid":1}}}}`（凭证容器内的**二层映射**） | `evidence/body-digests.ndjson` 的 `digest.keys[]` = `…sessionMap.sha256:bf579efa.Rk11Zq7xT2mVp…` 与 `digest.sample` 属性名 | 判据**只判一层**：中间键 `user-1001` 按父容器规则被改名后，第三层键的"父容器"变成 `user-1001`（不含规则词根）→ 不再命中 |
| **BLOCK-1b** | `{"sessionMap":{"data":{"<不透明秘密>":{}}}}`（中间键恰是普通词但位于凭证容器内） | 同上（`…sessionMap.sha256:3a6eb079.Rk12Zq7xT2mVp…`） | 同上；且 `walk` 递归时把**改名后**的键当子层容器名（`renameDynamicKeysDeep` 有 `origOf` 追踪、`walk` 没有 → 两条路径语义不一致，属实现内部不自洽） |
| **BLOCK-2** | `{"<不透明秘密>":{"sid":1}}`（**根级**属性名，无凭证容器锚） | `digest.keys[]` / `digest.sample` 属性名原样 | 判据 = 值形态 ∨ 父容器命中；根级二者皆不满足 → 不判。与 T15 原症状（"任何形态的属性名原样保留"）同形，修复只收了"凭证容器锚定"子集 |
| **BLOCK-3** | WS 帧 `{"sessionMap":{"<秘密>":{…}},"pad":"P"×240}`（**生产截断**：`evidence.ts` 自行 `slice(0,200)`，秘密在前 200 内） | `evidence/net-ws.ndjson` 明文 | 截断使 `JSON.parse` 失败；`scanPairsLayer` 只处理**引号字符串值**的 `"k":"v"` 对，对象值链一律不递归 → 键永不改写（值形态 pair 有兜底，键没有 = 不对称） |
| **BLOCK-3b** | `42{…}`（socket.io 前缀）/ `{…}!!`（尾随垃圾）/ JSONP `cb(…)` / XSSI `)]}'` 前缀 | `evidence/net-ws.ndjson` 明文 | 同上：非"整串可解析 JSON"即回落内联扫描，内联扫描不覆盖键位 |
| **BLOCK-4** | 三类编码变体内的**动态键**：`{'sessionMap':{'<秘密>':{}}}`、`{sessionMap:{"<秘密>":{}}}`、`encodeURIComponent('{"sessionMap":{"<秘密>":{}}}')` | `evidence/net-ws.ndjson` 明文 | 本轮确实收口了三类变体，但**只收了口"键锚定的值"**；键位本身在这三形态下仍是原样（收口声明未限定值/键，属声明与覆盖不一致） |

**根级 / 前缀 / 截断三类补充说明（如实）**：实现自述作用域为"仅解析自字符串 JSON 的对象"，故 BLOCK-2/3/3b 严格说在自述作用域之外；但它们与 T15 属**同一危害类**（B 类明文 + 零审计），且截断形态是本仓 `evidence.ts` 自己制造的生产形态（WS 200B / 下载头 256B），前缀形态是真实抓包常态（socket.io）。**BLOCK-1/1b 无任何作用域争议**：对象确为解析自字符串的 JSON，秘密确为 map key，祖先确为凭证容器。

## R3. structural / user-data 边界 — **成立（独立 fixture）**

- 结构面未被改写：证据行键 `seq/ts/kind/for/dir/resourceType/digest`、`digest` 子键 `truncated/origBytes/keys/sample`、七清单（`index.json.entries` = pages/flows/endpoints/correlation/snapshots/coverage）逐字保留；`analysis` 内含 `sha256:` 的文件仅 `index.json`/`evidence/index.json`（rulesFingerprint）与 `redaction/rules.json`、`redaction/log.json`——**无结构键被代理注入**。
- 安全 dynamic key 不误伤：`regionMap.beijing/shanghai`、`page.{url,method,steps,evidence}`、`seq/ts/kind` 同名用户键逐字保留。
- 结构文档（struct-v0.1 副本、`digest.sampleText` 非 JSON 分支）不受影响。
- **反向 NOTE（过度改写）**：见 NOTE-2。

## R4. 碰撞安全 — **成立（fail closed，无后写覆盖）**

- 植入"既有兄弟键恰为 A 的代理名" → `assert.throws`，错误信息不含原键；**对象逐字节不变、台账 0 条**（计划先全量构建、后统一应用 → 原子）。
- 我**暴力搜索出真实 sha256-8 碰撞**：`K58387` 与 `K183074` → 同 `sha256:c61f451b`；同对象内 → THROW（不含原键、对象未写坏）；**跨对象 → 无检测、静默同表示**（NOTE-1）。
- "后写覆盖前写"路径逐条排查：目标键若为代理形则受幂等护栏拦截，故"plan 目标 = 另一 plan 源键"不可达；`proxy !== k` 分支为死代码（代理恒 32 位指纹形，受 `REDACTED_FORM_RE` 前置拦截）。

## R5. 表示质量 — **成立**

确定性（同输入 3 次逐字节相同）、同键同代理（跨容器 `sessionMap`/`tokenMap`、跨文件、跨调用）、不同键不同代理（两键两代理，无合并）、幂等（代理不再二次改写、0 新台账）。

## R6. Provenance — **成立（在被覆盖的面内）**

log `where` 用**脱敏后**键段（`…/sessionMap/sha256:9828d792`），`resolveRedactionWhere` 4/4 可解析（含 `~0/~1` 转义键）；`valueFp` = 原键指纹；log 全字段零原键。生产 E2E `whereUnresolved = 0`。
**缺口**：BLOCK-1/2/3 的穿透路径**根本没有日志条目**（与原缺陷症状一致）→ 审计不可见。

## R7. 递归边界 10 项 — 逐项实测

| 项 | 结果 | 证据 |
|---|---|---|
| ① 第一层 | PASS | `{"sessionMap":{"sha256:ea29fa89":{}}}` |
| ② 多层嵌套（3 层对象内） | PASS（但见 BLOCK-1：多层**映射**不 PASS） | `{"a":{"b":{"sessionMap":{"sha256:21a7caa6":{}}}}}` |
| ③ JSON string 解码后的 object | PASS | 同上路径 |
| ④ 多层序列化 | PASS 2–7 层；**8 层 LEAK**（超 `DEEP_SCAN_MAX=6`，登记边界） | 逐层实测 |
| ⑤ `digest.keys[]` | PASS（扁平）；BLOCK-1 形态 FAIL | `keys=["sha256:45b3d865"]` |
| ⑥ `digest.sample` | PASS（扁平）；BLOCK-1/2 形态 FAIL | 同源派生 |
| ⑦ safe 键不误伤 | PASS | `beijing` / `page.url` 逐字保留 |
| ⑧ structural 不改写 | PASS | 行外壳键不变 |
| ⑨ 两个敏感键并存 | PASS | 两代理，不合并 |
| ⑩ 同键多次稳定 | PASS | 跨对象同代理 |

## R8. Negative proof — **成立**

我自写 `mutate.js`（沙箱内，逐次 sha256 校验复原）：
- **仓库 7 组复刻**：`m1 dynkey_off` 3/6 FAIL、`m2 no_collision_fail` 5/1、`m3 no_singlequote` 4/2、`m4 no_unquoted` 4/2、`m5 no_percent` 4/2、`m6 no_barekey` 4/2、`m7 evidence_no_rename` 5/1 → **7/7 KILLED**，失败点与机制逐条对应，全部字节级复原。
- **reviewer 新变异 3 组（与仓库 7 组机制不重复）**：
  | 名称 | 机制 | 结果 | 失败点 |
  |---|---|---|---|
  | `n1_container_branch_off` | 关闭"父容器命中"判据支（`if (parentKey)` → `if (false)`） | **KILLED** 3/6 | 主回归 + 引擎级判据 + 碰撞用例（后者因失去改写而失去碰撞场景） |
  | `n2_where_uses_origkey` | 台账 `where` 改回**原键**键段 | **KILLED** 5/1 | 主回归（日志零明文 / 非真空链断裂） |
  | `n3_deep_no_recurse` | 声明式入口不再递归下钻 | **KILLED** 3/6 | 主回归 + 引擎级判据 + 碰撞用例 |
- **重要限定**：变异的"全杀"只证明**现有断言活着**，不证明覆盖完备——BLOCK-1…4 四条真实穿透路径**均不被这 10 组变异或既有 6 用例覆盖**（我未把它们做成变异，因为正确的做法是先有断言）。

## R9. 编码变体与裸 key 头 + "非通用 decode 引擎" — **值面成立，键面不成立**

- 键锚定值：单引号伪 JSON / 无引号键（双引号值、单引号值、裸值三形态）/ canonical 百分号编码（含编码体内值形态手机号 `138****0000`）/ 裸 `key` 头 → **全部零明文且非真空**（生产入口 + 引擎级双测）。
- 不过度 decode 的反例实测：非 canonical 混合散文 `see https%3A%2F%2Fx/%20and more` **UNCHANGED**；`%7B%22color%22…`（非敏感键）**UNCHANGED**；`hello%20world`、`100% done`、`it's a nice day`、`{color:bluegreen}`（短裸值 <8）**UNCHANGED** → **未演化为通用 decode 引擎**。
- 值得注意（非缺陷）：双重编码 JSON 会被逐层解开并命中（`%257B…%2522token%2522…` → 值被 hash），属正确方向的处理而非误伤。
- **不成立处**：三类变体下的**动态键**仍穿透（BLOCK-4）。

## R10. T15→T16 contract 与 T16 受影响面 — **PASS**

- 沙箱内 `node --test dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js dist/tests/organize-evidence.test.js` → **52 tests / 52 pass / 0 fail**。
- 我自写生产入口 E2E（`probe-r7r10.js`）：B 类零明文（9 秘密全部不出现）、代理指纹在位 6/6（用到的每个秘密都有指纹）、log 7 条 `whereUnresolved=0`、log 零原值、raw 字节只读、两轮 `analysis` 全字节一致、**`assertEvidenceReachable` PASS（A–H 全通过）**。
- 注意：该 E2E 用的形态是"修复覆盖到的"形态；BLOCK-1…4 形态下 E2E 的"零明文"断言会 FAIL（`probe-prod.js` / `probe-evidence.js` 即证）。

## R11. 回归未破坏 — **380/380（一次 runner flake）**

- 沙箱内首次 `npm test`：356 pass / 1 fail，失败为测试 runner 传输层错误（`console-storage.test.js`：`Unable to deserialize cloned data due to invalid or unsupported version`），该文件单跑 24/24 PASS，**重跑全量 380/380 PASS** → 判为环境/runner flake（NOTE-3），非本补丁引入。

---

## 我设计的变异列表

| 名称 | 机制 | 杀/未杀 | 失败点 |
|---|---|---|---|
| m1_dynkey_off | 单层改名函数直接 `return []` | KILLED | 主回归 / 引擎级判据 / 碰撞 |
| m2_no_collision_fail | `throw` → `continue`（静默覆盖） | KILLED | 碰撞用例 |
| m3_no_singlequote | 单引号对扫描 `if (false)` | KILLED | 主回归 / 编码变体 |
| m4_no_unquoted | 无引号键扫描替换为琐碎正则 | KILLED | 主回归 / 编码变体 |
| m5_no_percent | `decodeCanonicalPercent` 恒 null | KILLED | 主回归 / 编码变体 |
| m6_no_barekey | KR03 去掉 `^(key)$` | KILLED | 主回归 / 编码变体 |
| m7_evidence_no_rename | 证据包取消 `redactUserDataKeys` 调用 | KILLED | 主回归 |
| **n1_container_branch_off**（新） | 关闭"父容器命中 jsonKey 规则"判据支 | KILLED | 主回归 / 引擎级判据 / 碰撞 |
| **n2_where_uses_origkey**（新） | 台账 where 用原键键段 | KILLED | 主回归 |
| **n3_deep_no_recurse**（新） | 声明式入口不递归下钻 | KILLED | 主回归 / 引擎级判据 / 碰撞 |

复原验证：每轮 `finally` 写回原文并重算 sha256 与基线比对；10/10 复原一致（输出 `[restore ok sha=…]`）。仓库 7 组仅在沙箱 `dist/` 与 `config/` 副本上注入，**主仓零触碰**。

## 我尝试过的绕过用例清单（含未成功者，如实）

**成功（仍穿透，BLOCK）**：二层映射 `sessionMap.<mid>.<secret>`（mid 为用户 id）；`sessionMap.data.<secret>`；根级 `<secret>` 属性名；`{'sessionMap':{'<secret>':…}}`；`{sessionMap:{"<secret>":…}}`；`percentEncode('{"sessionMap":{"<secret>":{}}}')`；WS 200 字截断（秘密可见）内；socket.io `42{…}` 前缀；尾随 `!!`；JSONP 前缀；8 层序列化。

**未成功（修复有效，如实登记）**：扁平 `sessionMap[<secret>]`（body/WS/声明式入口）；`tokenMap`/`sessionMap` 单层；数组内 map 键；30–59 层对象嵌套；2–7 层序列化；Unicode 键（真字符与 `\u` 转义形态）；160/300 字符超长键；键含 `~` `/` 的指针转义；代理名伪装（`sha256:xxxxxxxx` 形兄弟键共存）；`<password>` 形占位键共存；同对象两键（不合并）；同键跨容器/跨文件/跨轮（同代理）；幂等重入；键锚定值的三类编码变体；裸 `key` 头；`headerScope` 递进；`digest.keys[]` 扁平键；schema 结构键同名用户键。

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | BLOCK-1 / 1b | 凭证容器内**多层映射**的秘密键穿透（`digest.keys[]` + `digest.sample` 明文、日志零条目）；`walk` 与 `renameDynamicKeysDeep` 的容器名语义不一致（前者传改名后键、后者有 `origOf`） | **是**（B 类明文，同一 T15 红线） |
| **BLOCK** | BLOCK-2 | **根级/无容器锚**的秘密属性名穿透（原报告症状的同一类，修复只收容器锚定子集） | **是** |
| **BLOCK** | BLOCK-3 / 3b | 生产截断（`evidence.ts` 自行 200B/256B 截断）与带前缀（socket.io/JSONP/XSSI）形态下的动态键穿透；值有内联兜底、键无 | **是** |
| **BLOCK** | BLOCK-4 | 三类编码变体内**键位**仍穿透（收口声明未限定"值"） | **是**（声明-覆盖不一致，属契约面） |
| NOTE | NOTE-1 | 跨对象 sha256-8 碰撞**无检测**（同代理静默同表示），检测仅限同对象内 | 否（概率低；建议登记为表示层边界） |
| NOTE | NOTE-2 | 过度改写：`{"token":{"type":"bearer","expires_in":3600}}` → 内层结构键被改名为代理（`{"token":{"sha256:1303c06b":"bearer","sha256:6ed87fa8":3600}}`）；字段名命中键名规则时其 JSON 字符串的根键全被当映射键（`/rows/0/token` 值被整体 hash） | 否（安全向偏严，但损 `digest.keys[]`/`sample` 保真；建议 HITL 登记口径） |
| NOTE | NOTE-3 | `npm test` 首次全量跑出现 runner 传输层 flake（`Unable to deserialize cloned data`，console-storage.test.js），单跑与重跑均绿 | 否（环境类，建议重跑确认纪律） |
| NOTE | NOTE-4 | 新回归在补丁前构建上"3/6 FAIL"属实，但另 3 个 PASS 中至少 2 个是**真空 PASS**（旧构建无 `redactUserDataKeys`/`resolveRedactionWhere`，`assert.throws` 捕获 TypeError；structural 用例因"什么都不改"而恒真）→ 断言强度可加固 | 否（测试强度建议） |

## 主仓改动

- **主仓零改动**（`git status --porcelain | grep -v '^?? .scratch'` 为空；见下方结语核验）。
- 我改过的文件仅在本目录（`.scratch/dynkey-review/`，scratch 不入库）与两个隔离 worktree 内（沙箱 `dist/`、`config/` 副本；旧沙箱内额外拷入 1 个编译测试文件）。
- 沙箱拆除须先 `node -e "fs.unlinkSync('<sbox>/node_modules')"` 再 `git worktree remove --force`（本报告结束前已按此拆除，避免主仓留下工作树登记残留）。

## 复核复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review 94c47c1
git worktree add --detach D:/development/dynkey-review-old f0a770f
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review-old/node_modules','junction')"
(cd D:/development/dynkey-review && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review
node probe-e2e.js D:/development/dynkey-review-old      # R1 缺陷复现（旧构建，多项 true=泄漏）
node probe-e2e.js D:/development/dynkey-review          # R2 已修复面（全 false）
node probe-prod.js D:/development/dynkey-review         # BLOCK-1/2/3/4 生产入口泄漏表
node probe-evidence.js D:/development/dynkey-review     # 泄漏落点取证（digest.keys[]/sample/net-ws 明文）
node probe-min.js D:/development/dynkey-review          # 最小反例收敛（深度 60 起、二层映射、前缀/截断）
node probe-grid.js D:/development/dynkey-review         # 38 项对抗网格
node probe-r3r6.js D:/development/dynkey-review         # R3/R4/R5/R6
node probe-r9.js D:/development/dynkey-review           # R9 编码变体 + 不过度 decode 反例
node probe-r7r10.js D:/development/dynkey-review        # R7 十项 + R10 自写 E2E（assertEvidenceReachable）
node probe-final.js D:/development/dynkey-review        # 指针转义 / 覆盖写 / 七清单结构
node mutate.js D:/development/dynkey-review all         # R8 十组变异（7 复刻 + 3 新）
(cd D:/development/dynkey-review && node --test dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js dist/tests/organize-evidence.test.js)
(cd D:/development/dynkey-review && npm test)           # 380/380（首次若 flake 请重跑）
```

BLOCK-1 的 20 秒最小复现（无需沙箱重建，直接用已编译 HEAD 构建）：

```js
const R = require('<HEAD构建>/dist/src/organize/redaction.js');
const e = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const o = { sessionMap: { 'user-1001': { 'Rk11Zq7xT2mVp': { sid: 1 } } } };
e.redactUserDataKeys(o, { file: 'e', pointer: '/rows/0/digest/sample', medium: 'netBody' });
console.log(JSON.stringify(o));   // {"sessionMap":{"sha256:…":{"Rk11Zq7xT2mVp":{…}}}} ← 原键仍在
```
