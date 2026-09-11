# 06: 结构序列化 struct-v0.1（含 legend 释义）

**What to build:** 外部 AI 不看截图、只读页面结构文件，也能说出这个页面是干什么的、有哪些区域、按钮、表格、输入框、菜单和主要文字。跨域 iframe 的内容以独立子树合进来；canvas 这类没有 DOM 语义的区域被如实标注并指向同快照截图。附带一份格式释义，让读档方知道各字段与约定怎么读。

**Blocked by:** 05（快照触发、稳定判据与截图）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.6；工单 07（Q1/Q2/Q3 定案，格式冻结仅 additive）；Ticket 22 carry-over「legend 释义 V1 必修」。

- [ ] 语义树单留（DOM 不默认落盘，`--also-dom` 仅对比开关）；以 body 为根，区域 / 交互控件（role/name/value）/ 表格与列表采样 / 文本块 `{t}` 按文档序混排
- [ ] 护栏生效且不可静默突破：`maxNodes=1200` / `maxDepth=24` / 表格前 3 行×6 列 / 列表前 5 项 / 单文本块 4000
- [ ] 触达预算置 `budgetHit=true`，且读档方**可见**该标志（不判失败，但要能感知树被截断）
- [ ] 每节点带 `ref` / `path` / `bbox` 三重定位；`path` 可 `querySelector` 回环唯一定位原元素
- [ ] 剪枝规则正确：仅 `display:none` 剪枝，其余容器 FLATTEN 透传（容器误剪枝导致控件缺席 = FAIL）
- [ ] 同源 iframe 内嵌；跨域 iframe 由 `page.frames()` 独立成树放入顶层 `frames[]` 并以 `frameRef` 关联
- [ ] canvas / svg 有降级标注（w/h/fallback + note 指向同 snap 截图）
- [ ] 表格 / 列表按采样但**总量字段在**（rows/cols/count），读档方可判断"还有更多未展开"
- [ ] **legend 释义随格式交付**：`fallback` / `overVisit` / `table.header=[]` 等约定有明确释义（缺释义会直接拉低盲读成绩）
- [ ] JSON 明文落盘（gzip 不默认启用）
- [ ] 盲读抽验 3 张零实质偏差（页面用途判对、主要区域与交互控件判对）
