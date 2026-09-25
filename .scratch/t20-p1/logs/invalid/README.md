# logs/invalid/ —— 无效复跑的原始日志（**不要当作数据使用**）

这里只有一组文件：`site-0N.invalid.log` 与 `site.INVALID-stale-dirs.jsonl`。

## 为什么无效

2026-09-26 约 01:02，我在「修复后复测」时**复用了上一轮（修复前）的同名 out 目录**
（`.scratch/t20-p1/out/site-01/run-site-01` … `out/site-06/run-site-06`）。后果：

1. capture-child 启动时要清理已存在的浏览器 profile 目录 `profile/run-site-01`；
2. 该清理被**宿主 safe-delete 批量闸门**拦下：
   `[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":212,"threshold":50,"scope":"turn","targets":["...\\profile\\run-site-01"],"targetCount":1}`；
3. 6 次 run **全部启动失败**（`exit=1`，未写任何新产物）；
4. `analyze.mjs` 于是读到了**上一轮的陈旧产物** —— 表现为汇总里 `windowsMs` 与修复前那轮**逐位相同**
   （`[5823,1650,4189,10780,1534,7665]`），且 `danglingRefs=8`。

## 处置

- 给 `e2e.mjs` 加 `AC_P1_LABEL`，每次复测换新目录名（避开删除闸门、也避开陈旧产物）；
- 用 `AC_P1_LABEL=site-post` 重跑 6 次、`AC_P1_LABEL=site-float-post` 重跑 3 次 —— 有效数据见
  `logs/site-post.jsonl`、`logs/site-float-post.jsonl`（报告 §7.2）；
- 本组文件**保留但不裁剪**（不是要隐藏，而是留证：它正是「复用 out 目录会让实测退化成复读旧数据」的现场）。
  报告 §12.8 已登记这条工装陷阱。
