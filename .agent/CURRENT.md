# Current

Protocol: Repo Relay v0.2
State: BLOCKED_PENDING_HITL（第九轮复审判定 dynamic-key 机制不能收敛；停止扩补丁与设计变更，待 HITL 拍板处置方向）
Base commit: 64483ae（T15 dynamic-key 安全轮第 8 轮收口；完整链：票 16 收口 → Recovery 轮 051789a/b5f75a2 → dynamic-key 轮 a28bffb/94c47c1/59ef07a/6e9ad68/913a6d6/9952e76/f9893c4/20f4e66/69d1813/64483ae）
Branch: master
Working tree: CLEAN（已知未跟踪：`.scratch/smoke-16-17/`、`.scratch/t16-*`、`.scratch/t17-*`、`.scratch/rev15b/`、`.scratch/rev16f-independent/`、`.scratch/recov15/`、`.scratch/recov15-review/`、`.scratch/v1-roadmap/prototypes/17-.../run.log`，均可再生 scratch、不入库）
Environment: Windows-Public-Machevo
Sync: OK（收口提交后见 git log 与远端核实；推送按用户「按进度推进」口径）
Last updated: 2026-09-17（票 15→16 Contract Recovery 轮收口）

## Current

内网业务平台完整信息采集器——V1 implementation 主线进行中：**17 / 20 票已闭合**（票 01–17）。2026-09-17 完成**票 15→16 Contract Recovery 轮**（用户裁定的局部恢复，非全局 Stabilization Audit）：**裁定 A = T15 IMPLEMENTATION DEFECT**（工单 10「V1 实现必带」的 JSON 感知递归与具名键名介质面未兑现），最小反例链在 c9c106a 隔离构建实测 4/5 明文泄漏、同构建旧套件 11/11 全绿（fixture coverage gap + consumer contract 未测试 + 断言强度）；本轮仅测试侧（`051789a` + `b5f75a2`）：T15 缺陷最小 fixture 永久锁 + 独立消费者契约测试（零引用票 16 实现）+ 阳性对照强化 + T16 复核锁⑱（fallbackMedium 接线）；负向证明 = 旧实现新断言 5/6 FAIL、6 组变异全杀、单移除 net-ws/body-digests 接线 → 锁⑱ 恰 FAIL。**干净独立复审 = `T15 RECOVERY PASS`**（`.scratch/recov15-review/REPORT.md`）。新增登记边界（不修）：裸 `key` 头名、VR04 的 10/8 分支掩码偏差。门禁：typecheck PASS · `npm test` **374/374**。**Ticket 17 按用户指令保持暂停。**

## Resume

Canonical artifact: `.scratch/v1-implementation/PROGRESS.md`（实现进度、§1.4 票 16/归属、§1.5 Contract Recovery、隐患登记 §3.1–§3.1.6、下一步 §5）

- **⚠ 当前阻塞（须 HITL 决策）**：第九轮独立复审判定 `T15 DYNAMIC-KEY SECURITY PATCH = BLOCK` 且**不能收敛**——三条最小决策项见 PROGRESS §1.6（① 覆盖口径是否以 spec/schema 字面枚举为界；② user-data 作用域内 map 键是否一律代理、仅留结构键白名单；③ 摘要排除是否仅限归档自身行字段）。替代设计方向 = 按介质结构 + 声明式字段清单脱敏。**本轮不启动 T17、不继续扩补丁、不改设计。**
- **（历史）前沿 = 恢复 Ticket 16 实现收尾**（用户口径：T15 RECOVERY PASS 后方可恢复；开干净 Ticket 16 implementation 上下文，先读票 16 正式 Spec + 修复后 T15 contract + 现有 T16 diff，按 KEEP/ADAPT/DISCARD 分类后继续 `/implement → /tdd → independent /code-review → 主会话验收`）。§1.5 已给分类草案：**KEEP** = 证据包构建全量 + 断言 + 接线（无建立在旧错误行为上的逻辑）；**ADAPT** = 五个接缝已在早前轮次完成；**DISCARD** = 无。**Ticket 17 在 Ticket 16 正式 PASS 前不得认领。**
- 之后 18 = 外发包装配（进入前须先看 §1.4「待 HITL 决策的上位边界」与 §1.5 新增两条规则面边界）；19 = 机器核验总入口；20 = V1 端到端验收（HITL 归用户）。
- **需 HITL 追认/评估项（累计）**：① KR11/12/13 补 `struct` 与工单 10 矩阵 struct 行字面的张力（§1.4 N8，建议矩阵行改「值规则 + 凭证类键名规则」）；② 裸 `key` 头名是否纳入 KR03；③ VR04 的 `10/8` 分支掩码是否修正 pattern；④ 三类编码变体（单引号伪 JSON / 无引号键 / URL 编码）是否在 18/19 补强；⑤ **秘密作 JSON 属性名穿透**（T16 恢复验证轮新发现，schema 同日新追记；不透明串穿透 keys[]/sample，任何形态属性名穿透 sample；重写属性名属 HITL 决策面）。
- 稳定化审计全文：`.scratch/v1-implementation/STABILIZATION-AUDIT.md`。

## Blocker

None.
