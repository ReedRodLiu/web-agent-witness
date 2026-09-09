# 15 下载行为与产出文件记录

Type: prototype
Status: resolved
Blocked by: 04

## 背景（为什么要开这张票）

一句话：**原始开发计划里"下载"是必须记录的操作，但整张 Wayfinder 地图没有一张票覆盖它。**

- 《开发计划》§5.2 人工操作记录清单里明确列了「下载」；§8 脱敏清单里列了「下载鉴权参数」；
- 现有 12 张票 + Schema v0.1 里**没有任何 `download.*` kind，也没有"浏览器下载 / 产出文件"层面的记录**；
- 02 定案的网络白名单是 `xhr/fetch/eventsource`，触发下载的往往是 `document` 导航或 blob，`document` 虽在白名单内但只记元数据、不记"产生了一个文件"这个事实；
- 结果就是：用户点了导出 → 浏览器下载了一个 Excel，档案里可能只有一条看不出意义的请求，**没有"下载了什么文件"的记录**。

## Question

一次"点击下载 → 浏览器产生下载 → 对应网络行为 / 文件结果"的链路，V1 如何记录？需要实验定案：

1. **可观测性**：Playwright `page.on('download')` / `browserContext.on('download')` 在 headful 人工操作下是否可靠触发？能拿到哪些字段（suggestedFilename、url、download.path()、失败/取消事件）？"另存为"对话框与直接下载的行为差异？
2. **与网络行为的对应**：下载对应的请求在 `net.*` 里长什么样（resourceType？有无 response？body 是否被驱逐）？如何把 download 事件与时间线上的 `net.request`/`action.click` 关联（复用 08 的 `byActionSeq` 到达序 + 整理期归因）？
3. **文件层面记什么**（不预先拍死，由实验给量级）：
   - 必记：文件名、扩展名、大小、来源 URL、触发操作 seq、时间、成功/失败/取消；
   - 待定：是否保存完整文件内容？还是只存校验和（`sha256`）+ 前 N 字节嗅探（魔数/文件类型）？文本类（csv/json/xml）是否存采样头部？
   - 大小上限与配额（与 18 的体积预算共用策略）；
   - 外发策略：下载文件往往是业务数据密集区 → 默认**不进外发包**，只留元数据 + 校验和？还是按类型白名单进证据包（依赖 14）？
4. **脱敏**：文件名常含业务标识（如 `2026年暴雨预警_张三.xlsx`），按 10 的值规则处理；下载 URL 常带鉴权参数（`?token=`），按 13 的 capture-time 阻断处理。
5. **失败与异常**：下载被浏览器拦截、磁盘写入失败、用户取消、"下载到一半关窗"分别怎么记。

## 验证方式

1. 本地靶场构造四类下载：`Content-Disposition` 附件、`<a download>` blob、表单提交触发的导出、带 `?token=` 鉴权参数的下载链接；
2. 人工点一次，核对时间线上是否出现下载记录行、能否回指到触发它的点击与请求；
3. 实测不同文件大小（10KB / 5MB / 200MB）下的落盘耗时与占用，给出配额建议；
4. 断言：下载 URL 中的鉴权参数**未以明文落盘**（13 联动）。

## Comments

- 2026-09-09：15–22 编排会话认领，派发执行子代理做原型验证（`prototypes/15-download-artifact-capture/`）。
- 2026-09-09：执行子代理完成（四类下载实测 + 三档大小配额 + 零明文断言）；主审 trust-but-verify 通过；双轴审查 PASS WITH NON-BLOCKING NOTES（N1 自伤类=experiments/scenarios.json 含合成 token 明文 → 修复子代理硬化 harness + assert 扩全域扫描，复验 PASS；N2/N3 报告精度当场修）；**用户 HITL 拍板（全部按推荐项）**：保存策略 = A 校验和+嗅探默认 + B≤5MB 文本白名单 + C 超大截断兜底；外发默认不进外发包。

## Answer（2026-09-09 定案，用户 HITL 两项拍板）

**一句话（大白话）：用户点下载这个动作，V1 记成一条「下载记录」：从哪个页面、点哪个控件、触发哪个请求、下载了什么文件（名字/大小/类型/校验和）、成没成功，全部串得起来；下载链接里带的令牌参数写盘前就换成了指纹（实测零明文），文件名里的手机号会打码；文件内容默认不整包存进档案，只留「校验和 + 类型嗅探」，避免把导出的业务报表全拷进来。**

逐条定案（证据见 `prototypes/15-download-artifact-capture/演示报告.md` + `out/` 产物，独立审查 PASS WITH NOTES 后修复复验 PASS）：

1. **可观测性（Q1）**：`page.on('download')` 与 `context.on('download')` 在真实 DOM 点击下都可靠触发。可拿字段：`suggestedFilename` / `url` / `path`（完成后解析为临时文件，取消或中断时 reject）/ `failure`。「另存为」系统对话框 Playwright 自动接管、无法捕获（工具固有限制，headful/headless 一致，已如实登记局限）。
2. **与网络行为对应（Q2）**：下载请求在 `net.*` 里有 `request`+`response`（status 200、带 Content-Disposition）但**无 `requestfinished`**（body 被浏览器导到文件）。关联方式：`download.record` 的 `url` 与 `net.request.url` 相等配对得 `requestSeq`；触发源 `triggerSeq` = 最近 action 的 seq（`byActionSeq` 到达序，非因果，因果归 organize 离线计算——08 口径）。blob 下载无网络请求（`requestSeq=null`）。
3. **文件层面记什么（Q3）**：新增 kind **`download.record`**（信封继承 01 含 seq；字段草案见原型报告 §4.3，additive 进 schema §4 表 15 行，由 schema 维护者 bump）。必记：文件名/扩展名/大小/来源 URL（已阻断）/sourceType/triggerSeq/时间/成败状态。**文件保存策略（用户拍板）**：
   - **A. 校验和+嗅探（默认）**：`sha256` + 前 16 字节魔数 + 文本类头部 ≤256B 采样；不存完整文件；无上限（元数据 KB 级）。实测 sha256 开销小（200MB ≈ 341ms），瓶颈是存储翻倍与外发体积。
   - **B. 完整落盘（白名单）**：A + 完整内容；仅 ≤5MB 且高证据价值文本（csv/json/xml）或用户显式勾选；会话聚合 ≤50MB（与 18 共用预算）。
   - **C. 采样截断（兜底）**：A + 前 ≤1MB；适用于 ≥50MB 超大二进制留尾证。
   - **不建议默认完整落盘**：下载物是业务数据密集区，整体落盘撑大 A 类并污染外发包。
4. **脱敏（Q4）**：下载 URL 鉴权参数（`?token=` 等）走 **13 capture-time 阻断**（实测 `token=DEMO_SECRET_TOKEN_XYZ789` → `sha256%3Af7a06ec2`，原值 0 命中）；文件名身份标识（手机号 `13800001234 → 138****1234`）走 **10 值规则** export-time 掩码，外发元数据用 `suggestedFilenameRedacted`。**外发默认策略（用户拍板）**：下载文件内容**默认不进外发包**，只保留 `download.record` 元数据；可选白名单（≤5MB 非敏感文本经 10 规则脱敏后进 `analysis/evidence/`，走 14 判据）留待 V1 按需启用。
5. **失败与异常（Q5）**：用户取消→`state=canceled`；关窗/关浏览器→`state=interrupted`；浏览器拦截（无 CD 页面 / route.abort）→ 不产生 download 事件，如实记「非下载」（有导航或 `requestfailed`）；磁盘写入失败→`state=failed, stage=archival`（采集器归档步失败，浏览器下载本身已成功；浏览器原生写盘失败留 V1 同类分支 `failed(stage=browser-write)`）。

审查 NON-BLOCKING NOTES 处置：N1（experiments/scenarios.json 曾含合成 token 明文 + assert 单点扫描）→ **修复子代理硬化 harness（scenarios.json 只记阻断后 URL）+ assert.js 增加 out/ 全域扫描**，复验：`out/` 全域 token 明文 0 命中、timeline 342 行 seq 连续、断言 PASS ✅。N2/N3（报告措辞与范围标注）当场修。N4（认领记录属正常流程）知悉。

遗留去向：Edge 与 bundled Chromium 差异留 V1 回归（预期一致）；「另存为」对话框捕获属工具固有限制不进 V1 范围；磁盘写入失败的浏览器原生分支留 V1 实现时按同类 `failed(stage=...)` 补齐。

## 产出

- `download.*` kind 与字段草案（additive 进 schema）；
- 文件保存策略（完整 / 校验和 / 采样）与大小上限的**实测依据**；
- 外发策略定案（默认不进外发包，或按类型白名单）；
- 与 08 关联的接线口径。
