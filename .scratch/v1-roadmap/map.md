# Wayfinder 地图：V1 采集框架技术路线（v1-roadmap）

## Destination

在《内网业务平台完整信息采集器_开发计划》（Phase 1→5、11 条 V1 验收）基础上，把 **Node.js + TS + Playwright 受控 Chromium 底座**下的全部待定技术决策逐一走完（人工操作捕获 / 网络层采集 / 视觉与视频 / 档案 Schema / 状态快照 / 结构序列化 / 关联模型 / 整理管线 / 脱敏 / 覆盖率与补漏 / 验收判据），使 **Phase 1→5 之间不再残留任何"由开发 Agent 验证后决定"的开放问题**，产出：

1. 一份开发 Agent 可无决策、逐 Phase 执行的技术路线；
2. 档案 Schema V0.1（数据契约）与 V1 验收核验清单两个落地文档。

> plan-only：本地图只产出决策与路线，不亲自编写 V1 框架代码。写代码属于地图走完之后的交付阶段。

## Notes

- **Effort 级既定决策（用户拍板，不再重开）**：
  - 技术底座：Node.js + TypeScript + Playwright 受控 Chromium（headful 持久化用户目录，用户在其中人工操作、程序后台留痕）。
  - 启动形态：V1 以脚本一键启动为准；"双击免安装 exe 打包"延后（不因打包需求约束早期设计）。
  - 验证靶场：开发期使用**公开网页**验证通用采集能力，不为验证自建模拟平台、不卡进程；**内网真实业务站点测试留作 V1 之后的独立后续任务**。
- **领域词汇**以 `CONTEXT.md` glossary 为准（Session / 采集阶段 capture / 整理阶段 organize / 状态快照 / 留痕 / 脱敏 / 两类档案）。名词新定案时即时回写 CONTEXT.md（domain-modeling 纪律）。
- **参考源**：根目录《开发计划》§12（开发 Agent 自主判断范围）、§13（Phase 1→5）、§14（V1 验收）；`docs/adr/` 决策明确后按需写入 ADR。
- 工单格式遵守 `docs/agents/issue-tracker.md`（本地 markdown tracker）：`Type:` / `Status:` / `Blocked by:` 行。
- 工作语言：简体中文。Ticket 涉及技能：prototype / grilling / research / domain-modeling。
- 每会话只 resolve 一个非 research 工单；HITL 工单必须由用户实时参与，不得由 Agent 代替用户作答。

## Decisions so far

<!-- 每行一条已关闭工单：gist + 链接。格式：- [<工单标题>](issues/NN-<slug>.md): <一句话结论> -->

- [01 人工操作捕获机制原型](issues/01-capture-human-actions.md): 注入式 DOM 监听（context.addInitScript 全 page/全 frame）= headful 不接管输入下唯一全保真观察通道；语义层与传输层分离、V1 传输层走 CSP 免疫的 CDP Runtime.addBinding（F8）；F3/F5 降噪（isTrusted/空值/修饰键）与 F6 paste（只记 valueLen）实证入案；F7 匿名输入控件以 target.path 定位补录并自动化复验；操作事件流最小字段草案（11 kind + 信封）已交付 04 采纳。详见 [prototypes/01-action-capture/样例节选与评审.md](prototypes/01-action-capture/样例节选与评审.md)
- [02 网络层采集方案调研](issues/02-network-capture-research.md): Playwright 高层事件（request/response/requestfinished）为主通道 + raw CDP Network 会话增强（body 缓存上限、WS 帧级时间戳、SSE）；WS 帧记录走 CDP webSocket* 事件；body 白名单（xhr/fetch/eventsource）+ 逐请求 10MB/会话配额 + requestfinished 后异步读盘。注入 patch 不作主通道。详见 [research/02-network-capture-research.md](research/02-network-capture-research.md)
- [03 视觉与视频记录方案调研](issues/03-visual-video-research.md): 视频主通道 = Playwright `page.screencast`（v1.59+，自带 ffmpeg 编 WebM/VP8，stop() 分段落盘规避 recordVideo 的 close 才 flush 缺陷）；1280×720/quality 80 档；不取 raw CDP / gdigrab；fullPage ≥16384px 需分块低频补拍，连续视觉由视频兜底。详见 [research/03-visual-video-research.md](research/03-visual-video-research.md)

## Not yet specified

以下雾区随 frontier 推进逐步毕业为工单；当前还不足以写成精确问题：

- 手动业务备注的语义建模：备注与"当时的状态快照 / 触发操作"的绑定细节（待 05 交互形态定案后重访）。
- 特殊容器在结构记录中的表达：iframe / Canvas / 地图 / 复杂图表的记录粒度与标注（07 resolve 后部分可毕业）。
- WebSocket 业务推送与页面更新的关联深度（依赖 02 的 WS 采集结论 + 08 关联模型）。
- 长时间会话的磁盘 / 性能预算：快照与视频的体积控制上限（06 / 03 resolve 后）。
- 多标签页 / 多窗口会话的合并与归属（用户并行开多个平台窗口时的处理）。
- 匿名/无 name 输入控件的 value 记录策略：全量 / 增量 / 摘要的取舍与脱敏边界（01 F7 揭示；原型以 4000 截断兜底，待 04 Schema + 10 脱敏范围定案）。
- Console 与网络错误信号的记录规范（§5.8"原始现场记录"的一部分）。

## Out of scope

- **双击免安装 exe 打包**：用户裁定 V1 以脚本一键启动为准，打包形态延后（对应《开发计划》§5.1 的一键启动需求在 V1 内降级承接）。
- **内网真实业务站点适配与测试**：用户明确"框架完成后作为独立后续任务"；届时真实系统暴露的新决策（登录方式、下载鉴权、特殊控件）应作为**新 effort** 起图，不并入本地图。
- **自建模拟业务靶场**：用户选择开发期以公开网页验证，不为验证搭建模拟平台。
- 《开发计划》§11 明确 V1 不发展的内容：通用网页爬虫 / 自动化测试平台 / RPA / AI 自动操作业务 / 完整 API 逆向工具 / 自动生成业务需求文档 / 自动重建前端 / 自动生成平台数字孪生。
