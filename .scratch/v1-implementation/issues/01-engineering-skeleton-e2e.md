# 01: 工程骨架与最小端到端闭环

**What to build:** 业务人员双击 `start.cmd`（或 `npm start --url <目标>`）后，受控 Chromium 打开目标站点、run 目录建立、采集最小事件集；点悬浮「结束采集」（关最后窗 / 终端回车亦可）后自动依次跑整理与出包，最终得到一个可核验的 run 目录：`manifest.json` + `raw/`（含 `meta.session` 首行与 `meta.seal` 末行）+ `analysis/index.json` + 外发包。仓库另附一份可启动的**本地最小靶场 fixture**（登录 + 一个业务页 + 一个查询），供后续所有票做端到端验证。

**Blocked by:** None (can start immediately)

**Status:** claimed

**来源:** Spec `.scratch/v1-implementation/spec.md` §Implementation Decisions 1 / 14；工单 04、05、21。

- [ ] `start.cmd` 双击与 `npm start --url <目标>` 两条路径都能启动受控浏览器（headful、持久化用户目录）并建立 `run-<UTC紧凑>-<4hex>` 目录
- [ ] `manifest.json` 启动时创建、收尾时 finalize，含 runId / 起止时间 / targetUrl / 工具链版本 / 通道启停与降级 / 统计
- [ ] 时间线首行为 `meta.session`（含 runId / targetUrl / startedAt / tool），末行为 `meta.seal`（含 reason 与 count），seq 全局单调
- [ ] 悬浮控件在顶层 frame 渲染（折叠 / 展开、可拖拽收纳），含「结束采集」入口；`float-stop` / 关最后窗 / 终端回车**三入口同路 finalize**
- [ ] 整理子进程只读 raw、产出 `analysis/index.json`（唯一入口：概览 / 统计 / entries 指针 / 词汇表 / 脱敏声明）
- [ ] 出包子进程产出外发包目录，完成后自动打开产出文件夹并打印中文分步提示
- [ ] 编排进程依次拉起采集 / 整理 / 出包**三个独立子进程**；任一步失败不影响前一步已落盘产物，且可单独重跑
- [ ] 运行模式标记可区分「真人路径」与「demo 驱动路径」（A9 门禁基础）
- [ ] `verify:archive`（最小版）对本 run PASS：目录结构、首行 `meta.session`、seq 单调、manifest 必备字段
- [ ] 本地最小靶场 fixture 可一键启动，且框架内**无任何针对该靶场的选择器白名单或 URL 特判**（通用框架原则）
