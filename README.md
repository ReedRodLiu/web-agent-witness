# 内网业务平台完整信息采集器

一套**通用 Web 业务平台信息采集框架**。目标是让业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

详见 [`内网业务平台完整信息采集器_开发计划.md`](./内网业务平台完整信息采集器_开发计划.md)（需求与阶段计划权威源：§12 开发 Agent 自主判断范围 / §13 Phase 1→5 / §14 V1 验收）。

## 当前进度（2026-09-10）

项目 **V1 技术路线决策阶段已收口**：Wayfinder 决策地图（`.scratch/v1-roadmap/map.md`）**全部 23 张工单 resolve**，放行闸（工单 22 端到端 Vertical Slice）已通过。

| 阶段 | 状态 |
|---|---|
| 决策探索（Wayfinder，01–21、23） | ✅ 全部 resolve |
| **放行闸 · 22 端到端 Vertical Slice** | ✅ **PASS WITH NOTES**（真人 run `run-2026-09-10T15-44-34-5b96`：A1–A12 全 PASS、零明文命中 0、包内悬空 0、盲读八问 0 实质偏差、独立双轴终审 PASS、用户完成截图目视） |
| 下一步 | **进入 `/to-spec → /to-tickets → /implement`**（把已验证方案实现为 V1 产品） |

核心通道与契约决策（01–09）一句话如下：

| # | 工单 | 定案一句话 |
|---|---|---|
| 01 | 人工操作捕获 | 注入式 DOM 监听（`context.addInitScript` 全 page/全 frame）为唯一全保真通道；语义/传输分离，V1 传输走 CDP `Runtime.addBinding` |
| 02 | 网络层采集 | Playwright 高层事件（request/response/requestfinished）为主通道 + raw CDP Network 增强；body 白名单（xhr/fetch）+ 10MB 配额；WS 帧走 CDP `webSocket*` |
| 03 | 视觉与视频 | 视频主通道 `page.screencast`（WebM/VP8，`stop()` 分段落盘）；1280×720 档 |
| 04 | 档案 Schema V0.1 | 数据契约定稿：单 run 目录（`runId=run-<UTC>-<4hex>`）、单时间线 `raw/timeline.ndjson`（seq 全序 + blobs 外置 ref）、A 类 raw 未脱敏 / B 类 analysis 整理两层档案（→ [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) + ADR-0001） |
| 05 | 启停与手动补充 | `npm start` + 薄 `start.cmd` 启动；悬浮控件三入口（手动保存必截图 / 业务备注 / 结束采集）+ 关窗与回车兜底 |
| 06 | 快照触发与限流 | 自动触发四机制（nav / dom-change 开合语义 / submit-before / route）+ **important 旁路**；双静默窗口稳定判据；`SIM_THRESHOLD=0.92` 冻结（自测 21/21） |
| 07 | 结构序列化 | 页面结构 = 语义树 **struct-v0.1 单留**；护栏冻结（maxNodes=1200 等）；节点 ref/path/bbox 三重定位；跨域 iframe `frames[]/frameRef` 合并；canvas/svg 降级标注 + 截图互补（盲读 5/5 零偏差，自测 40/40） |
| 08 | 关联模型 | 正向归因 basis 三档（url-evidence ＞ window ＞ last-of-many）+ Δ≤300ms 才算「候选因果」；反向 single / multi:N / ws / other；**因果标注只有候选分级、不设「已确认因果」**（baidu 2611 行实证，自测 15/15） |
| 09 | 整理管线 | 五模块离线管线：跨时间快照瘦身（不删数据）/ 页面身份四类归类 / 流程切片 / 接口组归一（1067 请求→212 组）；**B 类六清单布局定稿**（index / pages / flows / endpoints / correlation / snapshots / coverage，盲读双样本 PASS，自测 56/56） |

**10–21、23（Post-Wayfinder 审计补票）已全部 resolve**：脱敏四档（10）/ 覆盖率与补漏（11）/ V1 验收清单（12）/ capture-time 高危秘密阻断 ADR-0002（13）/ 可外发证据包 ADR-0003（14）/ 下载记录（15）/ console·storage（16）/ 多标签多 frame 归属（17）/ 体积预算（18）/ 结果态保护（19）/ 参数校准 MAX_WAIT 8000 ADR-0004（20）/ 收尾→整理→出包接线（21）/ M3 resultUnobserved 联动（23）。逐票一句话见 [`map.md`](./.scratch/v1-roadmap/map.md)。

**当前唯一放行闸 = 22 端到端 Vertical Slice**（[工单](./.scratch/v1-roadmap/issues/22-vertical-slice-e2e.md) / [执行手册](./.scratch/v1-roadmap/vertical-slice-plan.md)）：一次人工业务操作 → 完整多通道档案 → 无法访问原站的独立 AI 仅凭可外发 `analysis/` 包盲读八问 ≤1 项实质偏差 + 高危秘密零明文。**已 PASS（2026-09-10，真人 run）**。

**下一步**：进入 `/to-spec` → `/to-tickets` → `/implement`（每票内部 `/tdd` → 独立 `/code-review` → 主会话验收）。V1 blocker = 无；major carry-over（§14-⑪ 覆盖质量回指 11、flows 步骤归属回指 09、控件对比度回指 05）落 V1 实现期。

## 关键文档

| 文档 | 内容 |
|---|---|
| [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) | **数据契约 V0.1**：时间线信封与 kind 词表、目录布局、additive 冻结规则、CHANGELOG |
| [`docs/adr/`](./docs/adr/README.md) | 架构决策记录 0001–0004（数据契约 / capture-time 阻断 / 证据包 / MAX_WAIT 修订） |
| [`CONTEXT.md`](./CONTEXT.md) | 领域术语表（glossary，随定案即时回写）+ 设计原则 + V1 约束 |
| [`.scratch/v1-roadmap/map.md`](./.scratch/v1-roadmap/map.md) | Wayfinder 决策地图：工单决策索引、雾区（未毕业问题）、范围外清单 |
| [`docs/post-wayfinder-audit.md`](./docs/post-wayfinder-audit.md) | Post-Wayfinder Roadmap Audit：七条不变量符合性 + KEEP/VERIFY/REVISE/ADD 分类 + 补票 13–23 依据 |
| [`.scratch/v1-roadmap/vertical-slice-plan.md`](./.scratch/v1-roadmap/vertical-slice-plan.md) | 工单 22 执行手册：靶场 / 操作脚本 / 硬断言 A1–A12 / 盲读八问判分 |
| [`.scratch/v1-roadmap/issues/`](./.scratch/v1-roadmap/issues/) | 23 张决策工单全文（Question / 验证方式 / Answer / Comments 证据链） |
| [`.scratch/v1-roadmap/prototypes/`](./.scratch/v1-roadmap/prototypes/) | throwaway 原型与验证证据（01 捕获、04 Schema 草案、05–09 各含 fixture 自测与实跑数据） |

## 仓库布局

```
├── 内网业务平台完整信息采集器_开发计划.md   # 权威需求与阶段计划
├── AGENTS.md                               # agent 上下文（issue tracker / 领域文档 / Repo Relay 约定）
├── CONTEXT.md                              # 领域术语表 + 设计原则
├── docs/
│   ├── schema-v0.1.md                      # 数据契约 V0.1（含 CHANGELOG additive 追记）
│   ├── adr/                                # 架构决策记录
│   └── agents/                             # 工程技能配置（本地 markdown tracker / 领域文档规则）
├── .scratch/v1-roadmap/                    # Wayfinder 决策地图（map / issues / prototypes / prompts / research）
└── out/                                    # 采集运行产物（run-*/raw 时间线、截图、网络捕获）——运行时数据，不入库
```

> 仓库已通过 Matt Pocock 工程技能套件完成初始化；工单推进采用「认领 → 原型/调研 → 独立双轴审查 → 用户 HITL 拍板 → resolve 回写」的固定流程，各工单新会话提示词存档于 `.scratch/v1-roadmap/prompts/`。

## 设计原则与安全边界（贯穿全程）

- **人负责探索，程序负责记录**：headful 受控浏览器中人工正常操作，程序后台留痕，不影响原业务系统；
- **原始采集优先完整**：capture 期不预判信息价值；整理期瘦身不删原始数据（A 类不动）；
- **不臆测业务含义**：因果关联只做「候选因果」强度分级，接口整理不含用途推断（§7.5 红线）；
- **脱敏前不外发**：A 类档案未脱敏仅本地留存；B 类档案的脱敏实现归工单 10；
- **运行产物不入库**：`out/` 与浏览器 profile 等运行时数据已在 `.gitignore` 排除。
