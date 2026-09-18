# T15 dynamic-key security patch — 第三轮独立复审报告

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（首行如实注明）。

**审查方**：全新独立审查子代理（未参与本补丁任何实现；未采信实现方与前两轮自述，全部结论以本机亲手实测为准）
**审查对象**：`a28bffb` → `94c47c1` → `59ef07a` → `6e9ad68`（主仓 HEAD 树 = `2e214ca`，与 `6e9ad68` 树哈希一致：`47d18ca3`，已验证）
**日期**：2026-09-17
**沙箱**：
- `D:/development/dynkey-review3`（HEAD `6e9ad68`）`git worktree add --detach` + node_modules junction + `npx tsc` EXIT=0
- `D:/development/dynkey-review3-old`（补丁前基线 `39c9332` = T16 恢复验证收口、T15 修复前最后提交）同上构建
- 变异注入只改沙箱 `dist/` 编译产物与配置副本；主仓零触碰
- 探针/变异脚本（reviewer 自写，零引用实现方与前两轮脚本）：`.scratch/dynkey-review3/` 下 `lib.js` `probe-r1.js` `probe-log.js` `probe-r2a.js` `probe-r2b.js` `probe-r2c.js` `probe-r2d.js` `probe-r2e.js` `probe-r2f.js` `probe-r2g.js` `probe-r2h.js` `probe-r2i.js` `probe-r3r7.js` `probe-r4b.js` `probe-r5b.js` `probe-r5c.js` `probe-r6b.js` `probe-r7b.js` `probe-e2e.js` `probe-e2e-inspect.js` `probe-r12.js` `probe-r12b.js` `probe-y1.js` `probe-y1b.js` `probe-y6.js` `probe-y6b.js` `repo-mutate2.js`（仓库 17 组重定向沙箱）`mutate3.js`（自设计变异）

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

**两轮 BLOCK 的 13/14 向量已真修复**（旧构建 LEAK → HEAD clean，逐向量生产入口对照），引擎的确定性 / 表示 / structural 保护 / 幂等 / 对象路径碰撞 fail-closed 均达标，全量门禁 386/386。

**但同一缺陷类（秘密出现在「名字位」）在收口后仍有 B 类明文可达**，且**新修的头名位把原键逐字写进了 `redaction/log.json` 与 `redaction/review-checklist.md`**（正是补丁自身声称「日志任何位置不含原键」的落点）。共 5 组 BLOCK 级发现（BLOCK-A…E），全部经生产入口 `runOrganize` 亲手复现、零日志或日志即明文出处、落点在 B 类交付件（`evidence/network.ndjson` / `evidence/actions.ndjson` / `evidence/net-ws.ndjson` / `evidence/body-digests.ndjson` / `redaction/log.json` / `redaction/review-checklist.md`），`bundle/analysis/` 副本同样命中。

另 8 项 NOTE（见文末分级表），其中 NOTE-1/2/3 为可回查性与断言强度缺口（第二轮 NOTE-4 同族未收口）。

---

## R1. 两轮 BLOCK 的 8 类向量是否真修复 — **13/14 FIXED；头名位 = PARTIAL（→ BLOCK-A）**

**方法**：自写 `probe-r1.js`，同一合成 raw（14 个高熵不透明对抗值 + 一个手机号形）分别过 `39c9332`（旧）与 `6e9ad68`（HEAD）的生产入口 `runOrganize`，扫 `analysis/` 全量文本。

| 向量 | 旧（LEAK 落点） | HEAD | 判定 |
|---|---|---|---|
| BLOCK-1 嵌套容器链 `sessionMap.user-1001.<S>`（对象键位） | body-digests | clean + 代理在位 | **FIXED** |
| BLOCK-2 根级 `{<S>:{}}` | body-digests | clean + 代理在位 | **FIXED** |
| BLOCK-3 截断副本（WS 200B slice 内键位） | net-ws | clean + 代理在位 | **FIXED** |
| BLOCK-3b socket.io `42[…]` 前缀帧 | net-ws | clean + 代理在位 | **FIXED** |
| BLOCK-4a 单引号伪 JSON 键位 | net-ws | clean + 代理在位 | **FIXED** |
| BLOCK-4b 无引号键的键位 | net-ws | clean + 代理在位 | **FIXED** |
| BLOCK-4c canonical 百分号编码键位 | net-ws | clean + 代理在位 | **FIXED** |
| 二轮-1 URL 参数名（`data[sessionMap][<S>]` 编码态） | endpoints + network | clean + paramKeys 代理 | **FIXED** |
| 二轮-2 URL 参数名（整键 `?<S>=1`） | endpoints + network | clean + 代理在位 | **FIXED** |
| 二轮-3 HTTP 头名 `headers:{<S>:'v'}` | network | 文档 clean + 代理在位，**但原键逐字进入 `redaction/log.json` / `review-checklist.md`** | **PARTIAL → BLOCK-A** |
| 二轮-4a `submit.fields[].name` | actions | clean + 代理在位 | **FIXED** |
| 二轮-4b form-urlencoded 参数名 | net-ws | clean | **FIXED** |
| 二轮-4c multipart `name="…"` | net-ws | clean | **FIXED** |
| 二轮-4d HTML 裸属性名 | net-ws | clean + 代理在位 | **FIXED** |

**非真空证据（HEAD）**：`probe-e2e-inspect.js` 逐秘密核对代理表示——对象键位/URL 整键/字段名/HTML 属性名/无引号 multipart 名的代理均在位；日志 18 条（旧构建仅 1 条）。

**结论：旧构建 14/14 LEAK、HEAD 13/14 文档面 clean —— 修复真实，但头名位的 provenance 面残留明文（见 BLOCK-A），故本轮判 PARTIAL。**

---

## R2. 名字位第三轮绕过尝试（自设计 33 组主矩阵 + 6 个补充探针，合计 100+ 次判定）— **发现 4 组仍在的 B 类明文 → BLOCK**

判据 = 脱敏后 B 类全量文本 + 日志零明文 +（非真空）代理在位。**加粗 = 生产入口 `runOrganize` 复现**。

### 2a. 仍穿透（BLOCK 级）

| # | 形态 | 落点（B 类） | 日志 |
|---|---|---|---|
| **A** | **HTTP 头名 = 秘密**（不透明串 / 手机号形 / `x-<S>` / `:<S>` 伪头） | 文档内已改代理；**原键逐字进 `redaction/log.json` 的 `where` 与 `redaction/review-checklist.md`**；`bundle/analysis/` 同 | 条目存在但 `where` 含原键 + 不可解析 |
| **B** | **URL query 参数名以 `;` / `|` / `~` 分隔**（`?a=1;<S>=2`、`%3B` 编码态）、**参数名含 `%20`** | **`evidence/network.ndjson.url` + `evidence/actions.ndjson.page.url`** | **0 条** |
| **C** | **对象路径的分段名位**：整键不满足不透明判据（CJK / 空格前缀）但内嵌片段是秘密——`配置[<S>]`、`user map[<S>]`、`配置.map.<S>` | **`evidence/body-digests.ndjson` 的 `digest.keys[]` 与 `digest.sample`（T15 原始症状落点）+ `evidence/net-ws.ndjson`** | 0 条（该键） |
| **D** | **内联文本名字位**：`el.dataset['<S>']=1`、`{['<S>']:1}`、模板串 `` `form[${"…<S>…"}]` ``、GraphQL `$<S>` / `user(<S>: 1)`、multipart `Content-ID: <<S>>`、无引号数字起始键 `{sessionMap:{9<S>:{}}}`、无引号括号键 `{<S>[a]:{}}` | **`evidence/net-ws.ndjson`** | 0 条 |
| **E** | **头名代理碰撞**：真实 sha256-8 碰撞对（`K00000061514`/`K00000064653` → `sha256:52d0599c`）两个不同头名 | 文档内**静默合并为一个键**（后写覆盖前写，丢一个头的值） | 两条台账但同一代理名 |

**逐条实测输出（节选，均为 HEAD 构建）**：

```
# B（probe-r2c 生产 run）
semi  Zk9wNb3mQx7V -> LEAK @ ["evidence/actions.ndjson","evidence/network.ndjson"]
pipe  Wm4qRt8yUc2P -> LEAK @ ["evidence/actions.ndjson"]
sp    Vn6bHk2wQz9L -> LEAK @ ["evidence/network.ndjson"]
network.url = https://fixture.local/api/list?z=1;Zk9wNb3mQx7V=2&w=Vn6bHk2wQz9L%20tail=9

# C（probe-r2f 生产 run）
明文落点 = {"Zk9wNb3mQx7V":["evidence/body-digests.ndjson","evidence/net-ws.ndjson"],
            "配置[Zk9wNb3mQx7V]":["evidence/body-digests.ndjson"],
            "user map[Zk9wNb3mQx7V]":["evidence/body-digests.ndjson","evidence/net-ws.ndjson"]}
body-digest.keys = ["配置[Zk9wNb3mQx7V]","配置[Zk9wNb3mQx7V].sid","user map[Zk9wNb3mQx7V]","user map[Zk9wNb3mQx7V].sid"]

# D（probe-r2h 生产 run）
ws.text = Content-Disposition: form-data; name="file"; filename="sha256:6c966b10"
          Content-ID: <Zk9wNb3mQx7V>
ws.text = el.dataset['Zk9wNb3mQx7V']=1; query Q($Zk9wNb3mQx7V: String){x}

# A（probe-log 生产 run 日志）
[3] netHeader KEY-OPAQUE where=evidence/network.ndjson#/rows/0/headers/Yy3mNb8wQz6P  resolvable=false
[3b] where 亦出现在 redaction/review-checklist.md（无 evidence 锚段落）
```

**机制（亲手读源 + 实测确认）**：
- `redactUrlString` 只按 `&` 切分 query（`query.slice(1).split('&')`），`;`/`|`/`~` 分隔项整体落进前一项的**值区**，名字位判定永不触达；
- `dynamicKeyRule`（对象路径）**没有**分段支——分段判据只活在 `keyNameRule`（名字位/文本路径）；JSON 可解析时对象路径接管，含 CJK/空格前缀的整键不满足 `isOpaqueKey` 即放行；
- `scanPairsLayer` 的键位正则族只认 `"k":`、`'k':`、`[{,] k:`、`name="…"`、`k=v`（`[?&\s;]` 前置）、HTML 裸属性名——不认 `dataset['k']`、`{['k']:}`、模板串、GraphQL 名、`Content-ID:`；
- 头名分支 `renameKey(k, 'netHeader', file, pointer + '/' + k…)` 把**原键**拼进 `where`，再经 `renameKey → recordKeyRename` 写进日志；同分支的 `delete obj[k]; obj[nk] = v` 无碰撞检查。

**为什么是 BLOCK 而非「授权矩阵外」**：四类均属用户本轮点名的「名字位」家族（URL 参数名 / 头名 / 字段名 / 文本名位）的**覆盖不全**，不是新增需求；C 类更直接命中 T15 原始症状落点（`digest.keys[]` / `digest.sample`）；A 类直接把原键写进补丁自己声称「零原键」的日志。PROGRESS §1.6 声称「无未处理 S0；S1 项为零」，与实测不符（见 R12）。

### 2b. 未成功（修复有效，如实登记）

`a[b][c][<S>]`、`items[0][<S>]`（URL 名位整键/分段代理）；点分/下划线**且整键满足不透明**（`data.sessionMap.<S>`、`sessionMap_<S>`）；`+` 混入名；重复整键参数名（`&` 与 `;` 前的整键）；无 `=` 整项；大小写变形；`a13911112222b`；121 字符双引号文本键；`9<S>` **带引号**键；`配置[<S>]` 作 **URL 参数名**（名字位分段支生效）；`data-*`/`aria-*` 属性名；`filename="…"`（被 `name=` 正则子串顺带覆盖）；HTML 单引号/带空格属性名；`<div class href id data-role aria-label role>` 对照；cookie 名位；`set-cookie` 属性名；NDJSON 键位；引号括号键 `"[<S>][a]"`；`{"items[0][<S>]":{}}`；JSON5 无引号字母键；数组内 map 键（对象/串内/声明式）；2–7 层序列化；`令牌<S>`（URL 名位/对象路径对照，见下）；安全参数名 `id/page/q/keyword/sort/order`；常见头名 13/13；字段名 12/12。

**边界型残余（非本轮引入，部分已登记）**：`令牌<S>`（CJK 前缀）作对象路径根级键 LEAK（`isOpaqueKey` 显式排除 CJK，schema 已登记）；8 层及以上序列化 LEAK（`DEEP_SCAN_MAX=6`，已登记）；无名位语义的值位自由文本（HTML/JS/CSS 内不透明串）LEAK（值形态兜底为既定覆盖面）；URL fragment 内参数（`#a=1&<S>=2`）LEAK；URL path 段不透明串 LEAK（值位、仅值形态兜底）；query 值内嵌 URL 的参数名（含双重编码）LEAK。

---

## R3. structural / user-data 边界与语义键误伤 — **PASS**

- **struct 文档**：顶层键 + tree 节点键（`format/v/capturedAt/url/title/viewport/guardrails/legend/tree/landmarks/dialogOpen/frames/meta/tag/path/kids/name/value/visited/nodes/…`）**零缺失**；`jsessionid` 的**值**按 KR12 正常脱敏（预期行为，非结构改写）。
- **六清单/index/evidence 行外壳键**：`v/kind/schema/runId/generatedAt/rawCompletedAt/pages/flows/endpoints/ws/summary/correlation/forward/reverse/chains/groups/params/index/redaction/coverage` 零缺失；**无一条日志 `where` 落在结构键本身**——严格复扫（`probe-r3b.js`）仅两条指向 `#/rows/0/digest/sample/…` 与 `#/endpoints/0/paramKeys/0/key`，二者都是**内容副本内的用户数据区**（digest.sample = 内容副本、paramKeys[].key = 键名以值形态存放处，补丁明列的落点 ⑥），非 schema 结构键；**代理名作对象键注入七清单 JSON 的实例 = 0**。
- **语义键零误伤（对照）**：URL 参数名 `id/page/pageSize/q/keyword/sort/order` 全保留；`user[name]`/`filter[status]` 保留；头名 13/13 保留（`content-type`/`accept-language`/`user-agent`/`x-request-id`/`traceparent`/`etag`/`referer`/`origin`…）；HTML `class/href/id/data-role/aria-label/role` 保留；表单字段名 12/12 保留（`username/orderId/userName/email/phone/qty/csrfmiddlewaretoken`…）；`_csrfToken` 只按值规则处理其**值**（正确）。
- **安全映射键**：`regionsMap.beijing/shanghai`、`profile.{type,value}`、`deviceMap`、`metrics`、`dateIndex` 保留。

---

## R4. 过度改写反向风险量化 — **NOTE（可接受；与已登记口径一致）**

自造典型业务响应（uuid 型 id、订单号、订单号键控、日期、中文键、手机号/邮箱值、deviceMap/sessionMap/tokenMap、`t-1001`、`8f3a1b2c`、`abcDEF123456`、`rows_2026_09_17`）：

- **总键名 68，被改名 8 = 11.8%**；被改名者 = `device-8f3a1b`、`device-9c2d4e`、`device-7b1c3d`、`abcDEF123456`、`sectoken1234`、`rows_2026_09_17`（`isOpaqueKey` 误伤，已登记）+ `sessionMap.sess-abc123`、`tokenMap.tok-xyz789`（凭证容器作用域，**正确**）。
- 值位：手机号 `139****1111`、邮箱 `z***@example.com`（正确）。
- 语义键全保留：`id`/`orderId`/`skuId`/`createdAt`/`pageNum`/`deviceMap`/`regionsMap`。

**裁定：可接受（NOTE）**——误伤仅落在键名表示、不动值与结构、`valueFp` 保留同键关联；schema 追记⑤ 与 `isOpaqueKey` 注释均已如实登记（其 67 键/9 = 13.4% 与我的 68 键/8 = 11.8% 同量级；其精确样本我无法逐字复现，但量级与机制一致）。**不影响 T17 放行**，建议读档口径随文档写明。

---

## R5. 碰撞安全 — **对象路径 PASS；名字位失败（BLOCK-E）**

- **真实 sha256-8 碰撞对**（本机独立生日攻击复算）：`K58387`/`K183074` → `sha256:c61f451b`（第二次复算得 `K00000061514`/`K00000064653` → `sha256:52d0599c`）。
- **对象路径（`renameDynamicKeysOf`）PASS**：同对象碰撞 → **抛错**（`redaction: dynamic key surrogate collision（fail closed…）`）、错误信息**不含原键**、对象**逐字节不变**、台账 0 条；植入既有兄弟代理名同样 fail closed。
- **名字位（头名）FAIL**：同一 `headers` 对象内两个不同头名（真实碰撞对）→ **不抛错**，第二个覆盖第一个（`{"headers":{"sha256:52d0599c":"v2"}}`，`v1` 丢失）；植入既有代理名同样静默合并。**违反 schema 追记②明文的「不同原键经碰撞检测绝不静默合并（同对象代理名冲突 → fail closed）」**。文本名位/URL 名位碰撞不产生合并（同名字符串并列），但同样无检测。
- 跨对象同代理（数组两个元素）：无检测（上一轮已登记的 2^-32 边界）。

---

## R6. 表示与 provenance — **名字位 FAIL（BLOCK-A + NOTE-1/2）**

- **确定性 / 不合并 / 同键同代理**：PASS——同键跨位置（URL 名位、串内对象、字段名、头名）产出同一指纹代理；不同键不同代理；`valueFp` 恒为**原键指纹**（逐条核对：`valueFp === 'sha256:'+fp8(原键)` 4/4 相等）；name 位（`fields[].name`、`paramKeys[].key`）命中 `where` = **位置指针**（`…/fields/0/name`、`…/paramKeys/0/key`），**可解析、不含原键**（这两处是全批名字位里唯二正确的）。
- **头名位 FAIL**：`where = evidence/network.ndjson#/rows/0/headers/<原键>` —— **原键逐字入日志**（`redaction/log.json`）并二次落地 `redaction/review-checklist.md`；`resolveRedactionWhere` 返回 undefined。违反补丁自身测试注释「日志任何位置不含原键」与 schema 追记⑧「日志含脱敏后键段且可回查、不含原键」。**根因**：`src/organize/redaction.ts:940` 的 `renameKey(k, 'netHeader', file, pointer + '/' + k…, …)` 传的是**原键**（改名尚未应用），而 `renameKey` 把 `file+'#'+pointer` 记入 `where`。
- **文本/URL 名位 `where` 形态退化（NOTE-1）**：`redaction.ts:681/688/694/790/803` 以 `renameKey(k, medium, where, where, …)` 调用（把 `where` 同时当 file 与 pointer）→ 产出 `file#pointer#file#pointer` 双 `#` 形态，`resolveRedactionWhere` 一律 undefined。生产实测：A 组 E2E `where` **12 条中 6 条不可解析**；R2 生产 run **9 条中 7 条不可解析**。
- **bare 串内键改名（NOTE-2）**：生产 run（WS 帧裸转义体 `{\"sessionMap\":{\"<S>\":{…}}}`）零明文、代理在位，但唯一命中条目的 `where`（`…/payload/text/sessionMap/<代理>`）**不可解析**——`resolveRedactionWhere` 对 bare 形态的串内下钻实测失败（同一函数对 literal 形态成功）。文档④ 声称「支持 literal/bare/percent 三形态下钻」，实测 bare 串内下钻不成立。

---

## R7. 递归边界 10 项 — **9/10 PASS（1 项为已登记边界）**

| 项 | 结果 | 证据 |
|---|---|---|
| ① 第一层 map 键（串内 JSON） | **PASS** | `{"sessionMap":{"sha256:84a7f0bb":{}}}` |
| ② 三层对象嵌套 | **PASS** | `{"a":{"b":{"sessionMap":{"sha256:84a7f0bb":{}}}}}` |
| ③ 声明式入口（digest.sample） | **PASS** | 代理在位、零明文 |
| ④ 多层序列化 1–7 层 | **PASS** 1–7；**8 层 LEAK**（`DEEP_SCAN_MAX=6`，schema 已登记） | 逐层实测 |
| ⑤ `digest.keys[]` | **PASS**（扁平/嵌套/根级）；**C 类分段名位 FAIL**（R2-C） | 生产 run |
| ⑥ `digest.sample` | **PASS**（同上）；**C 类 FAIL** | 同源派生 |
| ⑦ safe 键不误伤 | **PASS** | `beijing`/`type` 保留 |
| ⑧ structural 不改写 | **PASS** | struct/七清单 schema 键零缺失 |
| ⑨ 两敏感键并存不合并 | **PASS** | 两代理并存 |
| ⑩ 同键多次稳定 | **PASS** | 同一代理两次出现 |

---

## R8. Negative proof — **仓库 17/17 全杀属实；自设计 6 组 4 杀 2 存活（断言强度缺口）**

**方法**：`repo-mutate2.js` = 仓库 `.scratch/dynkey/mutate2.js` 逐字复制、仅把 `ROOT` 重定向到沙箱；`mutate3.js` = 自设计变异。注入沙箱 `dist/` 与配置副本，逐次写回原字节（脚本内建 `!== orig → exit 4` 校验；y6 另用 sha256 复核）；主仓零触碰。

### 仓库 17 组复跑 → **17/17 KILLED**（失败点与机制对应，与声称一致）

| 组 | 失败点（节选） |
|---|---|
| m1_dynkey_off | 5/7 FAIL，键位全灭（`Zq7xK2mVpR4t` 明文） |
| m2_no_collision_fail | 11/1，碰撞 fail-closed 缺失 |
| m3_no_singlequote | 10/2，单引号对 |
| m4_no_quoted_key_rename | 11/1，截断键位 |
| m5_no_percent | 9/3，编码变体 |
| m6_no_barekey | 10/2，裸 key 头 |
| m7_evidence_no_rename | 11/1，证据包声明式入口 |
| n1_no_scope_inherit | 11/1，作用域继承 |
| n2_no_opaque | 11/1，根级不透明键 |
| n3_no_text_key_rename | 10/2，文本键位 |
| n4_keyname_rule_off | 9/3，名字位中枢 |
| n5_no_dedup_guard | 11/1，幂等护栏 |
| p1_no_url_param_key | 10/2，URL 参数名 |
| p2_no_header_key | 11/1，头名 |
| p3_no_field_name | 11/1，字段名 |
| p4_no_paramkeys_list | 11/1，paramKeys[] |
| p6_keyname_no_segments | 11/1，分段判据 |

**复原验证**：17 次注入后逐次写回并复核相等；复核后再 `npx tsc` 重建，产物与注入前逐文件 sha256 一致（`DIST PRISTINE`）。

### reviewer 自设计 6 组（机制与仓库 17 组不重复）

| 名称 | 机制 | 杀否 | 失败点 / 说明 |
|---|---|---|---|
| `y1_seg_separators_narrow` | 分段分隔符收窄为仅括号（丢掉 `.` / `_`） | **SURVIVED** | 12/12 全绿。**断言缺口**：点分/下划线**且整键满足不透明**的形态由 `isOpaqueKey` 支兜住；只有当整键不满足（CJK 前缀）而片段命中时 `.`/`_` 支才是唯一防线，而 复核锁㉔ 只用括号形态。HEAD 实测 clean（`配置.map.<S>` → 整键代理），注入后 LEAK（`probe-y1b` 逐字节确认改动生效、复原一致） |
| `y2_url_noequals_off` | URL 无 `=` 整项分支关闭 | **KILLED** 11/1 | 复核锁㉓ URL 整键 |
| `y3_text_name_attr_off` | 文本 `name="…"` 名字位改名关闭 | **KILLED** 11/1 | 复核锁㉓ 名字位 |
| `y4_seg_minlen_up` | 分段最小长度 2 → 100 | **KILLED** 11/1 | 复核锁㉔ 分段判据 |
| `y5_keyname_valueform_off` | keyNameRule 的值形态支关闭 | **KILLED** 11/1 | 复核锁㉓ 手机号形名字位 |
| `y6_deep_pointer_uses_orig` | 声明式深递归 `where` 前缀改用原键（第二轮 x6 的语义复现） | **SURVIVED** | 12/12 + 4 文件 64/64 全绿。注入后：`where` 含原键且不可解析、**台账明文**（`…/sessionMap/Zq7xK2mVpR4t/sha256:233562de`）；当前 HEAD 该路径正确（`where` 用脱敏后键段），属**断言强度缺口**（主回归的 where 断言只覆盖首层 `where` 形态，嵌套层未锁）——与第二轮 NOTE-6/NOTE-4 同族，**本轮仍未收口** |

**复原验证**：6 组逐次写回，y6 另以 sha256 复核一致；全部运行后 `npx tsc` 重建产物与清洁基线一致（无 `origKey.replace` / 变异残留）。
**杀率**：自设计 6 组中 4 杀（y2–y5）+ 2 存活（y1/y6，均断言缺口，非活体缺陷）。

---

## R9. 幂等与确定性 — **PASS**

- 同 raw 两轮 `runOrganize`：`analysis/` 全部文件**字节一致**（含代理名）。
- raw **逐字节只读**（前后 tree-hash 相等）。
- 同内存文档二次 `redactDoc` pass：键名逐字节稳定、台账**不增**（2→2）。
- 声明式入口 `redactUserDataKeys` 二次调用：稳定、台账不增。

---

## R10. T15 既有回归 + T15→T16 contract + T16 证据包受影响面 + 自写生产 E2E — **现有断言面 PASS；自写 E2E FAIL（BLOCK-A）**

- 4 个受影响测试文件：`redaction-dynamic-key` **12/12**、`organize-redaction` **14/14**、`redaction-consumer-contract` **2/2**、`organize-evidence` **36/36** = **64/64 PASS**。
- **自写生产 E2E**（`probe-e2e.js`：`runOrganize` + `exportBundle` + `assertEvidenceReachable`，两组 run）：
  - **A 组（补丁声称已覆盖的向量，含头名位）**：① B 类零明文 = **false**（`Yy3mNb8wQz6P` → `redaction/log.json`、`redaction/review-checklist.md`）；② 非真空检查 = false——**该行是我脚本的判据设计问题（非实现缺陷）**：名字位逻辑对「内嵌 map 的整键」按整键指纹代理（`fp('data[sessionMap][<S>]')`），我按「单秘密指纹」搜索故找不到；逐向量代理在位另由 `probe-r1.js`（13/13 in place）与 `probe-e2e-inspect.js`（obj/q2/f1/f4 原形代理在位、q1/f2/f3 编码形代理在位）证实；③ raw 只读 = true；④ 两轮字节一致 = true；⑤ 日志零原值 = **false**；⑥ `where` 全解析 = **false（6/12 不可解析）**；⑦ `assertEvidenceReachable` = **PASS**（其 G 项形态抽查只查 JWT/Bearer/session-param 三类，抓不到本缺陷）；⑧ **`bundle/analysis` 零明文 = false**（同两文件）；⑨ rules.json 零原值 = true。
  - **B 组（第三轮新向量）**：在上述之外，`evidence/net-ws.ndjson` 另含 `Kk7dFn3wRt9L`（无引号 multipart 名）明文。
  - **断言可判别性**：A/B 两组同一判据均 FAIL ⇒ 判据非恒真（B 组额外多一类落点）。
- **结论**：现有 12 用例与 64 项受影响断言面**全绿而缺陷可达**——即「回归通过 ≠ 缺陷关闭」，这正是本轮判 BLOCK 的关键：补丁的验证继续停留在「文档内键值是否改代理」，未覆盖「日志/复核清单不得含原键」与「名字位分隔符/内联语法的完整语法面」。

---

## R11. 全量 `npm test` — **386/386 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：**tests 386 / pass 386 / fail 0**（含 `video-budget` 7/7，本轮未见 flake）。`npx tsc -p tsconfig.json --noEmit` EXIT=0。

---

## R12. 文档一致性（上轮 NOTE-1 收口核验）— **部分属实，两处关键声称与实测不符**

| 声称（docs/schema-v0.1.md 2026-09-17 追记 / PROGRESS §1.6） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **12 用例** | `grep -c '^test('` = 12 | **属实** |
| 变异 **17/17 全杀**（`.scratch/dynkey/mutate2.js`） | 沙箱复跑 17/17 KILLED、逐次字节复原 | **属实** |
| **六类名字位**（对象属性名/URL 参数名/头名/{name,value}.name/文本名字位/paramKeys） | 六类入口存在，但 URL 参数名仅 `&` 分隔（`;`/`|`/`~`/`%20` 缺口）、对象属性名无分段支、文本名位缺 dataset/GraphQL/Content-ID/模板串、头名日志含原键 | **不完整（过度声称）** |
| 追记⑧「日志含脱敏后键段且**可回查**、**不含原键**」 | 头名条目 `where` 含原键且不可解析；文本/URL 名字位 `where` 双 `#` 不可解析（生产 12/6、9/7） | **与实现不符（BLOCK-A + NOTE-1）** |
| 追记⑧「B 类全量零明文（含证据包/bundle 外发面）」 | `log.json`/`review-checklist.md`（均在 bundle 内）含原键明文 | **与实现不符** |
| 追记④「`resolveRedactionWhere` 支持 literal/bare/percent 三形态下钻」 | literal ✔、percent（整串命中）✔、**bare 串内下钻实测 undefined** | **部分不成立** |
| 追记⑤ 过度改写「67 键改名 9 = 13.4%」 | 我自造样本 68 键/8 = 11.8%（同量级、同机制） | **可采信（不能逐字复现其样本）** |
| PROGRESS §1.6「无未处理 S0；**S1 项为零**」分类表 | 本轮 4 组新 B 类明文（同属 S0 家族） | **不成立，需重开分诊** |
| 测试头注释引用 `PROGRESS §1.6` / 「schema 2026-09-17 末条追记」 | §1.6 存在、追记确为文档末条 | **无悬空引用（上轮 NOTE-1 已修）** |
| PROGRESS §1.6 标题「三轮复审收口」 vs 表格「三轮复审待收」 | 自查文本轻微自相矛盾 | **NOTE（无实质影响）** |

---

## 绕过尝试清单（含未成功者，全量如实）

**成功（B 类明文 / 明文日志 → BLOCK）**
1. HTTP 头名 = 不透明串（`headers:{<S>:'v'}`）→ 原键入 `log.json` + `review-checklist.md`
2. HTTP 头名 = 手机号形（`13911112222`）→ 同上
3. 前缀头名 `x-<S>` → 同上
4. HTTP/2 伪头名 `:<S>`（`:authority` 并列）→ 同上
5. URL 参数名 `;` 分隔（`?a=1;<S>=2`）、`%3B` 编码态
6. URL 参数名 `;` 分隔后的重复出现（`?<S>=1;<S>=2`，首项改名、次项明文）
7. URL 参数名 `|` / `~` 分隔
8. URL 参数名含 `%20`（`?<S>%20tail=9`）
9. 对象路径分段名位（CJK 前缀 `配置[<S>]`、空格前缀 `user map[<S>]`、CJK 点分 `配置.map.<S>`）→ `digest.keys[]`/`digest.sample` + net-ws
10. 文本名位 `Content-ID: <<S>>`
11. JS `el.dataset['<S>']=1`
12. JS 计算属性名 `{['<S>']:1}`
13. 模板字符串插值内的名位 `` `form[${"…<S>…"}]` ``
14. GraphQL 变量名 `$<S>` / 参数名 `user(<S>: 1)`
15. 无引号数字起始键 `{sessionMap:{9<S>:{}}}`（文本路径）
16. 无引号括号键 `{<S>[a]:{}}` / `{a[<S>]:{}}`（文本路径）
17. 内嵌 URL（query 值里明文/百分号编码的 URL）的参数名
18. URL fragment 内参数名（`#a=1&<S>=2`）
19. 头名真实 sha256-8 碰撞 → 静默合并（BLOCK-E）

**未成功（修复有效）**：见 R2b 全清单（约 45 项），要点：`a[b][c][<S>]`、`items[0][<S>]`、点分/下划线整键、`+` 名、`&` 重复、无 `=` 整项、大小写、`a13911112222b`、121 字符引号键、引号括号键、`data-*`/`aria-*`、HTML 单引号/空格属性名、`filename="…"`、cookie 名、set-cookie 属性、NDJSON 键、数组内 map 键、1–7 层序列化、安全名位对照全保留。

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | A | **头名位命中把原键逐字写入 `redaction/log.json` 与 `redaction/review-checklist.md`**（B 类交付件 + bundle 副本），`where` 不可解析——违反补丁自身「日志不含原键」不变量 | **是**（B 类明文，同一 T15 红线） |
| **BLOCK** | B | **URL query 参数名仅按 `&` 切分**：`;`/`|`/`~` 分隔、`%20` 混入名 → `evidence/network.ndjson` / `actions.ndjson` 明文、日志 0 条 | **是**（名字位类覆盖不全，生产可达） |
| **BLOCK** | C | **对象路径无分段支**：整键不满足不透明判据而内嵌片段为秘密（CJK/空格前缀）→ `digest.keys[]` / `digest.sample` / net-ws 明文——**T15 原始症状落点复现** | **是** |
| **BLOCK** | D | **内联文本名字位语法面缺口**：`el.dataset[...]`、`{['…']:1}`、模板串、GraphQL 名、`Content-ID:`、无引号数字/括号键 → net-ws 明文 | **是** |
| **BLOCK** | E | **头名代理碰撞不 fail closed**：同对象两不同头名（真实 sha256-8 碰撞）静默合并、丢一个头的值——违反 schema 追记②「同对象绝不静默合并」 | **是**（不变量破坏；概率 2^-32 但已构造实胜） |
| NOTE | 1 | 文本/URL 名字位 `where` 双 `#` 形态退化 → `resolveRedactionWhere` 不可解析（生产 12/6、9/7）；无明文 | 否，但**应随 BLOCK 收口一并修**（契约⑧「可回查」） |
| NOTE | 2 | bare 形态串内键改名 `where` 不可解析（文档④「三形态下钻」部分不成立）；literal/percent 正常 | 否，建议同步修 |
| NOTE | 3 | 断言强度缺口（y1/y6 存活）：`.`/`_` 分段形态、嵌套层 `where` 前缀未锁（第二轮 NOTE-4 同族未收口） | 否（不改变当前实现正确性），**建议补锁** |
| NOTE | 4 | 过度改写 11.8%（8/68，UUID/订单号/`abcDEF123456` 类），已登记口径一致 | 否 |
| NOTE | 5 | 值位自由文本不透明串不覆盖（HTML/JS/CSS 内值、URL path 段、fragment）——既定「值形态兜底」覆盖面 | 否（建议读档口径写明） |
| NOTE | 6 | `令牌<S>`（CJK 前缀）对象根级键 LEAK；8 层序列化 LEAK——均已登记边界 | 否 |
| NOTE | 7 | **文档/PROGRESS 声称与实现不符**：追记⑧「日志不含原键、可回查」「B 类全量零明文（含 bundle）」被 A 组证伪；§1.6「无未处理 S0；S1=0」需重开；「六类名字位」为过度声称 | **否（安全无涉）但影响 T17 文档收口**，须随 BLOCK 收口重写 |
| NOTE | 8 | PROGRESS §1.6 标题「三轮复审收口」与表格「三轮复审待收」自相矛盾（文本层面） | 否 |

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（主仓 `src/` `tests/` `config/` `docs/` 与所有受版本控制文件零改动）。
- 全部实验在 `D:/development/dynkey-review3`（HEAD）、`D:/development/dynkey-review3-old`（旧基线）与 `.scratch/dynkey-review3/`（探针、变异、报告）内完成；不变式的实验对象为沙箱 `dist/` 编译产物与配置副本，变异逐次字节级复原。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review3 6e9ad68
git worktree add --detach D:/development/dynkey-review3-old 39c9332
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review3/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review3-old/node_modules','junction')"
(cd D:/development/dynkey-review3 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review3-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review3
node probe-r1.js both        # R1：14 向量旧/新生产对照
node probe-log.js            # BLOCK-A：头名原键入日志 + where 形态
node probe-r2a.js            # BLOCK-A 引擎级最小复现
node probe-r2b.js            # R2：33 组名字位绕过
node probe-r2c.js            # BLOCK-B/D：生产落点取证
node probe-r2d.js            # 分段/量词/形态边界
node probe-r2e.js            # 分段连接符（修正版）
node probe-r2f.js            # BLOCK-C：对象路径分段名位
node probe-r2g.js            # URL 形态矩阵（; | ~ %20 fragment …）
node probe-r2h.js            # BLOCK-B/D：生产补证（手机号/Content-ID/JS）
node probe-r2i.js            # CSS/HTML/JS 名位与值位对照
node probe-r3r7.js           # R3/R4/R5/R6/R7/R9 汇总
node probe-r4b.js            # R4 误伤矩阵
node probe-r5c.js            # BLOCK-E：头名碰撞（真实碰撞对）
node probe-r6b.js            # NOTE-2：bare 串内下钻
node probe-r7b.js            # R7 递归边界 10 项（修正版）
node probe-e2e.js            # R10：自写生产 E2E（A/B 两组）
node probe-e2e-inspect.js    # R10：代理表示与落点回读
node probe-r12.js            # R12：文档一致性 + where 三形态
node probe-r12b.js           # R12：三形态下钻（literal/bare/percent）
node repo-mutate2.js verify  # 沙箱内 12 用例基线（应 12/0）
node repo-mutate2.js all     # 仓库 17 组复跑（应 17/17 KILLED）
node mutate3.js all          # reviewer 自设计变异（y1/y6 预期 SURVIVED）
node mutate3.js verify       # 基线复核
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A…E；其中 A/B/C/D 为 B 类明文，E 为不变量破坏；NOTE-1…8 附属）。
