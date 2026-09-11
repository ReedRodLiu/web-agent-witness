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
