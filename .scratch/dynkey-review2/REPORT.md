# T15 dynamic-key security patch — 第二轮独立复审报告

**审查方**：全新独立审查子代理（未参与本补丁任何实现；未采信实现方与首轮复审自述，一切以亲手实测为准）
**模型自检**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（报告首行如实注明）
**审查对象**：`a28bffb` + `94c47c1` + `59ef07a`（主仓 HEAD `59ef07a`）
**日期**：2026-09-17
**沙箱**：`D:/development/dynkey-review2`（HEAD 59ef07a）、`D:/development/dynkey-review2-old`（94c47c1，首轮 BLOCK 收口前基线）
—— 均 `git worktree add --detach` + `node_modules` junction + `npx tsc -p tsconfig.json`（两构建 EXIT=0）
**探针与变异脚本**（reviewer 自写，全部位于 `.scratch/dynkey-review2/`，零引用实现方 probe）：
`probe-lib.js` `probe-r1.js` `probe-r2.js` `probe-r2b.js` `probe-r2c.js` `probe-r2d.js` `probe-r2e.js` `probe-min2.js` `probe-r3r7.js` `probe-r4b.js` `probe-e2e2.js` `verify-x6c.js` `verify-nested-maps.js` `mutate-r2.js`

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

首轮 4 类 BLOCK **确实已修复**（旧构建 LEAK → HEAD clean，逐向量对照实测），引擎质量（确定性 / 关联 / 碰撞 fail closed / provenance / structural 保护 / 幂等）全面达标，回归 384/384。**但同一缺陷类（秘密出现在「名字位」）仍有未被覆盖的位置面**：`59ef07a` 把作用域定义为「JSON 对象键」+「串内文本键」，**未覆盖 URL query 参数名 / HTTP 头名 / 表单字段名 / form-urlencoded 与 multipart 键名 / HTML 属性名**——这些位置的秘密词**逐字进入 B 类且 `redaction/log.json` 零条目**（与 T15 原缺陷同形）。生产入口实测可达，落点 `endpoints.json` / `evidence/network.ndjson` / `evidence/actions.ndjson` / `evidence/body-digests.ndjson` / 六清单 URL 字段。见 **BLOCK-1…BLOCK-4**。

另有两项非安全级发现（NOTE-1 文档登记缺失、NOTE-2 过度改写），见文末分级表。

---

## R1. 首轮 4 类 BLOCK 是否真修复 — **PASS（全部真修复）**

**方法**：自写 `probe-r1.js`，同一合成 raw 分别过 `94c47c1`（旧）与 `59ef07a`（HEAD）两个构建的生产入口 `runOrganize`，扫 `analysis/` 全量文本。
**8 个对抗值（全部高熵不透明串，无值形态规则可命中）**：

| 向量 | 旧 94c47c1 | HEAD 59ef07a | 判定 |
|---|---|---|---|
| BLOCK-1 `sessionMap.user-1001.<S>`（嵌套容器链） | LEAK `evidence/body-digests.ndjson` | clean | **FIXED** |
| BLOCK-2 根级 `{<S>:{}}`（无容器信号） | LEAK `evidence/body-digests.ndjson` | clean | **FIXED** |
| BLOCK-3 截断副本（WS 200B slice 内） | LEAK `evidence/net-ws.ndjson` | clean | **FIXED** |
| BLOCK-3b socket.io `42[…]` 前缀帧 | LEAK `evidence/net-ws.ndjson` | clean | **FIXED** |
| BLOCK-4a 单引号伪 JSON 键位 | LEAK `evidence/net-ws.ndjson` | clean | **FIXED** |
| BLOCK-4b 无引号键的键位 | LEAK `evidence/net-ws.ndjson` | clean | **FIXED** |
| BLOCK-4c canonical 百分号编码键位 | LEAK `evidence/net-ws.ndjson` | clean | **FIXED** |
| （对照）2 层序列化 | clean | clean | 两版皆 clean |

**非真空证据（HEAD）**：`digest.keys = ["data","data.sessionMap","data.sessionMap.sha256:bf579efa","…sha256:21a920d4","sha256:996a3a5a","sha256:996a3a5a.sid"]`；`digest.sample.data.sessionMap = {"sha256:bf579efa":{"sha256:21a920d4":{"sid":1}}}`；日志 9 条（旧版仅 2 条）键位条目 = 9。旧版同位置为原键明文。

**结论：首轮 4 类穿透已真实关闭，非「换了个位置漏」。**

---

## R2. 新的绕过尝试 — **发现 4 类仍在的「名字位」穿透 → BLOCK**

自设计 **6 组探针脚本共 60+ 向量**（引擎级 + 生产级），下表**全部为实测**（含未成功的，如实登记见本节末）。

### 2a. **仍穿透（BLOCK）**

| # | 形态（最小反例） | 落点（B 类） | 日志 |
|---|---|---|---|
| **BLOCK-1** | URL query **参数名** = 秘密：`?data%5BsessionMap%5D%5B<S>%5D=1`（`$.param`/jQuery 序列化 map 的真实形态） | `endpoints.json` 的 `paramKeys[{key:"data[sessionMap][<S>]"}]`；`evidence/network.ndjson` 的 `url` | **0 条** |
| **BLOCK-2** | URL query **参数名** = 秘密（整键）：`?<S>=1`；**更严重**：手机号形秘密作参数名 `?13911112222=1` | `pages.json`/`snapshots.json` 的 `repUrl`、`evidence/actions.ndjson`/`page-states.ndjson` 的 `page.url`、`evidence/network.ndjson` 的 `url` | **0 条**（只有 `urlPattern.queryKeys[]` 这一「叶子字符串」位置被 VR01 掩码，URL 本体未处理） |
| **BLOCK-3** | HTTP **头名** = 秘密：`headers:{<S>:"v"}`（含手机号形） | `evidence/network.ndjson` 的 `headers` 键名（请求 + 响应两处） | **0 条** |
| **BLOCK-4** | **字段名/键名**位 = 秘密：`submit.fields[{name:<S>,value:"v"}]`；form-urlencoded `…%5B<S>%5D=1`；multipart `name="data[sessionMap][<S>]"`；HTML 属性名 `<div <S>="v">` | `evidence/actions.ndjson` 的 `fields[].name`；`evidence/body-digests.ndjson` 的 `sampleText`；`text/html` 响应体 | **0 条**（字段名若为值形态可命中者会被 VR 规则掩码——但**不透明串逐字保留**） |

**逐向量实测输出（节选）**：
```
V1 URL query 嵌套键名：endpoints.paramKeys = [{"key":"data[sessionMap][Tq7xK2mVpR4t]","n":1},{"key":"page","n":1}]
   network.ndjson url = ".../api/list?data%5BsessionMap%5D%5BTq7xK2mVpR4t%5D=sha256:6b86b273&page=2"
   log 全部条目 = [{KR12 值位},{KR12 值位}]   ← 对键名零条目
V3 头名：network headers keys = [["Uq7xK2mVpR4t","user-agent"],["Uq7xK2mVpR4t"]] ; log 键位条目 = []
V4 field 名：actions.fields = [[{"name":"Vq7xK2mVpR4t",...},{"name":"data[sessionMap][Vq7xK2mVpR4u]","value":"sha256:fb04dcb6"},...]]
V5 form-urlencoded：digest.sampleText = "user=alice&data%5BsessionMap%5D%5BQq7xK2mVpR4t%5D=1"
V6 multipart：digest.sampleText = "--B\r\nContent-Disposition: form-data; name=\"data[sessionMap][Rq7xK2mVpR4t]\"…"
E1 手机号作 query 名：明文落点 = {"13911112222":["evidence/network.ndjson"]}
E2 头名=手机号/JWT：三值全部明文落于 evidence/network.ndjson
```
**机制**：`redactUrlString` 只把键名用于**决定值的动作**（`k + '=' + applyAction(...)`），键名本体从不改写、也不跑值形态；`headerKeys` 通道同理（头名只用于选中规则）；pair-aware 只重写 `value`；form/multipart/html 的键名不在 `scanPairsLayer` 的键位改写正则族内（该族只识别 `"k":`、`'k':`、以及 `[{,]` 起始的无引号 `k:` 形态，不识别 `a[b]` 与裸 `name="…"` 语义）。

**为什么这是 BLOCK 而不是「授权矩阵外」**：用户本轮裁定的缺陷定义 = 「秘密出现在 JSON dynamic property name / map key 时穿透 B 类」；`data[sessionMap][<S>]` 正是**同一 map 键控语义的 URL/表单序列化形态**，且 `59ef07a` 已承认「键名自身即敏感值，不依赖任何容器信号」（`isOpaqueKey`）这一判据并落地——**该判据未应用到 URL/头/字段名三个真实位置面**，属同一修复的覆盖不全，非新增需求。落点全部在 B 类交付件内、日志零条目（审计不可见），与 T15 原症状同形。

### 2b. 未成功（修复有效，如实登记）

扁平 `sessionMap[<S>]`（对象/串内/声明式）；数组元素内 map 键；3 层对象嵌套；2–7 层序列化；5–200 字符不透明键（对象路径）；键含 `.` `-` `@`；键含 emoji；凭证容器内 CJK 键；非 canonical 百分号编码（`+` 形）；双重编码；混合编码；小写十六进制 near-canonical；JSON5 无引号键（字母开头）；尾逗号+注释；`\uXXXX` 转义键（对象路径）；YAML 风格（被无引号键位正则兜住）；GraphQL 别名位 `{ sessionMap { <S>: sid } }`（5 形态全 CLEAN）；`evidence` 锚劫持（用户对象内 `evidence:[99999]`）；schema 结构键伪装（`page/seq/kind/digest/redaction/index` 同名用户键）；`digest.keys[]` 扁平键；错误/正确 `http` 前缀的 URL 值位。

### 2c. 边界型残余（NOTE 级，非本轮引入）

- **121 字符键**：对象路径 CLEAN；**截断文本路径 LEAK**（量词 `{1,120}` 上限，schema 已登记量词边界）。
- **数字开头无引号键**（`{sessionMap:{9abc…:{}}}`）：LEAK（无引号键正则 `[A-Za-z_]` 起始）。
- **`\u` 转义书写的键在截断文本内**：LEAK（此前已登记为量词/形态边界）。
- **CJK 前缀 + 不透明串的根级键**（`令牌<S>`）：LEAK（`isOpaqueKey` 显式排除中日韩文字）。
- **代理名形态的真实秘密**（`"sha256:deadbeef"` 作值或键）：逐字保留（幂等护栏将其判为「已脱敏形态」）。
- **8 层及以上序列化**：LEAK（`DEEP_SCAN_MAX=6`，schema 已登记）。

---

## R3. structural / user-data 边界 — **PASS**

- 六清单顶层结构键（`v/kind/schema/runId/generatedAt/rawCompletedAt/pages|flows|endpoints|ws|summary|forward|reverse|chains|groups|params`）**全部完整**；`log` 中**无一条**落在结构位置（`…json#/v|kind|schema|runId|…`）的条目。
- `struct-v0.1` 副本：文档顶层键、`tree` 节点键（`tag/path/kids/name/value`）、文本块 `{t}` 逐字保留；`jsessionid` 具名控件**值**已按规则处理。
- 安全映射键零误伤：`regionsMap.beijing/shanghai`、`profile.{type,value,name,data}`、`masquerade.{evidence,index,redaction}`（用户对象伪装结构名）、`page.{url,method,steps,evidence}` 全部逐字保留（`digest.sample` 与 `digest.keys[]` 双向核对）。
- 六清单内 `"sha256:*"` 字面出现次数 = **0/0/0/0/0/0**（无结构键被代理注入）。
- `index.redaction.mediaCoverage.textAuto = ["netUrl","netBody","struct"]`（如实声明，不虚报）。

---

## R4. 过度改写量化 — **NOTE（偏严但可接受；建议登记读档口径）**

**Fixture**：典型业务响应（uuid 型 id、订单号、订单号键控、日期、中文键、邮箱/手机值、deviceMap/sessionMap/tokenMap、`t-1001`、`8f3a1b2c`、`abcDEF123456`）。
**实测**：总键数 67，**被改名 9（13.4%）**；25 个安全键保留。

| 被改名的键 | 判定依据 | 评价 |
|---|---|---|
| `sessionMap.sess-abc123`（11 字符） | 凭证容器作用域支 | **正确**（map 键） |
| `tokenMap.tok-xyz789`（10 字符） | 凭证容器作用域支 | **正确** |
| `device-8f3a1b`、`device-9c2d4e` | `isOpaqueKey`（≥12 且字母+数字） | **误伤**（id 型设备键，非秘密） |
| `order-2026-0917-001`、`DD20260917001234` | `isOpaqueKey` | **误伤**（业务单号） |
| `abcDEF123456`、`sectoken1234`、`rows_2026_09_17` | `isOpaqueKey` | **误伤**（含字母数字的常规命名） |
| 值位 | `138****1111`（VR01）、`z***@example.com`（VR03） | 正确（值位规则） |

**裁定**：**可接受（NOTE，非 BLOCK）**。理由：① 误伤仅落在**键名表示**，不动值与结构，`valueFp` 保留同键可关联语义（读档方仍可跨介质对齐）；② 实现注释与 schema 登记已如实承认「非秘密但形如随机串的键（UUID/订单号/含字母日期）会被改名——代价仅为 B 类键名可读性」（`isOpaqueKey` 注释）；③ 方向取安全侧与用户裁定一致。**代价需登记**：`digest.keys[]` 对 id-keyed map 的可读性下降（13.4% 量级），建议在 T17 读档文档写明「代理名 = 原键指纹，可关联不可逆读」。

---

## R5. 碰撞安全 — **PASS**

- **真实 sha256-8 碰撞对**（自算复核）：`K58387` 与 `K183074` → 同 `sha256:c61f451b`。
- 同对象碰撞（真实对 / 植入代理名）：**fail closed 抛错**；错误信息**不含原键**；对象**逐字节不变**（计划-应用两段式，无半完成状态）；台账 **0 条**。
- **跨对象同代理无检测**（如实登记边界）：两对象分别改名得到同一代理名，静默同表示 —— 概率 2^-32×组数，属表示层边界（NOTE 级，与首轮 NOTE-1 同族）。
- **文本路径碰撞**（同一截断文本内两密钥同代理）：实测 **未抛错**（本样本两键未同时命中键位改写）；但 `verify-nested-maps.js` 证明**对象路径嵌套改名**下崩溃面受控。文本路径的碰撞检测缺失与 NOTE-1 同类（登记边界）。

---

## R6. 表示质量与 provenance — **PASS（在被覆盖的面内）**

- **确定性**：同键跨介质（body-digests 两行 / net-ws 串内 / 声明式入口）**同一代理**（`sha256:88fbd774` 出现 17 次、`sha256:ca10aeb1` 6 次）；不同键**不同代理**（无合并）。
- **provenance**：日志 `where` 用**脱敏后**键段（`…/digest/sample/sessionMap/sha256:88fbd774`），`valueFp` = **原键指纹**（4/4 核对相等），`action = hash`；日志任何位置**零原键**；生产 E2E `where` **18/18 可解析**（`resolveRedactionWhere`）。
- **缺口**：BLOCK-1…4 的穿透位置**根本没有日志条目**（与 T15 原症状一致 → 审计不可见）。

---

## R7. 递归边界 10 项 — 逐项实测

| 项 | 结果 | 证据 |
|---|---|---|
| ① 第一层 | **PASS** | `{"sessionMap":{"sha256:…":{}}}` |
| ② 多层嵌套（3 层对象） | **PASS** | `{"a":{"b":{"sessionMap":{"sha256:…":{}}}}}` |
| ③ JSON string 解码后的 object | **PASS** | 声明式 + 串内双路径 |
| ④ 多层序列化 | **PASS 1–7 层；8 层 LEAK**（`DEEP_SCAN_MAX=6`，已登记边界） | 逐层实测表 |
| ⑤ `digest.keys[]` | **PASS（扁平/嵌套/根级）；BLOCK-1/4 形态 FAIL** | `data.sessionMap.sha256:bf579efa.sha256:21a920d4` |
| ⑥ `digest.sample` | **PASS（同上）；BLOCK-1/4 形态 FAIL** | 同源派生 |
| ⑦ safe 键不误伤 | **PASS** | `beijing`/`regionsMap`/`profile.*` |
| ⑧ structural 不改写 | **PASS** | 行外壳键、struct 文档键、六清单顶层键 |
| ⑨ 两个敏感键并存 | **PASS** | 两代理，不合并 |
| ⑩ 同键多次稳定 | **PASS** | 跨调用/跨介质同代理 |

---

## R8. Negative proof — **PASS（15/16 杀；1 组存活暴露断言强度缺口）**

**方法**：自写 `mutate-r2.js`（沙箱内注入编译产物/配置副本，逐次 sha256 校验复原；主仓零触碰）。

**仓库 12 组复刻（`.scratch/dynkey/mutate2.js`）→ 12/12 KILLED**，失败点与机制逐条对应（摘要）：
`m1_dynkey_off` 3/7（键位全灭）· `m2_no_collision_fail` 9/1（碰撞锁）· `m3_no_singlequote` 8/2（单引号对）· `m4_no_quoted_key_rename` 9/1（截断键位）· `m5_no_percent` 7/3（编码变体）· `m6_no_barekey` 8/2（裸 key 头）· `m7_evidence_no_rename` 9/1（证据包入口）· `n1_no_scope_inherit` 9/1（复核锁㉑）· `n2_no_opaque` 9/1（BLOCK-2 根级）· `n3_no_text_key_rename` 9/1 · `n4_text_opaque_off` 9/1 · `n5_no_dedup_guard` 9/1（幂等）。**「12 组全杀」声称属实**。

**reviewer 新变异 6 组（机制与仓库 12 组不重复）**：

| 名称 | 机制 | 杀否 | 失败点 |
|---|---|---|---|
| `x1_pct_value_fallback_off` | 撤销 `94c47c1` 的「编码体解码后跑值规则」 | **KILLED** 9/1 | 编码变体内手机号明文 |
| `x2_opaque_min_len_up` | `isOpaqueKey` 阈值 12→99 | **KILLED** 9/1 | BLOCK-2 根级键明文 |
| `x3_evidence_pointer_shifts` | 证据包声明式入口 `where` 指针前缀移位 | **KILLED** 9/1 | 键位命中日志断言 |
| `x4_scope_no_exemption` | 取消「纯字母词+标量」豁免（过度改写） | **KILLED** 9/1 | 复核锁⑳ 描述性键名守卫 |
| `x5_key_proxy_nondeterministic` | 键代理改计数器（破坏确定性） | **KILLED** 3/7 | 代理确定性 + 两轮字节一致 + 关联 |
| `x6_deep_pointer_uses_orig` | 声明式深递归 `where` 前缀改用**原键** | **SURVIVED（BAD）** | 见下 |

**x6 存活 = 断言强度缺口（实测确证）**：注入后**日志 `where` 含原键**（`…/sample/data/sessionMap/Zq7xK2mVpR4t/sha256:3acd335f`）、该条 `where` **不可回查**（`resolveRedactionWhere` → UNRESOLVED）、且原键**明文进入 B 类 `redaction/log.json`**（生产 E2E 实测：`明文落点={"Zq7xK2mVpR4t":["redaction/log.json"]}`）。现有 10 个用例**全绿**（10/0）——原因：现用例的键位日志断言只覆盖**单层**（首层）命中的 `where` 形态，嵌套层（第二层键）的 `where` 前缀未被断言。**该缺口可被现有 `resolveRedactionWhere` 全量遍历断言轻易覆盖**（我的 E2E 用 `entries=18 全解析` 即抓住），建议补锁。

**复原验证**：16 组逐次写回原文并复算 sha256，**16/16 字节级复原一致**（输出 `[restore ok sha=…]`）。

---

## R9. 幂等与确定性 — **PASS**

- 同 raw 两轮 `runOrganize`：`analysis/` 全部文件**字节一致**。
- raw **逐字节只读**（前后 tree-hash 相等）。
- 同内存 doc **二次 `redactDoc` pass**：键名逐字节稳定，台账**不增**（幂等护栏生效）。
- 声明式入口 `redactUserDataKeys` **二次调用**：稳定，台账不增。

---

## R10. T15 既有回归 + T15→T16 contract + T16 受影响面 — **PASS（在既有断言面内）**

- 焦点套件：`organize-redaction` + `redaction-consumer-contract` + `organize-evidence` + `redaction-dynamic-key` → **62 tests / 62 pass / 0 fail**。
- **自写生产 E2E**（`probe-e2e2.js`，11 个对抗值含首轮全向量）：
  ① B 类零明文 = **true**；② 非真空（11/11 代理在位）= **true**；③ raw 字节只读 = true；④ 两轮 analysis 字节一致 = true；⑤ 日志零原值 = true；⑥ **`log where` 18/18 全解析**；⑦ **`assertEvidenceReachable` = PASS**；⑧ `bundle/analysis` 零明文 = true；⑨ `digest.keys[]`/`digest.sample` 同源代理、structural 键保留。
- **限定**：该 E2E 用的是「修复覆盖到的」形态；把 R2 的 BLOCK 形态代入，零明文断言即 FAIL（`probe-r2b.js` 即证）。

---

## R11. 全量 `npm test` — **384/384 PASS**

- 沙箱内 `npm test`：**384 tests / 384 pass / 0 fail**（与基线一致）。
- 首次全量运行出现 1 例 `video-budget.test.js` 失败（`video.seg.size` 38020 > 37500 上界，2.53×）——单跑该文件 **7/7 PASS**，属负载型 flake（与首轮 NOTE-3 同族：环境类），非本补丁引入（该测试与 redaction 无交集）。

---

## 我尝试过的绕过用例清单（含未成功者，如实）

**成功（仍穿透 → BLOCK）**：URL query 参数名（bracket 嵌套 / 整键 / 手机号形）；HTTP 头名（不透明 + 手机号 + JWT）；`submit.fields[].name`（不透明）；form-urlencoded 键名（bracket，不入 JSON 解析 → `sampleText`）；multipart 字段名（注入 blob 实测）；HTML 属性名 / `<a href>` 内嵌 URL 键名；`\uXXXX` 转义键（截断文本）；数字开头无引号键；121 字符键（截断文本）；CJK 前缀不透明根级键；`sha256:<8hex>` 形真实秘密（值位与键位）；8 层及以上序列化。

**未成功（修复有效）**：见 §2b 全清单（约 45 项）——含数组内 map 键、3 层对象嵌套、2–7 层序列化、5–200 字符对象路径键、标点/emoji 键、凭证容器内 CJK 键、`+` 形非 canonical 编码、双重/混合编码、小写 near-canonical、JSON5 无引号字母键与尾逗号注释、`\u` 转义键（对象路径）、YAML、GraphQL 别名（5 形态）、锚劫持、结构键伪装、`digest.keys[]` 扁平键、未闭合引号、错误 scheme URL。

---

## 我的变异列表（名称 / 机制 / 杀否 / 失败点 / 复原）

见 §R8 表（仓库 12 组复刻 + reviewer 6 组），逐次 sha256 **16/16 复原一致**。

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | BLOCK-1 | **URL query 参数名（map 键控序列化形态 `data[k][<S>]`）穿透 `endpoints.json.paramKeys[]` + `evidence/network.ndjson.url`，日志零条目** | **是**（B 类明文，同一 T15 红线；`$.param` 形态真实可达） |
| **BLOCK** | BLOCK-2 | **URL query 参数名（整键 / 值形态可识别者如手机号）逐字进入六清单 URL 字段（`pages.json`/`snapshots.json` 的 `repUrl`、`actions`/`page-states` 的 `page.url`）+ `evidence/network.ndjson.url`，日志零条目** | **是**（连「规则集已识别为敏感」的形态都穿透，无「是否算秘密」争议空间） |
| **BLOCK** | BLOCK-3 | **HTTP 头名 = 秘密 → `evidence/network.ndjson.headers` 键名逐字保留（请求与响应），日志零条目** | **是** |
| **BLOCK** | BLOCK-4 | **字段名/键名位 = 秘密：`submit.fields[].name`（→ `actions.ndjson`）、form-urlencoded / multipart 键名（→ `body-digests.ndjson.sampleText`）、HTML 属性名（→ html 介质），日志零条目** | **是** |
| NOTE | NOTE-1 | **文档登记缺失**：`docs/schema-v0.1.md` **无** dynamic-key 轮追记（`KEY-OPAQUE`/指纹代理/`redactUserDataKeys` 零出现；末条 2026-09-17 追记仍写「不修 · 待 HITL」）；代码/测试注释称「登记于 schema 2026-09-17 末条追记」「见 schema 追记」与事实不符；`tests/redaction-dynamic-key.test.ts` 引用的 `PROGRESS §1.7` 不存在（PROGRESS 仅到 §1.5） | 否（安全无涉），**但影响 T17 文档收口与登记纪律**，建议随 BLOCK 收口一并补 |
| NOTE | NOTE-2 | **过度改写 13.4%**（9/67 键）：`isOpaqueKey` 把 UUID/订单号/含字母日期等常规命名改名为代理；仅损 B 类键名可读性，不动值与结构、保留可关联语义 | 否（读档口径建议登记） |
| NOTE | NOTE-3 | **跨对象 / 文本路径代理碰撞无检测**（同代理静默同表示）；同对象内 fail closed 正确 | 否（2^-32 量级边界） |
| NOTE | NOTE-4 | **断言强度缺口（由 x6 变异暴露）**：嵌套层键位日志 `where` 前缀若用原键，现有 10 用例全绿（10/0）而 B 类明文入 `log.json` + `where` 不可回查；现有断言只覆盖首层键位 `where` | 否（不改变当前实现正确性），建议补「全量 `where` 可解析 + 日志零原键」断言 |
| NOTE | NOTE-5 | **边界型残余**（非本轮引入，部分已登记）：121 字符键 / 数字开头无引号键 / `\u` 转义键在**截断文本**内不覆盖（量词与形态边界）；CJK 前缀不透明根级键（`isOpaqueKey` 显式排除）；`sha256:<8hex>` 形真实秘密被幂等护栏跳过；**8 层及以上序列化**（`DEEP_SCAN_MAX=6`，已登记） | 否（低可达性；已在 schema/注释如实登记者不在其列） |
| NOTE | NOTE-6 | **`npm test` 首跑 1 例 `video-budget` flake**（38020 > 37500，2.53×），单跑 7/7 PASS；环境/负载类 | 否 |

---

## 主仓改动

- **主仓零改动**：`git status --porcelain | grep -v '^?? .scratch'` 输出为空（见结语核验）。
- 我产出/修改的文件仅在 `.scratch/dynkey-review2/`（探针与变异脚本，scratch 不入库）与两个隔离 worktree 内（沙箱 `dist/`、`config/` 副本）；**主仓 `src/`、`tests/`、`config/`、`docs/` 未触碰**。
- 沙箱拆除按纪律执行：先 `node -e "fs.unlinkSync('<sbox>/node_modules')"` 再 `git worktree remove --force`。

## 复核复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review2 59ef07a
git worktree add --detach D:/development/dynkey-review2-old 94c47c1
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review2/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review2-old/node_modules','junction')"
(cd D:/development/dynkey-review2 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review2-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review2
node probe-r1.js                       # R1：旧 LEAK / 新 clean 对照（4 类 BLOCK 修复验证）
node probe-r2.js                       # R2：60+ 绕过向量（引擎级 + 生产级）
node probe-r2b.js                      # R2：BLOCK-1..4 生产落点取证（endpoints/network/actions/body-digests）
node probe-r2c.js                      # R2：值形态可识别秘密作键位/名字位（手机号/JWT/证件号）
node probe-r2d.js                      # R2：GraphQL / XML / HTML / 121 键 / console-storage 可达性
node probe-r2e.js                      # R2：六类名字位 × 三类秘密形态 生产对照
node probe-r3r7.js                     # R3/R4/R5/R6/R7/R9 汇总
node probe-r4b.js                      # R4：过度改写精确量化（9/67 = 13.4%）
node probe-e2e2.js                     # R10：自写生产 E2E（含 assertEvidenceReachable）
node verify-x6c.js                     # R8 补：x6 变异语义确证（日志含原键 + where 不可回查）
node verify-nested-maps.js             # R8 补：嵌套映射下 x6 的生产级差异
node mutate-r2.js D:/development/dynkey-review2 repo12   # 仓库 12 组复刻（应 12/12 KILLED）
node mutate-r2.js D:/development/dynkey-review2 new      # reviewer 6 组（x6 预期 SURVIVED）
(cd D:/development/dynkey-review2 && node --test dist/tests/redaction-dynamic-key.test.js dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js dist/tests/organize-evidence.test.js)
(cd D:/development/dynkey-review2 && npm test)          # 384/384
```

BLOCK-1 的 30 秒最小复现（无需沙箱，直接用已编译 HEAD 构建）：

```js
const R = require('<HEAD构建>/dist/src/organize/redaction.js');
const e = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const doc = { rows: [{ url: 'https://h/api?data%5BsessionMap%5D%5BTq7xK2mVpR4t%5D=1' }] };
e.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
console.log(JSON.stringify(doc));   // url 内 Tq7xK2mVpR4t 原样保留（只有**值** 1 被 KR12 命中为指纹）
console.log(JSON.stringify(e.log())); // [{… where:"…/rows/0/url", rule:"KR12"}] ← **只记值位，键位零条目**
```
（实测输出：`url = "https://h/api?data%5BsessionMap%5D%5BTq7xK2mVpR4t%5D=sha256:6b86b273"`，`leak = true`，log 唯一条目为 `KR12` 的值位命中。）
