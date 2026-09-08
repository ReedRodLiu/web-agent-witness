# Architecture Decision Records (ADRs)

本目录存放架构决策记录（ADR）。命名规则：`NNNN-<slug>.md`（如 `0001-event-sourced-orders.md`），从 `0001` 起。

建议格式：标题、状态（Proposed / Accepted / Deprecated）、背景、决策、后果。

> ADR 由 `/domain-modeling` 等技能在决策明确后写入；目前尚未记录任何决策。

## 已记录

- [0001-data-contract.md](0001-data-contract.md)：档案数据契约 Schema V0.1 定案（Accepted，2026-09-06 Amended by 0002/0003）。
- [0002-capture-time-secret-suppression.md](0002-capture-time-secret-suppression.md)：采集期高危秘密源头阻断（capture-time suppression 与 export-time redaction 分离；修订 ADR-0001/Schema F1 语义）。
- [0003-exportable-evidence-bundle.md](0003-exportable-evidence-bundle.md)：可外发的脱敏证据包（B 类自包含，evidence 不得悬空指向 A 类）。
