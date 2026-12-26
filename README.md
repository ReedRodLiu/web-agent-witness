# Web Agent Witness

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-blue.svg)](./LICENSE)

> 一套**通用 Web 业务平台信息采集框架**。让业务人员只完整操作一次目标平台，程序在后台自动留痕（页面、操作、截图、网络请求、视频），结束后整理、脱敏、结构化，输出可供外部 AI 理解平台的结构化档案。

- 仓库：https://github.com/ReedRodLiu/web-agent-witness
- 许可证：[MITNC-1.1](./LICENSE)

## 目录

- [特性](#特性)
- [快速开始](#快速开始)
- [命令入口](#命令入口)
- [产物布局](#产物布局)
- [设计原则与安全边界](#设计原则与安全边界)
- [文档](#文档)
- [许可证](#许可证)

## 特性

- **人负责探索，程序负责记录**：headful 受控浏览器中人工正常操作，程序后台留痕，不接管输入（不自动点击 / 填表 / 提交），不影响原业务系统。
- **高危秘密源头阻断**（ADR-0002）：密码 / Authorization / Cookie / Token / API Key 等在写盘之前只落不可逆指纹与形态标签，原值永不落盘。
- **采集与整理分离**：A 类（raw）只被 capture 写、B 类（analysis）只被 organize 从 A 派生，organize 对 raw 保持只读。
- **外发档案自包含**（ADR-0003）：B 类需可脱离 `raw/` 独立复核，证据指针两跳以内可达。
- **通用框架原则**：框架内不得出现任何针对靶场的选择器白名单、URL 特判或 DOM 结构假设。
- **脱敏声明式边界**（ADR-0005）：边界 = `medium + schema/path + field role`，六角色（含 `UNCLASSIFIED` fail-closed）。

## 快速开始

### 前置

- Node.js（建议 LTS）与 npm
- Chromium 浏览器二进制（国内可走镜像）

```bash
npm install
# 浏览器二进制（国内走镜像；1.63.0 需要 chromium-1243）
PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright npx playwright install chromium
```

> Windows + Git Bash 下注意：`dist/` 与 `profile/` 等运行时目录已 ignore；含中文路径优先用 `node` 直接调用。

### 一次最小端到端

```bash
npm run demo -- --out <临时目录>
# 产出：<临时目录>/run-<UTC紧凑>-<4hex>/{manifest.json, raw/timeline.ndjson, analysis/index.json, bundle/, bundle.zip}
```

不传 `--url` 时默认拉起本地靶场。

## 命令入口

| 命令 | 作用 |
|---|---|
| `npm run build` / `npm run typecheck` | 编译 / 仅类型检查 |
| `npm test` | 全量测试（含多次 headful 浏览器，约 80 秒） |
| `npm start -- --url <目标>` | 一键端到端：受控浏览器 → 人工操作 → 结束 → 自动整理 → 出包 |
| `npm run demo` | 自动化演练路径（demo 驱动 + 悬浮「结束采集」），用于无人值守验证 |
| `npm run fixture` | 单独启动本地最小靶场（登录 + 业务页 + 查询 + 各种实验台） |
| `npm run capture` / `npm run organize` / `npm run export` | 单独重跑某一步（三者互相独立，可分别补救） |
| `npm run verify:archive -- <run 目录>` | 档案完整性核验 |
| `npm run verify:sensitive -- <run 目录>` | 双轨零明文扫描 |
| `npm run verify:evidence -- <run 目录>` | 外发包自包含断言 |
| `npm run verify:sample -- <run 目录>` | 抽样清单导出 |
| `npm run verify:report -- <run 目录>` | 汇总机器事实 + 人工勾选区 |
| `npm run verify:v1 -- <runId>` | 总入口：依次跑五项并汇总 |
| `node scripts/crash-drill.js` | 崩溃安全网实测（建议单独跑） |

## 产物布局

单次 Session = 一个 run 目录：

```
<out>/run-<UTC紧凑>-<4hex>/
├── manifest.json          # 元数据单一落点（含 params / degrade[] / 各通道统计）
├── raw/                   # A 类：原始证据，仅内网留存，不外发
│   ├── timeline.ndjson    # 单时间线，全局单调 seq；超 128MB 滚动分片
│   ├── blobs/             # 大负载外置：body/ shot/ struct/ video/ download/
│   └── meta/              # clock.json / integrity.json / snapshots.json
├── analysis/              # B 类：整理结论（AI 可读）
├── bundle/                # 外发包（自包含副本）
└── bundle.zip             # 外发 transport：确定性 store-only ZIP
```

外发包四件套（由 `npm run export` 产出）：`bundle/manifest.json`、`bundle/analysis/`、`bundle/verify-report.json`、`bundle.zip`。

## 设计原则与安全边界

- **原始采集优先完整**：capture 期不预判信息价值；整理期瘦身不删原始数据（A 类不动）。
- **采集与整理分离**：A 类只被 capture 写、B 类只被 organize 从 A 派生，organize 对 raw 保持只读。
- **不臆测业务含义**：因果关联只做「候选因果」强度分级，接口整理不含用途推断。
- **外发档案必须自包含**：B 类需可脱离 `raw/` 独立复核。
- **运行产物不入库**：`out/`、`profile/`、`dist/`、`node_modules/`、`.scratch/`、`.agent/` 已在 `.gitignore` 排除。

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/schema-v0.1.md`](./docs/schema-v0.1.md) | 数据契约 V0.1：时间线信封与 kind 词表、目录布局、additive 冻结规则 |
| [`docs/adr/`](./docs/adr/README.md) | 架构决策记录 0001–0009 |
| [`docs/adr/0005-declarative-redaction-boundary.md`](./docs/adr/0005-declarative-redaction-boundary.md) | ADR-0005 声明式脱敏边界 |
| [`GLOSSARY.md`](./GLOSSARY.md) | 领域术语表 |
| [`CONTEXT.md`](./CONTEXT.md) | 迁移历史入口 |
| [`docs/v1-acceptance-checklist.md`](./docs/v1-acceptance-checklist.md) | V1 手工验收十一条 |
| [`docs/v1-acceptance-runbook.md`](./docs/v1-acceptance-runbook.md) | 真人 run 操作手册 |
| [`docs/post-wayfinder-audit.md`](./docs/post-wayfinder-audit.md) | Post-Wayfinder Roadmap Audit |
| [`内网业务平台完整信息采集器_开发计划.md`](./内网业务平台完整信息采集器_开发计划.md) | 需求与阶段计划权威源 |

活动工单、Spec 与进度以 [GitHub Issues](https://github.com/ReedRodLiu/web-agent-witness/issues) 为准。历史实现记录（20 张实现票、RC closure、稳定化审计）保留在迁移历史中，不作为活动任务状态源。

## 仓库布局

```
├── 内网业务平台完整信息采集器_开发计划.md   # 权威需求与阶段计划
├── AGENTS.md                               # agent 上下文
├── GLOSSARY.md                             # 领域术语表
├── CONTEXT.md                              # 迁移历史入口
├── package.json / tsconfig.json            # 工程骨架
├── config/                                 # 冻结参数集中配置
├── src/                                    # 生产代码
│   ├── capture/                            #   采集侧
│   ├── timeline/                           #   时间线 writer、启动门、崩溃恢复
│   ├── organize/                           #   整理侧（只读 raw，写 analysis）
│   ├── export/                             #   出包侧
│   ├── verify/                             #   档案核验
│   └── orchestrator/                       #   编排进程
├── tests/                                  # 测试
├── fixture/                                # 本地最小靶场 + 演练驱动
├── scripts/                                # 崩溃安全网实测等脚本
├── docs/                                   # 数据契约 / ADR / 验收清单
├── out/                                    # 采集运行产物（运行时数据，不入库）
└── profile/                                # Playwright 持久化浏览器 profile（运行时数据，不入库）
```

## 许可证

本项目以 [MITNC-1.1](./LICENSE) 协议开源。详见 `LICENSE` 文件。