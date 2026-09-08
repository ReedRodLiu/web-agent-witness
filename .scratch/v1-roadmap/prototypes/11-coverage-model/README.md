# 11 覆盖率模型与补漏采集（grilling，已定案 2026-09-06）

工单：`.scratch/v1-roadmap/issues/11-coverage-model.md`（Status: resolved，用户 HITL 四项拍板全按推荐）。本目录为 **throwaway 演示**（plan-only 纪律：非 V1 框架代码，演示只用既有 run 与合成数据）。**定案正文以工单 Answer 为准**（平实语言完整版），本 README 为演示现场的口径快照。

## 数据模型草案（待 HITL 拍板）

### 两集合

| 集合 | 来源 | 载体 | 键 |
|---|---|---|---|
| **已发现 D**（discovered） | kept 快照的 struct（07 语义树）扫描 | 交互控件节点：tag∈{a,button,select,input,textarea} ∪ role∈{link,button,menuitem,tab,combobox,checkbox,radio,…}；浮动采集控件排除 | run 内 = (pageIdentity, normPath)；name 可空（匿名控件以 path 代称） |
| **已交互 I**（interacted） | 01 操作事件流 | click / change / submit(带 target) / input；key 无元素指向不参与；无 target 的 submit = 页面级信号单独计数 | action.target.path 归一后与 D 对齐 |

### 对齐规则链（草案）

1. **exact-path**：归一路径全等；
2. **ancestor-path**：区域级点击归属最近交互祖先（点击落在交互元素内部，如 h3 在 `<a>` 里）；
3. **name**：path 漂移时按可访问名精确匹配；
4. **path-relaxed**：末段宽松对齐（id 感知：两侧都带 #id 须同 id，都不带 id 须同 tag，宁缺勿错配）；
5. **cross-page 回退**：页归属滞后时按 path+name 全局找（标注 matchHow）。
6. 全部失败 → **unmatched**（不丢弃，进 gaps：`element-not-in-any-snap`（快照盲区信号）/ `region-click-no-interactive-ancestor`（区域点击不归属））。

### 归一路径方言（实证发现 → V1 修订项）

- 01 `action.target.path` 是**子先父后**、` < ` 分隔（`a.shopping_cart_link < div#shopping_cart_container.…`）；
- 07 `struct.path` 是**父先子后**、`>` 分隔、只用 `tag#id` 或 `:nth-of-type`、无 class；
- 对齐前须归一：反转 → 统一 nth 写法 → id 锚点段去 class 后缀。**建议登记 01/07 联动 additive 修订（V1 统一定位方言）**。

### 状态四象限与补漏转移

- D∩I = 已发现且已交互；D−I = 发现未交互（**补漏主对象**）；I−D = 交互未发现（**快照盲区信号，进 gaps**）；unmatched 区域点击单列。
- 跨 run 合并转移五类：`already-interacted` / `promoted-by-gap-fill` / `new-in-delta-and-interacted` / `new-in-delta-discovered-only` / `still-uncovered`。

## 演示（两命令复现）

```bash
node src/extract-coverage.js out/run-2026-09-05T11-04-04-a9ce \
  --analysis .scratch/v1-roadmap/prototypes/09-organize-pipeline/samples/run-2026-09-05T11-04-04-a9ce/analysis \
  --out demo/out/coverage-draft-a9ce.json
node demo/make-delta-run.js   # 合成第二轮 delta run（菜单补漏场景）
node src/extract-coverage.js demo/delta-run --analysis demo/delta-run/analysis --out demo/out/coverage-draft-delta.json
node src/merge-runs.js demo/out/coverage-draft-a9ce.json demo/out/coverage-draft-delta.json --out demo/out/merged-coverage.json
```

## 第一轮 a9ce（saucedemo）覆盖报告草案（实测数字）

- **发现 38**（pg-001 登录 3 + pg-003 inventory 24 + pg-004 登录 revisit 3 + pg-005 cart 8；staleContent 滞后快照不参与扫描，pg-002 无重复计数）；**已交互 8**；**发现未交互 30**；
- 已交互：登录表单 ×2 页（user/pass/login）、购物车图标（path-relaxed 匹配）、背包 Add to cart；
- 发现未交互（补漏主对象）：另 5 个 Add to cart、6 个商品链接、页脚 Twitter/Facebook/LinkedIn、排序下拉、cart 页 Remove/Continue Shopping/**Checkout** 等；
- unmatched 8：菜单类 ×4（Open/Close Menu、**All Items 点了但从未进任何快照** → 快照盲区实证，06 menu-open 语义即修复通道）+ 区域点击 ×4（form 空白 ×2、错误提示 h3 ×2，不归属）；
- collector-ui 排除 ×3（浮动控件）；页面级 submit ×3 单列。

## 合成第二轮 + 合并（实测数字）

- delta run = 只操作第一轮「发现未交互」项：开菜单（menu-open 快照 → 4 个菜单项**新发现**）、Reset App State、bike-light Add to cart、排序下拉、页脚 Twitter；
- 合并（站点级 rollup：跨 run 键 = pagePath+normPath）：交互元素 **5 → 10**（晋升 3 + 新发现即交互 2）；第三轮候选 27 项；
- **实证发现**：同 URL 的两个页面身份（pg-001/pg-004 都是 `/`）在站点级合并时 rollup 为一条、证据保留全部 pageId——报告双层粒度（run 内页面身份级 / 合并视图站点级）由此而来；购物车图标 name 随徽标计数变化（"1" ↔ 匿名），键不含 name 才能对齐（name 作为属性展示）。

## 口径纪律

- 菜单 hover 展开未点击 = **发现、非交互**（06 expand-open important 快照为发现时刻；无快照无证据）；
- 折叠/隐藏（display:none）剪枝不发现；DOM 不存在的权限项 = 如实盲区（knownBlindSpots）；
- 报告 name 文本按 10 全量过脱敏规则（演示为公开站未脱敏样本）；§7.5：报告只报「出现/用过」，不臆测业务含义。
