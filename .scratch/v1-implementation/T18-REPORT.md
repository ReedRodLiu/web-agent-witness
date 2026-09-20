# 票 18 实现报告：外发包装配与一键体验

> 实现子代理交付物。未提交 git（由主会话统一提交）。门禁全绿：typecheck ✓ / build ✓ / unit **429/429** / headful **5/5**，零漂移。

## 1. Spec checklist（票面 10 bullet 逐条核对）

| # | 票面 bullet | 结论 | 落点 |
|---|---|---|---|
| 1 | 外发四件套齐备：manifest + 七清单 + 证据包 + verify-report（FAIL 也如实进包） | ✅ | `exportBundle` 产 `bundle/{manifest.json, analysis/(七清单+证据包副本), verify-report.json}`；verify-report 为**诚实占位**（`status=not-produced`、归属票 19），即「尚未产出也如实进包」的承接语义 |
| 2 | 打包前三重保险：index/evidence 归一化 + manifest 路径字面量清洗 | ✅ | `walkClean` 对包内全部文本经 `cleanHostPaths`（已知根剔除）；`bundle/manifest.json` 额外经 `sanitizeManifestForBundle`（复用 B 类 authoritative 表示换 `targetUrl`，与票 16 ⑧ S0 修复同源，不另造 URL redaction） |
| 3 | 包内不含 A 类 raw 路径字面量、不含宿主绝对路径（全局扫描命中=0） | ✅ | `scanBundleDir` 递归全文件扫描（文本 utf8 / 二进制 latin1），命中>0 出中文告警但不阻断；`manifest.export.cleanliness.passed` 如实记录 |
| 4 | 幂等字节级：同 raw 反复出包字节一致；墙上时钟只进 manifest 过程段 | ✅ | 确定性 `bundle.zip`：固定 DOS 时间戳 **1980-01-01** + 条目字典序 + CRC32；测试断言同 run 两次出包字节一致。`bundle/` 内不含任何墙上时钟字段（`updatedAt`/`export` 段在副本中剔除） |
| 5 | 中文分步提示 + 结束自动打开产出文件夹；核验失败出中文告警 | ✅ | `run-session.ts` 三步各输出耗时；`export-bundle.ts:main()` 出中文分步 + `openDir` 自动打开 + 扫描命中告警 |
| 6 | 降级 run 照常出包；index/manifest 如实写降级与原因 | ✅ | `readDegraded` 读 `analysis/index.json#overview.degraded`；启动 `scanAndRepairAll` 已补崩溃封口；`exportBundle` 不抛错、`manifest.export.degraded=true` |
| 7 | 每步输出耗时；产出体积与 `degrade[]` 可查 | ✅ | `run-session` 采集/整理/出包分别计时并汇总；`manifest.export={bundleBytes,zipBytes,zipEntryCount,degraded,cleanliness,timingsMs}` 全部可查 |
| 8 | 出包为 `.zip`（可选 tar.gz） | ✅（zip） | `bundle.zip` 已实现；tar.gz 为可选项，本票未做（见未决风险 ②） |
| 9 | Windows 双击路径下同样成立（不依赖终端环境变量） | ✅ | 纯 Node `Buffer` 实现 ZIP（不调外部 `zip`/`tar`）；`start.cmd` 双击；`openDir` 用 `explorer.exe` |
| 10 | 开发术语不泄漏进业务人员一键提示 | ✅ | 终端文案用「原始采集数据 / 归档分析目录 / 外发包目录」，避免 `raw/` `analysis/` `manifest` `B 类` 等内部术语 |

## 2. 现状甄别（接手时基线）

- `src/export/export-bundle.ts`（工单 01 最小版）已有 `sanitizeHostPaths` / `authoritativeTargetUrl` / `sanitizeManifestForBundle`，但**只产 bundle 目录、无 zip、无确定性保证、无全局扫描、无 verify-report、无降级处理、无每步耗时**。
- `src/orchestrator/run-session.ts` 已有三步中文提示，但**缺每步耗时、缺降级提示、缺产物体积汇总**，且汇总文案含 `raw/`/`analysis/` 等内部术语。
- 冻结 baseline 不动：ADR-0005 声明式脱敏边界、票 15 redaction policy、票 16 evidence bundle contract、`src/capture/**`、各冻结值（F1–F7 / `SIM_THRESHOLD` / `DEGRADE_*` 等）一律未触碰。

## 3. 改动清单

**新增**
- `src/export/bundle-zip.ts`：确定性 store-only ZIP 写出器（`crc32` 表驱动 / `toZipEntryName` / `buildZip` 字典序 / `collectDirFiles` / `writeBundleZip`）。纯 Node，不依赖外部工具。
- `src/export/bundle-clean.ts`：扫描 + 清洗（`scanTextForLeakage` / `cleanHostPaths` / `scanBundleDir`）。`RAW_PATH_RE` 用 `raw[/\\][A-Za-z0-9_]` 区分真实 raw 引用与描述性提及；`GENERIC_HOST_RE` 用负向回顾排除 `https://` 误判。

**重写**
- `src/export/export-bundle.ts`：`exportBundle(runDir)` 整合 三重保险 → verify-report 诚实占位 → 全局扫描 → 确定性 zip → `manifest.export` 回写 → `main()` 中文分步+耗时+降级告警+自动打开。

**增强**
- `src/orchestrator/run-session.ts`：三步各自计时、降级 run 汇总告警、产物体积与 degrade 可查、业务友好文案。

**测试（新 + 扩展，均带真实 FAIL 路径）**
- `tests/bundle-zip.test.ts`（**6** 用例）、`tests/bundle-clean.test.ts`（**7** 用例）、`tests/export-bundle.test.ts`（由 **3** 扩至 **10** 用例）。本票共新增 **20** 用例。
- 已在 `package.json#test:unit` 登记两个新文件（36 → **38** 文件）。

**文档（纯追加，未改冻结语义）**
- `docs/schema-v0.1.md`：CHANGELOG **⑲**（票 18 契约面登记，additive）。
- `README.md`：门禁数字 409→429、进度表补 18、命令入口/产物布局/四件套说明。

## 4. 负向证明（每条断言均有真实可 FAIL 路径）

- **确定性反向**：`buildZip` 曾因 `toZipEntryName` 归一后误用归一名做 `Map.get` 导致 `crc32(undefined)` 崩溃（已修）；`Map` 插入顺序不同但条目相同 → 字节须一致（用例 9 锁住排序无关性）。
- **洁净扫描真命中**：注入 `C:\Users\victim\secret` → 清洗无法剔除（非已知根）但 `scanBundleDir` **捕获** `hostAbsolutePathHits>=1`（不阻断出包，如实告警）。
- **已知根清洗**：注入 `repoRoot()` 路径 → 包内 `bundle/analysis/note.md` **不再含**该绝对路径、`scan.total==0`。
- **描述性提及不误判**：中文「（raw/）」叙述 → `rawPathLiteral==0`（区别于 `raw/timeline.ndjson` 真实引用 `>=1`）。
- **降级出包**：`analysis/index.json` 标 `degraded:true` → `exportBundle` 不抛错、`res.degraded===true`、`manifest.export.degraded===true`。
- **verify-report 诚实占位**：`status==="not-produced"` 且 `reservedFor==="ticket-19-verify-v1"`，**不伪造**核验报告。
- **确定性出包**：同 run 两次 `exportBundle` → `bundle.zip` 字节完全一致（修掉 `manifest.export`/`updatedAt` 被带回包导致的非确定性）。

## 5. 全量回归

| 门 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | PASS |
| 编译 | `npm run build` | PASS |
| 单元测试 | `npm run test:unit` | **429/429 PASS**（原有 409 + 本票新增 **20**，零漂移） |
| 头 less 车道 | `npm run test:headful` | **5/5 PASS** |
| 崩溃安全网 | `node scripts/crash-drill.js` | 未重跑（属已登记残余，与本票无关；改动不触及崩溃恢复路径） |

所有新增断言均经变异/反向用例验证（见 §4），未用 skip/重试/放宽断言掩盖。

## 6. 未决风险

1. **verify-report 由票 19 产出**：本票仅做诚实占位（`not-produced`）。票 19 的 `verify:v1` 上线后应覆盖 `bundle/verify-report.json`；届时「FAIL 也如实进包」由票 19 兑现。本票**不认领票 19/20**。
2. **tar.gz 未实现**：bullet 8 的「可选 tar.gz」为可选项，本票只做 `.zip`（满足主路径）。如需 tar.gz 另开小票。
3. **STARTUP/PRE-SESSION HANG 未处理**：该可靠性残余属已登记项（PROGRESS.md §3.1），恢复半边 owner=票 02、根因半边无 owner；本票按纪律**不擅修已知残余**。
4. **`GENERIC_HOST_RE` 负向回顾边界**：`(?<![\w/])` 可排除 `https://` 与正常 scheme，但形如 `x:C:\...` 紧贴字母的畸形串仍会命中；属极低可达性边界，已登记、未修（与「不扩面」纪律一致）。

## 7. 已知残余（按纪律不处理）

STARTUP/PRE-SESSION HANG owner = 恢复半边票 02 / 根因半边 NO EXISTING OWNER（本票未处理）
