# 16 Console 与浏览器状态（Storage / Cookie）记录规范

Type: prototype
Status: open
Blocked by: 04

## 背景（为什么要开这张票）

两件事在原始计划里有、在地图里却一直悬空：

1. **Console**：《开发计划》§5.8「原始现场记录」明确列出 Console 信息，§8 脱敏清单也覆盖 Console；但 schema 只留了 `console.*` 命名空间（"本版可不开"），地图「Not yet specified」里这条**连处置去向都没写**。10 已经给 Console 定了脱敏档位（值形态兜底），却没有任何票决定它到底采不采。
2. **Storage**：《开发计划》§8 列出 LocalStorage / SessionStorage；10 的介质矩阵给 storage 定了键名规则与 JSON 感知递归；但**同样没有任何票决定 capture 侧是否采集、采什么、什么时候采**。

后果：脱敏管线为一种"可能根本不存在的数据"做了设计；而 SPA 的页面身份/状态线索（token、功能开关、当前租户）常常只存在于 Storage 里，不采会让 §7.3 页面识别与 §9 覆盖判断缺一条重要线索。

## Question

Q1 **Console 是否纳入 V1，纳入到什么程度？**

- 通道：Playwright `page.on('console')` / `pageerror` / CDP `Log.entryAdded` / `Runtime.consoleAPICalled` 各自能拿到什么（级别、参数、位置、stack）？
- 体量实测：一个真实业务页面一轮操作会产生多少条、多大体积？（存在"某 SPA 疯狂打日志把档案撑爆"的真实风险）
- 价值实测：Console 里到底有没有对"理解平台"有用的信息（接口报错、业务异常、功能开关）？还是 99% 是噪声与框架警告？
- 若纳入：`console.*` kind 字段草案、级别过滤（error/warn 全留？log 采样？）、单条长度上限、总量配额、参数序列化深度。

Q2 **浏览器状态（LocalStorage / SessionStorage / Cookie）采不采、采多少？**

- 采集时点：页面加载完成时一次快照？每次写入（需注入 patch `Storage.prototype.setItem`，与"不影响原业务系统"原则冲突，需要评估）？仅在快照建立时随快照采一份（低侵入，推荐先验证）？
- 记录形态：只记键名 + 值类型 + 长度？还是记脱敏后的值？还是记键名 + 值的 hash 指纹？（与 13 高危秘密联动：storage 里的 token 必须在 capture 期就只落指纹）
- Cookie：网络 header 里已经有 Cookie（13 会拦），是否还需要独立采集 Cookie（含 HttpOnly 的只能通过 CDP `Network.getCookies` 拿）？是否有 V1 必要场景？
- 隐私与体积：Storage 里可能有大段业务缓存（几 MB 的字典），如何截断/采样。

## 验证方式

1. 在 3–5 个真实公开站点（至少 1 个重 SPA、1 个带大量框架日志的站点）跑一轮，统计 Console 条数/体积/级别分布，人工判读"对理解平台有用的比例"；
2. 同一批站点统计 Storage 键数量与体积分布，判读"对页面身份/状态判断有用的比例"；
3. 三种 Storage 采集时点的侵入性与完整性对比（注入 patch vs 快照随采 vs CDP 读取）；
4. 13 联动断言：storage 中 `access_token` 等键的值**未以明文落盘**。

## 产出

- Console：纳入/不纳入 V1 的结论 + 若纳入的字段草案与配额（含"过度日志站点"的降级策略）；
- Storage：采集时点与记录形态定案（默认推荐"随快照采 + 只记键名/类型/长度/指纹"）；
- 两者进 schema 的 additive 登记（新增 kind 或挂已有 kind）。

## Comments

- 这两条原属地图「Not yet specified」且未标注去向，本票为其补齐归属。
- 结论可以是"V1 不采"——但必须由实验给出理由，而不是默认不采。
