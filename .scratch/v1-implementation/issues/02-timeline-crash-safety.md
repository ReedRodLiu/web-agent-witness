# 02: 统一时间线与崩溃安全网

**What to build:** 采集进程被强杀（`kill -9` / Windows `taskkill /F /T`）后，业务人员仍能拿到一份可读的 run：时间线每一行都可解析、被写入打断的半截行被原样隔离保留且字节零丢失、run 在下次启动时被补封口并如实标注"非采集进程原笔"。同时时间线具备滚动分片与页面级时钟校准，跨通道可用同一 epoch 主轴对齐。

**Blocked by:** 01（工程骨架与最小端到端闭环）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.13 / 2.14；工单 04（F2/F3/F6）、21（崩溃三道安全网）；Ticket 22 审查 S-8 硬化要求。

- [ ] 单 writer 串行 append 保证全局唯一 seq；主文件超 128MB 滚动 `timeline-000001.ndjson → …`，seq 跨片连续不重置
- [ ] 大负载一律 `blobs/` 外置、行内只留 `ref`（含 file / sha256 / size 等）；时间线不出现 MB 级行
- [ ] 信封字段 `v/seq/kind/ts/recv/page` 齐备；`ts` 为裸 epoch 毫秒；原始刻度以 `tCDP{mono,wall}` / `tPerf` 平铺，不塞进 `ts`
- [ ] 每 page 的 timeOrigin 在 `addInitScript` 早期捕获 + Node 侧首步同步一次，样本写 `raw/meta/clock.json`；首行 `meta.session` 内嵌精简校准快照
- [ ] 禁止用 `recv`（Node 到达时刻）代替事件自带时钟做精确关联
- [ ] 强杀后：时间线全部完整行可解析（badJsonRows=0）；撕裂尾行被移入独立字节文件原样保留，并在 `meta.integrity` 如实标注
- [ ] 启动时扫描未封口 run 并补写 `reason=seal-repaired-crash` 的 seal 行，明确标注"补写、非采集进程原笔"；manifest 的 `capture.status` / `sealReason` 同步纠正，不与降级标注自相矛盾
- [ ] 整理管线对 raw 保持只读（不修改、不重写任何 raw 字节）
- [ ] **A10 判据硬化**：强杀点落在**已产生多张快照与结构文件的中后段**，以「analysis 非空档」为判据；一次核验内可复现 PASS
- [ ] 上述每条断言具备真实可 FAIL 路径，并配一个已知会失败的反向 fixture
