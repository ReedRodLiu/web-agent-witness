# 14 可外发的脱敏证据包（sanitized evidence bundle）

Type: prototype
Status: resolved
Blocked by: 09, 10, 13

## 背景（为什么要开这张票）

一句话：**交给外部 AI 的档案里，证据必须能被真正读到，不能只是一串指向"不许外发的 raw"的编号。**

用户的明确要求（2026-09-06 审计提出）：

> 最终提供给外部 AI 的结果不是只有 pages / flows / endpoints 等整理结论，而是"摘要 + 可供外部 AI 独立复核的脱敏原始证据"。
> evidence 不能只是指向"不允许外发的 raw seq"的悬空引用。

现状冲突点：

- 04/09 定案：B 类条目只带 `evidence: [seq]`，seq 指向 `raw/timeline.ndjson`；而 **A 类不外发** → 外部 AI 拿到 B 类后，所有证据都是打不开的悬空指针；
- schema §1 目录树里预留了 `analysis/… evidence/` 一项（"内部文件与格式由 09 定"），但 09 定案的**六清单**（index/pages/flows/endpoints/correlation/snapshots/coverage）没有承接它 → 预留项落空。

## Question

B 类档案如何做到**自包含**（脱离 raw 也能独立复核结论）？需要实验定案：

1. **证据包里放什么**：候选介质——操作事件行（action.*）、网络行（net.request/response，含 status/timing，header/url 已脱敏）、网络 body 摘要（键结构 + 采样值？）、结构树 struct（已脱敏，07 格式）、页面截图（视口图 + 长图）、页面状态证据（dialogOpen / 表格数值）、视频段引用。哪些必选、哪些按需？
2. **裁剪与体积**：一次 10 分钟会话的证据包体积量级是多少？如何裁剪（例如 body 只留前 2KB + 键结构、结构树按 07 已有护栏、截图按页身份代表 + important 全留、长图降采样）？B 类整包目标上限（建议先测出真实量级再定值）。
3. **怎么组织才好读**：`analysis/evidence/` 目录（按类型分文件 + 按 seq 索引）vs 按页面/流程分片；外部 AI 从 `index.json` 到具体证据需要几跳？目标是"两跳以内读到证据"。
4. **与 09 六清单的衔接**：evidence 条目与 `pages/flows/endpoints/correlation` 里的 `evidence` 字段如何双向对应（清单 → 证据包 → 回指 A 类 seq 仅作内网溯源，不作外发依赖）。
5. **脱敏一致性**：证据包内所有文本必须已过 10 的规则（且高危秘密在 13 之后本就无明文）；截图/视频仍需 10 的人工复核清单，证据包里的截图引用必须能在复核清单里被定位。
6. **外发包形态**：`analysis/` 整目录打包（zip？）还是目录直给；`index.json` 是否需要声明 `selfContained: true` 与"本包不含任何 A 类依赖"。

## 验证方式

1. 用 09/11 已有原型样例 run 与本地靶场，生成一版证据包原型；
2. **外部 AI 盲读实验**（关键判据）：把**只有 `analysis/`** 的包交给一个完全无法访问原站点的读档方，让它独立回答八个问题——访问了什么页面 / 点击了什么 / 页面看起来怎样 / 有哪些主要组件 / 网络发生了什么 / 操作与结果什么关系 / **证据在哪儿** / 哪些内容未覆盖；
3. 记录"读档方为找证据而打开的文件数"与"因证据缺失而无法回答的问题数"；
4. 体积实测：列出证据包各介质占比，给出裁剪前后对比。

## 产出

- 证据包内容清单与裁剪规则定案（B 类六清单 → 七清单）；
- 目录组织与索引格式（供 schema additive 登记）；
- 盲读实验答卷与体积实测；
- `index.json` 的 `selfContained` / `evidence` 声明字段精确化。

## Comments

- 2026-09-06 认领（13–22 主审编排会话）。前置 09/10/13 均已 resolve（13 同日完成，capture-time 阻断使证据包不再构成第二泄漏面）。
- 本票是**兑现** schema §1 已预留的 `analysis/… evidence/`，不是新增需求。
- 依赖 13：若高危秘密在 capture 期未被拦下，证据包将成为第二个泄漏面。

## Answer（2026-09-06 定案，用户 HITL 拍板）

**一句话（大白话）：外部 AI 拿到的包里自带一套"脱敏过的证据副本"——从 index.json 出发最多两跳就能打开每条结论对应的原始证据行/截图/结构树，1031 条证据引用实测零悬空，不再依赖看不到的 raw。**

逐条定案（证据锚点：`prototypes/14-evidence-bundle/演示报告.md`，经执行 + 独立审查 + 修复后干净复测三方交叉验证）：

1. **内容清单**：必选 = 操作事件行（actions.ndjson）/ 网络元数据行（network.ndjson）/ 页面状态锚点行（page-states.ndjson）/ 结构树（structs/）/ 截图（screenshots/，页身份代表 + important 全留）；按需 = body 摘要（211e 样例 net.body=0 行，形态预留）、WS 帧（net-ws.ndjson，样例贡献近零）、视频段引用（无样本，形态预留）。本票产出即 schema 七清单兑现。
2. **裁剪与体积**：默认档 7.15MB（97.7 分钟会话；截图 70.8% / network 16.0% / structs 7.4%）；极限裁剪档 4.40MB（reps-min：截图仅代表）；截图全留 10.28MB。**整包软上限 50MB（用户拍板）**，超出提示切裁剪档；真实 10 分钟会话样本到位后可再校准（估 2–3MB，为估算值）。tar.gz 实测 −32%。
3. **组织**：`analysis/evidence/` 按类型分文件 + seq 索引（evidence/index.json 含介质表与 seqIndex）；双路径实测 ≤2 跳（index → 清单内嵌 evidencePack → 证据文件；或 index → evidence/index.json → 介质文件）；独立盲读找证据仅开 7 个文件。
4. **与六清单衔接（双写）**：09 六清单条目的 `evidence:[seq]`（内网溯源）**全部保留**，新增 `evidencePack:["evidence/<file>#<seq>",…]`（外发必达）；correlation 逐条 `actionPack`/`reqPack`；顶层 `index.json` 加 `selfContained:true` + `entries.evidence` + `redaction` 声明（含 sourceNote 诚实标注继承来源）。
5. **脱敏一致性**：evidence/ 介质层全量过 10 规则（193 条命中：KR12×156 / KR12-P14×23 / VR01×12 / KR11×2，不含原值）；六清单 URL 类字段补过 netUrl 通道（213 处），其余文本字段如实声明保持样例原样（诚实标注保留，不夸大）；截图 14 张全部可在 review-checklist.md 定位；**审查曾发现 B1（六清单原值泄漏 + 标注被覆盖）已修复并干净复测通过**。VR01 hex 误伤（12 处）与 KR12 缺 sugsid 词登记为 10 规则库补样素材（不在本票改 10 文件）。
6. **外发形态**：`analysis/` 整目录直给 + zip/tar.gz 压缩均可（两跳结论不受解包影响，建议默认 zip）；`selfContained` 声明 + 证据入口齐备。
7. **断言脚本**：`assertEvidenceReachable(analysisDir)` 已导出供 22 复用（七类检查 A–G：入口声明/双写可达/状态锚点/复核清单互认/raw 实指归零/seqIndex 自洽/脱敏完整性抽查），反向用例 3/3 抓到（删截图/坏 seq/raw 路径注入）。
8. **盲读**：作者自模拟 8/8 可答 + 审查方独立复跑八问无实质偏差 + 复测方关键三问抽测两跳可达——证据缺失无法回答的问题数 = 0。

未决/归 22：断言脚本对 variant 顶层路径需带 /analysis 后缀（易误报）；反向夹具克隆建议加数量校验；长图降采样未实测（无样本）；视频段引用形态未实测。

**需要用户拍板的点（已拍板 2026-09-06）**：体积软上限 50MB；其余五组定案项全部按推荐；早期中断半成品（build-evidence-bundle.js 等 4 件）移入 `_superseded/` 留痕。
