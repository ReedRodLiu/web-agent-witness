# T15 dynamic-key security patch — 第九轮独立复审报告（收口判定轮）

**模型自检门（用户 §0）**：本会话模型标识 = `f84a0620-ef7c-4cda-a355-e04c2cf585d8/deepseek-v4-flash` → **deepseek-v4-flash，门 PASS**（如实注明；不作结论依据）。

**审查方**：全新独立审查子代理（第九轮；未参与本补丁任何实现；未采信实现方与前八轮自述——所有结论均以我亲手实测为准；全部探针/变异脚本本轮**自写**）。
**审查对象**：主仓 HEAD `64483ae`（`git rev-parse HEAD` 实测）。
**对照构建**：`69d1813`（第八轮）、`39c9332`（票 15 原始）。
**沙箱**：`D:/development/dynkey-review9`（HEAD）、`D:/development/dynkey-review9-r8`（69d1813）、`D:/development/dynkey-review9-old`（39c9332）、`D:/development/dynkey-review9-mut`（变异注入用 HEAD 副本）；均 `git worktree add --detach` + node_modules junction + `npx tsc -p tsconfig.json`（**四份 EXIT=0**）。全部实验在沙箱与 `D:/development/网页采集/.scratch/dynkey-review9/`；主仓工作树零触碰（末尾自查）。

---

## 裁定（本轮门禁）

# **T15 DYNAMIC-KEY SECURITY PATCH = BLOCK**

**判决依据（三条，均为我亲手实测、生产入口可达）**

1. **裁定类的原始面（秘密作 JSON dynamic property name / map key）在 HEAD 仍未闭合**：**无容器信号**（根级 / 任意非凭证容器 / 数组元素）的 map 键，只要键形态落在 `isOpaqueKey` 的四个门槛之外（**无数字** / **含空白** / **长度 <12** / **CJK 紧邻拼接**），即在 B 类明文。生产实测：`analysis/evidence/body-digests.ndjson` 的 **`digest.keys[]` 与 `digest.sample` 双双明文**、**台账 0 条**、bundle 副本同命中、capture 期 pass-through、`assertEvidenceReachable` 15/15 全绿、`verifyArchive` pass、391 门禁全绿（**完全不可见**）。
2. **第八轮 BLOCK-B 的一条列名向量（AWS 形字母秘密）在 HEAD 仍为明文**：本轮补丁把分词字符类扩到 `- . _ +`，但该向量的失败根因是 `isOpaqueKey` 的**「必须含数字」**门槛（`wJalrXUtnFEMI`、`bPxRfiCYEXAMPLEKEY` 全字母无数字）——**根因未动**，故修复未命中；同类「纯字母 ≥12」形态在值/文本位与路径类字段同样明文。
3. **实现方自己登记的「未修残余 S0」（值位分隔符开放空间）在 HEAD 仍复现**：`net-ws.ndjson` 载荷文本明文（空格分隔秘密整串在位），与 ⑭ 追记「这两项未修、如实登记」一致 —— 即 **PROGRESS §1.6 自述「本轮不声称无未处理 S0」成立，且 §13 T17 放行条件「无未处理 S0」不满足**（该条口径承自第六/七/八轮报告对用户 §13 的转述；§13 原文不在本会话上下文，此为**转述性引用**，本报告结论不依赖该条亦可由第 1 条独立成立）。

**同时如实认定第八轮收口的**净成果**（不抹杀）**：第八轮三组的**混合大小写实例**确已真修复（`hash`/`fileHash`/`CacheDigest`/`hashtag`/`sha256` 非 hex 值、`hashPath`/`digestPath`、`dop_v1_<64hex>`、`item_<随机>` —— 旧构建明文 → HEAD clean 且代理在位）；七轮 63 条列名向量 HEAD **63/63 clean**（旧构建 0/63）；核心不变量（structural 保护 / 安全键豁免 / 碰撞 fail-closed / 幂等确定性 / raw 只读 / where 全解析 / T15→T16 指纹同源）本轮全部复测达标；`npm test` **391/391**。

**BLOCK 的净影响**：本轮第 1、2 条属**裁定类面的未闭合**（用户裁定的 SECURITY DEFECT 类别未真正关闭），非「已登记边界的重申」——详见 R4 的登记归属核对（键位面的「无数字/空白/短串」**未以键位名义登记**；AWS 形字母串的根因**未登记**）。

---

## R1. T1：第八轮 BLOCK-A/B/C + 路径复数/派生 —— 旧 `69d1813` vs HEAD `64483ae`（**部分收口**）

**方法**：`probe-t1.js`（自写，26 向量；全部经生产入口 `runOrganize` + `exportBundle`；判据 = B 类全量文本零明文 + 代理在位 + 台账）。两构建逐向量对照：

| 组 | 向量（值形态） | R8 `69d1813` | HEAD `64483ae` | 判定 |
|---|---|---|---|---|
| **BLOCK-A** 摘要宽排除 | `hash`/`fileHash`/`CacheDigest`/`hashtag`/`checksum`/`digest` = 混合串 | **6/6 LEAK** | **6/6 clean + 代理** | **真收口** |
| | `sha256` = 非 hex 混合串 | LEAK | clean + 代理 | **真收口** |
| | `hashPath`/`digestPath` = `body>#<混合串>` | 2/2 LEAK | 2/2 clean + 代理 | **真收口** |
| | **`etag` = 24hex / `md5` = 48hex / `sha256` = 32hex**（用户 payload 内、精确归档字段名 + 纯 hex 值） | LEAK | **LEAK（3/3 仍明文）** | **未收口（设计保留）** |
| **BLOCK-B** 值位分隔符 | 空格分隔（`Zq7xK2mV pR4tHm3p`） | LEAK | **LEAK** | **未收口（已登记残余 S0）** |
| | **斜杠 AWS 形（字母-only）`wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`** | LEAK | **LEAK（根因未动）** | **未收口（未登记根因）** |
| | 冒号分隔 | clean（片段 `K9mP2nQ7` 残留） | clean（**片段仍残留**） | 部分改写残留 |
| | 点分隔 / `+`base64 | clean / clean | clean（代理 `/` clean） | 收口 |
| **BLOCK-C** 机器 token 形 | `item_<随机>`（含大小写混合）/ `ghp_<混合>` | LEAK / clean | **clean + 代理** | **真收口** |
| | **`snap-<14 全小写>` / `dop_v1_<16hex>`**（12–19 全小写） | LEAK | **LEAK（2/2）** | 未收口（已登记残余） |
| **D 路径复数/派生** | `hashPath`/`digestPath` 用户值（上表） | LEAK | clean | 真收口 |
| **E 同串空白+CJK** | `Zq7xK2mVpR4t Hm3pLd9wXc2Q` | clean | clean | 收口 |

**汇总**：R8 LEAK **21/26** → HEAD LEAK **10/26**（`A6 etag+24hex`、`A7 md5+48hex`、`A10 sha256+32hex`、`B1 空格`、`B3 AWS 斜杠`、`B7 sess_ 小写`、`C2 snap- 小写`、`C4 dop_v1_16hex`、`D1 全小写 20`、`D2 全小写 16`）。**bundle 与 analysis 命中完全一致**（10/26），台账 0 条不含任何原秘密（19 条条目零原值）。

**结论**：第八轮三组**未全部收口**：A 组的「用户 payload 内容副本内、精确归档摘要名 + 纯 hex 值」子面按设计保留（明文）；B 组的两次真实失败（空格、AWS 字母形）均仍在；C 组的实例修复依赖大小写/长 hex 信号，12–19 全小写字面形态仍明文。

---

## R2. T2a：七轮列名向量回归（旧 `39c9332` vs HEAD）— **PASS**

**方法**：`probe-r1.js`（自写，**63 条向量**：轮 1–8 全部列名形态 + 名位/编码变体/语法族/兜底面；旧构建与 HEAD 各跑一次）。

| 构建 | 结果 |
|---|---|
| 旧 `39c9332` | **LEAK 63/63**（全部零代理零台账） |
| HEAD `64483ae` | **clean 63/63**（代理在位；无 THREW、无前提缺失） |

→ 七轮列名清单在**其实例形态**上全部真修复（与第八轮结论一致，本轮独立复现）。

---

## R3. T2b：代表性绕过尝试（攻击矩阵 **114 向量 / 12 组**）— **55 LEAK**

`probe-attack9.js`（自写）。逐组结论：

| 组 | 假设 | 结果 |
|---|---|---|
| G1 `%` 让路边界面（前缀/内嵌/半截/双重/大小写） | 6 向量 | **全 clean**（真正关闭） |
| G2 分隔符开放集 | 8 向量 | **LEAK 3**：空格 2 段、空格多段、连字符+全小写（`abcdef-ghijkl-mnopqr`） |
| G3 随机性信号边界 | 10 向量 | **LEAK 5**：16hex 小写、base36 20 小写、纯字母混合 24/36、纯字母小写 30 |
| G4 **键位判据边界** | 10 向量 | **LEAK 7**：无数字 24/36、空格 2/3 段、NBSP 段、CJK 紧邻、长度 11 |
| G5 摘要字段 × 值形态（40 组合） | 40 | **LEAK 22**：全部 `shaX/md5/etag` 精确名 + 纯 hex（3 长度档 × 6 名）+ `hash/sha256Path/fileHash` + hex32 |
| G6 结构上下文非兜底面字段 | 10 | **LEAK 10**（title/text/note/snippet/message/comment/summary/content/label/caption） |
| G7 URL 通道路径段 | 6 | **LEAK 6**（repUrl 段/UUID/24hex/下划线、href、wsUrl、endpoint） |
| G8 机器 token 形真实秘密 | 6 | **LEAK 1**（`snap-<14 全小写>`）；`item_`、`ghp_`、`sk_live_`、`xoxb_`（含大小写混合）clean |
| G9 误伤（保全）面 | 8 | **0 LEAK**：机器 id/派生路径串/普通散文/编码路径/schema 键/安全映射/记录字段名逐字保持 |
| G10 递归面（3 层/截断/socket.io/转义内嵌/INI） | 5 | **全 clean** |
| G11 头名 + 名字位 | 1+3 | 头名 **LEAK**（无数字 24、空格 2 段）；名字位 3/3 clean |
| G12 引擎二次 pass 幂等 | 1 | **稳定**（台账不增） |

**生产复现（键位面，判定的核心）** —— `probe-container.js` / `probe-verdict.js`（均经 `runOrganize` + `exportBundle`）：

| 载荷 | `digest.keys[]` / `digest.sample` | 台账 |
|---|---|---|
| `{"secrets":{"<纯字母26>":{…}}}` | **明文** | — |
| `{"keys":{…}}` / `{"apiKeys":{…}}` / `{"vault":{…}}` / `{"passwords":{…}}`（串内 JSON 路径） | **明文** | 0 |
| 根级 `{"<纯字母26>":{"sid":1}}` | `["ZqXmKpRtVnHbLdWgJfYsQc", "…sid"]` + sample 明文 | **0** |
| `{"data":{"<纯字母26>":…}}`（非凭证容器） | `["data","data.<明文>",…]` | **0** |
| `{"a":{"b":{"<纯字母26>":…}}}` | 明文（深链） | **0** |
| `[{"<纯字母26>":…}]`（数组元素） | 明文 | **0** |
| 根级 `{"Zq7xK2mV pR4t":…}`（空格键） | 明文 | **0** |
| 根级 `{"a1b2c3d4e5f60718":…}`（16hex） | 明文 | **0** |
| 对照 `{"sessionMap":{"Zq7xK2mVpR4t":…}}` | 代理在位 | 1 |

**捕获期门控**：上述全部键位/值位形态经 `createSuppressEngine().suppressText` 实测 **pass-through**（capture 不阻断）→ 生产链两段都放过，非合成不可达。
**判据非恒真**：同一 run 内混合串对照 clean + 代理 + 台账在位，相邻形态 LEAK + 0 条 → 判据有区分度。

**门禁盲区**（`probe-e2e.js`，明文在位状态下）：`assertEvidenceReachable` **pass=true，15/15 检查全绿**；`verifyArchive` pass=true；391 项门禁全绿；17 用例全绿 → **现有全部机器门禁对本轮 LEAK 零观测**。

---

## R4. 新 B 类明文形态 + 未修残余的独立复核结论

### 4a. 本轮**新**发现（未以该名义登记）

| 编号 | 形态 | 落点 | 证据 |
|---|---|---|---|
| **N1 键位（裁定面）无数字键** | `{"<纯字母 ≥12>": …}`（无数字 → `isOpaqueKey` 门槛①失败）；根级/非凭证容器/数组元素/深链 | `evidence/body-digests.ndjson#/rows/N/digest/sample`（**`digest.keys[]` 同步明文**）、bundle 同 | 生产实测；台账 0；`probe-container.js` |
| **N2 键位含空白** | `{"<A> <B>": …}`（空格/NBSP/全角均含 `\s` 或全角，`isOpaqueKey` 门槛②失败） | 同上 | 同上 |
| **N3 键位长度 <12 / CJK 紧邻** | `{"Zq7xK2mVpR":…}`、`{"配置Zq7xK2mV":…}` | 同上 | 同上 |
| **N4 非凭证容器名开放集** | `keys`/`apiKeys`/`vault`/`passwords` 等语义凭证容器**不在 KR 名单** → 其内键失去作用域支 | 同上 | `probe-container.js`（15 个容器名中 4 个明文） |
| **N5 AWS 形字母秘密（值/文本位 + 路径字段）** | `wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`（段全字母无数字 → 门槛①失败）；补丁扩分词类**不解决**该根因 | `evidence/net-ws.ndjson`、`coverage.json` 路径字段 | 生产实测；`probe-t1.js` B3 两构建 LEAK、`probe-dot.js`；**注**：该串作**键位**时命中（含 `/` 触发分段支，`probe-slashkey.js` 实测代理 + `KEY-OPAQUE` 台账）——故 N5 严格限于值/文本位与路径字段 |
| **N6 摘要排除作用于用户内容副本** | 用户 payload 内 `sha256/etag/md5` 名 + 纯 hex 值 → 整叶保留（排除判据**无上下文门**） | `digest.sample` 明文 | `probe-surfaces.js` S3/S4、`probe-verdict.js` |
| **N7 路径类字段判据后缀空隙** | `pathSegments`/`locator`/`xpathExpr`/`sourceReference`（非列举后缀）→ 明文 | `coverage.json`（engine 级；现网 schema 无此字段 = 无活体路径） | `probe-verdict.js` |

### 4b. 未修残余的独立复核（对照 ⑭ 追记与 PROGRESS §1.6 登记）

| 登记项 | 我的复核 | 结论 |
|---|---|---|
| ⑭「值位分隔符开放空间（空格等）为未修残余」 | **实测成立**：`net-ws.ndjson` 明文、整串在位、0 台账；键位同样明文且**未以键位名义登记** | 成立 + **登记面不完整**（键位缺失） |
| ⑭「结构上下文非兜底面字段为未修残余」 | **实测成立**（G6 10/10 LEAK，含 `title`/`text`/`note`/`value`） | 成立 |
| ⑬「全小写无下划线 12–19 位不保证覆盖（可达性低）」 | **实测成立**（D1/D2/C2/C4、路径字段、16hex） | 成立（「可达性低」措辞仍偏乐观：`sess_/snap-/dop_v1_` 为常见 id 形态） |
| ⑭「归档自校验值（精确名 + 纯 hex）保留」 | 实测成立，但**未登记覆盖代价**：同一判据也放过用户 payload 内的 hex 秘密（N6） | **登记不完整** |
| ⑭「含 `.` 的 token 一律跳过（派生路径/结构标识）」 | 实测成立；代价 = 一切含 `.` 的秘密在兜底面失候选（`sess.9f3ka2mx7q1zb4c8d` 明文），且**该守卫使 ㉙⑤「机器 token 不代理」锁失效**（见 R5 v5：去掉守卫后长度阈值放宽不再被套件杀死） | 代价**部分**登记（未登记锁失效） |
| PROGRESS §1.6 S2 行「描述性命名的长 id 在路径类字段（全小写+下划线）= **非明文逃逸**（仅可读性）」 | **与实测矛盾**：`sess_9f3ka2mx7q1zb4` 作**根级 map 键**实测明文（`digest.sample`），属**明文逃逸**（第八轮 NOTE-7 已指出，HEAD 未更正） | **定性错误延续** |
| PROGRESS §1.6「S1 项为零」 | 与同表「结构上下文非兜底面字段 = S1（边界待裁定）」自相矛盾 | 自洽性缺口 |

---

## R5. T2c：变异负向证明（自设计 **15 组**，与仓库 35 组 / 第八轮 9 组不重复）

**方法**：`mutate9.js` + `probe-mut-obs.js`（自写）。在沙箱编译产物 `dist/src/organize/redaction.js` 注入；每次同时跑 (a) 四个受影响测试文件（基线 **69/69**）(b) 定向可观测向量集（与基线逐行 diff）→ 区分「被套件杀死」「套件盲区但行为可观测」「等价冗余」。

| 变异 | 机制（回退/放宽） | 套件 | 定向可观测 | 判定 |
|---|---|---|---|---|
| v1 摘要排除放宽为子串 | 第八轮 BLOCK-A 原形态 | 69/69 | `hashPath`/`hash` 字段/`hashtag` → LEAK | **SURVIVED = 套件真盲区**（㉙④ 只锁保留方向，不锁半径） |
| v2 分词去 `_` | 下划线失候选 | **0/4 KILLED** | — | 被杀死 |
| v3 分词去 `+` | base64 尾段失候选 | 69/69 | `+`base64 尾段片段残留 | **SURVIVED = 套件真盲区** |
| v4 路径判据回 6 键枚举 | 第七轮 BLOCK-C 原形态 | **68/69 KILLED** | `hashPath`/`paths`/`refs`/`route` → LEAK | 被杀死（判据面有锁） |
| v5 长度支 20→12 | 机器 token 误伤 | 69/69 | `snap-00001-v` → 被代理（Obs2 向量） | **SURVIVED = 套件盲区**（㉙⑤ 的 `snap-00001-v.png` 被 `.`-守卫短路，锁已失效） |
| v6 去掉 `.` 守卫 | 点分串回归候选 | **67/69 KILLED** | `digest.keys[]` 派生视图二次代理 | 被杀死（**派生视图契约有锁**） |
| v7 关长 hex 支（≥24） | — | 69/69 | 无差异 | **等价冗余**（长度支 ≥20 覆盖） |
| v8 关 UUID 支 | — | 69/69 | 无差异 | **等价冗余**（长度支覆盖，与第八轮 NOTE-4 一致） |
| v9 `isOpaqueKey` 12→8 | 键位扩面 | **68/69 KILLED** | 空格键/短串 | 被杀死 |
| v10 `isOpaqueKey` 允许空白 | **本轮 N2 的修复方向** | 69/69 | 空格键 LEAK→clean | **SURVIVED = 真盲区**（空格键零回归覆盖） |
| v11 关纯字母词豁免 | 过度改写 | **68/69 KILLED** | 记录字段名被改写 | 被杀死 |
| v12 兜底代理不记账 | provenance | 69/69 | 台账 1→0 | **SURVIVED = 套件真盲区**（第八轮 x9/NOTE-3 延续） |
| v13 整体关兜底 | — | **67/69 KILLED** | 16 项转明文 | 被杀死 |
| v14 关碰撞 fail-closed | 静默合并 | **67/69 KILLED** | 碰撞不再抛错 | 被杀死 |
| v15 关作用域继承 | 深层 id 键 | **67/69 KILLED** | `sessionMap.wrapper.ab12` 明文 | 被杀死 |

**汇总**：杀 8（v2/v4/v6/v9/v11/v13/v14/v15）；存活 7，其中 **套件真盲区 5**（v1/v3/v5/v10/v12）、**等价冗余 2**（v7/v8）。
**关键结论**：**HEAD 提交 `64483ae` 未新增任何测试**（`git show --stat` 仅 3 文件：PROGRESS / schema / redaction.ts；测试文件最后一次改动停在 `69d1813`）→ 第八轮三项修复（摘要双条件、分词扩类、路径复数判据）**无一条被回归锁住**（v1/v3/v10 直接证明）；且第八轮新增的 `.`-守卫**反向解除了 ㉙⑤ 对长度阈值的锁定**（v5）。

**复原验证**：15 组逐次注入后逐次回写，**字节级复原核验通过**（`dist/src/organize/redaction.js` sha256 = `434a38a098a51cfe8c9f99c6b7f1743c0cafb460782baa28d8e26ec8d65d41d9`，脚本内建 `match=true`）；`probe-causal.js` 的 5 组定向注入同样逐次复原（`sha-restore=true`）。**主仓源码零触碰**（注入对象仅为沙箱 `dist/`）。

---

## R6. T2d：全量门禁 — **391/391 PASS（与基线一致）**

沙箱 `npm test`（`pretest` 重建 + `node --test dist/tests/*.test.js`）：`tests 391 / pass 391 / fail 0 / skipped 0`，EXIT=0（duration 79.4s）。`tests/redaction-dynamic-key.test.ts` 用例数 `grep -c '^test('` = **17**（与自述一致）。

---

## R7. T2e/T2f：生产 E2E + 幂等 + raw 只读 — **不变量 PASS；本轮形态明文**

`probe-e2e.js`（自写，`runOrganize` + `exportBundle` + `assertEvidenceReachable` + `verifyArchive` + 台账回查 + capture 门控）：

| 判据 | 结果 |
|---|---|
| ① raw 只读 | **true** |
| ② 两轮 `analysis/` 字节一致 | **true**（19 文件） |
| ③ bundle 产出 | **true** |
| ④ 阳性对照（混合 12 位，键位/值位） | **clean + 代理在位** |
| ⑤ **本轮键位向量** | **5/8 明文**（`纯字母24` clean / `纯字母30` clean / **空格键 LEAK** / **空格 3 段 LEAK** / **小写17 LEAK** / **下划线小写 LEAK** / **16hex LEAK**）；bundle 同 |
| ⑥ **摘要字段名 × 用户值** | **2/4 明文**（`sha256`+32hex、`etag`+24hex）；`hashPath`/`digestPath` clean |
| ⑦ **值/文本位** | **6/7 明文**（空格、AWS 斜杠、小写17、`snap-`、`sess_`、`dop_v1_16hex`）；残留片段 6 组 |
| ⑧ 台账 | 23 条；**零原值**；`where` **全解析**；**键位/值位 LEAK 向量 0 条** |
| ⑨ `assertEvidenceReachable` | **pass=true，15/15 全绿**（对 ⑤⑥⑦ 的明文零观测） |
| ⑩ `verifyArchive` | pass=true |
| ⑪ bundle 副本文件集 | 与 analysis 一致 |
| ⑫ capture 期门控 | 15/15 形态 **pass-through** |

---

## R8. 文档一致性（声称 vs 实测）

| 声称（`64483ae` commit / `⑭` / PROGRESS §1.6） | 实测 | 判定 |
|---|---|---|
| 「第八轮 BLOCK-A–C 收口」 | A 组混合值/路径名真收口；**hex 值子面与 B 组空格/AWS 未收口**；C 组仅混合/长 hex 实例收口 | **部分属实（过度声称「收口」）** |
| 「（一）摘要排除改双条件」 | 行为属实；**未登记代价**（用户内容副本内 hex 秘密被放过，N6） | 不完整 |
| 「（二）分词再扩面（含 `- . _ +`）」 | 属实；但**不解决 AWS 形字母秘密**（根因是数字门槛） | 不完整 |
| 「（三）路径类字段名判据扩复数/派生」 | 属实（`paths`/`refs`/`route`/`hashPath`/`digestPath` clean）；仍有 `pathSegments`/`locator`/`xpathExpr`/`sourceReference` 空隙 | 部分属实 |
| 「（四）判据再收紧」 | 属实；**代价未全登记**：含 `.` 一律跳过使普通含点秘密失候选，并使 ㉙⑤ 锁失效（v5） | 不完整 |
| 「残余边界：值位分隔符空间 / 结构上下文非兜底面字段」 | 两条属实；**漏登**：键位面同族形态（无数字/空白/短串/非凭证容器）、AWS 字母形根因、摘要排除在内容副本的代价 | **登记不完整** |
| PROGRESS「S1 项为零」 | 与同表「结构上下文非兜底面字段 = S1」矛盾 | 不实 |
| PROGRESS S2 行「全小写+下划线…非明文逃逸」 | 键位实测明文逃逸 | 定性错误（延续） |
| 「17 用例 / 391 门禁」 | 17 用例、391/391 实测 | 属实 |
| 变异「30/35 杀死」 | 本轮**未复跑**仓库 35 组脚本（第八轮已证其锚点在 HEAD 失效）；我在 HEAD 上以自设计 15 组独立证明套件盲区（v1/v3/v5/v10/v12） | 不可复现（沿用第八轮结论 + 本轮独立新证） |

---

## R9. 「两套标准」复核（键位 vs 值位，HEAD）

| 同一字符串 | 作**键位**（根级 map 键，无容器） | 作**值/文本位** |
|---|---|---|
| 混合 12 / 16hex / 24hex / 下划线+大小写混合 | 代理 | 代理 |
| **纯字母 ≥12** | **明文** | **明文** |
| **含空白（空格/NBSP/全角）** | **明文** | **明文** |
| 长度 <12 | 明文 | 明文 |
| 12–19 全小写（含 `sess_`/`snap-`/`dop_v1_<16hex>`） | 明文 | 明文 |
| 点分隔 | 代理（`genericNameTokenRule` 路径） | 代理 |
| 冒号分隔 | 代理 | 代理（尾段片段残留） |
| AWS 斜杠字母形 | 代理（键位含 `/` 时由分段支命中） | **明文** |

→ 键位（`isOpaqueKey`：≥12/字母+数字/无空白）与值位（`isPathSecretToken`：更严 + 点跳过）**仍非同一判据**，且**两者共同继承「必须含数字」门槛** → 无数字形态在**两个位置同时失守**（非「两套标准」而是「同源缺口」）。这与第七轮声称的「分词与判据同源」不相容：同源化的只是**分词字符类**，**门槛语义**从未同源。

---

## R10. T3：收敛性判定（本轮最重要输出）

### 10a. 判据（我先给出可检验的判据，再判）

**收敛判据 C（建议成为后续轮次的门禁）**：对判据机制 M，若能把「必须覆盖的形态空间」表示为**有限、封闭、可枚举**的集合 S（即 S 由 spec/schema 字面确定，不依赖实现者猜测），且 M 在 S 上**零漏**、在 S 外**有明确登记的白名单豁免**，且每轮扩面只改白名单（不改判据结构）——则可判定收敛。

### 10b. 实测判定：**在当前形态下不能收敛**（证据三条）

1. **判据维度是开放集，且每维独立成开放集**：键位/值位判据 = `字符集门槛（是否含数字/是否含空白/长度）× 分隔符集 × 容器名集 × 字段名后缀集 × 值形态`。本轮实测在**每一维**都找到未闭合实例：字符集门槛（N1/N5）、分隔符（N2/空格）、容器名（N4）、字段后缀（N7）、值形态（N6 摘要名）。**五维均为开放集**（容器名与字段名是**命名空间**，永远可以出现新名字 —— `keys`/`vault`/`locator` 就是活例）。
2. **扩面必然引入反向代价，且代价每次都落到既有契约上**：第六轮全文本兜底 → 破坏锚点；第七轮按 token 让路 → 需引入 `%` 让路；第八轮扩类到 `.` → 必须加 `.`-守卫，**该守卫又使 ㉙⑤ 锁失效并让含点秘密失候选**（v5/v6 与 R4b 实测）；第八轮摘要双条件 → 保留方向被 ㉙④ 锁死，改动即撞锁。这是**「覆盖面 × 误伤面」零和的直接证据**，不是实现质量问题，而是**判据形态的固有性质**（因为没有「哪些字段是用户数据」的显式声明，机制只能从值的形态反推，而形态空间开放）。
3. **九轮演化未见收敛迹象，而是振荡**：轮 1–5 逐语法族补规则（每轮在同族相邻形态再破）；轮 6 结构性收敛（自述收敛）→ 轮 7 判 BLOCK；轮 7 真收敛（自述收敛）→ 轮 8 判 BLOCK 且发现**真回退**；轮 8 收口（自述「不声称收敛」）→ **本轮再判 BLOCK，且第八轮的三项修复中有两项的根因未被触及**（AWS 字母形、空格）、一项的代价未登记（摘要排除）。可枚举的攻击面：按上述五维计，**本轮单轮即在 5 维上各新增 ≥1 个未登记实例**；在「命名字段/容器」两维上，**新增名字不构成实现变更也照样漏**（N4/N7 即活证）。

### 10c. 最小 HITL 决策项（3 条，每条一句话）

1. **覆盖口径**：是否裁定「秘密形态空间以 **spec/schema 字面枚举的用户数据字段 + 键位空间**为界」（界内一律整体指纹代理、不再做形态猜测），而不是继续以「值形态像不像秘密」为判据 —— 这决定 12–19/全小写/纯字母/含空格/含点 等无穷形态是否需要覆盖。
2. **键位统一策略**：是否裁定「user-data 作用域内的**所有** map 键一律代理（仅保留显式结构键白名单）」，把可读性代价转为可维护的白名单，而不是用 `isOpaqueKey` 的四门槛去猜「像不像秘密的键」。
3. **摘要排除作用域**：是否裁定「`sha256/etag/md5` 等排除仅作用于**归档自身行字段**，不作用于内容副本（用户 payload）」，并接受归档自校验值在极端情况下被代理（哈希可由内容重算，代价低于漏泄）。

### 10d. 替代设计方向（建议，非本轮改动）

**按介质结构与声明式字段清单脱敏**（与我在 10c 的建议配套）：把「哪些字段/哪个子树是用户数据」在 schema 层显式声明（content-copy 清单 + 路径字段清单 + 键位空间），
- 界内：键一律指纹代理；值按「整值指纹（不能证明安全的）」处理，**不做 token 形态猜测**；
- 界外：显式白名单（结构键、机器 id 形态、归档自校验值）并**版本化登记**；
- 判据结构不再随新形态变化，扩面 = 改白名单（= 改配置/文档），符合判据 C ⇒ 可收敛。
代价：路径字段中的机器 id 可能被代理（可读性），需 HITL 接受；收益：遗漏面从「无限值形态」降到「有限的声明清单」。

**当前距判据 C 的差距**：`user-data 字段清单`与`结构键白名单`在实现中**均不存在显式集合**（`userDataKeys` 是调用方布尔门、结构键靠 `renameMedium=null` 隐式表达、白名单只有 `NAME_BEARING_KEYS` 两个）；形态空间无任何 spec 字面界定 ⇒ **差一个显式声明的、有限的界**。

---

## 新发现分级（本轮）

| 级别 | 编号 | 内容 | 落点 | 影响 T17 |
|---|---|---|---|---|
| **BLOCK** | **1a** | **键位（裁定类）无容器信号时形态门槛不覆盖**：无数字 / 含空白 / 长度 <12 / CJK 紧邻的 map 键在 `digest.keys[]` + `digest.sample` **明文**、**台账 0**、bundle 同、capture pass-through、全部门禁零观测 | `analysis/evidence/body-digests.ndjson`（`#/rows/N/digest/...`）、`bundle/analysis/...` | **是** |
| **BLOCK** | **1b** | **非凭证容器名开放集**（`keys`/`apiKeys`/`vault`/`passwords`）内的键失去作用域支 | 同上 | **是** |
| **BLOCK** | **2** | **第八轮 BLOCK-B 未收口**：AWS 形字母-only 秘密（`wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`）在值/文本位与路径字段**明文**（根因＝`isOpaqueKey` 的数字门槛，补丁未触及）；空格分隔秘密同（已登记残余） | `analysis/evidence/net-ws.ndjson` | **是** |
| NOTE | 1 | **第八轮修复零回归锁**：`64483ae` 未改测试；摘要双条件半径 / 分词 `+` / 空格键三条套件真盲区（v1/v3/v10） | 测试套件 | 收口前置 |
| NOTE | 2 | **`. `-守卫解除 ㉙⑤ 锁**：长度阈值放宽不再被套件杀死（v5），锁形同虚设 | 测试套件 | 收口前置 |
| NOTE | 3 | **摘要排除无上下文门**：用户 payload 内 `sha256/etag/md5`+纯 hex 秘密被放过；`㉙④` 反向锁死保留方向 | `redaction.ts` / 测试 | 是（与 BLOCK 同类面） |
| NOTE | 4 | 路径后缀空隙 `pathSegments`/`locator`/`xpathExpr`/`sourceReference`（现网 schema 无此类字段 = 无活体路径） | `coverage.json` | 否 |
| NOTE | 5 | 兜底 provenance 无锁（v12 存活；第八轮 NOTE-3 延续） | 测试套件 | 否（收口前置） |
| NOTE | 6 | 冒号分隔值**部分改写**：整串消失但 ≥6 字片段（`K9mP2nQ7`）残留明文 | `net-ws.ndjson` | 否（形态完整性） |
| NOTE | 7 | PROGRESS §1.6 S2「全小写+下划线＝非明文逃逸」与实测矛盾（键位明文）；同表「S1 项为零」与「结构上下文非兜底面字段 = S1」自相矛盾 | PROGRESS | 否（可信度） |
| NOTE | 8 | 含 `.` 一律跳过使一切含点秘密在兜底面失候选（`sess.9f3ka2mx7q1zb4c8d` 明文）；⑭ 已登记「派生路径保护」但未登记该代价 | `redaction.ts` / schema | 否 |
| NOTE | 9 | 双重编码输出出现 `%2520` 空白插入（语义等价、⑬ 已登记「空白/转义可能被规范化」） | 兜底重编码 | 否 |

---

## 主仓零改动自查（终检实测）

- `git rev-parse HEAD` = `64483ae4ba82d3d9a1a408fb0ba6bcdfb0b92cb5`（未被移动）。
- **`git status --porcelain | grep -v '^?? .scratch'` → 输出为空**（EXIT=1）；`git diff HEAD --stat` → 空。
- 四个关键文件工作树 blob 与 `HEAD:` blob **逐字相等**：`src/organize/redaction.ts` `dd0f7dcb…`、`tests/redaction-dynamic-key.test.ts` `4ea52dcc…`、`docs/schema-v0.1.md` `cab3aaf8…`、`.scratch/v1-implementation/PROGRESS.md` `d88a0aaf…`。
- 全部实验在 `D:/development/dynkey-review9`（HEAD）、`…-r8`（69d1813）、`…-old`（39c9332）、`…-mut`（变异）与 `D:/development/网页采集/.scratch/dynkey-review9/`（自写脚本 lib9/probe-t1/probe-r1/probe-attack9/probe-2std/probe-keys/probe-keydump/probe-dyn/probe-surfaces/probe-verdict/probe-container/probe-residual/probe-dot/probe-dbg/probe-e2e/probe-mut-obs/probe-obs2/mutate9/mut3/probe-causal/probe-slashkey）；变异注入对象仅为**沙箱 `dist/` 编译产物**，逐次 `sha256` 复原（终检 `434a38a098a51cfe…` = 基线，`match=true`）。
- 沙箱按纪律拆除：先 `fs.unlinkSync('<沙箱>/node_modules')` 再 `git worktree remove --force`；`git worktree list` 现仅余主仓，`D:/development/dynkey*` 残留目录数 = **0**。

## 复现命令（重建沙箱后逐条可跑）

```bash
export PATH="/usr/bin:/bin:/mingw64/bin:$PATH"
cd D:/development/网页采集
git worktree add --detach D:/development/dynkey-review9     64483ae
git worktree add --detach D:/development/dynkey-review9-r8  69d1813
git worktree add --detach D:/development/dynkey-review9-old 39c9332
git worktree add --detach D:/development/dynkey-review9-mut 64483ae
for d in dynkey-review9 dynkey-review9-r8 dynkey-review9-old dynkey-review9-mut; do
  node -e "fs.symlinkSync('D:/development/网页采集/node_modules','D:/development/$d/node_modules','junction')"
  (cd D:/development/$d && npx tsc -p tsconfig.json)
done
cd D:/development/网页采集/.scratch/dynkey-review9
REV9_SB=D:/development/dynkey-review9     node probe-t1.js HEAD
REV9_SB=D:/development/dynkey-review9-r8  node probe-t1.js R8
REV9_SB=D:/development/dynkey-review9     node probe-r1.js HEAD
REV9_SB=D:/development/dynkey-review9-old node probe-r1.js OLD
REV9_SB=D:/development/dynkey-review9     node probe-attack9.js HEAD
REV9_SB=D:/development/dynkey-review9     node probe-verdict.js HEAD     # 判决证据 dump
REV9_SB=D:/development/dynkey-review9     node probe-container.js        # 键位生产复现
REV9_SB=D:/development/dynkey-review9     node probe-e2e.js HEAD
REV9_SB=D:/development/dynkey-review9-mut node mutate9.js all            # 15 组变异
(cd D:/development/dynkey-review9 && npm test)                           # 391/391
```

---

**裁定复述：`T15 DYNAMIC-KEY SECURITY PATCH = BLOCK`** —— 裁定类（秘密作 dynamic property name / map key）在**无容器信号**位置仍有明文形态（无数字/空白/短串/CJK 紧邻/非凭证容器名），生产落点为 `digest.keys[]` + `digest.sample`，**台账 0 条、bundle 同命中、capture pass-through、全部机器门禁零观测**；第八轮 BLOCK-B 的一条列名向量（AWS 形字母秘密）根因未修；实现方登记的「未修残余 S0」在 HEAD 复现 → **不能支撑 T17 RELEASE GATE**。
