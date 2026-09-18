# T15 dynamic-key security patch — 第五轮独立复审报告（验收轮）

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（首行如实注明）。

**审查方**：全新独立审查子代理（第五轮 / 验收轮；未参与本补丁任何实现；未采信实现方与前四轮自述，全部结论以本机亲手实测为准）
**审查对象**：`a28bffb` → `94c47c1` → `59ef07a` → `2e214ca` → `913a6d6` → `9952e76`（主仓 HEAD）
**日期**：2026-09-17
**沙箱**：`D:/development/dynkey-review5`（HEAD `9952e76`，`npx tsc` EXIT=0）与 `D:/development/dynkey-review5-old`（修复前基线 `39c9332`，EXIT=0），均 `git worktree add --detach` + node_modules junction。全部实验在沙箱与 `.scratch/dynkey-review5/`；**主仓工作树零触碰**（末尾自查）。
**工具注记（如实）**：任务书点名的第二轮收口提交 `6e9ad68` 在 master 上**不可达**（dangling）；master 上的同内容提交为 `2e214ca`（`git diff 6e9ad68 2e214ca` 空 = 两树完全相同，属 amend/rebase 重写产物）。本报告一律以可达链 `…2e214ca…` 为准。

---

## 裁定

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

四轮共 17 类 BLOCK 向量的**证据包面已全部真修复**（旧构建 16/16 泄漏 → HEAD 证据包面 clean + 代理在位；第 17 类为 fail-closed 不变量，独立复现 PASS），核心不变量（确定性 / 幂等 / raw 只读 / 表示与 provenance / 碰撞 fail-closed / structural 保护 / 递归主路径）**均达标**，仓库 26 组变异 **26/26 全杀属实**，全量门禁 **388/388**。

**但「名字位」缺陷类在收口后仍有 B 类明文可达，其中两条落在实现自己声称已修复的落点，且其中一条的回归锁是「自造形态」的真空锁**。共 **7 组 BLOCK 级发现**，全部经**生产入口**亲手复现、落点在 B 类交付件（bundle 副本同样命中），`assertEvidenceReachable` 全部判 PASS（抓不到）。另 7 项 NOTE。

---

## R1. 四轮共 17 类 BLOCK 向量是否真修复 — **16/17 全修 + 1 类「面残」**

**方法**：自写 `probe-r1.js` / `probe-r1b.js` / `probe-r1c.js`，同一合成 raw 分别过旧构建（`39c9332`）与 HEAD（`9952e76`）的**生产入口** `runOrganize` + `exportBundle`，扫 `analysis/`+`bundle/` 全量文本与日志，并核对**整键代理**是否在位（非真空）。

| 向量（四轮共 17 类） | 旧构建 | HEAD | 判定 |
|---|---|---|---|
| ①-1 嵌套容器链 `sessionMap.user-1001.<S>` | LEAK body-digests | clean + 代理在位 | **FIXED** |
| ①-2 根级 `{<S>:{}}` | LEAK body-digests | clean + 代理在位 | **FIXED** |
| ①-3 截断副本 + socket.io 前缀帧 | LEAK body-digests/net-ws | clean | **FIXED** |
| ①-4 三类编码变体**键位**（单引号/无引号/canonical 百分号） | LEAK net-ws | clean + 三代理在位 | **FIXED** |
| ②-1 URL 参数名（整键/内嵌 map/编码两态） | LEAK endpoints/network | clean + 整键代理在位 | **FIXED** |
| ②-2 query 整键（无 `=`） | LEAK endpoints | clean | **FIXED**（URL 面；文本面残——见 BLOCK-E） |
| ②-3 HTTP 头名（不透明串/手机号） | LEAK network | clean + 代理在位 | **FIXED** |
| ②-4 字段名 + 文本名字位（form/multipart/HTML） | LEAK actions/net-ws | clean + 整键代理在位 | **FIXED**（证据包面） |
| ③-A 头名 provenance | LEAK network | 全链 clean、where 不含原键 | **FIXED** |
| ③-B query 分隔符 `;`/`|`/`~`/`%20` | LEAK network | clean | **FIXED** |
| ③-C 对象路径分段（CJK/空格/连字符，≥2 字符前缀） | LEAK body-digests | clean + 整键代理在位 | **FIXED**（1 字符前缀残——见 BLOCK-D） |
| ③-D 内联名字位语法面（6 形态） | LEAK net-ws | clean + 代理在位 | **FIXED** |
| ③-E 头名代理碰撞 fail closed | （不变量） | 抛错、不含原键、对象不变、台账 0 | **FIXED** |
| ④-A name 位无 value 兄弟 | LEAK coverage | **证据包面 FIXED；七清单面仍 LEAK（coverage/correlation/endpoints）** | **面残 = BLOCK-A** |
| ④-B `pages[].urlPattern.queryKeys[]` | LEAK actions 等 | **仍 LEAK pages.json（真实形态 string[]）** | **未见效 = BLOCK-B** |
| ④-C URL fragment 名字位 | LEAK network | clean + 代理在位 | **FIXED** |
| ④-D 文本名字位语法族（列名 12 形态） | LEAK net-ws | **列名形态 FIXED；同族相邻形态 LEAK** | **族残 = BLOCK-E** |
| （补）X1/X2 裸 form 项（无 `=`） | — | URL 面 clean；**文本面 LEAK** | **文本面 = BLOCK-E2** |

**结论**：不存在「换个位置漏」的整类复现；但 ④-A/④-B 两条**恰是第四轮 BLOCK 的原向量在另一落点上的直接再现**，④-D/②-2 为同族相邻形态未收口。

---

## R2. 第五轮绕过尝试（自设计 **11 组 58 项引擎级 + 20 组生产级**，全部换新角度）— **发现 7 组 B 类明文 → BLOCK**

判据 = B 类全量文本（含 bundle）零明文 + 日志不含原键 + 非真空代理在位。**加粗 = 生产入口 `runOrganize` 复现**。

### 2a. 仍穿透（BLOCK 级，全部生产复现）

| # | 最小反例（生产 fixture） | 落点（B 类 + bundle） | 机制（亲手读源码 + 双构建对照） |
|---|---|---|---|
| **A** | **控件可访问名 = 秘密**（`<button name="<S>">` / `<a name="<S>">` / `role=menuitem name="<S>">`）→ `action.click` 归因 | **`coverage.json`（`discovery[].name`、`reportView.buttons/link/formControls/unexploredEntries[].names[]`）+ `correlation.json`（`forward[].actionName`）+ `endpoints.json`（`triggeredBy[].action`/`actionName`）** | 七清单 `redactDoc(doc, file)` **无 opts** → `userDataKeys=false` → `redaction.ts:1148` 的 name 位分支被门阻断；同一属性在 `evidence/structs`（`userDataKeys=true`）已改名 → **同一 run 内自相矛盾** |
| **B** | 页面 URL `?<S>=1` → `normalizeUrlPattern` 派生 | **`pages.json`（`urlPattern.queryKeys[]`，**真实形态 `string[]`**）** | `redaction.ts:1159` 只认 `(key==='paramKeys'\|\|key==='queryKeys') && k==='key'`（`[{key}]` 形态）；`page-classify.ts:95` 产出的是**裸字符串数组** → 分支永不命中。第四轮「已修」为**空修** |
| **C** | `net.request` URL 的 query **值**内嵌百分号编码的**内层 URL**（`…/redir?u=https%3A%2F%2Finner.local%2Fapi%3Fdata%5BsessionMap%5D%5B<S>%5D%3D1`，重定向/代理链路常态） | **`evidence/network.ndjson`** | `redactUrlString` 只扫本层 query，值内编码体不解码 → 内层名字位零覆盖（`decodeCanonicalPercent` 只对**整串恰为自身编码**生效，不覆盖「值内编码体」） |
| **D** | **单字符前缀段 + 分隔符 + 不透明秘密**：`配.Kq7xT2mVpR4t` / `配[Kq7xT2mVpR4t]` / `配 Kq7xT2mVpR4t` | **`endpoints.json`（URL 参数名）、`evidence/network.ndjson`（头名）、`evidence/net-ws.ndjson`/`body-digests.ndjson`（对象键）** | `redaction.ts:515` 分段支：`filter(s.length>=2)` 先丢掉 1 字符段，再 `if (segs.length < 2) return null` → 单字符前缀把整键从分段支挤出。第三轮「CJK 前缀已覆盖」只对 **≥2 字符**前缀成立 |
| **E** | **文本名字位语法族的相邻形态**：`<name attr="1">`（XML 元素名带属性）、`<?name version="1"?>`（PI）、`@media (name: 100px)`/`@supports (name: grid)`、`Reflect.set(obj, '<S>', 1)`、`Object.defineProperty(o, '<S>', …)`、`m.set('<S>', 1)`、裸 form 项 `a=1&<S>`（无 `=`） | **`evidence/net-ws.ndjson`（payload.text）、`evidence/body-digests.ndjson`（sampleText）** | 语法族是**逐形态正则清单**（`redaction.ts:759–858`），第四轮只补齐了**列名形态**；同族相邻形态（开标签带属性破坏 `<([A-Za-z_]…)>` 匹配、PI 不被 `<` 规则覆盖、at-rule 条件不在规则集、JS API 实参名位、无 `=` 裸项）全部漏网 |
| **F** | **内联键长 >120 字符**：`42{"<121 字符不透明键>":1}` | **`evidence/net-ws.ndjson`** | 内联键位正则量词 `{1,120}`（`redaction.ts:722/729/736/746`）→ 121+ 溢出；对象路径（头名 128 字符）**已覆盖**（clean + 代理在位）→ 内联面与对象面不一致 |

**生产实测输出（节选，HEAD 构建）**：

```
# A（probe-r2a / probe-r2d / probe-r10-B1）
coverage.json :: "kind":"button","zone":"content","name":"R7f02Zq7xT2mVp"…          ← 明文
correlation.json :: "actionKind":"click","actionName":"R7f01Zq7xT2mVp"             ← 明文
endpoints.json  :: "action":"click[R7f01Zq7xT2mVp]","actionName":"…"                ← 明文
同一 run 的 evidence/structs/snap-00001.json → "sha256:…"（已代理）                ← 自相矛盾
bundle 命中：bundle/analysis/coverage.json、correlation.json、endpoints.json

# B（probe-r2c / probe-r2e / probe-r10-B2）
pages.json :: "urlPattern": { "host":"fixture.local","path":"/page","queryKeys":[ "R7f04Zq7xT2mVp" ] }
endpoints[].paramKeys 同 run 已代理（对照）；bundle/analysis/pages.json 同命中

# C（probe-r2c F3a / probe-r10-B3）
evidence/network.ndjson :: "url":"https://fixture.local/redir?u=https%3A%2F%2Finner.local%2Fapi%3Fdata%5B
                           sessionMap%5D%5BR7f06Zq7xT2mVp%5D%3D1"      ← 条文 0 条

# D（probe-r2e：双构建对照——旧构建同样泄漏，非本轮引入但第三轮声称已覆盖）
HEAD: 配.Kq7xT2mVpR4t → LEAK@endpoints.json ; 配[Kq7xT2mVpR4t] → LEAK@network.ndjson ;
      配 Kq7xT2mVpR4t → LEAK@net-ws + body-digests ; 对照 配置.K…（2 字符前缀）→ clean + 代理在位

# E（probe-r2d 生产逐形态）
net-ws :: "<Rc01Qw8zNv3m attr=\"1\">x</sha256:9176611a"   ← 开标签名明文、闭标签被改名（同标签自相矛盾）
net-ws :: "<?Rc02Qw8zNv3m version=\"1.0\"?>"             ← 明文
net-ws :: "@media (Rc04Qw8zNv3m: 100px) { }"             ← 明文
net-ws :: "Reflect.set(obj, 'Rc06Qw8zNv3m', 1)"          ← 明文
net-ws :: "m.set('Rc08Qw8zNv3m', 1)"                     ← 明文
net-ws :: "a=1&R5v51Zq7xT2mVp"                           ← 裸 form 项明文（URL 面同形态已修，对照 X1 clean）

# F（probe-r2g 精确边界）
键长 119/120 → clean + 代理在位 ; 键长 121/122/128 → LEAK@net-ws ; 头名 128 → clean + 代理在位
```

### 2b. 未成功（修复有效，如实登记）

同一秘密 ×4/×5 位置组合（URL 名+头名+字段名+body 键+文本名位）clean；11/12 字符边界（判据下界行为符合登记）、120/121 键长在**对象/头名路径**均 clean；Unicode 零宽（ZWSP/BOM/ZWJ 插入）clean；大小写混用 clean；混合全角/半角（含 ASCII 者）clean；双重编码 / 转义小写 / 非 canonical（尾部 `%00`）clean；`boundary=` 名位（F1/F2）、multipart 嵌套、`_charset_`、ICU select 名位 clean；XML 注释内**闭标签**、SVG 属性名、CSS `var(--…)` clean；JS 对象展开 `{...{<S>:1}}`、`o[<S>]`、`dataset['<S>']` clean；HTTP/2 `:path` 内 query 名位、`Link`/`Refresh` 头内 URL 名位、CSP 报告、`Set-Cookie` 属性名、`Authorization` 内嵌 `k=v` clean；SAML 属性名、graphql variables 键 clean；`sec-websocket-protocol:`/SSE `id:`/ICU 消息体/`@id`/`xlink:href="#…"`/`report-to` group 值为**值位**（登记边界，见 NOTE-3）。

### 2c. 值位/已登记边界残余（非本轮引入，不作为 BLOCK 依据）

纯值位不透明串（`{"note":"<S>"}`、`boundary=<S>`、SSE `id: <S>`、`xlink:href="#<S>"`、`@id`）——既定「值形态兜底」覆盖面（NOTE-3）；7 层及以上序列化 LEAK（`DEEP_SCAN_MAX=6`，NOTE-4）；全角纯 CJK 域 12 字符键不命中（`isOpaqueKey` 的 ASCII 字符集边界，NOTE-6）。

---

## R3. structural / user-data 边界 — **PASS（含第四轮点名的 `digest.keys[]` 派生视图专项核验）**

自造典型业务流量**生产入口**实测（`probe-r3r7.js` / `probe-r7b.js`）：

- **`digest.keys[]` 派生视图干净**：`["page","page.url",…,"data.sessionMap.sha256:dad3e272","data.sessionMap.sha256:dad3e272.sid",…]` —— **单层代理**、无「代理的代理」（`sha256:…sha256:…` 双重哈希实测 = false）、原始结构键（`sessionMap`/`data`/`page`）逐字保留。第四轮曾因宽判据污染此视图，本轮 `genericNameTokenRule` 的保守判据**实测有效**。
- **schema 结构键零改写**：struct 顶层 13 键、`pages[0]` 17 键、`urlPattern` 3 键、coverage 12 键、index 16 键、endpoints/flows/snapshots/correlation 顶层键集**零缺失**；七清单/索引中「代理名作对象键」实例 = **0**。
- **安全键/语义键零误伤**：`regionsMap.beijing/shanghai`、`page.{url,method,steps,evidence}`、`message`、`items[].name/count` 全部逐字保留。
- **user-data 域命中生效**：`data.sessionMap` → 代理、`digest.sample` 同代理（同源）。

---

## R4. 过度改写（反向风险）量化 — **NOTE（结构与文档同量级；口径已按「键位改名」重算）**

同一份典型业务响应（44 键名），`probe-r4c.js` 以**键位改名**（排除值位 mask 台账）口径复算：

| 作用域 | 总键名 | 键位被改名 | 比例 | 被改名者 |
|---|---|---|---|---|
| 结构作用域（七清单式 `redactDoc` 无 opts） | 44 | **0** | **0.0%**（3 条台账均为值位 mask：phone/email/mobile） | — |
| user-data 作用域（内容副本语义） | 44 | **6** | **13.6%** | `deviceMap.device-8f3a1b`、`deviceMap.device-9c2d4e`、`tokenMap.tok-xyz789`、`sessionMap.sess-abc123`、`abcDEF123456`、`traceId`（16 hex，`isOpaqueKey` 判定） |

**裁定 = NOTE**：与 schema 追记⑤/PROGRESS 登记的「67 键改名 9 = 13.4%」**同量级、口径一致**（第四轮报告的 23.1% 系将重复出现记多条的样本差异，非机制差异——本轮按「键/改名」单计）。误伤仅落在**键名表示**（值、结构、`valueFp` 关联均不动），取安全侧可接受。**不影响 T17 放行**，建议读档加一句「误伤面随样本 0%–23%」。

---

## R5. 碰撞安全 — **PASS（4 条路径全 fail closed）**

**独立暴力搜索**真实 sha256-8 碰撞对（`probe-r5.js`）：**`K00000061514` / `K00000064653` → `sha256:52d0599c`**（两键均 ≥12 字符、字母+数字 → 真被改名，非「长度不够不命中」的假阳性）。

| 场景 | 抛错 | 错误信息含原键 | 抛错后对象 | 台账 |
|---|---|---|---|---|
| 对象路径（声明式入口，同对象两碰撞键） | **THREW** | **false** | 键集逐字不变 | **0 条** |
| 头名路径（生产入口 `runOrganize`，headers 两碰撞头名） | **THREW** | false | 无半成品产物（network.ndjson / log.json 均未落盘） | — |
| 头名路径（引擎级 `redactDoc`） | **THREW** | false | `headers` 键集不变 | 0 条 |
| 植入既有兄弟代理名 | **THREW** | false | 键集不变 | 0 条 |
| 串内对象路径（WS 帧 payload.text 内） | **THREW** | false | — | — |

`renameKeysInObject` 的计划-应用两段式实测成立（先全量判定、任一冲突即抛错、零半完成写入）。

---

## R6. 表示与 provenance — **PASS（含 name 值位 rule/action 如实性专项）**

- **确定性/不合并**：同键同代理（`⑩` 生产面同一代理出现 6 次、原文零残留）；两个敏感键并存 → `[sha256:af8a6dd5, sha256:7d48c4ee]` 不合并。
- **where 可解析**：引擎级/prod 落盘面 **4/4、2/2、6/6、9/9**；不可解析 = 0（含重命名键段、串内路径、ndjson `/rows/i` 约定）。
- **日志零原键**：所有场景 `日志含原值 = false`、`where 含原值 = false`（`log.json` 与 `review-checklist.md` 两交付件均核）。
- **valueFp = 原键指纹**：形态合规 4/4，且逐条等于 `fp8(原键)`。
- **name 值位的 rule/action 如实**（第四轮 BLOCK-A 收口的语义专项）：

```
{"rule":"KEY-OPAQUE","action":"hash","where":"…/tree/kids/0/name",  "fp":"sha256:8b1a0cbe"}   ← 不透明名 → 指纹代理
{"rule":"VR01","action":"mask","where":"…/tree/kids/1/name","fp":"sha256:7a83977e"}          ← 手机号形名 → mask（值位语义，保持既有契约）
struct 内实测：phone 名位 → "139****5555"（mask 就地替换）；不透明名位 → sha256:…（代理）
```

规则 id 与动作与「值形态按自身动作、不透明串才代理」的设计声明一致。

---

## R7. 递归边界 10 项（用户 §5）— **9/10 PASS（1 项为已登记边界）**

| 项 | 结果 | 附注 |
|---|---|---|
| ① 第一层 map 键（串内 JSON） | **PASS** | |
| ② 三层对象嵌套 | **PASS** | |
| ③ 声明式入口（`digest.sample`） | **PASS** | 代理在位、where 可解析 |
| ④ 多层序列化 | **1–6 层 PASS；7–8 层 LEAK** | `DEEP_SCAN_MAX=6`，schema 追记⑥已登记（NOTE-4） |
| ⑤ `digest.keys[]` | **PASS** | 单层代理、无双重哈希（R3） |
| ⑥ `digest.sample` | **PASS** | |
| ⑦ safe 键不误伤 | **PASS** | |
| ⑧ structural 不改写 | **PASS** | R3 全清单 |
| ⑨ 两敏感键并存不合并 | **PASS** | |
| ⑩ 同键多次稳定 | **PASS** | |

---

## R8. Negative proof — **仓库 26/26 复跑属实；自设计 7 组 4 杀 3 存活（存活 = 断言缺口，其中 1 组直接对应 BLOCK-D 的真实输入）**

**方法**：`mutate5_repo.js` = 仓库 `.scratch/dynkey/mutate2.js` **26 组 patch 体逐字复制**、仅把 `ROOT` 重定向到沙箱（`probe-r1` 同法）；`mutate5_mine.js` = reviewer 自设计 7 组（机制与仓库 26 组不重复）。全部注入沙箱 `dist/` 编译产物，逐次 sha256 校验字节级复原。

### 仓库 26 组复跑 → **26/26 KILLED（属实）**

失败点与机制对应（节选）：`m1/m2/m3/m4/m5/m6`（主回归/碰撞/单引号/键位/编码/裸 key 各 FAIL）、`n1–n5`（作用域继承/不透明支/文本键位/keyNameRule 中枢/幂等护栏）、`p1–p6`（URL 名/头名/字段名/paramKeys/分段）、`q1–q4`（头名 provenance/分段扩面/分隔符/内联语法面）、`r1–r5`（name 值位/queryKeys/fragment/语法族/保守判据）。基线 `verify` = **14/14 pass**。

> **但须点名**：`r2_querykeys_off` 的「杀死」证明的只是**自造形态**（测试用例把 `queryKeys` 构造成 `[{key: …}]`，见 `tests/redaction-dynamic-key.test.ts:561-566`），**与生产形态 `string[]` 不符**——即该锁对真实落点（BLOCK-B）是**真空锁**。变异「全杀」在此向量上不构成修复有效性的证据。

### reviewer 自设计 7 组（新机制）

| # | 名称 | 机制 | 杀否 | 定性（注入后亲手复跑判定） |
|---|---|---|---|---|
| uA | `objectpath_segment_branch_off` | 对象路径分段支关闭 | **KILLED** | 复核锁㉔ FAIL（断言有牙） |
| uB | `name_position_needs_value_sibling` | name 位判定回退到「须有 value 兄弟」 | **KILLED** | 复核锁㉖① FAIL |
| uC | `header_target_layer_switch` | 头名靶层误换 jsonKey | **KILLED** | 主回归 + 编码变体用例 FAIL |
| u3 | `canonical_gate_off` | canonical 百分号门失效（通用 decode） | **KILLED** | 复核锁㉔ 文本名字位 FAIL |
| u1 | `segment_minlen1` | 分段过滤阈值 `>=2` → `>=1` | **SURVIVED**（14/14） | **判别性探针证实 = 反证捕获了 BLOCK-D 的输入**：基线 `配.Kq7xT2mVpR4t` **不**被改名（漏），注入后**被改名**（修复方向）→ 说明 `segs.length<2` 守卫把单字符前缀挤出分段支，**回归无此输入**（对应 BLOCK-D） |
| u2 | `opaque_min11` | `isOpaqueKey` 阈值 12 → 11 | **SURVIVED** | 判别性探针：注入后 11 字符键 `Kq7xT2mVpR4` **被改名**（基线不改）→ **过度改写性质无锁**（断言缺口，无活体泄漏方向） |
| u7 | `generic_guard_off` | 语法族幂等护栏（`REDACTED_FORM_RE`/占位符跳过）移除 | **SURVIVED** | 判别性探针（代理名再入语法族/双重哈希形态）**三探针均 same** → 该护栏在此注入形态下无可观察差异 = 断言缺口（非活体缺陷） |

**组数合规性**：用户要求「≥3 组新变异」→ 交付 7 组；与仓库 26 组机制不重复（uA/uB/uC/u1/u2/u3/u7 均为新锚点）。
**复原验证**：26×（仓库）+ 7×（自设计）+ 3×（判别探针）×2 = 全部注入后写回并 sha256 复核一致（脚本内建 `!== orig → exit 4`，全程零失败）。

---

## R9. 幂等与确定性 — **PASS**

- 同 raw 两轮 `runOrganize`：`analysis/` **18 文件全字节一致**（含代理名）；raw **逐字节只读**（48→48 文件哈希一致）。
- 同内存文档二次 `redactDoc` pass：键名逐字节稳定、台账 **1→1 不增**（幂等护栏生效）。
- 声明式入口 `redactUserDataKeys` 二次调用：稳定、台账 **1→1 不增**。

---

## R10. T15 既有回归 + T15→T16 contract + 受影响面 + 自写生产 E2E — **现有断言面 PASS；自写 E2E A/B 组 FAIL**

- **4 个受影响测试文件**（沙箱实跑）：`redaction-dynamic-key` **14/14**、`organize-redaction` **14/14**、`redaction-consumer-contract` **2/2**、`organize-evidence` **36/36** = **66/66 PASS**。
- **自写生产 E2E**（`probe-r10.js`：`runOrganize` + `exportBundle` + `assertEvidenceReachable`）：

| 组 | ① B 类零明文 | ② 日志零原键 | ③ where 解析 | ④ assertEvidenceReachable | ⑤ bundle 零明文 | ⑥ 代理在位 | ⑦ raw 只读 |
|---|---|---|---|---|---|---|---|
| A（声称已覆盖向量） | **false**（correlation.json 明文） | true | 9/9 | **true（抓不到）** | **false** | true | true |
| B1 七清单名字位 | **false**（correlation/coverage/endpoints） | true | 2/2 | true（抓不到） | **false** | true | true |
| B2 `queryKeys[]` | **false**（pages.json） | true | 6/6 | true（抓不到） | **false** | true | true |
| B3 嵌套 URL 名位 | **false**（network.ndjson） | true | 0/0（零台账） | true（抓不到） | **false** | false（真空） | true |
| B4 语法族相邻形态 | **false**（net-ws ×3） | true | 1/1 | true（抓不到） | **false** | false（真空） | true |

- **判别性**：A/B 与「已修形态对照」（fragment + `filename*` 名位 clean、X1 clean）在同一判据下结果不同 ⇒ 判据非恒真，非工具假阳性。
- **结论**：现有 14 用例与 66 项受影响断言面**全绿而缺陷可达**；`assertEvidenceReachable` 8 项全 PASS 也**抓不到**本批向量。**回归通过 ≠ 缺陷关闭**，这是本轮验收判 BLOCK 的关键。

---

## R11. 全量 `npm test` — **388/388 PASS（与基线一致）**

沙箱 `npm test`（pretest 重建 + `node --test dist/tests/*.test.js`）：**tests 388 / pass 388 / fail 0 / `not ok` 0**，EXIT=0（duration 79.7s）。本次 **未出现** runner flake（`Unable to deserialize cloned data`）。`npx tsc -p tsconfig.json` EXIT=0。

---

## R12. 文档一致性 + S0/S1/S2 分类表复核 — **计数属实；四处关键声称被证伪**

| 声称（`docs/schema-v0.1.md` 2026-09-17 追记 / `PROGRESS.md` §1.6 / commit） | 实测 | 判定 |
|---|---|---|
| `tests/redaction-dynamic-key.test.ts` **14 用例** | `grep -c '^test('` = 14；沙箱实跑 14/14 | **属实** |
| 变异 **26/26 全杀** | 沙箱重定向复跑 **26/26 KILLED**、逐次 sha256 复原 | **属实**（但 `r2_querykeys_off` 杀的是自造形态，见 R8 点名，**不构成 BLOCK-B 修复证据**） |
| 追记 ⑩㈡「**`pages[].urlPattern.queryKeys[]`** 已收口——键位一律指纹代理」 | 真实形态（`string[]`）实测仍明文（BLOCK-B）；代码分支只认 `[{key}]`；回归锁测试的是自造形态 | **不实（过度声称）** |
| 追记 ③㈣ / ④「名字位六类 + 文本名字位语法族（multipart·YAML·XML·JSON Pointer·JSONPath·JS·protobuf）」 | 列名形态成立；**七清单面 name 位（BLOCK-A）与同族相邻形态（BLOCK-E）仍明文**；XML 元素名**带属性**、PI、CSS at-rule、JS 反射实参、无 `=` 裸项均未覆盖 | **不完整（过度声称）** |
| 追记⑤「过度改写 67 键改名 9 = 13.4%」 | 我的等量级样本：结构域 0/44 = 0%（键位口径）、user-data 域 6/44 = **13.6%** —— **同量级** | **属实（口径一致）** |
| `PROGRESS §1.6` S2 表「`paramKeys[].key` **等派生视图**……**本轮已覆盖该落点**」 | `urlPattern.queryKeys[]`（同类派生视图、第三/四轮点名落点）未覆盖 | **不成立** |
| `PROGRESS §1.6` S2 表「长度量词上限、`DEEP_SCAN_MAX=6`……均为**非明文逃逸**的覆盖边界」 | 实测 121 字符键（net-ws）与 7 层序列化**均为明文逃逸**（可达性中低但确为泄漏）；定性措辞不成立 | **措辞不实（NOTE，需校正）** |
| `PROGRESS §1.6`「**当前无未处理 S0；S1 项为零**」 | 本轮 7 组新 B 类明文（3 组为第四轮原向量残面/空修） | **不成立** |
| 标题「三轮复审收口」vs 表内「三轮复审待收」vs 正文「独立复审四轮均出 BLOCK」 | 内部措辞自相矛盾（三轮/四轮混用） | **NOTE（无实质影响）** |
| commit `9952e76` 声称「四轮 BLOCK 向量全 clean（19 clean + fail-closed）」 | 「全 clean」被 BLOCK-A/B/E 证伪；14 用例/26 变异/388 门禁属实 | **前半不实** |
| 任务书点名提交 `6e9ad68` | master 上不可达（dangling）；同内容为 `2e214ca`（树完全相同） | **NOTE（历史重写残留）** |

**文档↔实现一致性小结**：计数类声称（用例/变异/门禁）全部属实；**能力类声称有 3 处过度**（queryKeys 空修、语法族族宽、七清单名字位面），与实现的实际覆盖不一致。

---

## 新发现分级

| 级别 | 编号 | 内容 | 影响 T17 RELEASE GATE？ |
|---|---|---|---|
| **BLOCK** | **A** | **七清单名字位明文**：控件可访问名 = 秘密 → `coverage.json`（`discovery[].name`、`reportView.*.names[]`）/`correlation.json`（`actionName`）/`endpoints.json`（`triggeredBy[].action`/`actionName`）；证据包面已改名、七清单面明文（同一属性自相矛盾）；bundle 同命中 | **是**（第四轮原向量残面，生产常态路径） |
| **BLOCK** | **B** | **`pages[].urlPattern.queryKeys[]` 空修**：只认 `[{key}]` 自造形态，真实 `string[]` 仍明文；回归锁对真实落点恒定真空 | **是**（B 类明文，`pages.json` + bundle） |
| **BLOCK** | **C** | **嵌套 URL 名字位**：URL 值内嵌编码 URL 的内层参数名明文（`evidence/network.ndjson`，零台账） | **是**（B 类明文） |
| **BLOCK** | **D** | **单字符前缀段**：`配.<S>` / `配[<S>]` / `配 <S>` 逃出分段支（`segs.length<2` 守卫）；命中 `endpoints.json`/`network.ndjson`/`net-ws`/`body-digests`；第三轮「CJK 前缀已覆盖」只对 ≥2 字符成立 | **是**（B 类明文；自设计变异 u1 直接捕获） |
| **BLOCK** | **E** | **文本名字位语法族相邻形态**：XML 元素名带属性（同标签开/闭标签一处改名一处明文）、PI、CSS `@media/@supports` 条件、JS `Reflect.set`/`defineProperty`/`Map.set` 实参、无 `=` 裸 form 项（文本路径；URL 路径已修）→ `net-ws.payload.text`、`body-digests.sampleText` | **是**（B 类明文，证据包按需介质） |
| **BLOCK** | **F** | **内联键长量词 `{1,120}`**：121+ 字符不透明键在文本/内联路径明文（对象/头名路径已覆盖）——虽曾在 S2 表登记「长度量词上限」，但**定性为「非明文逃逸」不成立**，实为可达明文逃逸且与对象路径不一致 | **是**（B 类明文；连同文档定性校正） |
| **BLOCK** | **G** | **负向证明真空**：`㉖②` 对 `queryKeys[]` 的锁测的是自造形态（与 B 配套）；`r2_querykeys_off` 的「被杀」不证明真实落点被保护 | **是**（证据包有效性缺陷，随 B 收口一并重写） |
| NOTE | 1 | 断言缺口：`u2`（不透明阈值无锁，注入后 11 字符键被过度改名）、`u7`（语法族幂等护栏无观察差异）——注入后 14/14 全绿、无泄漏方向 | 否，建议补锁 |
| NOTE | 2 | 值位自由文本不透明串不覆盖（`boundary=`、SSE `id:`、`xlink:href="#…"`、`@id`、`report-to` group、WS 子协议、URL path 段）——既定「值形态兜底」覆盖面，建议读档口径写明 | 否 |
| NOTE | 3 | 7 层序列化 LEAK（`DEEP_SCAN_MAX=6`）、全角纯 CJK 域键不命中（ASCII 字符集边界）、跨对象碰撞无检测——已登记/同族边界 | 否 |
| NOTE | 4 | `PROGRESS §1.6` S2 表「非明文逃逸」措辞与「当前无未处理 S0；S1 项为零」结论须随本轮 BLOCK 收口重写；标题三轮/四轮自相矛盾 | **否（安全无涉）但影响 T17 文档收口** |
| NOTE | 5 | 任务书点名的 `6e9ad68` 在 master 不可达（dangling，内容与 `2e214ca` 相同）——历史重写残留，易致引用混乱 | 否 |
| NOTE | 6 | `name:"张三丰"` 之类裸 `name` 键不在 KR15 词表（`username/nickname/realname`）——既有规则面，非本轮引入 | 否 |
| NOTE | 7 | 头名碰撞在生产入口抛错时 `runOrganize` 整体失败（无半成品落盘）——fail closed 语义正确，但「对象保持逐字节不变」的断言面只在引擎级可验 | 否 |

---

## 绕过尝试清单（全量如实，含未成功者）

**成功（B 类明文 → BLOCK）**
1. 控件可访问名（秘密）经 `action.click` 归因 → `coverage.json`/`correlation.json`/`endpoints.json`（A）
2. 同上，`reportView.buttons/link/formControls/unexploredEntries[].names[]`（A）
3. `pages[].urlPattern.queryKeys[]`（真实 `string[]`）（B）
4. `net.request` URL query 值内嵌编码内层 URL 的参数名（C）
5. `配.<S>` 单字符 CJK 段（URL 参数名 → endpoints.json）（D）
6. `配[<S>]` 单字符 CJK 段（头名 → network.ndjson）（D）
7. `配 <S>` 单字符 CJK 段（对象键 → net-ws + body-digests）（D）
8. `<name attr="1">` XML 元素名带属性（E）
9. `<?name …?>` 处理指令（E）
10. `@media (name: …)` / `@supports (name: …)`（E）
11. `Reflect.set(obj, '<S>', 1)` / `Object.defineProperty(o, '<S>', …)` / `m.set('<S>', 1)`（E）
12. `a=1&<S>` 裸 form 项（无 `=`；文本路径）（E）
13. 121/122/128 字符键的内联形态（socket.io 前缀帧 / 截断副本）（F）

**未成功（修复有效）**：R2b 全清单（约 40 项），要点：同秘密多位置组合（×4/×5）、11/12 字符边界、120 字符键（对象/头名面）、零宽字符（ZWSP/BOM/ZWJ）、大小写混用、混合全/半角、双重编码/非 canonical 转义、multipart `boundary=`/嵌套 `name=`/`_charset_`、ICU select 名位、SVG 属性名、CSS `var(--…)`、JS 展开/`o[<S>]`/`dataset`、HTTP/2 `:path` 内 query、`Link`/`Refresh` 头内 URL、CSP/`report-to` 键名、`Set-Cookie` 属性名、SAML/graphql variables、全角键（同族 CJK 排除仍成立）。

---

## S0/S1/S2 分类表的独立复核结论（用户 §8）

| 分类表行 | 原分类 | 我的独立复核 | 结论 |
|---|---|---|---|
| dynamic JSON key（对象键位） | S0 → 已修复 | 证据包面实测全清（R1/R10） | **成立** |
| 裸 `key` 头名 | S0 → 已修复 | 独立复现 clean（KR03 `^(key)$`） | **成立** |
| 三类编码变体（键位+值位） | S0 → 已修复 | 独立复现 clean；嵌套编码体仍残（BLOCK-C，属**新面**） | **成立（新面另计）** |
| 秘密作 JSON 属性名 | S0 → 已修复 | 对象路径成立；文本/七清单面残（BLOCK-A/E） | **部分成立** |
| `paramKeys[].key` 等派生视图 | S2 / 不阻塞 | **不成立**：真实 `queryKeys[]` 未覆盖（BLOCK-B），该行「本轮已覆盖该落点」为真空锁 | **应升格 S0** |
| 长度量词/DEEP_SCAN/跨对象碰撞 | S2 / 非明文逃逸 | **定性不成立**：121 字符键为可达明文（BLOCK-F）；7 层为明文（可达性低） | **应改写定性** |
| VR04 `10/8`、KR11–13 介质追认 | S2 | 非本轮对象，无异议 | 保留 |

### **是否有未处理 S0？——有。**

独立复核判定为 **未处理 S0（新）**：BLOCK-A（七清单名字位）、BLOCK-B（queryKeys 派生视图——原 S2 行应升格）、BLOCK-C（嵌套 URL 名位）、BLOCK-D（单字符前缀段）、BLOCK-E（语法族相邻形态）、BLOCK-F（121+ 键内联）。因此 `PROGRESS §1.6`「当前无未处理 S0；S1 项为零」**不成立**，须随收口重开分诊并重写该表与 schema 追记 ③④⑩ 的能力声称。

---

## 主仓零改动自查

- `git status --porcelain | grep -v '^?? .scratch'` → **输出为空**（主仓 `src/` `tests/` `config/` `docs/` 及全部受版本控制文件零改动）。
- 全部实验在 `D:/development/dynkey-review5`（HEAD）、`D:/development/dynkey-review5-old`（旧基线）与 `.scratch/dynkey-review5/`（探针、变异、报告）内完成；变异注入对象为沙箱 `dist/` 编译产物，逐次 sha256 字节级复原（26+7+3 组全通过）。
- 沙箱拆除按纪律执行（先 `fs.unlinkSync('<sbox>/node_modules')` 再 `git worktree remove --force`）。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review5 9952e76
git worktree add --detach D:/development/dynkey-review5-old 39c9332
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review5/node_modules','junction')"
node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/dynkey-review5-old/node_modules','junction')"
(cd D:/development/dynkey-review5 && npx tsc -p tsconfig.json)
(cd D:/development/dynkey-review5-old && npx tsc -p tsconfig.json)

cd D:/development/网页采集/.scratch/dynkey-review5
node probe-r1.js        # R1：17 类向量旧/新生产对照
node probe-r1b.js       # 取证：name 位 / queryKeys / 分段 / 内联
node probe-r1c.js       # 校正整键代理 + 裸 form 项（文本面对照）
node probe-r2a.js       # BLOCK-A 生产最小反例（同一控件名 证据包面 vs 七清单面）
node probe-r2b.js       # R2 引擎级 11 组 58 项
node probe-r2c.js       # BLOCK-A/B/C 生产确认 + bundle + assertEvidenceReachable
node probe-r2d.js       # BLOCK-E 生产逐形态 + 多位置组合对照
node probe-r2e.js       # BLOCK-D 单字符前缀（旧/新对照）
node probe-r2e2.js      # BLOCK-D 空格分隔复核
node probe-r2f.js       # BLOCK-F 长键
node probe-r3r7.js      # R3/R4/R6/R7/R9 汇总
node probe-r4c.js       # R4 键位口径复算
node probe-r5.js        # R5 碰撞（真实 sha256-8 暴力搜索）
node probe-r7b.js       # R7 ⑧⑨⑩ + R9
node probe-r10.js       # R10 自写生产 E2E（A/B 组）
node mutate5_repo.js verify && node mutate5_repo.js all   # 26/26
node mutate5_mine.js verify && node mutate5_mine.js all   # 4/7 杀（3 存活=断言缺口）
node probe-z5b.js       # 存活变异判别性探针（u1 = BLOCK-D 的直接证据）
(cd D:/development/dynkey-review5 && npm test)            # 388/388
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`**（BLOCK-A…G 均为 B 类明文/证据包缺陷、全部经生产入口复现、bundle 副本同样命中；NOTE-1…7 附属）。
