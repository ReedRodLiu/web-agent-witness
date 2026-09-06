# 07 页面结构序列化格式

Type: prototype
Status: resolved
Blocked by: 04

## Question

状态快照里的"**页面结构**"用什么格式保存，才能让一个从未访问原系统的外部 AI 之后也能理解页面区域、控件与结构关系（§5.5）？

需要定案的子问题：

1. 结构表达：完整 DOM 序列化（体积大、噪声多）？语义结构树（role / aria / 可交互元素清单 / 可见文本摘要，接近 a11y snapshot 思路）？两者都留（原始 DOM 供核查 + 语义树供分析）？
2. 序列化深度：页面可见区域内有哪些区域 / 按钮 / 表格 / 输入框 / 菜单 / 主要文字，控件之间的包含与相邻关系如何表达；是否保留层级位置信息（§5.2 操作对象定位复用）？
3. 特殊容器：iframe（跨域时能否读取内容）、Canvas / 地图 / 复杂图表（结构记录无能为力时的标注策略，§5.5 的边界）；
4. 体积与可用性平衡：单页结构记录的预估体积、是否压缩、与 06 快照触发频率的乘积是否可接受。

## 验证方式

在公开站点（含 SPA、表格、弹窗）导出若干结构快照样例，直接交给 LLM 试读，验证"无原系统可理解性"。

## 产出

- 页面结构序列化格式定案（含示例快照）；
- 样例结构快照（挂接本工单），供 04 Schema 采纳字段。

## Comments

### 2026-09-05 claim（orchestrator）

状态 open → claimed。计划：

1. 复用 01/05/06 底座（buildGlue / buildFloatUi / buildSnapGlue），Node 侧新增结构序列化器：页内语义树 walker + Playwright `page.frames()` 枚举合并跨域 iframe（不依赖页内 contentDocument）；
2. 调研 Playwright ariaSnapshot（本机 1.63.0 ≥ v1.49）作为语义树候选实现，与手写序列化、完整 DOM outerHTML 三方对比（体积 + LLM 盲读可理解性），列取舍依据；
3. fixture 确定性自测断言锁门：landmark / 交互元素 / 表格采样 / 弹窗显隐 / 同源 iframe 内嵌 / 跨域 iframe 合并（HTTP 双端口）/ canvas+svg 标注 / 文本截断 / path 回环定位（§5.2）/ snap.mark.struct 挂接；
4. Cua 实跑公开站点采样（工单点名 SPA / 表格 / 弹窗 + 跨域 iframe / canvas / 地图），样例交 LLM 盲读、对照截图核对偏差，结论入证据；
5. 体积估算乘 06 R2 触发频率（18 kept / 46 decisions，out/run-2026-09-05T05-56-39-7ed0）出预算表；
6. 独立双轴审查 → 修复回归 → HITL（结构表达 / 深度边界 / 特殊容器 / 体积压缩 ≤4 问）→ resolve 回写。

边界确认：plan-only 不写 V1 框架代码；全程只读公开站点、不自动操作业务；同一文件串行 Edit；拍板前不 resolve。

### 2026-09-05 resolve（orchestrator，用户 HITL 四项拍板后）

**定案：页面结构记录 = 语义结构树 struct-v0.1（语义树单留，Q1–Q4 均经用户拍板采纳推荐项）。**

| 子问题 | 定案 | 关键依据 |
|---|---|---|
| Q1 结构表达 | **语义树单留**（默认不落原始 DOM；`--also-dom` 对比开关保留在原型）；核查需求由 path 回环 + 同 snap 截图覆盖 | 盲读 5/5 零实质偏差、页面用途全对；语义树 vs DOM 体积比 0.6–8 倍（runoob 80K/135K、baidu 4.7K/391K）；×18 snap/run ≈ 120KB |
| Q2 序列化深度 | **现版护栏冻结为 struct-v0.1**：maxNodes=1200 / maxDepth=24 / maxName=80 / maxTextPerNode=200 / maxTextTotal=4000 / 表格采样前3行×6列（rows/cols 总量+header）/ 列表前5项（count 总量）；kids 按文档序混排文本块 {t} 与元素节点（包含与相邻关系=树结构+顺序）；每节点 ref/path(CSS 短路径可 querySelector 回环)/bbox 三重定位（§5.2 复用已验证） | runoob 大页 300 节点未触预算；盲读交互元素题全对；path 回环 selftest 锁门（n=36 唯一命中） |
| Q3 特殊容器 | **iframe**：页内 contentDocument 同源内嵌；跨域标 crossOrigin=1 并由 Playwright `page.frames()` 枚举独立成树（frames[] + frameRef 关联）。**canvas/svg**：降级标注（w/h/fallback + note 指向同 snap 截图），截图互补为必需品。画布型页面（地图/纯 dashboard）语义近零**接受为 V1 上限**，OCR 类增强留未来工单 | jqueryui iframe 内对话框经 frameRef 完整重建零偏差；echarts/baidu canvas 标注落位（814×734 / 1440×900） |
| Q4 体积与压缩 | **JSON 明文落盘 + 现护栏**（gzip 不默认启用）；budgetHit 标志感知截断；实测 avg 6.6KB/snap（live）、极端 137KB（MDN 6 frames）、gzip 比 41–63%，乘 06 频率 ≈ 0.1–2.5MB/run 可接受 | maxNodes 未被任何样本触达；明文利于排障 |

**实现与验证**：`prototypes/07-dom-semantic-format/`（struct-walker.js 页内 ES5 只读 walker + Node 侧 captureStruct 跨帧合并；start-capture.js 复用 06 底座挂接 blobs/struct/）；fixture 自测 **40/40 PASS**（含 S6 锁门）；7 公开站样本 + saucedemo GUI live（10/10 snap.mark 挂 struct ref）；**LLM 盲读试读 5 样本零实质偏差**；独立双轴审查 **PASS WITH NON-BLOCKING NOTES**（P4 manifest 数字同步已修，其余登记遗留）。

**开发中修复**（已锁门）：walker 可见性剪枝缺陷——容器 rect 退化（float 布局 ul / 全页 absolute 布局的 div#main 高 0）但后代可见时整树被剪；新逻辑 **display:none 才剪枝，其余不可见容器 FLATTEN 透传**（自身不落节点、子树按各自可见性落树、文档序保持）；S6 三断言 + fixture 复现区块锁门，重采实证 jqueryui 导航 a 65→83、echarts 0 节点→12.2KB。

**证据锚点**：`out/t07-cua-evidence/t07-20260905T1236-e7a1/`（manifest.md 采样/GUI/live 台账、volume.json 体积汇总、samples/×7、live-structs/×10、blind-read-answers.md 盲读答卷、blind-read-verification.md 对照验证报告）。

**遗留登记**：
1. V1 必修：timeline 首行应为 meta.session（06 沿袭序，07 未引入）；
2. legend 补释义（盲读 Q7 清单）：fallback 取值、overVisit、顶层 v:1、table.header=[] 时 sample[0] 含表头约定、srcdoc iframe 的 frameUrl 与父页相同、name 截断规则；
3. structAux（blobs/aria|dom）超出 04 目录树列举，schema CHANGELOG 登记（additive）；
4. 屏外元素无显式标记（runoob 抽屉 75 条重复链接噪音）——V1 可选 offscreen flag；
5. 页内噪音照实采集（编辑器 filler 字符）——maxTextTotal 限流可接受；
6. 慢水合 SPA 空结构：sample 模式已加 +5s×2 重采护栏；重站点触发时序归 06 遗留条（快照参数校准补样）。
