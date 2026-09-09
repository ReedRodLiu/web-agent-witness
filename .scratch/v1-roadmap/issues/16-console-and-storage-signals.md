# 16 Console 与浏览器状态（Storage / Cookie）记录规范

Type: prototype
Status: resolved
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
- 2026-09-09：15–22 编排会话认领（15/19 已 resolve），派发执行子代理做原型验证（`prototypes/16-console-storage-signals/`）。

- 2026-09-09：15–22 编排会话认领（15/19 已 resolve 后接续），派发执行子代理做原型验证（`prototypes/16-console-storage-signals/`）。
- 2026-09-09：执行完成（5 公开站 + 风暴/存储 fixture）；主审 trust-but-verify 通过（seq 连续、冻结零改动、13 缺口独立复现属实并登记 13 Comments、报告口径修正）；双轴审查 **PASS WITH NON-BLOCKING NOTES**（报告口径项 N1/N3/N4 当场修）；**用户 HITL 三项拍板（全按推荐）**：Console = A 纳入+分级配额；Storage = A 采（随快照+CDP）；13 KR10 storage 缺口 = V1 修 + 22 复核。

## Answer（2026-09-09 定案，用户 HITL 三项拍板）

**一句话（大白话）：Console 和 Storage 都进 V1，但都要"限量"——Console 只留报错和警告、普通日志抽样并设 1–2MB 会话上限（实测一个疯狂打日志的页面能写 2.5MB 把档案撑爆）；Storage 用"拍快照时顺手读一次"的低侵入方式、只记键名/类型/长度、秘密键落指纹（token 零明文实测），Cookie 走 CDP 拿（HttpOnly 只有这条路）；顺带发现 13 引擎一个真缺口（storage 里的 password 键会漏拦）已登记 V1 修。**

逐条定案（证据锚点：`prototypes/16-console-storage-signals/演示报告.md` + `out/`，审查 PASS WITH NOTES 复跑一致）：

1. **Console 纳入 V1（Q1，用户拍板 = 推荐 A 纳入+分级配额）**：
   - **通道**：主通道 `page.on('console')`（最完整：level/text/args/location）+ `page.on('pageerror')`（未处理异常）；**不开 CDP Log.entryAdded**（与 Runtime 重复、实测仅 1 条增量）；需要 stackTrace 时补 `CDP Runtime.consoleAPICalled`（与 page.on 高度重叠，双开≈体积翻倍，须去重）。**V1 只开单通道**。
   - **级别过滤**：`error`/`warn` 全留；`log`/`info`/`debug` 采样 + **会话总量配额 1–2MB**（超则丢弃/降采样）。
   - **单条上限**：4KB/条截断；参数序列化深度 ≤3、数组截 20、对象键截 30、单值 ≤2KB。
   - **体量依据**：真实站单轮 console 仅 1–17 条（console-only <12KB），"撑爆"风险在真实单次操作不显著；合成风暴页（N=3000 页面日志、双通道采集 6019 行）整文件 2.56MB / console-only 约 1.46MB——**长会话 + 话痨 SPA 会累积，故必须配额**。
   - **价值依据**：usefulRatio 0.06–0.5（启发式口径：先判框架噪声、再按 error/warn + 关键词），error/warn 是高价值信号；判读口径已固化（含"框架噪声内 error"的边界，V1 档位设计时评估）。
2. **Storage 纳入 V1（Q2，用户拍板 = 推荐 A 随快照+CDP）**：
   - **采集时点**：主 = **随快照采**（方法②，页面稳定快照时 `evaluate` 读一次 LocalStorage/SessionStorage——低侵入、实测对当前状态 100% 完整）；Cookie = **CDP `Network.getCookies`**（方法③，唯一能拿 HttpOnly 的通道——bing 实测 17 Cookie 中 8 个 HttpOnly）；注入 patch（方法①）作可选增强不默认开（能抓瞬态键但注入与"不影响原业务系统"原则有张力）。
   - **记录形态**：只记**键名 + 值类型 + 长度**；秘密键（token/password 等）capture 期落 `sha256:前8` 指纹或 `<password>` 占位符；非秘密键**不落值**（防几 MB 业务缓存撑爆档案——实测 176KB/800 项字典只记长度占位）。
   - **13 联动断言 PASS**：access_token/refresh_token/id_token/session_id/password/runtime_token/HttpOnly Cookie/console token 八秘密原值 0 命中、指纹 0 畸形。
   - **Cookie 与 13 网络层关系**：13 已在网络侧拦 Cookie/Set-Cookie 头；CDP getCookies 是补充 HttpOnly/会话态的另一来源，V1 双来源合并去重（不冲突）。
3. **schema additive（本票产出 kind 草案，resolve 时由主审登记 CHANGELOG）**：`console.*`（console.entry：level/text/url/location/argsPreview/ts/seq + 配额字段）+ `storage.*`（storage.snapshot：键名/类型/长度/指纹；storage.write 可选；storage.cookies：CDP Cookie 元数据含 HttpOnly）。原 §4 表 16 行「本版仍不开」→ 现定案 V1 纳入。
4. **13 引擎缺口（审查独立复现属实，用户拍板 = V1 修 + 22 复核）**：`rules-capture-time.js` 的 storage 通道只按 storageKey（KR20）匹配，password 规则 KR10 是 jsonKey 靶向 → storage 里 `password` 键原值会落盘（冻结引擎直接调用复现：`{'password':…}` 明文返回、`{'access_token':…}` 正常指纹）。已登记 13 Comments；V1 实现期把 KR10 加入 storageKey 目标或让 suppressStorage 同时查 jsonKey 规则；22 的 raw 全量零明文扫描须覆盖 storage 通道。

未决/降级：github.com 导航超时降级（已登记 meta.policy）；「带大量框架日志的真实站点」未在公开站落实（单轮 ≤17 条），累积风险由合成风暴代偿（登记盲区）；vuejs 1 条 info 观察未落盘（口径注明）；配额参数（1–2MB/4KB/深度3）待 V1 标定。
