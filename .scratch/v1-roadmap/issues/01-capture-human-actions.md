# 01 人工操作捕获机制原型

Type: prototype
Status: resolved
Blocked by:

## Question

在 **headful、不接管输入**的 Playwright 受控 Chromium 中，用户手动操作业务平台时，程序如何可靠地把真实用户操作转成**语义化操作事件**（"用户点击了菜单 X / 提交了表单 Y / 翻到了表格第 2 页"），而不是鼠标坐标？

需要验证与定案的子问题：

1. 捕获通道：页面注入 DOM 事件监听（`addInitScript` 聚合 pointerdown/click/input/change/submit/keydown/focus 等）是否为可行主线？与 Playwright 自身 API、CDP `Input` domain 的边界各是什么？
2. 操作对象语义提取：如何从事件 target 提取可见文字、控件类型、role、可读定位、页面 URL、时间？用什么表达（供 04 Schema 采纳的最小字段草案）？
3. 边界情况：iframe 内事件、新开窗口 / 新标签页、页面卸载前事件丢失、注入脚本与目标页面 CSP 冲突、性能开销（高频事件聚合）。
4. 与"用户主动保存 / 业务备注"（05）共用同一注入通道的可行性。

## 验证方式

在公开站点人工浏览一轮（点击菜单、翻页、弹窗开关、表单输入、Tab 切换），检查捕获完整性，输出一份操作事件流样例供 04 与用户评审。

## 产出

- 捕获机制定案（含为什么不用其它通道的原因）；
- 操作事件流最小字段草案（交付 04 Schema V0.1）；
- 原型代码/样例链接（挂接到本工单）。

## Comments

- 2026-09-03 用户拍板三项设计决策：F8 传输层分离（语义层注入 + V1 传输层 CDP `Runtime.addBinding`，CSP 免疫）✅；F4 匿名裸元素点击降级 region/`ctxText`、不占 name ✅；F6 `paste` 事件进入 04 Schema（目标控件 + `valueLen`，不含内容）✅。
- 2026-09-03 第一轮真实浏览（w3schools 3m24s / 294 条）：注入式 DOM 监听主通道实证可行（F1/F2），发现噪声源 F3（非信任空 input）/F5（修饰键重复）与 F8（CSP 拦截 fetch）。评审细节见 `prototypes/01-action-capture/样例节选与评审.md` §1–4。
- 2026-09-03 第二轮真实浏览（w3schools 多标签 5m29s / 39 条，`out/events-2026-09-03T10-53-48.ndjson`）：F3 降噪实证 input 192→0、F5 实证无纯修饰键入流、F6 实证 paste ×2 落盘、新标签 TryIt 页全捕获（F2 实证）。评审细节见 `样例节选与评审.md` §5。
- F7 根因（无头探针实证）：TryIt 代码编辑器 textarea 完全匿名（无 name/label/placeholder）→ 原 `commitInput` 的 `target.name` 门槛致 blur 提交被静默丢弃，非时序问题。修复已入 capture.js：去 name 门槛、`target.path` 定位、空值不落、密码掩码、value 截断 4000。无头 fixture 自动化复验 `probe-input-commit.js` ✅ PASS（input target.path=`textarea#anonymousCode`、value 含键入串）。
- 原型资产：`prototypes/01-action-capture/`（capture.js / lib/semantic.js / probe-input-commit.js / 样例节选与评审.md / out/ 原始事件）。

## Answer

### 定案 1：捕获通道 = 注入式 DOM 监听（headful 不接管输入下的唯一全保真观察通道）

- **采用主线**：`context.addInitScript` 注入聚合监听（click/input/change/submit/keydown/focusin/paste/contextmenu + SPA route + 卸载兜底），对 context 内全部 page（含后续新开标签/窗口）与全部 iframe 生效；事件带 `page.url`/`frameDepth`，多标签归属清晰。
- **为什么不用其它通道**：
  - Playwright 高层 API（`page.on('click')` 等）**只能观察 Playwright 自身驱动的事件**，外部真实输入不可见；
  - CDP `Input` domain 是**合成输入**（发送方），不是观察通道；
  - raw CDP 事件无 DOM 语义，需另行做 target→语义映射，且侵入性不低于注入。
- **语义提取**：target 语义化 = label（label[for]/包裹 label/aria-labelledby）→ aria-label/title → 控件 name/placeholder → 元素可见文字；`compactPath`（≤5 层、遇 `#id` 截断）做可读定位；密码掩码、空值 input 不落、paste 只记 `valueLen`。
- **边界定案**：
  - 若 iframe 同源注入生效（跨域 frame 注入失败，V1 接受此边界并靠视觉层兜底）；
  - 页面卸载前用 `keepalive` + pagehide/visibilitychange 兜底（原型实证）；
  - CSP 拦截注入脚本/回传时，站点即非本框架适用对象 —— 语义层（注入）与传输层分离，**V1 传输层改用 CDP `Runtime.addBinding`（CSP 免疫）**，原型 fetch 仅验证语义，结论不受影响；
  - 性能：人类操作频率低，逐条 keepalive 发送即可，input 按控件缓冲（600ms 空闲/blur/pagehide 落一条）、focus 1.5s 节流。

### 定案 2：F3/F4/F5/F6/F7 噪声与边界处理（用户已确认）

- F3：`isTrusted===false` 事件一律过滤；空值 input 不落。实证：input 噪声 192→0。
- F4：匿名裸元素点击 → 降级 `ctxText` 区域记录（附区域文本 ≤160），不占 `name`。
- F5：keydown 跳过纯修饰键（Control/Shift/Alt/Meta）。实证：无 `Ctrl+Control` 类噪声。
- F6：新增 `paste` 事件（目标控件 + `valueLen`，不含内容）—— 批量粘贴是高频有语义操作。
- F7：匿名输入控件（无 name，如代码编辑器/SPA 输入框）以 `target.path` 定位照样记录 input 提交；value 截断 4000 作原型防线（上限/脱敏粒度交 04/10 决策）。无头 fixture 自动化复验 ✅。

### 交付 04：操作事件流最小字段草案

统一信封：`{ v:1, sid, seq, ts, recv, kind, page:{url, title?}, frameDepth? }`；事件内容字段见下表，值一律为字符串/数值原语，不做嵌套富对象。

| kind | 内容字段 | 说明 / 脱敏 |
|---|---|---|
| click / contextmenu | `target{tag, role?, name?, href?(a), ctrlType?(input/select/textarea), path}`, `clickCount?`, `ctxText?` | 裸元素点击：name 缺省、`ctxText` 承载区域文本 |
| input | `target{tag, ctrlType, name?, path}`, `value?` | 密码掩码；空值不落；value ≤4000（上限策略待定）；匿名控件以 path 定位 |
| change | `target{…, value?}` | select=选项文本；checkbox/radio=checked/unchecked；file=文件数 |
| submit | `tgt{tag:FORM, name?, action?}`, `fields[{name, type, value}]` | 密码 `••••(len=n)`；file 只记个数；字段 ≤40 |
| focus | `target{tag, ctrlType, name?, path}` | 输入类控件聚焦（1.5s 节流） |
| key | `key` | 语义串：`Ctrl+C` / `Ctrl+V` / `Escape` / 非输入区 `Enter`；跳过纯修饰键 |
| paste | `target{…}`, `valueLen` | **不含粘贴内容**（F6 新增，04 采纳） |
| nav | `page.url` | Node 侧 framenavigated（整页导航） |
| route | `tgt{url}` | SPA pushState/replaceState/popstate |
| page-open / page-close | `page.url` | 标签页/窗口开闭（多标签归属锚点） |

术语：以上 `kind` 集合与 `valueLen`/`ctxText`/`path` 等字段名以本表为 V1 基线，供 04 Schema V0.1 采纳修订；领域词条由 domain-modeling 在 04 阶段统一回写 CONTEXT.md glossary。

## Comments 追加（2026-09-09，工单 17 审查发现的表述精确化注记）

- **跨域 frame 注入表述精确化（additive 注记，不改 Answer 冻结语义）**：工单 17 原型实测（S2/S3 framegate，跨域 iframe 走 127.0.0.1:7125 第二端口）证实 **Playwright `context.addInitScript` 能注入跨域 frame 并捕获其内点击**（crossClicksCaptured=1，走隔离 world），与 Answer 中「跨域 frame 注入失败」的保守表述字面冲突。两者语境不同：Answer 的保守表述指页内 `contentDocument` 直读受跨域限制；`addInitScript` 隔离 world 注入是另一机制。**V1 实现以 17 观察为准**（addInitScript 覆盖跨域 frame），保留视觉层兜底（CSP 严格站点仍可能失败，归 V1 复核）。
