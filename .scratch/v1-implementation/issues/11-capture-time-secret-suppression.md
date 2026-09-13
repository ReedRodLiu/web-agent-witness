# 11: 采集期高危秘密源头阻断（capture-time suppression）

**What to build:** 密码、Authorization、Cookie、Set-Cookie、Session Secret、Token、API Key、明确 Secret（含 JWT / Bearer / Access Key 形态）在**写盘之前**就只落不可逆指纹与形态标签，原值永不进入任何采集文件；同一个凭证在不同请求、不同介质里指纹一致，关联信息不丢。截图与视频不适用此机制，改走外传前人工复核。

**Blocked by:** 04（网络采集通道）、09（Console 与 Storage 通道）、10（下载行为记录）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.10；**ADR-0002**（capture-time 与 export-time 严格分离，Accepted）；工单 13（拦截点 / 三层判据 / 128KB 上限 / 值形态定案）；工单 16 登记缺口 KR10。

- [ ] 拦截点在 capture writer **写盘前**改写自身落盘形态（三个写盘点：request 的 headers/url/postData、response 头含 Set-Cookie、`requestfinished` 后 body 落盘前）
- [ ] **不改动浏览器实际发出的请求**、不需 CDP 拦截（"观察不改"）
- [ ] 命中判据三层 OR 生效：高危头名 × 高置信值形态（JWT / Bearer / AKIA / 私钥块 / key=value）× URL / JSON / storage 键名
- [ ] 落盘形态为 `sha256:前8` 指纹 + 形态标签（如 `bearer:sha256:…` / `cookie:sha256:…`）；密码走 `<password>` 占位符；**同值同指纹**
- [ ] body 扫描上限 **128KB**；超限跳过全量扫描，已知高危 MIME 仍扫
- [ ] 请求侧 Cookie 经 `context.cookies()` 补捕获（Playwright 请求头不暴露自动附加的 Cookie）
- [ ] **storage 通道 password 键漏拦缺口修复**（KR10 的 jsonKey 靶向接入 storage 键索引）
- [ ] 规则来源复用脱敏规则三件套，仅调用时机提前到采集期（不新建第二套规则库）
- [ ] 对 raw 全量字节扫描高危秘密原值命中 = **0**（timeline + `blobs/` 全部文本）
- [ ] 反证不过度拦截：普通业务字段（订单号 / 人名 / 金额 / 业务备注）在 raw 中**仍然存在**
- [ ] 截图 / 视频不适用 capture-time；采集侧产出含指纹的时间线行作为精准指针
- [ ] 误伤率经形似值样本验证（32 位订单号 / UUID / 时间戳等零误拦）

## 验收探针：未锚定 `target.path` 的跨子树同形消歧（2026-09-13 稳定化审计残留，HITL 指令登记）

**背景**：票 03 独立审核发现——`pathOf` 在触及 `id`/`body`/`html` 锚点**之前**已达 `≤5 层` 封顶时，
path 未锚定文档根；不同父子树下的同形局部链（同 tag + 同 class、无 id）反转后 `querySelector`
仍可能命中**另一个**元素（实测：两棵同形深链各含 `span.leaf`，点第二个命中第一个）。
属 `≤5 层` 冻结方言的既有边界，修法须动冻结方言 → 需 HITL 走 ADR；本票不 reopen 03、不阻塞实现。

**本票验收探针（hard probe，不得仅理论说明判 PASS）**：

1. 构造**真实 regression fixture**：两个目标位于**不同父子树**；二者局部 DOM 链在当前最大
   path 深度内**同形**；`target.path` 本身无法单独全局唯一。
2. 实际运行采集 → 整理消费链，验证能否**只依靠采集档案中已记录的其他证据**
   （capture 期已落盘字段：`target.name` / 可见文本 / `target.href` / 周边结构 / 页面 URL / 交互时序等）
   正确完成消歧与对齐。
3. **不得**使用档案推导不出的猜测伪造成功；对齐结果必须能从档案字段逐项复现。

**失败出口**：若现有采集档案信息不足以消歧，如实报告 **`CAPTURE-TIME INFORMATION INSUFFICIENT`**，
停止对该问题的 workaround，回到主会话判断是否 reopen 票 03 / 提请 ADR（提层数上限 /
`pathTrunc` 式不可回环标注 / 其他 capture-time 消歧信息）。

**顺带职责（审计 D.2 依赖要求）**：本票消费 03 修复后的 `target.path` 新形态
（`:nth-of-type` 按需消歧）；对「未锚定」path 须视为可空/待消歧信号，不得当成全局唯一键直接使用。
