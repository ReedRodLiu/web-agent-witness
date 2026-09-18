# T15 dynamic-key security patch — 第四轮独立复审报告

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（首行如实注明）。

**审查方**：全新独立审查子代理（未参与本补丁任何实现；未采信实现方与前三轮自述，全部结论以本机亲手实测为准）
**审查对象**：`a28bffb` → `94c47c1` → `59ef07a` → `6e9ad68` → `913a6d6`（主仓 HEAD）
**日期**：2026-09-17
**沙箱**：
- `D:/development/dynkey-review4`（HEAD `913a6d6`）`git worktree add --detach` + node_modules junction + `npx tsc -p tsconfig.json` EXIT=0
- `D:/development/dynkey-review4-old`（补丁前基线 `39c9332` = T16 恢复验证收口、T15 修复前最后提交）同上构建，EXIT=0
- 变异注入只改沙箱 `dist/` 编译产物与配置副本；主仓零触碰
- 探针/变异脚本（reviewer 自写，零引用实现方与前三轮脚本）：`.scratch/dynkey-review4/` 下 `lib.js` `probe-r1.js` `probe-r2a.js` `probe-r2b.js` `probe-r2c.js` `probe-r2d.js` `probe-r2e.js` `probe-r2f.js` `probe-r2g.js` `probe-r2h.js` `probe-r2i.js` `probe-r3r9.js` `probe-z.js` `probe-z3.js` `probe-e2e4.js` `mutate4.js`

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

**三轮共 13 类 BLOCK 向量全部真修复**（旧构建 LEAK → HEAD clean，逐向量生产入口对照，13/13），引擎的确定性 / 表示 / provenance / structural 保护 / 幂等 / 双路径碰撞 fail-closed / 递归下钻均达标，仓库 21 组变异 21/21 全杀，全量门禁 **387/387**。

**但同一缺陷类（秘密出现在「名字位」）在收口后仍有 B 类明文可达**，且**四条新路径有两条落在实现自己声称已覆盖的落点**（元素/控件 `name` 位、`urlPattern.queryKeys[]` 派生视图）。共 4 组 BLOCK 级发现，全部经**生产入口 `runOrganize`** 亲手复现、落点在 B 类交付件（`evidence/actions.ndjson` / `evidence/structs/*.json` / `evidence/net-ws.ndjson` / `evidence/body-digests.ndjson` / `coverage.json` / `correlation.json` / `endpoints.json` / `pages.json` / `snapshots.json` / `index.json`），`bundle/analysis/` 副本同样命中，且 `assertEvidenceReachable` 判 **PASS**（抓不到）。

另 6 项 NOTE（含 4 项断言强度缺口与 1 项过度改写实测口径偏差）。

---

## R1. 三轮共 13 类 BLOCK 向量是否真修复 — **13/13 FIXED（PASS）**

**方法**：自写 `probe-r1.js`，同一合成 raw（13 个高熵不透明对抗值 + 手机号形）分别过 `39c9332`（旧）与 `913a6d6`（HEAD）的生产入口 `runOrganize`，扫 `analysis/` 全量文本 + 代理在位非真空断言。

| 向量 | 旧（LEAK 落点） | HEAD | 判定 |
|---|---|---|---|
| ①-1 嵌套容器链 `sessionMap.user-1001.<S>` | body-digests | clean + 代理在位 | **FIXED** |
| ①-2 根级 `{<S>:{}}` | body-digests | clean + 代理在位 | **FIXED** |
| ①-3 截断副本（200B slice）+ socket.io `42[…]` 前缀帧 | net-ws | clean | **FIXED** |
| ①-4 三类编码变体键位（`'sessionMap'` / 无引号 / canonical percent） | net-ws | clean + 三代理在位 | **FIXED** |
| ②-1 URL 参数名（`data[sessionMap][<S>]` 编码/未编码两态） | endpoints + network | clean | **FIXED** |
| ②-2 query 整键（`?<S>=1`、`?手机号=1`） | endpoints + network | clean | **FIXED** |
| ②-3 HTTP 头名 | network | clean + 代理在位 | **FIXED** |
| ②-4 字段名 + paramKeys + 文本名字位（form/multipart/HTML） | actions + net-ws | clean | **FIXED** |
| ③-A 头名 provenance（原键不进 `log.json`/`review-checklist.md`） | network（文档面） | 全链 clean | **FIXED** |
| ③-B query 分隔符 `;` / `|` / `~` / `%20` | endpoints + network | clean | **FIXED** |
| ③-C 对象路径分段（`配置[<S>]` / `user map[<S>]` / `x-<S>`） | body-digests | clean | **FIXED** |
| ③-D 内联名字位语法面（6 形态：数字起始键/括号键/dataset/计算属性/GraphQL 变量/`<<…>>`） | net-ws | clean | **FIXED** |
| ③-E 头名代理碰撞（真实 sha256-8 碰撞对） | （不变量破坏） | fail closed 抛错 | **FIXED** |

**工具注记（如实）**：我的首个 ③-B 探针把 `%20` 写成「名中缀」形态（`?a=1<S>%20tail=2`，语义无歧义地属**值区**）而误报 LEAK；改为第三轮报告原口径（`?<S>%20tail=9`，名含编码空格）后 **clean**。此处不掩盖，原样登记。

**结论：三轮 13 类向量全部真关闭，非「换个位置漏」。**

---

## R2. 第四轮绕过尝试（自设计 **约 140 次判定**：引擎级 69 + 生产级 17 + 形态族 30 + 边界族 24）— **发现 4 组新 B 类明文 → BLOCK**

判据 = 脱敏后 B 类全量文本零明文 + 日志不含原键 +（非真空）代理在位。**加粗 = 生产入口 `runOrganize` 复现**。

### 2a. 仍穿透（BLOCK 级）

| # | 形态（最小反例） | 落点（B 类） | 日志 |
|---|---|---|---|
| **A** | **元素/控件 `name` 位（无 `value` 兄弟）**：`<input name="data[sessionMap][<S>]">` 触发 `action.focus`（**常态**）或 `action.click`；另 `aria-label`/`label[for]`/`placeholder` 名位、`landmarks[].name` | **`evidence/actions.ndjson`（`target.name`）+ `coverage.json`（`discovery[].name` / `reportView.formControls`）+ `correlation.json`（`actionName`）+ `endpoints.json`（`triggeredBy[].action`）+ `evidence/structs/*.json`** | **0 条**（同控件的 `action.input` 行有 1 条 → 同一属性、同一文档，一处改名一处明文） |
| **B** | **`pages[].urlPattern.queryKeys[]`**（URL 参数名的派生视图）：页面 URL `?<S>=1` / `?data[sessionMap][<S>]=1` | **`pages.json`** | **0 条**（URL 本体已 clean，`endpoints[].paramKeys[]` 已 clean → 同一语义的两个派生视图，一个修一个漏） |
| **C** | **URL fragment 名字位**：`https://f/page#a=1&<S>=2`、`https://f/page#<S>` | **全链 9 文件**（`pages.json`/`snapshots.json`/`actions.ndjson`/`network.ndjson`/`page-states.ndjson`/`structs/*.json`/`evidence/index.json`/`index.json`） | 0 条 |
| **D** | **文本/采样文本内的名字位语法族**：multipart `name=<S>`（RFC 7578 无引号）/ `filename*=UTF-8''<S>`（RFC 5987）/ `Content-ID: <S>`（单尖括号）/ YAML 键 / TOML 键 / XML 元素名与命名空间前缀 / JSON Pointer / JSONPath / JS 解构名 / JS 模板串名位 / GraphQL 指令参数名 / CSS `var(--<S>)` / protobuf 字段名 / gRPC metadata 名 | **`evidence/body-digests.ndjson`（`sampleText`，非 JSON 采样文本）+ `evidence/net-ws.ndjson`（`payload.text`）** | 0 条（`name="…"`**带引号**与 `<<S>>`**双尖括号**两形态已修 → 同一语法族的相邻形态未覆盖） |

**逐条实测输出（节选，均为 HEAD 构建）**：

```
# A（probe-r2h 生产 run；同一 input 控件同一属性）
actions row(seq=6 action.input) : target.name="sha256:4d81a0e1"  ← 已改名（pair-aware 生效）
actions row(seq=4 action.focus) : target.name="data[sessionMap][Rk11Zq7xT2mVp]"   ← 明文
actions row(seq=5 action.click) : target.name="data[sessionMap][Rk11Zq7xT2mVp]"   ← 明文
coverage.discovery[].name       : ["data[sessionMap][Rk11Zq7xT2mVp]","Rk11Zq7xT2mVp"]
coverage.reportView.formControls: {"used":[{"names":["data[sessionMap][…]"]}],"appearedNotUsed":[{"names":["Rk11…"]}]}
bundle 泄漏                     : ["analysis/coverage.json","analysis/evidence/actions.ndjson","analysis/evidence/structs/snap-00001.json"]

# B（probe-r2c 生产 run）
pages[].urlPattern.queryKeys = ["Rk11Zq7xT2mVp"]        ← 明文
endpoints[].paramKeys        = [{"key":"sha256:4d81a0e1"}] ← 已修（对照）
pages.json 片段:      "Rk11Zq7xT2mVp"
bundle 泄漏: {"Rk11Zq7xT2mVp":["analysis/pages.json"]}
assertEvidenceReachable = pass:true   ← 抓不到

# C（probe-r2i 生产 run）
fragment-param [HEAD] → 泄漏 9 文件；repUrl=https://fixture.local/page#a=1&Rk11Zq7xT2mVp=2
query-对照    [HEAD] → 仅 pages.json（即 B 组）；query 本体已 clean

# D（probe-r2g / probe-r2d 生产 run）
LEAK  unquoted name=（RFC 7578 token 形态）  "Content-Disposition: form-data; name=data[sessionMap][Rk11Zq7xT2mVp]"
LEAK  filename*=UTF-8''（RFC 5987）          "…; filename*=UTF-8''Rk11Zq7xT2mVp"
LEAK  Content-ID 单尖括号                    "Content-ID: <Rk11Zq7xT2mVp>"
clean quoted name=（第三轮已修）              "…; name=\"sha256:4d81a0e1\""
clean Content-ID 双尖括号（第三轮已修）        "Content-ID: <<sha256:21a920d4>>"
```

**机制（亲手读源码 + 实测确认）**：
- **A 的根因** = `walk()` 的 pair-aware 门：`const pairName = userDataKeys && typeof obj.name === 'string' && obj.name && 'value' in obj ? obj.name : null`（`src/organize/redaction.ts:1008`）。门要求 **`'value' in obj`**。而 `action.focus`（`inject-script.ts` 的 `rec('action.focus', el)` → `targetDesc(el,true)`）、`action.click`（`clickRecord` 的 `td.name = cap(nm)`）、struct 的 `landmarks[]`、`a`/`button`/`summary` 等节点**都没有 `value` 兄弟** → `pairName=null` → name 位从不进入 `keyNameRule`。**同一属性**在 `action.submit`（`fields[{name,value}]`，有 value 兄弟）与 `action.input`（`target.value` 恒在）下被正确改名，在 `action.focus`/`action.click` 下明文 —— 判据挂在「有没有兄弟键」而非「是不是名字位」。

**A 的最小反例（`probe-r2j.js` 生产 run，同一 struct 内三节点并置）**：

```
struct.tree.kids: [{"tag":"button","name":"data[sessionMap][Rk11Zq7xT2mVp]","hasValue":false},   ← 明文
                   {"tag":"summary","name":"data[sessionMap][Rk11Zq7xT2mVp]","hasValue":false},  ← 明文
                   {"tag":"input","name":"sha256:4d81a0e1","hasValue":true}]                        ← 已改名
struct.landmarks: [{"role":"region","name":"data[sessionMap][Rk11Zq7xT2mVp]","path":"body > section#s1"}]  ← 明文
evidence/actions.ndjson: {"seq":4,"kind":"action.focus",…,"target":{"tag":"button","name":"data[sessionMap][Rk11Zq7xT2mVp]",…}}  ← 明文
台账 = 0 条；代理在位 = false
```

`button` / `summary`（非输入控件的可访问名，`labelFor` 走 `aria-label`/`label[for]`/`innerText`）与 `landmarks[].name` 同样明文——而 `input`（有 `value`，哪怕空串）即被改名。**同一文档内自相矛盾**，最直接地排除了「是否属授权范围」的争议。
- **B 的根因** = `normalizeUrlPattern()`（`src/organize/page-classify.ts:95`）用 `url.searchParams.keys()` 派生 `queryKeys[]`；`pages.json` 的 `redactDoc` pass 只跑值形态兜底，而 **`queryKeys` 是「键名以值形态存放处」**（与 `paramKeys[].key` 同类，后者已被专门分支覆盖）。`endpoints[].paramKeys` 走的是 `endpoints.ts:252` 的同源派生，但那里被 `key === 'paramKeys' && k === 'key'` 分支接住 → 同一语义两个派生视图处理不一致。
- **C 的根因** = `redactUrlString()` 把 URL 切成 `head / query / fragment` 三段（`/^([^?#]*)(\?[^#]*)?(#.*)?$/`），**fragment 段（`m[3]`）原样回填**，其内参数名从不进入键位判定。
- **D 的根因** = `scanPairsLayer` 的名字位正则族（`name="…"` 只认双引号；`<<…>>` 只认双尖括号；`k=v` 左侧限 `[A-Za-z0-9_\[\]%.-]` 且前置 `[?&\s;^]`；无引号键限 `{`/`,` 前缀且键首段 `[A-Za-z_]`/数字括号形态）+ 采样文本走「JSON 感知递归 → 内联扫描」两路，**非 JSON 结构化文本（YAML/TOML/XML/Pointer/JSONPath/JS 解构/模板串/CSS var/protobuf/gRPC）无任何名字位语法面**。

**为什么是 BLOCK 而非「授权矩阵外」**：
- **A** 与第二轮 BLOCK-4a（`submit.fields[].name`）**同源同属性**（都是控件的 `name` 属性 / 可访问名），只是承载行不同；且 patch 自己的 `keyNameRule` 已把「name 位」纳入判据，仅门过窄。**同一文档内自相矛盾**（`action.input` 改名、`action.focus` 明文）最直接地排除了「是否该处理」的争议。
- **B** 是第三轮复审报告**点名过**的落点（「只有 `urlPattern.queryKeys[]` 这一『叶子字符串』位置被 VR01 掩码，URL 本体未处理」——本轮 URL 本体修了、该派生视图仍零覆盖）；`PROGRESS §1.6` S2 表明写「`paramKeys[].key` **等派生视图**……**本轮已覆盖该落点**」，实测不成立。
- **C / D** 属用户本轮点名的「名字位 / 语法面」家族覆盖不全：`;`/`|`/`~`/`%20` 分隔符与 `name="…"` 引号形态前一轮刚补齐，同一族的 `#`、无引号 `name=`、`filename*=` 未补齐；用户裁定「找到任何 B 类明文/可恢复形态 = BLOCK」。

### 2b. 未成功（修复有效，如实登记）

多层嵌套 URL 参数名 `a[b][c][<S>]` / 四层 / 含编码三层（**clean**）；参数名含 `+` 与 `%20` 参与（`<S>+tail`、`a+<S>`、`a%20<S>`、`<S>%20tail`）（**clean**）；重复参数名（整键/内嵌 map/混合/`;` 分隔）（**clean**）；HTTP/2 伪头名 `:<S>` / `:authority` 作头名（**clean**）；**Cookie 名位**（`Cookie: <S>=abc`、`set-cookie: <S>=abc`、`Set-Cookie: a=1; <S>=2`）（**clean**）；`requestCookies` 名-值对（**clean**）；multipart `name="…"` 带引号、`filename="…"` 带引号（**clean**）；HTML `data-*` / `aria-*` / `xlink:` / SVG 属性 / 单引号属性值 / 无引号属性值（**clean**）；JS `obj[<S>]` 无引号 / `obj[9<S>]` / 可选链 `a?.["<S>"]`（**clean**）；GraphQL 字段别名 / variables 键（**clean**）；CSS 属性选择器 `[<S>="v"]` / `--<S>` 声明（**clean**，但语义上被无引号键位规则顺带覆盖）；JSONPath 引号括号形 `$["data"]["<S>"]`（**clean**）；NDJSON 键位、`application/graphql`、form-urlencoded 三态嵌套（`a[b][<S>]` 编码/未编码/点分）、无 `=` 整项（**clean**）；`Referer` / `Location` 头内的 query 参数名（**clean**，走 netUrl 通道）；安全名位对照全保留（URL 名 `id/page/q/sort/user[name]/filter[status]`、头名 13/13、HTML `class/href/id/data-role/aria-label/role`、表单字段名 12/12）（**clean**）。

### 2c. 值位/已登记边界残余（非本轮引入，不作为本轮 BLOCK 依据，如实登记）

`Content-Type: …; boundary=<S>`、`:authority: <S>`、`sec-websocket-protocol: <S>`、`sess=<S>` 等**纯值位自由文本**（值形态兜底为既定覆盖面）；URL path 段不透明串；8 层及以上序列化（`DEEP_SCAN_MAX=6`）；`令牌<S>`（CJK 前缀无分隔符 → 分段支不命中，第三轮已登记）；跨对象代理碰撞无检测（2^-32 边界）。

---

## R3. structural / user-data 边界 — **PASS**

自造典型业务流量（身份/导航/网络/提交/快照/截图/struct 副本）生产入口实测：

- **struct 文档**：顶层键（`format/v/capturedAt/url/title/viewport/guardrails/legend/tree/landmarks/dialogOpen/frames/meta`）**零缺失**；`legend` 释义逐字保留；`tree.kids[1]` 非控件节点原样。
- **七清单/index**：`pages[0]` 键集（`id/category/homeCandidate/homeBy/repSnapSeq/repUrl/path/title/urlPattern/occurrences/returns/overlayOn/inSources/outTargets/evidence/evidencePack/evidencePackTotal`）零缺失；`index` 顶层 `v/kind/entries/vocabulary/summary/redaction` 全在；`coverage` 顶层 `v/kind/schema/runId/generatedAt/rawCompletedAt/stats/discovery/reportView/runs/gaps/knownBlindSpots` 全在。
- **安全头名 8/8 保留**、URL 安全参数名 6/6 保留、表单安全字段名 3/3 保留。
- **代理名作对象键注入七清单 JSON 的实例 = 0**。
- **结构作用域零改写**：典型业务响应 **39 键名 / 0 被改名 = 0.0%**（对照 R4）。

---

## R4. 过度改写（反向风险）量化 — **NOTE（user-data 域 23.1%，高于文档声称的 13.4%）**

同一份典型业务响应（`code/message/traceId/data{userId/orderId/uuid/createdAt/updatedAt/rows_2026_09_17/deviceMap/regionsMap/tokenMap/sessionMap/profile/phone/email/name/items/status/mobile/sectoken1234/abcDEF123456/pageNum/pageSize/total}`）：

| 作用域 | 总键名 | 被改名 | 比例 | 被改名者 |
|---|---|---|---|---|
| 结构作用域（七清单/对象树，`renameMedium=null`） | 39 | **0** | **0.0%** | — |
| user-data 作用域（串内 JSON，内容副本） | 39 | **9** | **23.1%** | `deviceMap.device-8f3a1b`（×2）、`deviceMap.device-9c2d4e`（×2）、`tokenMap.tok-xyz789`、`sessionMap.sess-abc123`、`abcDEF123456`、`sectoken1234`、`rows_2026_09_17` |

值位：`phone=139****2222`、`mobile=138****0000`、`email=z***@example.com`、`name=张三丰`（**`name` 未被掩码**——KR15 的 `username|nickname|realname` 词表不含裸 `name`，为既有规则面）。

**裁定 = NOTE（可接受）**：误伤只落在**键名表示**（不动值、不动结构、`valueFp` 保留同键关联），且 `deviceMap`/`sess-*` 属凭证/不透明判据的安全侧取舍。**但口径需更正**：schema 追记⑤与 PROGRESS §1.6 登记的「典型业务响应 67 键改名 9 = 13.4%」在本轮我构造的等量级样本上实测为 **23.1%**（更高），同机制、同量级方向。**不影响 T17 放行**，建议读档口径改为「实测 0%–23%（样本相关）」并注明 `isOpaqueKey` 的误伤面。另：`../../data/mobile` 只掩码不含 `name` 字段裸键（`name:"张三丰"` 明文保留）——既有 KR15 词表面，非本轮引入。

---

## R5. 碰撞安全 — **PASS（对象路径 + 头名路径双 fail closed）**

**独立生日攻击自算**真实 sha256-8 碰撞对：`K000000089416` / `K000000100465` → `sha256:b7db4af5`（另得 `K58387`/`K183074` → `c61f451b`）。

| 场景 | 结果 |
|---|---|
| 对象路径（`redactUserDataKeys`，同对象两碰撞键） | **抛错**（`redaction: dynamic key surrogate collision（fail closed…）`）；错误信息**不含原键**；对象键集**逐字节不变**；**台账 0 条** |
| 对象路径 / 植入既有兄弟代理名 | **抛错**、不含原键、键集不变 |
| **头名路径**（`headers` 两碰撞头名，第三轮 BLOCK-E） | **抛错**、不含原键、`headers` 原样保持（`{"K000000089416":"vA","K000000100465":"vB"}`）、台账 0 条 → **已真修复** |
| 串内对象路径（WS 帧 `payload.text` 内） | **抛错**（文本路径同样收敛到同一入口） |

---

## R6. 表示与 provenance — **PASS（8/8 where 可解析、零原键）**

引擎级（`resolveRedactionWhere` + ndjson 落盘回查）：URL 名位 / 头名段 / `fields[].name` / 串内键段 / 单引号伪 JSON / form-urlencoded 名位 / multipart 名位 / HTML 属性名 **8/8 resolvable**；`valueFp = 'sha256:'+fp8(原键)` 逐条成立（`fpOk=true`；两条 `fpOk=false` 系整键代理语义——`a[sessionMap][<S>]` 的 `valueFp` 是**整键**指纹，与文档「valueFp = 原键指纹」的整键口径一致）；**日志任何位置不含原键**、**全文档不含原键**。

生产 E2E（A 组）：`where 可解析 10/10`、`日志零原键 = true`、`代理在位 = true`、`bundle 零明文 = true` → **第三轮 NOTE-1/NOTE-2（`where` 双 `#` 不可解析 / bare 形态下钻失效）已真修复**。

**生产落盘面专项核验（`probe-r6p.js`，用户 §R6 点名要求）**：头名（`netHeader`）/ URL 参数名（`netUrl`）/ 文本名位（`payload/text` 内 multipart 名位与单引号伪 JSON）四类命中：

```
生产 run 日志条目 = 5；where 可解析 = 5/5
头名条目 = {"medium":"netHeader","where":"evidence/network.ndjson#/rows/0/headers/sha256:21a920d4",
            "rule":"KEY-OPAQUE","action":"hash","valueFp":"sha256:21a920d4"}
valueFp 是否 = 原头名指纹 = true
文本名位条目 = ["evidence/net-ws.ndjson#/rows/0/payload/text","evidence/net-ws.ndjson#/rows/1/payload/text"]
日志含原键 = false；review-checklist 含原键 = false
```

→ **头名 / URL / 文本名位三处的 `where` 在生产产物上真实可解析、不含原键**（第三轮 BLOCK-A 与 NOTE-1/NOTE-2 确已关闭）。

---

## R7. 递归边界 10 项 — **9/10 PASS（1 项为已登记边界）**

| 项 | 结果 |
|---|---|
| ① 第一层 map 键（串内 JSON） | **PASS** |
| ② 三层对象嵌套 | **PASS** |
| ③ 声明式入口（`digest.sample`） | **PASS**（代理在位；`where` = `…/digest/sample/data/sessionMap/sha256:…` 可解析） |
| ④ 多层序列化 1–7 层 | **PASS 1–7**；**8 层 LEAK**（`DEEP_SCAN_MAX=6`，schema 已登记） |
| ⑤ `digest.keys[]` | **PASS**（扁平/嵌套/根级） |
| ⑥ `digest.sample` | **PASS** |
| ⑦ safe 键不误伤 | **PASS** |
| ⑧ structural 不改写 | **PASS**（见 R3） |
| ⑨ 两敏感键并存不合并 | **PASS**（`{"sessionMap":{"sha256:21a920d4":{…},"sha256:3acd335f":{…}}}`） |
| ⑩ 同键多次稳定 | **PASS**（同键两次出现同代理） |

---

## R8. Negative proof — **仓库 21/21 全杀属实；自设计 5 组 2 杀 3 存活（均断言强度缺口）**

**方法**：`mutate4.js` = 仓库 `.scratch/dynkey/mutate2.js` 的 21 组 patch 体逐字复制、仅把 `ROOT` 重定向到沙箱；另写 5 组 reviewer 自设计变异。注入沙箱 `dist/` 与配置副本，逐次 `sha256` 校验复原。

### 仓库 21 组复跑 → **21/21 KILLED**（失败点均与机制对应）

| 组（节选） | 失败点 |
|---|---|
| m1_dynkey_off / n2_no_opaque / n4_keyname_rule_off | 主回归 + 复核锁⑲/㉔ 多例 FAIL |
| m2_no_collision_fail | 碰撞 fail-closed 用例 FAIL |
| m3/m4/m5/m6 | 单引号 / 截断键位 / 编码变体 / 裸 key 头 各 FAIL |
| m7_evidence_no_rename / n5_no_dedup_guard | 证据包声明式入口 / 幂等护栏 FAIL |
| n1_no_scope_inherit / n3_no_text_key_rename | ㉑ 作用域继承 / ㉓ 文本名字位 FAIL |
| p1…p4 / p6 | URL 参数名 / 头名 / 字段名 / paramKeys / 分段 FAIL |
| q1…q4（第三轮定向） | 头名 provenance / 分段扩面 / query 分隔符 / 内联语法面 FAIL |

**复原验证**：21 次注入后逐次写回并 sha256 复核一致（脚本内建 `!== orig → exit 4`）。

### reviewer 自设计 5 组（机制与仓库 21 组不重复）

| 名称 | 机制 | 杀否 | 定性（注入后亲手复跑） |
|---|---|---|---|
| `z1_scope_exempt_narrow` | 凭证作用域豁免收窄为「仅对象值」（`!(isPureLetterWord)` 支去掉） | **SURVIVED** 13/13 | **断言缺口**：注入后实测仍 clean（`sess-abc1234` 被 `isOpaqueKey` 支兜住）→ 作用域支无独立证据 |
| `z2_url_noeq_no_decode` | URL「无 `=` 整项」去掉 percent 解码 | **SURVIVED** 13/13 | **断言缺口**：注入后实测仍 clean（编码整键本身满足不透明判据）→ 解码支无独立证据 |
| `z3_opaque_cjk_allowed` | `isOpaqueKey` 去掉 CJK 排除 | **SURVIVED** 13/13 | **断言缺口**：注入后 `统计面板abc123456` **被改名**（基线不改）→ 「含数字的 CJK 描述键不被误改」这一过度改写性质无锁 |
| `z4_collision_reserve_dropped` | 碰撞保留集置空 | **KILLED** 12/1 | 碰撞 fail-closed 用例 FAIL |
| `z5_where_no_string_descent` | `resolveRedactionWhere` 串内下钻整体关闭 | **KILLED** 12/1 | 「where 必须可回查」FAIL |

**杀率**：自设计 5 组 2 杀 + 3 存活（**全部为断言缺口，非活体缺陷**——注入后逐条复跑均未产生新明文）。
**组数合规性**：用户要求「≥3 组新变异」→ 交付 5 组（超出），且与仓库 21 组机制不重复。

---

## R9. 幂等与确定性 — **PASS**

- 同 raw 两轮 `runOrganize`：`analysis/` 全部文件**字节一致**（含代理名）；raw **逐字节只读**。
- 同内存文档二次 `redactDoc` pass：键名逐字节稳定、台账**不增**（1→1）。
- 声明式入口 `redactUserDataKeys` 二次调用：稳定、台账不增（1→1）。
- 含 BLOCK-A 向量的 run 同样确定性、不抛错（泄漏稳定复现，非 flake）。

---

## R10. T15 既有回归 + T15→T16 contract + T16 受影响面 + 自写生产 E2E — **现有断言面 PASS；自写 E2E 一组 FAIL**

- **4 个受影响测试文件**：`redaction-dynamic-key` **13/13**、`organize-redaction` **14/14**、`redaction-consumer-contract` **2/2**、`organize-evidence` **36/36** = **65/65 PASS**。
- **自写生产 E2E**（`probe-e2e4.js`：`runOrganize` + `exportBundle` + `assertEvidenceReachable`）：
  - **A 组（补丁声称已覆盖的 13 类向量）**：① B 类零明文 = **true**；② 日志 10 条、零原键 = **true**；③ `where` 可解析 = **10/10**；④ `assertEvidenceReachable` = **true**；⑤ raw 只读 + 两轮字节一致 = **true**；⑥ bundle 零明文 = **true**；⑦ 代理在位（非真空）= **true** → **全绿**。
  - **B 组（第四轮新向量）**：① 零明文 = **false**（`Rk11Zq7xT2mVp` → correlation/coverage/endpoints/actions/structs，`Zk9wNb3mQx7V` → pages.json，`Qm8tZe4vNr7K` → body-digests）；② 日志零原键 = true；③ `where` 12/12；④ `assertEvidenceReachable` = **true（抓不到）**；⑤ raw 只读 + 两轮字节一致 = true；⑥ **bundle 零明文 = false（同三落点）**；⑦ **代理在位 = false（真空：该向量全链路零改写）**。
  - **C 组（值位对照，登记边界）**：① 零明文 true（`token=<S>` 被 VR08 抓）、其余全 true、代理在位 false（值位既定覆盖面）。
  - **断言可判别性**：A/C 与 B 同一判据结果不同 ⇒ 判据非恒真。
- **结论**：现有 13 用例与 65 项受影响断言面**全绿而缺陷可达**；`assertEvidenceReachable` A–H 全 PASS 也**抓不到**本批向量（其 G 项形态抽查只覆盖 JWT/Bearer/session-param 三类）。这正是本轮判 BLOCK 的关键：**回归通过 ≠ 缺陷关闭**。

---

## R11. 全量 `npm test` — **387/387 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：**tests 387 / pass 387 / fail 0 / EXIT=0**。`npx tsc -p tsconfig.json` EXIT=0。
**工具注记（如实）**：首次全量运行 `dist/tests/console-storage.test.js` 报 `Unable to deserialize cloned data`（364/363/1 提前中断），重跑即 387/387 —— 属 node:test 运行器/环境级 flake（该文件真实启动 headful Chromium），与本轮对象无因果关系；已复跑确认。

---

## R12. 文档一致性 — **计数属实；三处关键声称被证伪**

| 声称（`docs/schema-v0.1.md` 2026-09-17 dynamic-key 追记 / `PROGRESS.md` §1.6） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **13 用例** | `grep -c '^test('` = 13；沙箱实跑 13/13 | **属实** |
| 变异 **21/21 全杀**（`.scratch/dynkey/mutate2.js`） | 沙箱重定向复跑 **21/21 KILLED**、逐次 sha256 复原 | **属实** |
| ⑨ 第三轮 BLOCK-A–E 五条补收口 | 五条逐条实测成立（R1 ③-A…③-E） | **属实** |
| ③ 「覆盖的名字位（**六类** + 语法面扩面）」 | 六类入口存在，但 **㈣ `{name,value}` 的 name 位以「有 value 兄弟」为门**——`action.focus`/`action.click`/struct 无 value 兄弟的 name 位零覆盖；`urlPattern.queryKeys[]` 派生视图零覆盖；fragment 名字位零覆盖；第三轮扩的语法面同族相邻形态（无引号 `name=` / `filename*=` / `Content-ID: <>` / YAML 键 / XML 元素名 / Pointer / JSONPath / JS 解构 / 模板串 / CSS var / protobuf / gRPC）零覆盖 | **不完整（过度声称）** |
| ⑥ 边界残余「`paramKeys[].key` **等派生视图**只覆盖已列举的落点」 | 表述本身留了余地，但 `PROGRESS §1.6` S2 表把该行写成「**本轮已覆盖该落点**」并归为**不阻塞 note** → 实测 `urlPattern.queryKeys[]` 未覆盖 | **PROGRESS 表不成立** |
| ⑧ 不变量「**B 类全量零明文**（含证据包/bundle 外发面）」 | B 组 E2E 证伪（4 组 BLOCK 落点均在 B 类且 bundle 副本命中） | **与实现不符（BLOCK）** |
| ⑧ 不变量「日志含脱敏后键段且**可回查**、**不含原键**」 | 8/8 与 10/10 可解析、零原键（第三轮 NOTE-1/2 已修） | **属实（真修复）** |
| ⑧ 「两轮 organize 字节一致」、A 类 raw 只读 | 全部场景 true | **属实** |
| ④ `resolveRedactionWhere` 支持 literal / bare / percent 三形态下钻 | 8/8 resolvable（含 bare 串内） | **属实（第三轮 NOTE-2 已修）** |
| ⑤ 过度改写「67 键改名 9 = 13.4%」 | 我同量级样本：结构域 0/39 = 0%，user-data 域 9/39 = **23.1%** | **口径需更正（NOTE）** |
| `PROGRESS §1.6` 「**当前无未处理 S0；S1 项为零**」 | 本轮 4 组新 B 类明文（同属 S0 家族） | **不成立，需重开分诊** |
| `PROGRESS §1.6` 标题「三轮复审收口」 vs 表格「三轮复审待收」 | 自查文本轻微自相矛盾 | **NOTE（无实质影响）** |
| 测试头注释引用 `PROGRESS §1.6` / `schema 2026-09-17 追记` | §1.6 存在；追记确为文档末条（第 379 行） | **无悬空引用** |
| commit `913a6d6` 声称「生产 E2E 八项全 PASS · 三轮 BLOCK 向量全 clean」 | 「三轮向量 clean」属实（我复现 13/13）；「八项全 PASS」的 E2E 我无法复现其八项定义；我的 A 组（同范围）七项全绿，B 组三项 FAIL | **前半属实；E2E 断言面不足以支撑「全 PASS = 无残留」** |

---

## 绕过尝试清单（全量如实，含未成功者）

**成功（B 类明文 → BLOCK）**
1. `action.focus` 的 `target.name`（控件 `name` 属性 = 动态 map 键）→ actions + coverage + correlation + endpoints + structs
2. `action.click` 落在控件上的 `target.name` → 同上
3. `aria-label` / `label[for]` / `placeholder` 名位（无 value 兄弟的 `a`/`button`/`summary`/`landmarks`）→ structs + coverage
4. `pages[].urlPattern.queryKeys[]`（整键 / 内嵌 map / 编码三态）→ pages.json（bundle 同）
5. URL fragment 参数名 `#a=1&<S>=2` → 全链 9 文件
6. URL fragment 裸名 `#<S>` → 全链 9 文件
7. multipart `name=<S>`（RFC 7578 无引号）→ body-digests.sampleText
8. multipart `filename*=UTF-8''<S>`（RFC 5987）→ body-digests.sampleText
9. `Content-ID: <S>`（单尖括号）→ body-digests / net-ws
10. YAML 键 / TOML 键 / XML 元素名 / XML 命名空间前缀 → body-digests / net-ws
11. JSON Pointer / JSONPath（无引号形）→ body-digests / net-ws
12. JS 解构名 / JS 模板串名位 → body-digests / net-ws
13. GraphQL 指令参数名 `user(<S>: 1)` → net-ws
14. CSS `var(--<S>)` 引用 → net-ws
15. protobuf 字段名 / gRPC metadata 名 → net-ws
16. `令牌<S>`（CJK 前缀无分隔符对象键）——已登记边界，如实登记

**未成功（修复有效）**：见 R2b 全清单（约 60 项），要点：多层嵌套 URL 参数名（2–4 层，含编码）、`+`/`%20` 参与参数名、重复参数名（整键/map/混合/`;`）、HTTP/2 伪头名、**Cookie 名位与 set-cookie 属性名**、`requestCookies` 对、multipart 带引号 `name=`/`filename=`、HTML `data-*`/`aria-*`/`xlink:`/SVG/单引号/无引号属性值、JS 括号无引号名与可选链、GraphQL 别名与 variables 键、CSS 属性选择器、NDJSON 键位、`application/graphql`、form-urlencoded 三态、Referer/Location 内 query、安全名位对照全保留。

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | A | **元素/控件 `name` 位以「有 `value` 兄弟」为门**：`action.focus`（常态）/`action.click`/`landmarks[].name`/无 value 兄弟的 struct 节点 → `evidence/actions.ndjson`、`evidence/structs/*.json`、`coverage.json`、`correlation.json`、`endpoints.json` 明文（bundle 同）；**同一控件同一属性在 `action.input` 已改名、在 `action.focus` 明文** | **是**（名字位类覆盖不全，生产常态路径） |
| **BLOCK** | B | **`pages[].urlPattern.queryKeys[]` 派生视图零覆盖**：与 `endpoints[].paramKeys[]` 同语义的两个派生视图处理不一致；第三轮报告点名过、S2 表声称已覆盖 | **是**（B 类明文，`pages.json` + bundle） |
| **BLOCK** | C | **URL fragment 名字位零覆盖**（`#a=1&<S>=2`、`#<S>`）：`redactUrlString` 显式丢弃 fragment 段 → 全链 9 文件明文 | **是**（B 类明文，链路最广） |
| **BLOCK** | D | **文本/采样文本内名字位语法族缺口**：multipart 无引号 `name=` / `filename*=` / `Content-ID: <S>`（同族相邻形态）+ YAML/TOML 键、XML 元素名与 ns 前缀、JSON Pointer/JSONPath、JS 解构/模板串、GraphQL 指令参数名、CSS `var(--…)`、protobuf 字段名、gRPC metadata 名 → `body-digests.sampleText`、`net-ws.payload.text` | **是**（B 类明文，证据包按需介质） |
| NOTE | 1 | 断言强度缺口 3 组（`z1` 作用域豁免支 / `z2` 无 `=` 整项解码支 / `z3` CJK 排除过度改写性质）——注入后 13/13 全绿、无活体泄漏 | 否，建议补锁 |
| NOTE | 2 | 过度改写实测 **23.1%**（user-data 域 9/39）vs 文档登记 13.4%；结构域 **0%** | 否，建议更正读档口径 |
| NOTE | 3 | 值位自由文本不透明串不覆盖（`:authority`/`boundary=`/`sec-websocket-protocol`/URL path 段/fragment 裸值）——既定「值形态兜底」覆盖面 | 否（建议读档口径写明） |
| NOTE | 4 | 8 层序列化 LEAK（`DEEP_SCAN_MAX=6`）、`令牌<S>` CJK 前缀、跨对象碰撞无检测——已登记边界 | 否 |
| NOTE | 5 | `PROGRESS §1.6` S2 表「派生视图已覆盖」与「无未处理 S0；S1 项为零」需随 BLOCK 收口重写；标题与表格措辞自相矛盾 | **否（安全无涉）但影响 T17 文档收口** |
| NOTE | 6 | `name:"张三丰"` 之类裸 `name` 键不在 KR15 词表（`username/nickname/realname`）——既有规则面，非本轮引入 | 否 |

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（主仓 `src/` `tests/` `config/` `docs/` 与所有受版本控制文件零改动）。
- 全部实验在 `D:/development/dynkey-review4`（HEAD）、`D:/development/dynkey-review4-old`（旧基线）与 `.scratch/dynkey-review4/`（探针、变异、报告）内完成；不变式实验对象为沙箱 `dist/` 编译产物与配置副本，变异逐次 sha256 字节级复原。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review4 913a6d6
git worktree add --detach D:/development/dynkey-review4-old 39c9332
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review4/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review4-old/node_modules','junction')"
(cd D:/development/dynkey-review4 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review4-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review4
node probe-r1.js        # R1：13 类向量旧/新生产对照（13/13 FIXED）
node probe-r2a.js       # R2：引擎级 69 组绕过矩阵（44 clean / 25 形态判定）
node probe-r2b.js       # R2：生产级派生视图 + 非 JSON 采样文本
node probe-r2c.js       # BLOCK-B：queryKeys 派生视图 + bundle + assertEvidenceReachable
node probe-r2d.js       # R2：21 向量生产落点（net-ws / body-digests）
node probe-r2e.js       # BLOCK-A：元素 name 位 + 派生视图传导链
node probe-r2f.js       # 逐向量取证（文件 + 片段 + 台账 + 旧构建对照 + bundle）
node probe-r2g.js       # BLOCK-A/D：name 位三 variant + multipart 语法变体
node probe-r2h.js       # BLOCK-A 最小反例：同一控件 action.focus vs action.input
node probe-r2i.js       # BLOCK-C：fragment 名字位
node probe-r2j.js       # BLOCK-A 补证：button/summary 无 value 名位 + landmarks[].name vs input 对照
node probe-r6p.js       # R6：生产落盘面 provenance（头名/URL/文本名位 where 5/5 可解析）
node probe-r3r9.js      # R3/R4/R5/R6/R7/R9 汇总
node probe-e2e4.js      # R10：自写生产 E2E（A 绿 / B FAIL / C 对照）
node mutate4.js verify  # 基线 13/0
node mutate4.js repo    # 仓库 21 组复跑（21/21 KILLED）
node mutate4.js mine    # reviewer 5 组（2 KILLED / 3 SURVIVED，断言缺口）
node probe-z.js         # 存活变异的性质判定（逐组注入-复跑-复原）
node probe-z3.js        # z3 的过度改写方向验证
(cd D:/development/dynkey-review4 && npm test)   # 387/387
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A/B/C/D 均为 B 类明文、均经生产入口复现、bundle 副本同样命中；NOTE-1…6 附属）。
