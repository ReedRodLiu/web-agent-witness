# ADR-0005: 可外发证据的声明式脱敏边界（Declarative Redaction Boundary for Exportable Evidence）

> **注**：本文中引用的 `.scratch/...` 路径为内部实现历史，已从公开发布移除；对应证据保留在项目私有归档中，公开仓库不再包含这些文件。


- 状态：Accepted（2026-09-18，票 15 dynamic-key 安全轮第十次裁定；取代工单 10 / 票 15 前九轮的「值形态启发式放行」口径）
- 关联：ADR-0002（capture-time suppression，仍然有效，本条**不改动** capture 侧实现）、ADR-0003（证据包自包含，本条为其零明文前提的收口）、`docs/schema-v0.1.md`（additive 追记）

## 1. 背景

### 1.1 问题的起点

票 15（export-time redaction）要在整理期把 B 类（可外发）介质里的用户敏感数据替换成不可逆表示。前九轮实现选择的判定口径是：**先看值/键的字符串形态，判断它「像不像秘密」，像则处理**。该口径由一个核心谓词 `isOpaqueKey(k)` 承载：

```
k.length >= 12 && /[A-Za-z]/.test(k) && /\d/.test(k) && !/[\s\u4e00-\u9fff]/.test(k)
```

它的四个条件构成了一个**开放集**：任何一次「再补一条规则」，都只是在这个开放集里多覆盖一个形态，而不是把集合封闭。

### 1.2 九轮实证：该机制不能收敛

复审轮次 1–9 的记录（`.scratch/dynkey-review1..9/`）呈现同一种模式：

| 轮次 | 发现的 BLOCK 形态 | 处置 |
|---|---|---|
| 1–5 | 名字位、语法族、query 分隔符、值位分隔符开放空间 | 逐族补正则（`keyNameRule` / `genericNameTokenRule` / `textDynamicKeyRule` 等） |
| 6–7 | 按语法族枚举不收敛 → 改按「位置」收敛 + `scrubOpaqueTokens` 兜底 | 结构性收敛 |
| 8 | 摘要排除按宽字段名 → 加「精确名 + 纯 hex 值」双条件 | 收紧 |
| 9 | **无容器信号的键位形态仍明文**（`digest.keys[]` + `digest.sample`）；AWS 形字母秘密（`wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`）根因（数字门槛）未动；值位分隔符残余 | **BLOCK** |

第九轮复审（`.scratch/dynkey-review9/REPORT.md`）的结论原文要点：

- 裁定类原始面（秘密作 dynamic property name）在**无容器信号**位置仍明文。实测：`digest.keys[]` 台账 0 条，bundle 同命中，capture pass-through；该 run 的 `assertEvidenceReachable` 15/15 全绿、`verifyArchive` pass、**391 项门禁全绿但零观测**。
- 收敛性判定 R10：**在当前形态下不能收敛**。五个评价维度（长度、字符集、分隔符、容器名、上下文）均为开放集。
- 建议的替代设计方向：**按介质结构 + 声明式字段清单脱敏**。

第九轮的实施侧最小 HITL 决策项为三条（覆盖口径 / 键位统一策略 / 摘要排除作用域）。用户于 2026-09-18 全部采纳，并给出本节之后的边界。

### 1.3 为什么继续补 heuristic 是错的方向

三层代价已被实证：

1. **不可证明**。开放集判据永远存在「本轮没想到的形态」，且每轮 BLOCK 都是同族相邻形态，说明收敛速度低于发现问题速度。
2. **零观测**。第九轮的逃逸在 391 项门禁全绿的情况下发生——旧 oracle 无法观测该类缺陷，加规则不改善可观测性。
3. **反向代价**。为压误伤而收紧（如第八轮 `isPathSecretToken` 排除含 `_`/`.` 的长串）会引入反向失保护（真实秘密被放过）；收紧与放开在同一维度上互相抵消，没有稳定解。

## 2. 决策

**边界改为 `medium + schema/path + field role`：安全决策由「这个位置是什么」决定，不由「这个值长什么样」决定。**

### 2.1 六类 field role（有限、显式、可枚举）

| role | 含义 | 默认动作 |
|---|---|---|
| `STRUCTURAL` | schema 固定结构键（七清单骨架、`v`/`kind`/`runId` 等） | 保留 |
| `USER_SAFE` | 已允许外发的业务信息，经声明保留 | 保留（仍过 secondary scanner） |
| `USER_SENSITIVE` | 无论值长什么样，一律执行本位置声明的 drop/placeholder/hash/mask | 处理（无条件） |
| `USER_DYNAMIC_MAP` | **map key 本身属用户数据**，必须代理；value 按声明策略 | key 代理 + value 按声明 |
| `USER_TEXT` | 正式允许的业务文本（自由散文），保留 | 保留（secondary scanner 附加保护） |
| `UNCLASSIFIED` | 进入 B 类但未声明 policy | **fail closed / unresolved**，不得静默 pass-through |

`UNCLASSIFIED` 的关键约束：**不得为了方便默认视为 safe**。未登记的 B 类用户数据面必须产出可观测的未决项，而不是静默放行。

### 2.2 Dynamic user-data map keys 一律代理

凡 schema/path 明确声明为 `USER_DYNAMIC_MAP` 的位置，其 property key **一律视为 data**，直接执行确定性 key proxy，**不得再调用 `isOpaqueKey` 判断**。

同时明确禁止另一种误读：**不是「遍历所有 object key 全部重写」**。必须由 schema/path/role 区分 structural object 与 dynamic map——`STRUCTURAL` 位置的键绝不参与代理。

### 2.3 摘要类排除按 provenance，不按字段名字面

`sha256` / `etag` / `md5` 等摘要排除**只能**作用于归档系统自身生成、且 schema/path 明确声明的 archive-generated digest metadata。

- `archive.metadata.sha256`（归档自校验值）→ 可按角色保留；
- `userPayload.sha256`（用户 payload 里的同名键）→ 必须按**该位置声明的 policy** 处理。

排除依据从 `key-name heuristic` 改为 `schema/path role`。

### 2.4 value-shape / token-shape heuristics 的角色降级

已有 pattern rules（JWT / bearer / session / token / IP / phone / email / secret-like）**全部保留**，但角色改为 **secondary scanner**：

- **可以**用于：defense-in-depth、发现意外秘密、logging/review、对已声明 `USER_TEXT` 等位置的附加保护；
- **不可以**用于：决定「一个已经声明为 sensitive 的字段是否需要处理」。

判据的实证：`password = "abc"` 即使完全不像 opaque token，也必须处理。

### 2.5 非目标（明确不做）

1. 不做无限格式 / 编码猜测（不重写 `decodeJsonString` / `decodeCanonicalPercent` 的有限性）；
2. 不重写 capture-time suppression（ADR-0002 的实现保持原样）；
3. 不重写 M1–M4（介质矩阵既有实现）；
4. 不建立通用数据分类 AI。

## 3. 后果

### 3.1 实现侧

- 安全决策入口改为：`location / medium / schema role` → `declared policy` → `redaction action`；
- 需要新增**单一权威的有限 policy manifest**，不得继续把边界硬编码散落在 `redaction.ts` 的多处分支；
- 具体落点遵循仓库既有设计：**扩展现有 `config/default-rules.json`**，不新建第二套规则源；
- 需保持 capture-time rules / export-time rules 的 `rulesFingerprint` 与「同源登记」关系不被破坏；版本升级走 additive schema / CHANGELOG 追记。

### 3.2 Dynamic key surrogate 要求

代理后必须满足：

1. 不包含原 key；
2. deterministic；
3. 同 key 同档案语义映射稳定；
4. 不同 key 不得静默映射成同一 property key；
5. 不把原 key 写入 log / where / error；
6. 保留足够 provenance。

已有 sha256-8 真实 collision 实证：`K00000061514` / `K00000064653` 映射成同一 surrogate。因此：

- 不得再把 8 hex surrogate 在无碰撞保护下作为唯一 map property identity；
- **必须延长 surrogate + 保留 collision detection + collision 时 fail closed + 绝对禁止后值覆盖前值**；
- 可复用现有 fingerprint/hash 基础设施；
- **不主动扩大成新的密码学 / HMAC 体系设计**；若现有基础设施无法安全满足，单独报告，不得自行扩设计。

### 3.3 测试 oracle 的收敛标准变更

本轮**不再以「又找不到新的 adversarial string」作为收敛标准**。新收敛标准是：**policy space 是有限、显式、可枚举的**。

需建立（详见 §4）。

### 3.4 历史向量全保留

前九轮探索产生的全部 regression **不删除**，重构后必须继续全绿。目的不是证明 heuristic 仍工作，而是证明**声明式安全边界至少不弱于当前累积行为**。允许重写测试的「原因断言」，但**不得删掉实际 leakage fixture**。

### 3.5 本 ADR 的接受方式

本 ADR 由主会话按 2026-09-18 的 HITL 决策**直接 Accepted**，三条决策不再重新 grilling。

## 4. 验收判据（test oracle）

| # | 判据 | 失败含义 |
|---|---|---|
| ① | 每个正式 B 类用户数据 field/path 都能映射到且仅映射到一个 role/policy | 存在未覆盖或二次声明面 |
| ② | structural fields 明确映射到 `STRUCTURAL` | 结构键可能被误改 |
| ③ | dynamic-map fields 明确映射到 `USER_DYNAMIC_MAP` | 键位可能逃逸 |
| ④ | 不允许未分类用户数据静默 pass | 新面静默泄漏 |
| ⑤ | 新增一个 B 类字段但未登记 policy 时测试必须 FAIL | manifest 完备性无保障 |
| ⑥ | 删除任意关键 policy 后对应 fixture 必须 FAIL 或 export fail closed | policy 不可被静默移除 |

## 5. 残余边界（如实登记）

- 视觉介质（截图 / 视频）仍走外传前人工复核清单，不做自动模糊（工单 10 裁定，本 ADR 不改）；
- secondary scanner 仍在开放集形态上工作，但其**不再承担放行职责**——它漏掉的形态由 role 声明兜住，而非由它自己兜住；
- `UNCLASSIFIED` 的处理是 fail closed（产出未决项 / 阻断导出），不是自动脱敏，因此新增 B 类字段需要同步登记 policy，这是有意的摩擦。
