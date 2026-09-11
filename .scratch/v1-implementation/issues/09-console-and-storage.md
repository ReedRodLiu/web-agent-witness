# 09: Console 与 Storage 通道

**What to build:** 业务人员操作过程中页面的报错与控制台输出被分级记录（错误与警告全留、其余采样），浏览器状态（LocalStorage / SessionStorage / Cookie）在快照时点被记录为**只含键名、值类型与长度**，秘密键只留指纹——既能提供排障与状态线索，又不会把业务缓存或凭据搬进档案。

**Blocked by:** 05（快照触发、稳定判据与截图）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.8；工单 16（Q1 console 档位 / Q2 storage 形态，V1 纳入）。

- [ ] `console.entry` 落线，字段含 `level` / `text` / `argsPreview` / `url` / `location{line,col}`
- [ ] 只开 `page.on('console')` + `pageerror` **单通道**（不开 CDP Runtime/Log，避免体积翻倍）
- [ ] 分级档位生效：error/warn 全留；log/info/debug 采样；会话总量配额 **1–2MB**（超限记降级码）
- [ ] 单条 ≤4KB 截断；参数序列化深度 ≤3
- [ ] `storage.snapshot` 随快照采：逐键 `{key, valueType, valueLen}`
- [ ] 秘密键在采集期只落 `sha256:前8` 指纹或 `<password>` 占位符；**非秘密键不落值**
- [ ] `storage.cookies` 经 CDP `Network.getCookies` 采集（含 HttpOnly 标记），字段含 `name / value(指纹) / domain / path / httpOnly / secure / sameSite / expires`
- [ ] 与网络层 Cookie 拦截为**双来源合并去重**，不产生重复行
- [ ] 采集工具自身产生的 console 噪声可辨识，不污染业务判断
- [ ] 话痨 SPA 长会话下配额生效且如实记码（不静默丢弃）
