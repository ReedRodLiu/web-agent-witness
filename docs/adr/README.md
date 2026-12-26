# Architecture Decision Records (ADRs)

本目录存放架构决策记录（ADR）。命名规则：`NNNN-<slug>.md`（如 `0001-event-sourced-orders.md`），从 `0001` 起。

建议格式：标题、状态（Proposed / Accepted / Deprecated）、背景、决策、后果。

> ADR 由 `/domain-modeling` 等技能在决策明确后即时写入；当前已记录 0001–0009。

许可证：本仓库以 [MITNC-1.1](../../LICENSE) 协议开源，详见仓库根 `LICENSE`。

## 已记录

- [0001-data-contract.md](0001-data-contract.md)：档案数据契约 Schema V0.1 定案（Accepted，2026-09-06 Amended by 0002/0003）。
- [0002-capture-time-secret-suppression.md](0002-capture-time-secret-suppression.md)：采集期高危秘密源头阻断（capture-time suppression 与 export-time redaction 分离；修订 ADR-0001/Schema F1 语义）。
- [0003-exportable-evidence-bundle.md](0003-exportable-evidence-bundle.md)：可外发的脱敏证据包（B 类自包含，evidence 不得悬空指向 A 类）。
- [0004-max-wait-revision.md](0004-max-wait-revision.md)：MAX_WAIT_MS 稳定判据硬上限修订（默认 3000 → 8000，探索区间 5000–8000；工单 20 挑战冻结值成功，Accepted）。
- [0005-declarative-redaction-boundary.md](0005-declarative-redaction-boundary.md)：可外发证据的声明式脱敏边界（medium + schema/path + field role；六类 role、fail-closed、有限 policy；Accepted，2026-09-18）。
- [0006-replica-engineering-selection.md](0006-replica-engineering-selection.md)：JCYB 复刻工程的落位与技术栈选型（`replica/` 独立 npm 工程、Vue 3 + Vite + TS + AntDV、Leaflet + ECharts、静态 fixture；Accepted，2026-10-20 HITL #57）。
- [0007-replica-visual-baseline.md](0007-replica-visual-baseline.md)：JCYB 复刻视觉基线（1920 主验收 + 800 自适应；不追求像素级复刻；令牌/资产/覆盖 rubric 与自身回归阈值；Accepted，2026-10-20 HITL #58）。
- [0008-replica-probe-contract.md](0008-replica-probe-contract.md)：replica-probe sidecar 的边界与交付契约（两项采集器 additive：`raw/meta/assets.json` + DOM 骨架进包；独立 `tools/replica-probe/`；P0+P1+P2；`out/replica-kit/<runId>/`；Accepted，2026-10-20 HITL #61）。
- [0009-replica-example-data.md](0009-replica-example-data.md)：真实历史样本可作示例数据入库；固定内容忠实复刻、运行机制还原、无新数据不更新填充值；允许原生网格运行时解码（有限修订 0006–0008）。
