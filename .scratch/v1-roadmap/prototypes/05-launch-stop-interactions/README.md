# 05 原型脚手架：启动 / 结束 / 手动补充交互形态

> 阶段：**交互形态已定案并 resolved**（2026-09-05，Q1–Q9 采纳结论见工单 `## Answer`）。复用 01 原型底座，不另起炉灶。
> 目标：可在公开站点跑通「启动 → 人工操作 → 手动保存+加备注 → 结束 → timeline 落盘」最小闭环，验证交互不干扰业务。
> 设计依据：`../交互形态草案.md`、`../决策问题清单.md`、`../演示操作册.md`。

## 目录
```
05-launch-stop-interactions/
├── 交互形态草案.md        # 4 子问题 推荐/备选/理由/开放点（已定案，保留作决策依据）
├── 决策问题清单.md        # Q1..Q9（已随工单 Answer 采纳）
├── 演示操作册.md          # 用户分步操作 + 回传点
├── start.cmd              # 双击薄包装（Q1 定案：npm start 为主，cmd 仅作壳）
├── probe-float-init.js    # 注入层回归探针：headless 验证 buildFloatUi 渲染（期望 errors=[]、hasRoot=true）
├── README.md              # 本文件
└── src/
    ├── start-capture.js   # 启动器：复用 01 buildGlue + 挂 05 悬浮控件 + 结束三入口 + 04 布局落盘
    ├── float-ui-injection.js # 悬浮控件注入片段（结束/保存/备注 三入口，可拖拽收纳）
    ├── note-event-shape.md   # action.note / snap.mark / meta.stop 候选 JSON 形状
    └── close-listener-snippet.md # 关窗结束监听片段与接线说明
```

## 依赖（复用 01 底座）
- 运行时：Node.js + Playwright（`playwright` 包）。本机需 Microsoft Edge（`channel:'msedge'`，免下载 Chromium）。
- **依赖需在 01 与 05 两目录各装一次**（两目录各有 `package.json` / `node_modules`，缺一不可）：
  - 05 的 `src/start-capture.js` 自身 `require('playwright')` → 需 05 本目录依赖；
  - 05 经相对路径加载的 01 `capture.js` **顶层** `require('playwright')`（capture.js L22）→ Node 从 01 目录解析 → 需 01 本目录依赖。
- **复用 01 的是源码文件**（相对路径 `../01-action-capture/`，非 node_modules 共享）：
  - `capture.js` 的 `buildGlue(collectorUrl)` —— 作为第一段 `addInitScript`（操作捕获通道，已实证）。
  - `lib/semantic.js` —— `buildGlue` 内部加载，语义记录构造。

## 运行
```bash
# 0) 一次性：01 与 05 两目录各装一次依赖（原因见「依赖」节）
(cd ../01-action-capture && npm install) ; npm install

# 1) 启动采集（Q1 定案：npm start 为主，start.cmd 为双击壳）
npm start -- --url https://www.w3schools.com
#   等价：node src/start-capture.js --url https://www.w3schools.com
#   无 --url 时停在 about:blank，由用户手输目标站（Q2 定案）
#   Windows 双击：start.cmd（透传参数，如 start.cmd --url https://…）
```
启动后：浏览器窗口打开（headful）→ 右下角出现 30×30 折叠悬浮标签（a11y 加固后为正规 UIA Button"采集控件"）→ 终端实时打印操作事件。
结束三入口任意其一（同路 finalize，`meta.seal` 带 reason）：① 点悬浮「结束采集」（reason=float-stop） ② 关最后一个浏览器窗口（reason=context-close） ③ 终端回车（reason=stdin-enter，接线在位、未实测）。

## 输出（04 布局）
```
out/run-<UTC>-<4hex>/
└── raw/
    ├── timeline.ndjson   # 统一时间线：meta.session → action.* / snap.mark / action.note → meta.seal
    ├── blobs/shot/       # 手动保存截图（snap-<seq>.png，ref 进 snap.mark）
    └── logs/console.log  # 与终端一致的日志双写
```

> - `meta.seal` 末行语义：关窗（context-close）路径下 seal 为**严格末行**；float-stop / stdin-enter 路径下 seal 之后还会跟少量 `page-close` 行（context 收尾触发），seal 之后不应再有业务事件。
> - `logs/console.log` 仅 Node 侧日志；页面内 console（`[ac-float]` 等）当前不落盘（排障盲区，已登记 map 雾区）。

## 与 01 capture.js 的接线点
| 05 行为 | 接线点（文件/段） |
|---|---|
| 操作捕获通道 | 复用 `01-action-capture/capture.js` 的 `buildGlue`（`context.addInitScript` 第一段） |
| 悬浮控件注入 | `src/float-ui-injection.js` → `buildFloatUi`，`context.addInitScript` 第二段（同生命周期） |
| 落盘布局切换 | `src/start-capture.js` 的 `envelope()` / `writeMetaSession()` 写 04 `run-<id>/raw/` 布局 |
| 手动保存截图 | `handleRecord` 中 `kind==='snap.mark'` 分支 → `page.screenshot` → `blobs/shot/` |
| 结束三入口 | `src/start-capture.js` 的 `finalize()`（悬浮 meta.stop / context close / stdin 回车） |

## 定案要点（2026-09-05，工单 05 resolved）
- `action.note` 定案（Q6）：备注落 `action.*` 命名空间，实测 seq 与输入逐字一致。
- 传输过渡定案（Q9）：原型期 UI 事件走 01 的 `fetch` collector；V1 生产期切 `Runtime.addBinding`（01 定案），脚手架无需改结构。
- `snap.mark` 先落 `shot` ref（Q7 定案：手动保存必截图）；`struct`（结构序列化）与自动保存触发策略交 06。
- 操作事件 kind 沿用 01 裸名（如 `click`），V1 映射 `action.click` 由 04/01 负责。
- 悬浮控件 a11y 加固（R2 失败后的修复）：ac-tab 带 `role="button"` / `tabindex="0"` / `aria-expanded` / Enter-Space 键触发，成为正规 UIA Button（无 role 的 fixed div 会脱离 UIA 树；4K 下像素点击不可靠，AX 元素路线为准）。
- 回归探针：`node probe-float-init.js`（headless 验证第二段注入渲染，期望 `errors=[]`、`hasRoot=true`）。

## 遗留边界（已登记 map「Not yet specified」/ 工单 Answer）
- stdin-enter 结束入口未实测（finalize 通道已多次实证）；多标签并行关闭语义未实测（接线为关最后一个窗）。
- 无 frame 门禁：含 iframe 页面出现多个「采集控件」；页面 console 不落盘；CSP `connect-src` 受限页 fetch collector 静默失败。
- snap 截图文件名预测竞态（S3，原型单人场景不触发）；两段注入 ES6/ES5 风格漂移（S11，V1 重构统一）。

## 勿做
- 演示闭环已由授权 Cua 子代理三轮实跑完成（证据见工单 Comments 与 `out/` 产物）；后续再改动 `src/` 须先跑回归探针。
- 不改动 `01-*`、`04-*`、`map.md`、`docs/`、`CONTEXT.md` 等既有文件；本目录外只读。
