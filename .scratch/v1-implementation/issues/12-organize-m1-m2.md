# 12: 整理骨架与 M1/M2（身份分组瘦身 + 页面归类）

**What to build:** 业务人员打开整理结果，能看到"这次访问过哪些页面"以及"每个页面在过程中出现过哪些状态"；重复出现的同一种页面被收拢为一条身份，其重复成员被瘦身但不删证据。整理只读 raw、不修改原始档案。

**Blocked by:** 03（操作捕获全通道）、06（结构序列化）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3；工单 09（M1 / M2 定案，`IDENT_TH=0.92` 冻结）、21（确定性整理时钟）。

- [ ] 整理为独立子进程、**只读 raw、写 analysis**；不修改任何 raw 字节
- [ ] `analysis/index.json` 作为唯一入口：概览 / 统计 / entries 指针 / vocabulary / redaction 声明
- [ ] M1 身份分组按 `IDENT_TH=0.92`（跨时间相似度）；分组**独立于 URL**（SPA 同 URL 不同结构 = 不同身份）；`dialogOpen` 异态硬隔离独立成组
- [ ] M1 三重保护：important 快照永不 slim；`dialogOpen` 异态 `sim=0`；身份归属按 `snap.mark` 的 `page.url`，内容滞后件带 `staleContent` 注记
- [ ] 瘦身 = B 类不展开同身份成员详情，但保留其 seq 证据；**不删除任何 A 类数据**
- [ ] M2 四类判据生效：dialog 硬信号 / home 双判据（分歧**并列不硬选**）/ module（前进出边 ≥2）/ detail（入边 1 出边 0）；转移边区分前进与回归；URL 归一仅辅助
- [ ] 产出 `pages.json`（页面清单）与 `snapshots.json`（身份分组与瘦身映射），每条目带 `evidence` seq
- [ ] **字节级幂等**：同一份 raw 反复整理结论一致；`generatedAt` 由 raw 最大时间戳确定性推导（冻结键名保留 + 并列新增 `rawCompletedAt`）；补写行的 `repairedAt` 不参与推导
- [ ] M1/M2 对灰区（同标题同 path 跨状态）不产生跨页错并；降阈/改主键不在本票范围（20 已裁定有害）
