# AGENTS

本仓库的工程技能（Matt Pocock skills）配置。此文件由 `setup-matt-pocock-skills` 技能生成并维护，后续可直接编辑。

## Agent skills

### Issue tracker

GitHub Issues are the canonical task tracker for this repository. Create maps, Specs, and tickets there; use the repo's docs/agents/issue-tracker.md for its workflow. Existing .scratch Markdown files are migration history and provenance, not an active tracker.

### Triage labels

GitHub Issues 使用五个人工分类角色（`needs-triage` / `needs-info` / `ready-for-agent` / `ready-for-human` / `wontfix`，均为默认标签串，无需改名）。详见 `docs/agents/triage-labels.md`。

### Domain docs

Single-context 布局：术语表 `GLOSSARY.md` + `docs/adr/` 存放架构决策记录（ADR）；`CONTEXT.md` 仅为迁移历史入口。详见 `docs/agents/domain.md`。

## Repo Relay

When resuming, pausing, handing off repository ownership, or switching development environments, read `.agent/RELAY.md`.

## 工具环境注意事项

- Windows 执行 shell 已是 PowerShell 7（`C:\Program Files\PowerShell\7\pwsh.exe`，当前版本 7.6.6）。调用延迟不稳定：大范围 `.scratch/` 扫描耗时较长；窄范围 `Get-Process`/本机 HTTP 检查等待 80 多秒仍无结果并被终止；另一次 `npm start` 的进程在 10 秒后正常进入交互会话，但外层工具约 75 秒才返回会话标识。不能把延迟只归因于扫描规模，也没有证据说明是 shell 版本不符。先等待同一个异步命令，不重复启动；精简命令用显式 `pwsh.exe`、`login: false`。若超过约 60 秒仍无结果，停止该只读调用并记录为执行器/调度延迟；根因尚未解决，不能把改成 PowerShell 7 当作修复。
- Edge 真人验收的重复陷阱：Playwright `channel: msedge` 可启动同版本 Edge，但它使用独立的 `userDataDir`；Computer Use 的 Edge 扩展仍只列出原有扩展会话中的标签，无法因此接管新实例。开始真人 run 前，必须先证明 Computer Use 能看到并操作采集器启动的同一标签；若看不到，先建立受支持的共享会话/attach 接缝，不能只凭 Edge 版本相同就开跑。
- CUA 原生窗口接管陷阱：`@oai/sky.list_apps()` 可以枚举采集器启动的 Edge Beta 窗口，但 `get_window_state()` 在 Windows 因无法足够置信地确定当前浏览器 URL 而停止；窗口可枚举不代表可观察/可操作。不要换另一条 UI 自动化链路绕开该安全停止。Computer Use 扩展只列出已连接 profile 的标签；先在采集器隔离持久 profile 安装官方扩展，再用扩展 API 确认同一 URL 后才继续。
- 票 20 CSV 附件重复拦截陷阱：正式 Run A 的 Computer Use 点击/Enter、以及新正式 run `run-2026-09-27T081300-cb94` 中用户对采集器实际 Edge 标签的唯一一次物理点击，都得到 `ERR_BLOCKED_BY_CLIENT`；下载记录为 0，失败后不重试。相同 Edge profile、路径与响应头的 Playwright `acceptDownloads` 点击曾成功，但它接管浏览器下载，不能代表真人 Edge 下载。隔离 profile 目前只装官方 ChatGPT 扩展；静态检查其 DNR 会话规则只 `MODIFY_HEADERS` 设置 `x-browser-agent`，没有发现 block 规则，采集器网络/下载接线也只监听事件、不 route/abort。2026-10-06 的普通 Edge 用户配置公开网站对照：用户物理点击 W3C 内嵌 PDF 的“保存（Ctrl+S）”成功，Edge 下载列表出现 `dummy.pdf`；Computer Use 自动化点击 GitHub 公共 `octocat/Hello-World` 页的 `Download ZIP` 后，Edge 在 `codeload.github.com` 显示 `ERR_BLOCKED_BY_CLIENT`。直接打开 `httpbin.org/bytes/64` 也报同错，但这只是自动化的直接二进制导航，不证明附件下载已启动。GitHub/httpbin 结果来自 Computer Use 控制，不代表用户物理点击，因此不能据此推断普通 Edge profile 的真人附件下载也会失败。DemoQA 样例下载按钮被自动化点过一次，但是否保存尚未验证；`edge://downloads/` 被浏览器 URL 策略阻止后，不得用其他通道读取同一状态。真实根因仍未确认，不能再归因于 Computer Use 模拟激活；后续 A7 必须从新完整 run 开始，用户在目标 Edge 标签上物理点击一次，失败即封存不重试。不要用 Playwright 成功冒充真人验收。相同 profile 的两次最小诊断页面曾在 180 秒后自动关闭，但日志没有 `/dl/csv` 请求；这代表人工点击未发生，不能算下载失败或成功。此类 HITL 页面至少保留 10 分钟，并在用户回复后核对真实 HTTP 请求、download 事件和失败列表。
- Playwright Edge profile 安装扩展陷阱：`launchPersistentContext` 默认注入 `--disable-extensions`，Edge Add-ons 页面虽显示兼容，点击“Get”仍会报添加失败，且本机 HKCU/HKLM Edge 扩展策略不存在。仅在显式 `--edge-shared-profile` 下忽略这个 Playwright 默认参数；不要全局启用扩展或改变普通 Chromium run。
- 浏览器安装/接管的重复陷阱：`@oai/sky` 原生窗口列表既未列出 Playwright 启动的 Chromium，也未列出 Playwright 启动的 Edge；换浏览器 channel 不能证明可接管。ChatGPT Browser Use 只列出已连接扩展的浏览器 profile；Playwright 每个 run 新建 profile，不会继承原有 Edge 扩展。常规 Chrome 已安装至 `C:\Program Files\Google\Chrome\Application\chrome.exe`，版本 154.0.8037.58；要先在验收专用 profile 安装并连接官方扩展，再用同一 profile 验证采集事件，之后才能计入票 20。
- Windows 上 `npx playwright install chrome` 和 `install --force chromium` 均多次无输出地等待，不能当成安装成功；Google 企业 MSI 无管理员权限会报 1925/1603。官方签名 MSI 经提升后安装成功。不要再次通过重装 Playwright Chromium 解决 ChatGPT 扩展接管问题，二者不是同一接缝。
- 原生 `<select>` 的票 20 `dropdown-change` 验收陷阱：Playwright `selectOption()` 和 Computer Use 点开 AX 选项虽能让界面显示新值，但没有触发采集器所需的 `action.change`，因此也没有 `snap.mark why=dropdown-change`。使用接管标签上的键盘操作（聚焦 select 后 `ArrowDown`/`ArrowUp`，再 `Enter`/`Return`），并在继续前检查实时 timeline 有 `action.change` 和重要快照；方法已在诊断 run `035422-03c7` 与正式替代 run `035746-8dbc` 验证。
- Ticket 20 外发包 raw 路径 6/7 计数陷阱：export 阶段扫描 manifest 后，verify 又把机器报告占位文件替换为含 `raw/timeline.ndjson` 的报告，产生第七条。`cleanRawPathLiterals` 已清洗 bundle 的 manifest 和机器报告副本；导出及复扫 raw 命中均为 0，run 内报告仍保留正确档案路径。不要再写“6/7 差异未定位”。
- 路径扫描修正陷阱（历史状态，2026-10-06 更新见下条）：仅扫描二进制的可打印 ASCII 或要求盘符分隔符后必须有路径字符，会漏掉中文路径、不可打印字节中的路径与盘符根目录；该方案已撤回。此前对 PNG/JPEG 熵编码字节做全量字面扫描造成误报，未删除命中或放宽规则，外发包保持本地，直到按文件格式结构改进扫描。
- 真人下载诊断须区分浏览器上下文：2026-10-06 用户在普通 Edge 物理点击 GitHub Download ZIP 成功，随后在原靶场 `http://127.0.0.1:8382/dl-lab` 物理点击 CSV 一次也成功，服务器记录 GET `/dl/csv`、200。这证明普通 Edge 能下载该本地附件；不能替代正式 A7，也不能证明隔离 profile 的具体拦截源。对照日志见 `.scratch/t20-edge-shared/ORDINARY-EDGE-LOCAL-CSV.json`。先核对实际请求和用户结果，再设计下一项单变量诊断。
- 2026-10-06 接管状态对照：同一隔离 profile 和采集器启动参数，不接管的诊断页物理点击出现 2 次成功下载（不得冒称一次）；新页由 Computer Use 接管/读取后物理点击一次，服务器仍返回 CSV/200，但浏览器为 `ERR_BLOCKED_BY_CLIENT`、下载0。阻止与接管状态有关，内部原因未确认。UUID 无扩展名符合 Playwright `allowAndName` 临时命名；建议文件名仍是 `demo-orders.csv`，不要据此宣称内容乱码或根本没下载。详见 `.scratch/t20-edge-shared/DOWNLOAD-CONTEXT-CONTROLS.md`。下一项只验证用户正常结束接管后的行为，不改扩展/安全策略。
- Edge 命令行警告不只一种：`chromiumSandbox:true` 去除 `--no-sandbox` 后，2026-10-06 用户截图仍提示 `--disable-blink-features=AutomationControlled` 不受支持。shared-profile 启动现仅保留最大化参数，采集器不需要隐藏自动化标志。旧接管后下载对照保持原参数，不能把这个新修正当作其根因。:11737 诊断因没有可见“取消接管”横条且尚未下载而结束；没有点击不能算下载失败。
- 可用的真人下载交接：移除 shared Edge 的 AutomationControlled 参数后，用户在 :14912 正常点击 ChatGPT 测试横条“取消”，随后物理点击 CSV 恰好一次，出现 download 建议名 `demo-orders.csv`、failure=null、服务器200。记录于 `SHARED-RELEASED-CLEAN-FLAGS-CSV.json`。此组合已验证；同时改变警告参数，不能宣称已证明内部单一根因。正式 A 到下载步骤时交给用户正常取消接管后点击一次；原采集器仍运行并采集，确认 finished/triggerSeq/request 后再接管继续。不要修改安全设置或将诊断成功冒充正式验收。
- Ticket 20 覆盖抽验陷阱：不要只凭逐身份 discovery/T5 原始样本里有 `discovered-only` 就判为用户可见覆盖漏报；相同 `pagePath + normPath` 的重复发现项可由站点级 `reportView` 汇总为 interacted。必须把时间线动作与同页同类候选（有 href 时也对照归一化 href）及最终站点级视图一起核对。旧正式 Run A 的查询控件在原始样本中看似反向误分类，但站点级汇总实际已标 interacted；旧正式 Run B 的 `Elements` 链接才是真实漏配（动作有 href、无可访问名，且 action/discovery path 方言不同）。`coverage.ts` 现增加唯一同页 href 精确匹配；多候选时仍不猜。修复后需要新 sealed Run A/B 复验，不能改旧档案。
- 票 20 图像压缩误报与报告回填保护（2026-10-06）：PNG IDAT 只在重压后解码行字节完全相同且全文件扫描归零时替换；JPEG 先验证 marker 边界，再扫描所有 marker/metadata，熵编码像素数据不当作字面路径，解析失败回退全字节扫描。A/B 最终导出及 verify 后扫描均为 host/raw 0。另，`verify:v1` 会重写 `verification/report.md`；在多份报告中重复触发后发现它会清空人工结论。`writeVerifyReport` 现在保留 runId 匹配的完整人工区并只刷新机器事实；再次核对 PASS/DEGRADED 状态没有丢失。
