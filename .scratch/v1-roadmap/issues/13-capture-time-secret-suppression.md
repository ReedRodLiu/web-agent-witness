# 13 采集期高危秘密源头阻断

Type: prototype
Status: resolved
Blocked by: 02, 04, 10

## 背景（为什么要开这张票）

一句话：**高危秘密不允许"先落盘明文、再事后脱敏"，必须在采集入口就被拦住。**

用户已明确的安全边界（2026-09-06 审计提出）：

> 密码、Authorization、Cookie、Session Secret、Token、API Key、明确的 Secret 等高危秘密，不允许先采进 raw 再事后脱敏。这些内容必须在 capture 入口处就避免明文落盘。

这与现有定案冲突，必须正式修订，不得为了维持 Frozen 而绕过：

- 10 定案：脱敏发生在**整理期 B 类侧**，A 类 raw 不改动（ADR-0001 第 6 条、schema F1「A 类 = 未脱敏、不外发」）；
- 01 定案：capture 期只做了**密码类型输入框掩码**这一项，网络 header（Cookie / Authorization）、URL query、body、Storage、Console 一律原值落盘；
- 04 定案：A 类的语义是"证据、未脱敏、绝不外发"——这个语义在"高危秘密"这一类目上不再成立。

因此需要把两件事彻底分开，本票只管前者：

| 概念 | 时机 | 对象 | 落盘形态 |
|---|---|---|---|
| **capture-time secret suppression**（本票） | 采集期，写盘之前 | 高危秘密类目 | 原值**永不写盘**，只落指纹/占位符 |
| **export-time redaction**（10 已定案） | 整理期，导出 B 类时 | 全部敏感字段（含普通业务字段） | 四档动作 drop/placeholder/hash/mask |

普通业务字段是否完整保留在仅内网 raw 中，仍按 10 的 A/B 档案理念处理，本票不动。

## Question

在 Node + Playwright capture 通道里，**高危秘密如何在写盘前被可靠拦下，同时不破坏"关联语义"与"采集与整理分离"**？需要实验定案：

1. **拦截点在哪一层**：Playwright `request/response` 事件在 Node 侧拿到的对象（headers() / url / postData() / body()）是否能在**落 timeline 行之前**改写？`response.body()` 异步读盘前是否同样可拦截？还是需要 CDP 层提前屏蔽（例如 `Network.setRequestInterception` 只观察不改、或 `Network.enable` 的 header 采集开关）？
2. **命中判据**（哪些算高危秘密）：已知 header 名（cookie / set-cookie / authorization / proxy-authorization / x-api-key / x-auth-token / x-csrf-token…）、键名规则（token/secret/password/passwd/pwd/key/signature/sid/ssid/session…）、值形态（JWT `eyJ…`、Bearer 前缀、32/40 位以上 hex、`AKIA…`）。三者如何组合、误伤率如何？
3. **拦下之后落什么**：沿用 10 的 `hash` 档（`sha256:前8`，同值同指纹）是否足以保留"同一凭证跨请求/跨介质出现"的关联语义？是否需要额外保留 `len` / 值形态标签（如 `jwt`）以便外部 AI 仍能认出"这里是一个令牌"？
4. **覆盖范围边界**：URL query、请求头、响应头（`set-cookie`）、请求 body、响应 body（白名单内的 xhr/fetch）、Storage（依赖 16）、Console（依赖 16）、`action.input/submit.fields`（密码已掩码，其余是否同处理）、**截图与视频**（视觉介质无法在入口判定 → 拟沿用 10 的人工复核清单，本票需明确写出这条边界并说明为什么不可行）。
5. **误拦的代价评估**：如果 body 里出现形似 token 的业务单号（如 32 位订单号）被 hash，会不会破坏外部 AI 对业务数据的理解？降级策略是什么（例如只对 header/url 强拦，body 只拦键名命中 + 高置信形态）？
6. **性能**：逐请求 header/url 正则扫描在长时间会话下的开销；body 是否必须做全量扫描，还是只扫前 N KB。

## 验证方式

1. **最小本地靶场**（本次审计已授权可自建）：起一个本地 HTTP 服务，页面内构造
   - 带 `Authorization: Bearer <jwt>` / `Cookie: sessionid=…` 的 fetch 与 XHR；
   - URL query 带 `?token=…&signature=…`；
   - 表单提交含 password 字段与普通业务字段（含 32 位形似订单号）；
   - localStorage 写入 `access_token`；
   - 页面 console 打印一个 token。
2. 用原型 capture 通道跑一轮，然后**对产出的 raw 目录做全量字节扫描**（grep 原值 / 扫 blobs / 扫 timeline），断言：
   - 高危秘密原值在 `raw/` 下**零命中**（不留任何明文，包括 body blob 与截图外的文本通道）；
   - 指纹形态正确、同值同指纹；
   - 普通业务字段（订单号、人名、金额）**仍在**（证明没有过度拦截）。
3. 误伤实验：注入 20 个"形似但非秘密"的值（订单号、UUID、时间戳、长数字 ID），统计被误拦数量。
4. 性能实验：连续 500 次带 header 的请求，对比开关 suppression 的耗时差。

## 产出

- capture-time 拦截点、命中判据、落地形态（指纹/占位/长度标签）定案；
- 视觉介质（截图/视频）不适用 capture-time 的**书面边界说明**（进 ADR-0002）；
- 误伤率与性能实测数据；
- 断言脚本形态（供 22 Vertical Slice 直接复用：`assertNoPlaintextSecrets(rawDir)`）。

## Comments

- 2026-09-06 认领（13–22 主审编排会话，orchestrator 不亲自执行；执行与审查均派发独立子代理）。
- 本票**修订**既有定案：10 的「A 类 raw 不改动」在"高危秘密"这一子集上失效；修订走 ADR-0002 + schema CHANGELOG，不动 F1 其余语义。

## Answer（2026-09-06 定案，用户 HITL 拍板）

**一句话（大白话）：秘密在写进档案之前就被拦下来了——档案里只剩「形状标签 + 指纹」（比如 `bearer:sha256:b441d4c6`），原值一个字都不落盘；实测 9 类秘密零泄漏、业务数据原样保留、20 个长得像秘密的普通值一个都没误伤、每条请求多花的拦截时间不到 0.05 毫秒。**

逐条定案（每条都有实验证据锚点，见 `prototypes/13-capture-time-suppression/演示报告.md`）：

1. **拦截点 = 我们自己的落盘动作之前（capture writer），不是改浏览器的请求，也不需要 CDP 拦截**。浏览器照常发真实请求（业务不受影响），我们只是不把秘密原值写进 raw。三个写盘点：`request` 事件（headers/url/postData）、`response` 事件（响应头含 Set-Cookie）、`requestfinished` 后异步读 body 再写盘前。「观察不改」（02 纪律）指不改网络行为本身；改的是自己落盘的数据形态——两者不冲突。
2. **命中判据 = 三层任一命中即拦（OR）**：① 已知高危头名（authorization/cookie/set-cookie/x-api-key…）；② 高置信值形态（JWT 三段式 / Bearer / AKIA / 私钥块 drop / 文本内嵌 `key=value` 凭证）；③ URL query 与 JSON/storage 键名规则（token/secret/signature/session/api_key/password…）。规则子集复用 10 的 rules-draft.json（KR01-04/10-13/20 + VR05-08），仅调用时机提前。
3. **落盘形态 = `sha256:前8` 指纹 + 形态标签**：`bearer:sha256:…` / `cookie:sha256:…` / `jwt` 等标签让外部 AI 认得出「这里原来是个令牌」；同值同指纹实测保住跨请求/跨介质关联（同一 sessionid 三处出现、指纹 8-hex 全一致）。密码走 `<password>` 占位符（类型信息足够，无需关联）。
4. **覆盖边界（实测通过）**：URL query / 请求头 / 响应头 / 请求体 / 响应体（02 白名单内）/ Storage / Console / action.submit.fields / 请求侧 Cookie（`request.headers()` 不暴露自动 Cookie → 走 `context.cookies()` 补捕获，有微小时间差，接受）九通道零明文。**截图与视频不适用 capture-time**（像素栅格写盘时无可解析的值，OCR 不在 V1 范围）→ 沿用 10 的人工复核清单，capture 侧职责是产出精准指针（含指纹的 timeline 行），不做像素抹除（书面边界已备好，ADR-0002 决策③ 措辞维持不变）。
5. **误伤率 0/20**（32 位订单号、UUID、时间戳、长数字 ID 等 20 个形似值全部放行）；手机号/邮箱/内网 IP 由 export-time（10）处理、capture 引擎不越权（两口径实验性验证分离）。键名叫 `token` 时值被拦属键名命中，不算误伤。
6. **性能**：引擎开 vs 关 逐请求增量 +0.03ms 量级（亚毫秒，长会话可忽略）；body 全量扫描代价随体积近似线性（100KB 约 0.37ms/请求）→ **body 扫描设 128KB 上限（用户拍板）**，超限跳过全量扫描、已知高危 MIME 仍扫。
7. **误伤可接受线**：0/20 样本不扩充（用户拍板），22 Vertical Slice 的 A1/A11 断言复验。
8. **A 类语义收窄落地**：A 类不再是「任意值原值都在」——高危秘密类目只以指纹存在；按 ADR-0002 + schema CHANGELOG additive 追记（body 上限 128KB 为 13 实测后的补充定案）。

未决/归 22：out/raw 未套 runId 目录与 clock.json（throwaway 原型可接受）；`action.input` 通道与 `action.submit` 同引擎、22 实现期补一条实测防回归。

**需要用户拍板的点（已拍板 2026-09-06）**：body 上限 128KB；其余五项全部按推荐项定案（白名单沿用 02 / 视觉介质边界沿用 ADR-0002 决策③ / A 类语义按 ADR 落地 / 误伤样本不扩充 / Cookie 补捕获通道接受）；审查 7 条非阻塞建议 = 2 条当场修复（fixtures 死值删除 + 报告注明性能波动与重跑前置），5 条归 22。
- 本票**不推翻** 10 的四档动作与规则三件套——规则库的键名/形态规则直接复用，只是调用时机提前到 capture 期。

## Comments 追加（2026-09-09，工单 16 审查发现的引擎缺口登记）

- **storage 通道 password 键漏拦（KR10 靶向缺口）**：工单 16 原型审查独立复现（直接调用冻结 `rules-capture-time.js` 的 `suppressStorage`）：`{'password': <值>}` 返回**原值明文**，而 `{'access_token': …}` 正常落 `sha256:4f322c66`。根因 = KR10 的 target 是 `jsonKey`（mediums 虽含 storage），引擎按 `r.target` 建索引、storage 通道只查 `storageKeyRe`（KR20 词根不含 password）→ 命中失败落入 `applyValueRules` 兜底，密码类值不匹配 VR05–08 高置信形态 → 明文落盘。与 ADR-0002「命中判据三层 OR + mediums 含 storage」的书面语义不一致。16 原型已在自身 `capture-lib.js` 特判 password 键落 `<password>` + `note:'13-gap:KR10-jsonKey-not-in-storage-target'` 补正（只读复用引擎、未改冻结原型）。
- **去向**：登记为 13 补样/遗留（V1 实现期将 KR10 加入 storageKey 目标或让 suppressStorage 同时查 jsonKey 规则）；工单 22 的 raw 全量零明文字节扫描须覆盖 storage 通道（V1 storage 采集落地后复核）。
