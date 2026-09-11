# 03: 操作捕获全通道与悬浮控件完整交互

**What to build:** 业务人员在受控浏览器里做的每一个业务操作都被语义化记录：点了什么、点了哪个控件、控件上的可见文字或定位路径、页面位置、所在的页面与时点、前后状态关系。匿名图标按钮也能靠定位路径补录；粘贴只记长度不记内容；在含 iframe 的页面里只出现一个采集控件，但 iframe 内的点击照样进时间线。

**Blocked by:** 01（工程骨架与最小端到端闭环）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 2.1 / 2.2 / 2.11；工单 01（F3/F4/F5/F6/F7）、05、17（frame 门禁）；Ticket 22 carry-over「悬浮控件对比度」。

- [ ] 12 类 `action.*` 全量落线：`click` / `contextmenu` / `input` / `change` / `submit` / `focus` / `key` / `paste` / `nav` / `route` / `page-open` / `page-close`，外加 `action.note`
- [ ] 每行 `target` 携带 `tag` / `name` / `path` / `href`（可用者），并带 `ts` 与页面归属 `page{url,title}`
- [ ] 降噪生效：`isTrusted` 判定、空值不落、修饰键处理；`action.paste` 只记 `valueLen`（不记内容）
- [ ] `action.input.value` 在 A 类按 4000 截断；密码类型输入框不落原值
- [ ] 匿名 / 无 name 控件以 `target.path` 补录，可定位回原元素
- [ ] 语义层与传输层分离；传输层走 CDP `Runtime.addBinding` 优先、fetch collector 回退
- [ ] CSP 严格站点上悬浮控件与事件出口仍有可用路径（视觉层兜底）
- [ ] 顶层 frame 门禁生效：含 iframe 的页面只渲染 1 个悬浮控件；**事件监听保持全 frame 注入**，iframe 内点击照常进时间线（跨域 frame 同样注入）
- [ ] 注入脚本对 DOM 访问做延迟保护（`document-start` 时 head/body/documentElement 为 null 不报错）
- [ ] **悬浮控件文字对比度达标**，不再出现白字落近白底 1.07:1；注入 UI 显式声明样式，不被宿主 `button{color:…}` 泄漏覆盖
- [ ] 采集器自身悬浮控件不出现在操作事件流，也不出现在后续覆盖报告的"已交互"名单
- [ ] 采集不接管用户输入（不自动点击 / 填表 / 提交），不改动原页面行为
