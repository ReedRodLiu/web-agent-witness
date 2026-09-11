# 17: 覆盖报告与补漏合并（含覆盖质量修复）

**What to build:** 业务人员看完档案能拿到一份"还没碰过的东西"清单——哪些菜单见过没点、哪些按钮出现没按、哪些入口根本没探索；同时老实声明"页面上根本没有的功能发现不了"。第二轮只补没覆盖的部分，合并后能看到"补漏成功 / 新发现 / 仍未覆盖"的增量结论。

**Blocked by:** 12（整理骨架与 M1/M2）、13（M3 流程与结果态判据）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3（覆盖报告）；工单 11（Q1–Q4 定案）、09（coverage 骨架）；Ticket 22 carry-over「§14-⑪ 覆盖报告质量」（含 01/07 路径归一）。

- [ ] `discovery[]` 元素级条目齐全：`{kind, zone, name, path, href, pageId, status: interacted|discovered-only, seenInSnaps[], interactions[]}`
- [ ] run 内键 = (页面身份, 归一路径)；**`name` 不进匹配键**（name 随状态可变，仅作展示属性并按 10 脱敏）
- [ ] `reportView` **七类视图**齐备（对应《开发计划》§9 七项；页面对 `pages.json`、弹窗对 dialogOpen 身份组为**引用、不重复造**）
- [ ] 五级对齐链生效：exact-path → ancestor-path（区域级点击归最近交互祖先）→ name 精确 → 末段 id 感知宽松 → 跨页 path+name 兜底
- [ ] **01/07 路径归一规则统一落地**（反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class），实现侧统一、不改 01 冻结语义与 07 冻结格式
- [ ] 未命中如实进 `gaps` 并带原因码（`element-not-in-any-snap` / `region-click-no-interactive-ancestor`）
- [ ] `knownBlindSpots` 明确声明"DOM 里不存在的功能发现不了"（不假装穷尽）
- [ ] **误报修复（Ticket 22 carry-over，V1 必修）**：实际点过的控件不得同时出现在"出现未点击"清单（与同文件 `clicked` 自相矛盾 = FAIL）；`dialogsOpened` 不再误列页面元素；div 型菜单 / Tab 被识别，`menus` / `links` 不再空壳
- [ ] "已发现"判定以快照时点可见为准：hover 展开 = 发现非交互；折叠 / 隐藏不发现；`staleContent` 快照不参与发现扫描
- [ ] 采集器自身悬浮控件一律排除出发现名单
- [ ] `runs[]` 会话链支持多轮补漏：标注 `base` / `gap-fill` + `gapFillFor`，输出五类转移，`promoted-by-gap-fill` 非空
- [ ] 多轮合并在**报告视图层**完成；原始档案不物理合并；同 URL 多身份跨 run 不因键碰撞丢条目
