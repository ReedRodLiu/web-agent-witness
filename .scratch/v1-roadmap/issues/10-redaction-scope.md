# 10 脱敏范围与策略

Type: grilling
Status: resolved
Blocked by: 02, 04

## Question

V1 的脱敏（§8）**做到什么程度、每类介质覆盖到哪一档**，且保证"脱敏后仍能理解平台结构与业务逻辑"？

需要定案（含 Agent desk research 后与用户对齐）的子问题：

1. 敏感字段清单与处理档位：Cookie / Session / Token / Authorization / 登录凭证 / 用户名 / 手机号 / 身份信息 / 邮箱 / 内部地址 / 内网 IP / 下载鉴权参数 / 接口密钥等——哪些字段用什么处理（删除 / 替换 / Hash / 保留类型隐藏真实值，§8 的三档）？
2. 介质覆盖矩阵：网络记录 / 页面 HTML / DOM 结构序列化 / Console / LocalStorage / SessionStorage / 截图 / 视频，分别适用哪一档？
   - **文本类介质**（网络 body、HTML、结构树、console）自动脱敏；
   - **截图与视频**：V1 是否只做"外传前人工复核清单"（无法可靠自动模糊文字）？需要用户裁定这一边界。
3. 规则形态：默认规则库 + 用户可配置（字段 / 正则 / 介质开关）的最小形态；规则放哪、如何随档案记录脱敏日志（可追溯，§4.3 原始证据可追溯原则与脱敏的张力如何平衡——保留原始档案 A 类不脱敏，B 类脱敏？）。
4. 内网判定：开发期（公开站）无敏感数据时脱敏如何验证（用自造含敏感字段的样本测规则）。

## 参与方式

本工单为 HITL grilling：Agent 先做 desk research（常见敏感字段模式与可用脱敏库），给出默认规则库草案与介质覆盖矩阵，与用户逐档确认，尤其截图 / 视频档位由用户拍板。

## 产出

- 脱敏策略裁定（介质覆盖矩阵 + 处理档位）；
- 默认规则库骨架 + 脱敏日志格式。

## Comments

- [2026-09-06] 认领：本会话处理「10 脱敏范围与策略」（grilling / HITL）。计划：desk research（敏感字段模式 / 库与自研取舍 / 同类工具先例）→ 默认规则库草案 + 介质覆盖矩阵初稿 → 09 样例注入自造假敏感数据演示规则命中与日志形态 → 与用户逐档确认（截图/视频档位由用户拍板）。

## Answer

**脱敏范围与策略定案**（2026-09-06，用户 HITL 整体确认全按推荐）。演示载体：[prototypes/10-redaction-scope/](../../prototypes/10-redaction-scope/演示报告.md)（规则库草案 rules-draft.json + 规则引擎 redact-demo.js，selftest 15/15）。

### Q1–Q6 定案表

| 子问题 | 定案 |
|---|---|
| ① 敏感字段档位（Q1 拍板） | **凭证类→hash**（Cookie/Session/Token/Authorization/登录凭证/接口密钥/下载鉴权参数：`sha256:前8`，同值同指纹保「同一凭证跨请求/介质出现」的关联语义）；**身份类→mask**（用户名/手机号/邮箱/内部地址：`张*丰`/`138****0000`/`a***@example.com`）；**内网 IP→mask 保网段**（`192.168.*.*`，拓扑语义保留）；**证件号→placeholder**（`<idcard>`）；**私钥块→drop**；**密码字段→placeholder**（capture 期已掩码，B 类幂等兜底，键保留——表单结构理解需要知道有此字段）。四档动作落名：drop / placeholder / hash / mask（§8「删除/替换/Hash/保留类型」对应） |
| ② 介质覆盖矩阵（Q2 拍板，**截图/视频用户裁定**） | 见下方矩阵表。**文本类介质全部自动脱敏**；**截图与视频 V1 = 外传前人工复核清单**（organize 自动生成 `analysis/redaction/review-checklist.md`：含敏感证据的截图/视频 ref + 命中上下文时间线行），不做自动模糊（自动打码列为 V1 后可选增强） |
| ③ 规则形态最小集（Q3 拍板） | **三件套**：内置默认库 `default-rules.json` 随代码发布（12 键名规则 + 8 值形态规则 + 10 介质开关，固定清单+模式匹配双层，HAR sanitizer 行业先例）＋用户覆盖文件（可选，规则级 merge、用户 id 优先，无 UI）＋**run 规则快照必落盘** `analysis/redaction/rules.json`（B 类自包含、可复现） |
| ④ 脱敏日志与可追溯（Q4 拍板） | 日志每条 `{medium, where(seq/键路径), rule, action, valueFp}`，**A 类原文(seq) ↔ B 类脱敏值(evidence seq 不变) ↔ 日志(where+指纹)** 三方对应；日志不含原值（仅 sha256 指纹，审计可核对不可逆）；B 类 `index.json.redaction` 声明字段精确化为 `{profile, rulesFile, log, mediaCoverage{textAuto[], manualReview[]}, stats}` |
| ⑤ 开发期验证（Q5 拍板） | **合成 fixture 双轨**：假值（`DEMO_*` 前缀）注入合成 timeline 行六介质场景 + 09 真实样本键名双轨验证 + selftest 断言锁门（15/15）；fixture 留 `prototypes/10-redaction-scope/`，V1 按同形态重建测试集。不新采公开站 |
| ⑥ 匿名输入 value 粒度（Q6 拍板，雾区毕业） | A 类维持现状（value 全量记录、**4000 截断定案不改**、密码掩码、空值不落）；**B 类对 `action.input.value` 无差别过脱敏规则**（具名控件走键名规则、匿名控件走值形态兜底，演示 T12 已覆盖）。04 预留「最终上限粒度」就此定案 |

### 介质覆盖矩阵（Q2 定案）

| 介质 | V1 存在性 | 处理 | 档位/方式 |
|---|---|---|---|
| 网络记录 header（net.*） | 是 | 自动 | 键名规则（KR01–KR05） |
| 网络记录 URL query | 是 | 自动 | 键名规则 + 值形态兜底；B 类 endpoints 只记键名（09 定案），值展开时走 netUrl |
| 网络 body（02 白名单） | 是 | 自动 | JSON 感知递归（键名+值）+ 自由文本值规则；含文本内嵌 `key=value` 形态（VR08） |
| struct 结构树（07） | 是 | 自动 | 节点 name/value/text 文本过值规则 |
| action 事件流（01） | 是 | 自动 | input.value / submit.fields：具名键名规则 + 匿名值形态兜底 |
| Console | 待记录规范（雾区工单） | 自动 | 仅值形态兜底（自由文本无键名） |
| LocalStorage / SessionStorage | §8 列出，V1 采集实现待定 | 自动 | 键名规则（storageKey 词根从宽含 key/secret）+ 值规则 + JSON 字符串感知递归 |
| 页面 HTML | **默认不落盘**（07 语义树单留，仅 `--also-dom` 对比开关） | 自动（若有） | 同文本管线 |
| **截图** | 是 | **人工** | **外传前人工复核清单**（用户裁定） |
| **视频** | 是 | **人工** | 同截图（用户裁定） |

### 演示驱动的 3 个设计缺口（已修复并锁门，V1 实现必带）

1. 文本内嵌 `key=value` 形态（URL 内嵌参数、代码片段）→ VR08 键保留值 hash；
2. 介质×规则类映射须显式（storage 介质同时查 jsonKey+storageKey）；
3. 键名规则 mask 无类型时**值形态自适应**（phone 键自动用手机号掩码）；LS/JSON 字符串值需 JSON 感知递归。

### 证据锚点

- 演示报告：[prototypes/10-redaction-scope/演示报告.md](../../prototypes/10-redaction-scope/演示报告.md)（命中样例 / 日志形态 / 先例调研）
- selftest **15/15 PASS**（四档动作、URL query 路径保留、五介质命中、介质开关透传、同值同 hash 关联性、日志完整性与**全文零原值泄漏**断言、私钥块 drop）
- demo 产物：`prototypes/10-redaction-scope/demo-out/{fixture-in,fixture-redacted,redaction-log}.json`
- 211e 真实样本键名命中 9 组（sid/ssid→hash、pwd→placeholder、signature→hash）
- 纪律：fixture 全部自造假值（DEMO_* 前缀），未引入真实凭证；plan-only 未写 V1 框架代码

### 雾区毕业与回写

- 雾区「匿名/无 name 输入控件的 value 记录策略」→ 按 Q6 定案毕业关闭（01 F7 + 04 预留闭环）；
- schema CHANGELOG additive 登记：`analysis/redaction/{rules.json, log.json, review-checklist.md}` 落点 + `index.json.redaction` 声明字段精确化 + `action.input.value` 上限粒度（4000 截断定案）；
- CONTEXT.md glossary 回写：脱敏四档动作（drop/placeholder/hash/mask）、脱敏日志（redaction log）、人工复核清单（review checklist）、规则快照（rule snapshot）。
