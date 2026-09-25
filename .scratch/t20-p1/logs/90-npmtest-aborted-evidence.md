# 首次 `npm test` 被中止前的观测证据（**非原始日志**，重建自会话终端）

## 为什么要写这个文件

首次 `npm test`（后台 task `J0Ep44`）在**已完成 260 个用例后停止输出**，持续约 **5 分钟无增长**，
无法继续等待，遂中止并重跑（重跑日志 = `logs/90-npmtest.log`）。

**工装失误**：重跑时把输出**重定向到了同一个文件** `logs/90-npmtest.log`，
首次运行的原始日志因此被覆盖、**已丢失**。本文件是它留下的可核对证据，**不是原始日志**，特此标注，避免误用。

## 观测时间线（本机 +08:00）

| 时刻 | 观测 |
|---|---|
| 00:26:05（约） | `npm test` 启动（`pretest` → `npm run build` → `node scripts/run-tests.mjs`） |
| 00:27:35 | 日志最后一次增长（`size=119413`，已完成 `ok 1` … `ok 260`） |
| 00:27 – 00:32:39 | 日志 size/mtime **完全不变**（约 5 分钟无输出） |
| 00:31:19 | `TaskOutput` 报 `Status: running`，`Duration: 5m 14s` |
| 00:32:39 | `tasklist`：只剩 **2 个** `node.exe`（PID 31040 / 28812）；**无 chrome.exe**；两者 `netstat` 无任何连接 |
| 00:32:39 | `netstat -ano`：无 5981 / 59xx 测试夹具端口处于 LISTENING |
| 00:33（约） | `TaskStop J0Ep44` → `Status: killed`，`Runtime: 7m 33s` |

## 最后完成的 3 个用例（日志原文摘录）

```
ok 258 - 判据⑩ manifest.params 落盘形态：schemaVersion + 分组生效值 + 逐参数 source + 相对路径
ok 259 - 结构指纹相似度：同构 = 1 / 相异 = 0 / 空 = null（去重数学的独立期望值）
ok 260 - 路由四分类：path 重要 / query 记录 / hash 不触发 / same 丢弃（含跨源）
```

同批日志中**没有出现任何 `not ok`**（`grep -c "^not ok"` = 0），也**没有** `# fail` / `# pass` 汇总行。

## 已知与未知

- **已知**：unit 车道声明 `=== [unit 车道] 43 个文件，concurrency=8 ===`；中止时进度约 260/405 个用例。
- **已知**：本仓库已登记一条**同族**残余——`crash-drill` 的 Part C 可能挂起（签名：stdout/stderr 零输出，`STARTUP/PRE-SESSION HANG`，首次量化 18 次调用 2 次失败 ≈ 11%，见 runbook §10 首行）。本次停滞**签名与之相似**（零输出 + 无浏览器进程），但**根因不同**，见下节。
- **不判为产品失败**：没有 `not ok`，重跑已正常推进。

## 事后定位（**已查明，上文的「未知」作废**）

第二次 `npm test`（`logs/90-npmtest.log`）在同一位置停滞，日志给出决定性线索：

```
not ok 27 - dist\tests\policy-completeness.test.js
  duration_ms: 511940.6921
  failureType: 'testCodeFailure'
  exitCode: 1
```

停滞的文件是 **`policy-completeness.test.js`**，原因是**规模**而非死锁：

| 量 | 实测值 | 出处 |
|---|---|---|
| 单次 `survey()` 扫描 `.scratch` | **194 ms**（命中 46 个 run 目录，其中现行 schema 31 个） | `logs/98-survey-timing.log` |
| 单次 `survey()` 扫描 `os.tmpdir()` | **208,521 ms（≈208.5 s）**；访问目录 **476,477** 个、条目 **502,152** 个；命中 run 目录 **6,158** 个 | 同上 |
| `survey()` 在本文件内被调用 | **5 次** | `tests/policy-completeness.test.ts:178,189,206,227,240` |
| `%TEMP%` 顶层条目 | **66,088**，其中 **65,010** 条以 `ac` 开头（**本项目测试自己建的**） | `ls -1 "$TEMP" \| wc -l`、前缀统计 |

⇒ `5 × 208.5 s ≈ 17.4 min` 且仍要叠加 228 个「现行 schema」run × 6 个结构文件的解析与遍历，因此 8.5 min 时远未结束。
**这不是死锁，也不是 P-1 相关缺陷；是「测试会递归扫 `os.tmpdir()`」＋「测试自身长期向 `os.tmpdir()` 泄漏目录」的合谋。**

处置：不改测试（不在本次授权面内、与 P-1 无关）；把 `TEMP`/`TMP`/`TMPDIR` 指向新建空目录后重跑，取得可用门禁读数（见 `REPORT.md` §10.2）。

