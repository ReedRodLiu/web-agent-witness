# 内网业务平台完整信息采集器

一套**通用 Web 业务平台信息采集框架**。目标是让业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

详见 [`内网业务平台完整信息采集器_开发计划.md`](./内网业务平台完整信息采集器_开发计划.md)（需求与阶段计划权威源：§12 开发 Agent 自主判断范围 / §13 Phase 1→5 / §14 V1 验收）。

---

## 当前进度（2026-09-13）

**已进入 V1 实现阶段：20 张实现票中 9 张已闭合**（实现 + 独立双轴审核通过）。仓库现有生产代码（`src/` 29 个 TS 文件）、测试（`tests/` 23 个）、本地靶场（`fixture/`）与崩溃演练脚本（`scripts/`）。

| 票 | 标题 | 提交 | 审核结论 |
|---|---|---|---|
| 01 | 工程骨架与最小端到端闭环 | `b7b86ad` | PASS WITH NOTES |
| 02 | 统一时间线与崩溃安全网 | `a7f1e83` → `9b1015e` | BLOCK → 修复 → PASS WITH NOTES |
| 03 | 操作捕获全通道与悬浮控件完整交互 | `53c8a04` → `e89ee69` → `e9c3ec7` | BLOCK → 修复 → 再 BLOCK → 修复 → PASS WITH NOTES |
| 04 | 网络采集通道（含 WS/SSE 帧级） | `a850359` | PASS WITH NOTES |
| 05 | 快照触发、稳定判据与截图；手动保存与备注 | `2a93af9` `76f3eae` | PASS WITH NOTES |
| 06 | 结构序列化 struct-v0.1（含 legend 释义） | `aa96cb6` | PASS WITH NOTES（盲读 3/3 零实质偏差） |
| 07 | 视频与长图；体积预算与 degrade[] | `4eccb46` → `40c96df` | BLOCK → 修复 → PASS WITH NOTES |
| 09 | Console 与 Storage 通道 | `76af73b` → `1cb72ec` | BLOCK → 修复 → **PASS** |
| 10 | 下载行为记录 | `b76334a` | PASS WITH NOTES |

**未开工 11 票**：08（结果态快照保护）、11–20。**前沿**=08 / 11（均无阻塞）；**收敛点**=19（`verify:v1` 机器核验总入口）、20（端到端验收 + 人工核验）。

**当前门禁全绿**：

| 门 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | PASS |
| 全量测试 | `npm test` | **186 / 186 PASS** |
| 崩溃安全网实测 | `node scripts/crash-drill.js` | ALL PASS（含真实 `taskkill`） |

> 详细进度、已修缺陷、未消除隐患与逐票去向见 [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md)。
> **所有工单均未标记 resolved** —— 按既定纪律，HITL 拍板权归用户。

### ⚠️ 稳定化恢复审计（2026-09-13）：`STABILIZATION GATE = FAIL`

**暂停认领新票。** 对 9 张已闭合票做了恢复性审计（含基线重跑、生产全链路 smoke、路径唯一性探针、剪枝变异测试）：

| 票 | 判定 | 依据 |
|---|---|---|
| 03 | **REOPEN**→**已修复** | `target.path` 对「同 tag 同 class 无 id」的兄弟控件**指错元素**（探针实测复现；票 03 自身判据⑤「可定位回原元素」不成立）。**修复**=段不唯一时按需追加 `:nth-of-type(N)`（最小 additive，保 path 稳定）；独立变异性复核 PASS WITH NON-BLOCKING NOTES，**待终局 Gate** |
| 05 | **REOPEN**→**已修复** | 账本不自洽（`decisions.length ≠ kept+skipped+failed`）+ 挂起候选**无痕丢弃**（多条出口）。**修复**=候选级 `settled` 幂等终局出口（`settlePending`/`settleAnyPending`）+ `recordDecision` 成为唯一计数出口；独立复核 PASS WITH NON-BLOCKING NOTES（自跑变异三连 + 真实 run 对账），**待终局 Gate** |
| 06 | **RETEST**→**已修复** | 判据无法察觉回归：删掉 `display:none` 剪枝，测试**仍 13/13 全过**（生产实现本身正确，是**测试**缺陷）。**修复**=fixture 加纯文本哨兵 + 整文档字节级泄漏检查 + 阳性对照；独立复核自跑变异三态（13/13 → 11/2 → 13/13），**待终局 Gate** |
| 01 / 02 / 04 / 07 / 09 / 10 | KEEP | 见审计报告逐票证据 |

底座**未结构性崩坏**（`typecheck` PASS · `npm test` 186/186 · `crash-drill` ALL PASS · 全链路 smoke exit 0 · `verify:archive` PASS 均已本轮独立复现），但**判据可信度不足** + **两处采集期代码缺陷** → 不进入 Ticket 10+。完整矩阵、root-cause 映射、恢复执行序见 [`.scratch/v1-implementation/STABILIZATION-AUDIT.md`](./.scratch/v1-implementation/STABILIZATION-AUDIT.md)。

**HITL 裁定（2026-09-13）**：票 03 采用「最小 additive 消歧」（仅在 segment 对同 tag / 同 class sibling 不唯一时追加 `:nth-of-type(N)`，保持现有 path 稳定；不把消歧责任推迟给票 11）；**不新增 tracker `Status:` 词表**（完成度以 `PROGRESS.md` 为权威）；**未 implementation 的 08 / 11 / 12 / 14 记为 `dependency-sensitive future ticket`**（不适用 RETEST，不运行不存在的 downstream retest）。恢复顺序：`Audit checkpoint → 03 → 05 → 06 → 受影响已完成票回归 → 新开干净子代理重跑 Stabilization Gate`。

---

## 运行与验证

### 前置

```bash
npm install
# 浏览器二进制（国内走镜像，1.63.0 需要 chromium-1243）
PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright npx playwright install chromium
```

> Windows + Git Bash 下注意：`dist/` 与 `profile/` 等运行时目录已 ignore；`&` 目录名会破坏 `cmd`/`npm run`，含中文路径优先用 `node` 直接调用。

### 命令入口

| 命令 | 作用 |
|---|---|
| `npm run build` / `npm run typecheck` | 编译 / 仅类型检查 |
| `npm test` | 全量测试（含多次 headful 浏览器，约 80 秒） |
| `npm start -- --url <目标>` | **一键端到端**：受控浏览器 → 人工操作 → 结束 → 自动整理 → 出包（不传 `--url` 时默认拉起本地靶场） |
| `npm run demo` | 自动化演练路径（demo 驱动 + 悬浮「结束采集」），用于无人值守验证 |
| `npm run fixture` | 单独启动本地最小靶场（登录 + 业务页 + 查询 + 各种实验台） |
| `npm run capture` / `npm run organize` / `npm run export` | 单独重跑某一步（三者互相独立，可分别补救） |
| `npm run verify:archive -- <run 目录绝对路径>` | 档案完整性核验（目录结构 / 首行 `meta.session` / seq 单调 / 全行可解析 / 末行 `meta.seal` / manifest 必备字段） |
| `node scripts/crash-drill.js` | 崩溃安全网实测（真实强杀 + 撕裂尾行隔离 + 启动补封口），**建议单独跑** |

**已知缺陷（已登记，归票 19 修）**：`verify:archive` 的 `--out` 参数会被静默忽略 —— 请直接传 run 目录的**绝对路径**。

### 一次最小端到端

```bash
npm run demo -- --out <临时目录>
# 产出：<临时目录>/run-<UTC紧凑>-<4hex>/{manifest.json, raw/timeline.ndjson, analysis/index.json, bundle/}
```

### 产物布局（单次 Session = 一个 run 目录）

```
<out>/run-<UTC紧凑>-<4hex>/
├── manifest.json          # 元数据单一落点（含 params / degrade[] / 各通道统计）
├── raw/                    # A 类：原始证据，仅内网留存，不外发
│   ├── timeline.ndjson     # 单时间线，全局单调 seq；超 128MB 滚动分片
│   ├── blobs/              # 大负载外置：body/ shot/ struct/ video/ download/
│   └── meta/               # clock.json / integrity.json / snapshots.json
├── analysis/               # B 类：整理结论（AI 可读）
└── bundle/                 # 外发包
```

---

## 关键文档

| 文档 | 内容 |
|---|---|
| [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) | **数据契约 V0.1**：时间线信封与 kind 词表、目录布局、additive 冻结规则、CHANGELOG（含各实现票的 additive 契约面追记） |
| [`docs/adr/`](./docs/adr/README.md) | 架构决策记录 0001–0004（数据契约 / capture-time 阻断 / 证据包 / MAX_WAIT 修订） |
| [`CONTEXT.md`](./CONTEXT.md) | 领域术语表（glossary，随定案即时回写）+ 设计原则 + V1 约束 |
| [`docs/v1-acceptance-checklist.md`](./docs/v1-acceptance-checklist.md) | V1 手工验收十一条（操作 / 检查对象 / 通过判据 / 产物位置） |
| [`.scratch/v1-implementation/spec.md`](./.scratch/v1-implementation/spec.md) | V1 实现规格（64 条 user story / Implementation Decisions / 冻结值总表） |
| [`.scratch/v1-implementation/tickets.md`](./.scratch/v1-implementation/tickets.md) | 20 张实现票索引：依赖图 / 前沿 / 工作纪律 |
| [`.scratch/v1-implementation/PROGRESS.md`](./.scratch/v1-implementation/PROGRESS.md) | **实现进度与隐患交接**：逐票提交号 / 已修缺陷 / 未消除隐患与去向 / 验证入口 / 环境依赖 |
| [`.scratch/v1-implementation/STABILIZATION-AUDIT.md`](./.scratch/v1-implementation/STABILIZATION-AUDIT.md) | **实现稳定化恢复审计（2026-09-13）**：9 票 KEEP/RETEST/REOPEN 矩阵、root-cause 映射、实测取证、**Stabilization Gate = FAIL** 与最小重开集 |
| [`.scratch/v1-implementation/issues/`](./.scratch/v1-implementation/issues/) | 20 张实现票全文（checklist 即验收判据） |
| [`.scratch/v1-roadmap/map.md`](./.scratch/v1-roadmap/map.md) | Wayfinder 决策地图：23 张决策工单索引、雾区、范围外清单 |
| [`docs/post-wayfinder-audit.md`](./docs/post-wayfinder-audit.md) | Post-Wayfinder Roadmap Audit：七条不变量符合性 + KEEP/VERIFY/REVISE/ADD 分类 |
| [`.scratch/v1-roadmap/issues/`](./.scratch/v1-roadmap/issues/) | 23 张决策工单全文（Question / 验证方式 / Answer / Comments 证据链） |
| [`.scratch/v1-roadmap/prototypes/`](./.scratch/v1-roadmap/prototypes/) | throwaway 原型与验证证据（仅作决策证据，不等同生产实现） |

---

## 仓库布局

```
├── 内网业务平台完整信息采集器_开发计划.md   # 权威需求与阶段计划
├── AGENTS.md                               # agent 上下文（issue tracker / 领域文档 / Repo Relay 约定）
├── CONTEXT.md                              # 领域术语表 + 设计原则
├── package.json / tsconfig.json            # 工程骨架（Node + TypeScript + Playwright）
├── config/params.json                      # 冻结参数集中配置（运行实际生效值落 manifest.params）
├── src/                                    # 生产代码
│   ├── capture/                            #   采集侧：注入、传输、网络、快照、结构、视频、下载、console/storage
│   ├── timeline/                           #   时间线 writer、启动门、崩溃恢复
│   ├── organize/                           #   整理侧（只读 raw，写 analysis）
│   ├── export/                             #   出包侧
│   ├── verify/                             #   档案核验
│   └── orchestrator/                       #   编排进程（依次拉起三个独立子进程）
├── tests/                                  # 测试（断言落点 = run 目录产物这条接缝）
├── fixture/                                # 本地最小靶场 + 各通道演练驱动（测试脚手架，框架侧不得对它特判）
├── scripts/crash-drill.js                  # 崩溃安全网实测脚本
├── docs/                                   # 数据契约 / ADR / 验收清单 / 工程技能配置
├── .scratch/v1-roadmap/                    # Wayfinder 决策地图（决策阶段，已收口）
├── .scratch/v1-implementation/             # 实现票集 + 规格 + 进度交接
├── out/                                    # 采集运行产物（运行时数据，不入库）
└── profile/                                # Playwright 持久化浏览器 profile（运行时数据，不入库）
```

---

## 设计原则与安全边界（贯穿全程）

- **人负责探索，程序负责记录**：headful 受控浏览器中人工正常操作，程序后台留痕，**不接管输入**（不自动点击 / 填表 / 提交），不影响原业务系统；
- **原始采集优先完整**：capture 期不预判信息价值；整理期瘦身不删原始数据（A 类不动）；
- **采集与整理分离**：A 类只被 capture 写、B 类只被 organize 从 A 派生，organize 对 raw 保持只读；
- **高危秘密源头阻断优先于事后脱敏**（ADR-0002）：密码 / Authorization / Cookie / Token / API Key 等在**写盘之前**只落不可逆指纹与形态标签，原值永不落盘；
- **不臆测业务含义**：因果关联只做「候选因果」强度分级，接口整理不含用途推断（§7.5 红线）；
- **外发档案必须自包含**（ADR-0003）：B 类需可脱离 `raw/` 独立复核，证据指针两跳以内可达；
- **通用框架原则**：框架内不得出现任何针对靶场的**选择器白名单、URL 特判或 DOM 结构假设**；
- **运行产物不入库**：`out/`、`profile/`、`dist/`、`node_modules/` 已在 `.gitignore` 排除。

---

## 决策阶段历史（已完成，备查）

V1 技术路线决策阶段已收口：Wayfinder 决策地图（[`.scratch/v1-roadmap/map.md`](./.scratch/v1-roadmap/map.md)）**全部 23 张工单 resolve**，放行闸（工单 22 端到端 Vertical Slice）于 2026-09-10 以**真人 run** 通过（`run-2026-09-10T15-44-34-5b96`：**A1–A9 / A11 / A12 PASS；A10 = N/A**（该次以 `--skip-a10` 运行，A10 证据跨引自动化 run）、零明文命中 0、包内悬空 0、盲读八问 0 实质偏差、独立双轴终审 PASS WITH NOTES、用户完成 11 张截图目视并回填 `review-checklist.md`）。

核心通道与契约决策（01–09）一句话：

| # | 工单 | 定案一句话 |
|---|---|---|
| 01 | 人工操作捕获 | 注入式 DOM 监听（`context.addInitScript` 全 page / 全 frame）为唯一全保真通道；语义 / 传输分离，V1 传输走 CDP `Runtime.addBinding`（fetch collector 回退） |
| 02 | 网络层采集 | Playwright 高层事件（request / response / requestfinished）为主通道 + raw CDP Network 增强；body 白名单（xhr / fetch / eventsource）+ 10MB 配额；WS 走 CDP `webSocket*`，SSE 出 `net.sse.msg` |
| 03 | 视觉与视频 | 视频主通道 `page.screencast`（WebM/VP8，`stop()` 分段落盘）；1280×720 / quality 80 |
| 04 | 档案 Schema V0.1 | 单 run 目录、单时间线 `raw/timeline.ndjson`（seq 全序 + blobs 外置 ref）、A 类 raw / B 类 analysis 两层档案（→ [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) + ADR-0001） |
| 05 | 启停与手动补充 | `npm start` + 薄 `start.cmd` 启动；悬浮控件三入口（手动保存必截图 / 业务备注 / 结束采集）+ 关窗与回车兜底 |
| 06 | 快照触发与限流 | 自动触发四机制（nav / dom-change 开合语义 / submit-before / route）+ **important 旁路**；双静默窗口稳定判据；`SIM_THRESHOLD=0.92` 冻结 |
| 07 | 结构序列化 | 语义树 **struct-v0.1 单留**；护栏冻结（maxNodes=1200 等）；节点 ref / path / bbox 三重定位；跨域 iframe `frames[] / frameRef`；canvas / svg 降级标注 + 截图互补 |
| 08 | 关联模型 | 正向归因 basis 三档（url-evidence ＞ window ＞ last-of-many）+ Δ≤300ms 才算「候选因果」；**不设「已确认因果」级** |
| 09 | 整理管线 | 跨时间快照瘦身（不删数据）/ 页面身份四类归类 / 流程切片 / 接口组归一；**B 类清单布局**（index / pages / flows / endpoints / correlation / snapshots / coverage + 证据包） |

**10–21、23（Post-Wayfinder 审计补票）已全部 resolve**：脱敏四档（10）/ 覆盖率与补漏（11）/ V1 验收清单（12）/ capture-time 高危秘密阻断 ADR-0002（13）/ 可外发证据包 ADR-0003（14）/ 下载记录（15）/ console·storage（16）/ 多标签多 frame 归属（17）/ 体积预算（18）/ 结果态保护（19）/ 参数校准 MAX_WAIT 8000 ADR-0004（20）/ 收尾→整理→出包接线（21）/ M3 resultUnobserved 联动（23）。逐票一句话见 [`map.md`](./.scratch/v1-roadmap/map.md)。

> 工单推进固定流程：「认领 → 原型 / 调研 → 独立双轴审查 → 用户 HITL 拍板 → resolve 回写」。**实现阶段**沿用同一纪律：每票「子代理实现 → **新**子代理独立双轴审核 → BLOCK 则修复后由干净子代理复审」，HITL 拍板权始终归用户。
