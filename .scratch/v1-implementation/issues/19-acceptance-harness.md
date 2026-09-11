# 19: 验收 harness（verify:v1）

**What to build:** 验收人跑一条命令就能拿到全部机器事实（档案完整性、零明文、证据可达、抽样清单），然后由人做四项判断（截图目视、结构树盲读、关联链路抽验、覆盖抽验）。脚本只出事实、不下结论。

**Blocked by:** 18（外发包装配与一键体验）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 5；`docs/v1-acceptance-checklist.md` §3（入口形态登记）；工单 12（判据与回指）、13（`assertNoPlaintextSecrets`）、14（`assertEvidenceReachable`）。

- [ ] 总入口 `npm run verify:v1 -- <runId>` 依次跑下列各项并汇总
- [ ] `verify:archive`：目录结构、首行 `meta.session`、seq 单调、`ref` 可达（shot / struct / body / video）、manifest 必备字段与降级声明
- [ ] `verify:sensitive` **双轨**：① B 类全量文本过规则快照，原值命中 = 0；② raw 全量字节扫高危秘密原值，命中 = 0
- [ ] `verify:evidence`：把 `analysis/` 拷到**无 raw 环境**，逐条验证七清单 evidence 在包内可达，悬空 = 0
- [ ] `verify:sample`：按抽样阈值导出待人工判断的截图 / struct / 关联链路 / 覆盖条目清单
- [ ] `verify:report`：汇总机器结果 + 人工勾选 → `verification-report.md` 落在 `<runId>/` 下
- [ ] 资产完整性断言同时覆盖 `manifest.params` 与 `manifest.degrade[]`（V1 新增轨道）
- [ ] 每条断言具备**真实可 FAIL 路径**与反向用例（禁止恒真项、禁止只打印不判定、禁止 `N/A` 逃逸口）
- [ ] 脚本只输出事实与计数，**不代替人做**目视 / 盲读 / 链路 / 覆盖四项判断
- [ ] 测试集按「合成 fixture 双轨」重建（假值 `DEMO_*` 注入合成 timeline + 真实 run 复核），**不新采公开站、不引入真实凭证**
- [ ] 报告随 run 归档，便于回溯与多轮对比
