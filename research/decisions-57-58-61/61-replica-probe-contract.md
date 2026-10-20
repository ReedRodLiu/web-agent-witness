# #61 决策记录：replica-probe sidecar 与补采交付契约

- 票：[#61](https://github.com/ReedRodLiu/intranet-business-collector/issues/61)
- 地图：[#52](https://github.com/ReedRodLiu/intranet-business-collector/issues/52)
- 状态：**closed（决策完成；采集器改动待实现票）**
- 日期：2026-10-20
- 正式决策：[ADR-0008](../../docs/adr/0008-replica-probe-contract.md)
- 关联：#55（证据能力）、#56（壳层资源）、#62（正文应用）、#58（视觉基线）、#54（基线 run）

## 0. 一句话结论

采用**两项极小 additive 采集器改动 + 独立 `tools/replica-probe/` sidecar**：

1. 采集器新增 `raw/meta/assets.json`（**只登记资源元数据**，不存字节/头/Cookie）；
2. 采集器新增 `--also-dom-bundle`（默认关），把 **DOM 骨架 JSON**（无文本/脚本/输入值/URL 凭据）放进证据包；**不把原始 HTML 放进 B 类包**。

sidecar 复用采集器 profile，采 **P0（DOM/CSS/计算样式/字体/资源/截图）+ P1（ECharts option/Leaflet 状态/mapconfig/mapStyle）+ P2（Vue/Pinia 浅快照 + 只读状态走查）**，产物写 `out/replica-kit/<runId>/`；受限字节只进本地 `assets/blobs/`，永不进 bundle/仓库。

## 1. HITL 拍板

| # | 决策点 | 结论 |
|---|---|---|
| 1 | 采集器改动 | **接受两项 additive**：`raw/meta/assets.json` + `--also-dom-bundle` |
| 2 | sidecar 落位 | `tools/replica-probe/` 独立 npm 包；Playwright 1.63.0，与采集器同版本、复用浏览器缓存 |
| 3 | 登录态 | 复用采集器 profile（默认 `profile/<runId>`；支持 `--edge-shared-profile` 的 `profile/edge-shared`）；`--profile-dir` 显式覆盖 |
| 4 | 补采深度 | **P0 + P1 + P2** |
| 5 | 产物位置 | `out/replica-kit/<runId>/`（与 run 目录并列） |
| 6 | 受限素材 | `assets/index.json` 元数据 + `assets/blobs/` 本地受限字节 |
| 7 | 失败策略 | 逐项 `status` + `degradations[]`，整体继续；不自动重试 |
| 8 | 目标口径 | 抓完整界面与逻辑；允许更好 UI 与修 bug；不做像素门禁（见 ADR-0007） |

## 2. 采集器改动（additive）

### 2.1 `raw/meta/assets.json`（A 类，元数据）

**目的**：补齐 `script/stylesheet/image/font/wasm` 等非网络白名单资源在现有产物中完全不可见的问题（#55 G2）。只登记元数据，不改变时间线、不新增 B 类字段。

**落点**：`run-<id>/raw/meta/assets.json`（A 类，本地-only，不外发）。

**Schema（capture-assets/v1）**：

```json
{
  "schema": "capture-assets/v1",
  "runId": "run-2026-10-20T...-abcd",
  "capturedAt": "2026-10-20T10:00:00.000Z",
  "pages": [
    {
      "pageRef": "p1",
      "url": "<sanitized>",
      "frames": [
        {
          "frameRef": "f0",
          "url": "<sanitized>",
          "viewport": { "width": 1920, "height": 1080, "dpr": 1 },
          "entries": [
            {
              "url": "<sanitized>",
              "initiatorType": "script",
              "resourceType": "script",
              "transferSize": 12345,
              "decodedBodySize": 45678,
              "durationMs": 12.3,
              "startTime": 1.2,
              "sha256": null,
              "status": "metadata"
            }
          ],
          "truncated": false
        }
      ]
    }
  ],
  "counts": { "pages": 1, "frames": 2, "entries": 123, "byResourceType": { "script": 10 } },
  "redactions": { "urlQueryValues": 2 },
  "degradations": []
}
```

**采集规则**：

- 取数：`performance.getEntriesByType('resource')`，在主页面与每个可读 frame 执行；跨域 frame 不可读时登记 `{frameRef, url, status:"blocked"}`，不猜。
- 去重：`frameRef + url + initiatorType`；同一 URL 多次加载保留首次与 `count`。
- 类型：`script/stylesheet/image/font/wasm/fetch/xhr/document/other`；以 `initiatorType` + 扩展名归并，未知归 `other`。
- `sha256`：仅当该资源字节已由既有 xhr/fetch body 通道落盘时可填；否则 `null`。**不为哈希额外下载资源**。
- 上限：5,000 条 / 2 MB JSON / 单 URL 64 KB；超限置 `truncated:true` 并写 `degradations[]`。
- 时机：capture finalize 前（页面仍存活）执行一次；写盘顺序 `assets.json → manifest.capture.assets 汇总 → seal`；失败只登记降级，不影响采集收尾。
- 跨域资源可能因缺少 `Timing-Allow-Origin` 而 `transferSize=0`/`duration=0`；如实记录，不伪造。
- URL 脱敏：复用采集器 `sanitizeUrl` 语义；`hwUserToken/token/auth/session/signature/key/ticket/code` 等 query 值替换为 `<redacted>`（关联价值低）或 `sha256:<16>`（需要跨请求关联时）。**不写 header/Cookie/body**。
- 不进入 `analysis/`、`bundle/`；`verify:` 不把它当 B 类输入。

**测试（实现票）**：

- 本地 fixture 同时加载 script/css/img/font/wasm/xhr；断言非白名单类型全部出现。
- `hwUserToken=...` URL → 文件内 0 明文，`redactions.urlQueryValues ≥1`。
- 超 5,000 条 / 2MB → `truncated` + degradation。
- 跨域 frame → `status:"blocked"`，不抛错。
- 现有 raw 字节级只读不变量不被破坏。

### 2.2 `--also-dom-bundle`：DOM 骨架 JSON（B 类，additive）

**目的**：让证据包自包含“结构/class/布局”事实，支撑外部复核与复刻；**不把原始 HTML、文本、脚本、输入值或 URL 凭据放进 B 类包**。

**与现有 `--also-dom` 的关系**：

| 开关 | 落点 | 内容 | 类别 |
|---|---|---|---|
| `--also-dom`（既有） | `raw/blobs/dom/snap-*.html` | 原始 post-render HTML | A 类，本地-only |
| `--also-dom-bundle`（新增，默认关） | `analysis/evidence/dom/<snapId>/<frameRef>.json` | **DOM 骨架 JSON** | B 类，可外发 |
| 两者同时开 | 两处都落 | 原始 + 骨架 | A/B 分离 |

`--also-dom-bundle` **不要求** `--also-dom`：骨架在页内克隆 DOM 后生成，不落原始 HTML；只有显式开 `--also-dom` 才写 A 类原始 HTML。这样复刻基线 run 可以只拿骨架，不额外存原始 DOM。

**骨架 Schema（dom-skeleton/v1）**：

```json
{
  "schema": "dom-skeleton/v1",
  "runId": "run-...",
  "snapId": "snap-00001",
  "pageRef": "p1",
  "frameRef": "f0",
  "url": "<sanitized>",
  "viewport": { "width": 1920, "height": 1080, "dpr": 1 },
  "root": {
    "tag": "body",
    "id": "",
    "class": ["teaInfo"],
    "role": null,
    "type": null,
    "rect": [0, 0, 1920, 1080],
    "style": { "display": "flex" },
    "attrs": { "data-v-503c3fd7": "" },
    "children": []
  },
  "nodeCount": 1234,
  "truncated": false
}
```

**保留**：

- `tag`、`id`、`class`、`role`、`type`；
- `rect`（`getBoundingClientRect` 的整数化 `[x,y,w,h]`）；
- 内联 `style`（仅白名单属性：display/position/flex/grid/gap/padding/margin/width/height/color/background/border/radius/shadow/opacity/transform/z-index/font-*；`url(...)` 先脱敏）；
- `attrs` 仅 `data-v-*`（Vue scoped style 标记）与 `aria-hidden`；不保留 `aria-label/title/alt/placeholder` 等文本属性；
- `children` 文档序；不含文本节点。

**移除**：

- 所有文本节点、注释、`<script>`/`<style>` 内容；
- `value`、`checked`、`selected`、`disabled`（状态可由截图/struct 代替；`disabled` 非敏感但为避免歧义也移除）；
- `on*` 内联事件、`href/src/action/formaction` 的 query 值（保留 origin/path；凭据替换 `<redacted>`）；
- `data-*`（除 `data-v-*`）、`aria-label/title/alt/placeholder`；
- `srcdoc`、`srcset`、`poster`；
- Shadow DOM（outerHTML 不含；登记 `shadowDomOmitted:true`）。

**上限与降级**：

- 2 MB/frame、10 MB/run；超限按文档序截断，`truncated:true`、`droppedNodes:N`。
- 跨域 frame 不可读：登记 `{frameRef,url,status:"blocked"}`，不猜。
- 同一 snapshot 多 frame：每 frame 一个文件 + `analysis/evidence/dom/<snapId>/index.json`。

**ADR-0005 policy**：

- 新 medium：`domSkeleton`；role：`STRUCTURAL`（keep）。
- 理由：骨架只含标签/class/id/role/type/rect/内联样式/`data-v-*`，**不含用户文本或值**；不是 `USER_SAFE`（不是业务文本），而是结构性事实。
- `config/default-rules.json` 增加 `declarativeBoundary.artifactPolicies` 条目：
  ```json
  { "id": "AP01", "selector": "path:/evidence/dom", "role": "STRUCTURAL", "action": "keep", "note": "dom-skeleton v1：无文本/值/脚本/凭据" }
  ```
- `tests/policy-completeness.test.ts` 必须把 `evidence/dom` 识别为已声明（不得落 UNCLASSIFIED）；新增 fixture 断言 UNCLASSIFIED 会 FAIL。
- `docs/schema-v0.1.md` CHANGELOG 追记 `dom-skeleton/v1` 与 `--also-dom-bundle`；`v` 维持 1，规则库 `v` 视 policy 结构决定是否 bump（由实现票定）。
- `verify:evidence` 必须把 `evidence/dom` 纳入可达性断言；`verify:v1` 纳入 B 类零明文扫描。

**原始 `--also-dom` 的安全修正（必做）**：

- 现有 `--also-dom` 写原始 HTML 时，iframe `src` 可能带 `hwUserToken`；raw 虽是 A 类，但 ADR-0002 要求高危秘密“原值永不写盘”。
- 实现票必须在写盘前对 raw DOM 做 **URL 属性脱敏**：`src/href/action/formaction/style url(...)` 中 token-like query 值 → `<redacted>`；同时写 `raw/meta/dom-redactions.json` 计数，不写原值。
- 该修正是安全收口，不是新功能；不改变 A 类 raw 的其余语义。

### 2.3 采集器不改什么

- 不改时间线信封 `v/seq/kind/ts/recv/page`。
- 不改 F1–F7 冻结语义、`SIM_THRESHOLD`、稳定判据、脱敏四档。
- 不把计算样式/CSS 文本/图表 option/地图状态塞进 B 类包（这些由 sidecar 本地采集，避免 ADR-0005 的无限 policy 面）。
- 不把复刻运行时依赖注入采集器 `package.json`。
- 不默认开启任何新开关；默认产物与现行一致。

### 2.4 采集器改动的实现票

建议新开一张实现票（暂称 **#65**）：

> 采集器 additive：`raw/meta/assets.json` + `--also-dom-bundle`（DOM skeleton）+ raw DOM URL 脱敏

验收：

- `npm run typecheck` / `build` / `test` 全绿；
- 新增 assets.json 测试（非白名单类型、token 脱敏、上限、跨域）；
- 新增 DOM skeleton 测试（无文本/脚本/值/凭据、policy completeness、上限、多 frame）；
- `verify:evidence` / `verify:v1` 对新增证据面通过；
- 现有 frozen 语义与默认产物零变化（diff 仅新增文件/开关）。

### 2.5 Manifest / Schema / Policy 登记（实现票照此落）

**Manifest（additive）**：

```json
{
  "capture": {
    "assets": { "enabled": true, "path": "raw/meta/assets.json", "entries": 123, "truncated": false },
    "domBundle": { "enabled": true, "snapshots": 12, "frames": 18, "bytes": 345678, "truncated": false }
  },
  "organize": {
    "domSkeleton": { "enabled": true, "files": 18, "bytes": 345678, "truncated": false }
  }
}
```

**Schema CHANGELOG（建议文本）**：

> v0.1 追记（2026-10-20，复刻补采 additive，信封 `v` 维持 1）：新增 A 类 `raw/meta/assets.json`（`capture-assets/v1`，仅资源元数据，不含字节/头/Cookie）；新增 B 类 `analysis/evidence/dom/<snapId>/<frameRef>.json`（`dom-skeleton/v1`，仅 tag/id/class/role/type/rect/内联样式白名单/`data-v-*`，无文本/脚本/输入值/URL 凭据）；新增开关 `--also-dom-bundle`（默认关）。不改 F1–F7、时间线信封、稳定判据与四档脱敏；原始 HTML 仍只在 A 类 `--also-dom`。

**Policy（建议）**：

- `config/default-rules.json` 的 `declarativeBoundary` 新增 `artifactPolicies`：
  ```json
  { "id": "AP01", "selector": "path:/evidence/dom", "role": "STRUCTURAL", "action": "keep", "note": "dom-skeleton v1：无文本/值/脚本/凭据" }
  ```
- `v` 由 2 升为 **3**，`profile` 改为 `export-time-redaction/default-v3`，`meta.deviations` 登记本条；旧 keyRules/valueRules/fieldPolicies 语义不变。
- `tests/policy-completeness.test.ts` 必须把 `evidence/dom` 归入已声明；新增“删掉 AP01 后同一位置必须 UNCLASSIFIED”的反证。
- `verify:evidence` 把 `evidence/dom` 纳入可达性；`verify:v1` 对 `dom-skeleton` 做零明文扫描（文本/值/凭据应为 0）。

## 3. replica-probe sidecar

### 3.1 落位与技术

```text
tools/replica-probe/
├── package.json          # private；Node 20；Playwright 1.63.0
├── package-lock.json
├── tsconfig.json
├── src/
│   ├── cli.ts
│   ├── profile.ts        # profile 解析/锁检测/登录等待
│   ├── attach.ts         # persistent context + CDP viewport/screen
│   ├── capture/
│   │   ├── dom.ts
│   │   ├── styles.ts
│   │   ├── css.ts
│   │   ├── fonts.ts
│   │   ├── assets.ts
│   │   ├── canvas.ts
│   │   ├── echarts.ts
│   │   ├── map.ts
│   │   ├── vue-state.ts
│   │   └── shots.ts
│   ├── states.ts
│   ├── redact.ts
│   ├── manifest.ts
│   └── schema.ts
├── states/
│   └── jcyb.json
└── README.md
```

- 独立 npm 包；不共享采集器 `node_modules`；Playwright 版本与采集器一致（1.63.0）以复用浏览器缓存。
- 不 import 采集器 `src/**`；只读 `run-<id>/` 与 `profile/`。
- 输出到 `out/replica-kit/<runId>/`；`out/` 已 gitignored。
- 不写采集器 raw/analysis/bundle；不修改 target 页面业务数据。

### 3.2 CLI

```bash
node tools/replica-probe/dist/cli.js \
  --run-dir out/run-2026-10-20T...-abcd \
  --profile-dir profile/run-2026-10-20T...-abcd \
  --out out/replica-kit/run-2026-10-20T...-abcd \
  --browser chromium \
  --view design-1920=1920x1080@1 \
  --view compact-800=800x655@2 \
  --states tools/replica-probe/states/jcyb.json \
  --deep-state \
  --timeout 30000
```

- `--profile-dir` 解析顺序：
  1. 显式参数；
  2. `profile/<runId>`（采集器默认 per-run profile；run 结束后仍存在，下一次 run 启动时被清）；
  3. `profile/edge-shared`（`--edge-shared-profile` 持久 profile）；
  4. 失败 `PROFILE_NOT_FOUND`。
- 若 profile 被采集器占用（lock）：失败 `PROFILE_LOCKED`，**不等待、不重试**。
- 若无登录态：`--login` 打开 headed 页面，等待用户人工登录后回车；否则失败 `AUTH_REQUIRED`。
- `--deep-state` 默认开；`--no-deep-state` 关闭 P2 状态快照。
- `--states` 可选；默认 `states/jcyb.json`；`--no-states` 只采默认态。
- 退出码：`0` 成功（可有 degradations）；`2` 配置/profile 缺失；`3` 页面/iframe 未找到；`4` P0 全部失败；`5` 其他未处理异常。

### 3.3 补采深度

#### P0（必备）

- 壳 + 正文 iframe 的 **DOM**（本地完整 HTML，脱敏后）与 **DOM 骨架**（同 collector schema，便于对齐）。
- **计算样式**：可见节点子集（约 30 个属性），含 `::before/::after` 的 content/background/border。
- **CSS**：`document.styleSheets` 的 `cssRules` 序列化；`@font-face`、CSS 变量、`@media` 保留；跨域不可读登记 `error`。
- **字体**：`document.fonts` 的 family/weight/style/status；`@font-face` src。
- **资源**：`performance.getEntriesByType('resource')` + DOM `link/script/img/source/video` + CSS `url()`；按资源类型去重；字节可 fetch 的落 `assets/blobs/`。
- **截图**：1920×1080/DPR1 与 800×655/DPR2；壳+正文 composite、正文 iframe 区域裁切。
- **viewport/screen/freeze**：实际值、iframe bbox、滚动位置、动画相位。

#### P1（必备，best-effort）

- **ECharts option**：init hook（`window.echarts.init`）+ `getInstanceByDom` 兜底；每实例 `option`（本地）+ `optionShape`（数组折叠）；失败 `unavailable`。
- **Leaflet 状态**：map center/zoom/bounds、layer 列表（name/type/visible/urlTemplate/opacity/zIndex）、控件状态；`window.L` 不可用时从 DOM + 配置推断，标 `capturedVia:"dom"`。
- **地图配置**：`mapconfig.json`、`mapStyle_np.json`、GeoJSON/tile URL 模板；能 fetch 的落 `map/`，受限的只登记 URL/哈希。
- **Canvas**：每个 canvas 的 `toDataURL`（t=0/300/1000ms）；tainted 时 `status:"tainted"`，用截图裁切替代。

#### P2（必备，本地-only）

- **Vue/Pinia 浅快照**：`#app.__vue_app__`、`$pinia.state.value`、route/hash/query；深度 ≤4、数组 ≤5、字符串 ≤200；token-like 键/值脱敏；函数丢弃；**circular-safe**（WeakSet + 引用占位 `"<circular>"`）；不可序列化值标 `"<unserializable>"`。
- **只读状态走查**：按 `states/jcyb.json` 执行 click/scroll（不 fill/submit），每态采 DOM/样式/截图/charts/map；失败记录 `STATE_ACTION_FAILED`，继续。
- **组件/路由**：组件名、路由 hash、页面标题（脱敏）；不反编译 bundle。
- 若运行时不可访问：`status:"unavailable"`，不失败整体。

### 3.4 产物目录

```text
out/replica-kit/<runId>/
├── manifest.json              # replica-kit/v1：runId/pageIdentity/viewports/counts/degradations/hashes
├── link.json                  # 指向 run 的 analysis index / bundle manifest 哈希
├── viewport.json              # 实际 viewport/screen/DPR/iframe bbox/scroll
├── shell/
│   ├── dom.html               # 本地完整 DOM（脱敏后）
│   ├── dom-skeleton.json
│   ├── styles.json
│   ├── css.json
│   ├── css/                   # 序列化 CSS 文本（同源）
│   └── fonts.json
├── tea-info/
│   ├── dom.html
│   ├── dom-skeleton.json
│   ├── styles.json
│   ├── css.json
│   ├── css/
│   └── fonts.json
├── assets/
│   ├── index.json             # 元数据 + restricted 标记 + localPath
│   └── blobs/                 # 本地受限字节（gitignored；DO_NOT_COMMIT）
├── charts/
│   └── echarts.json
├── map/
│   ├── leaflet.json
│   ├── mapconfig.json
│   └── mapStyle_np.json
├── state/
│   ├── index.json
│   ├── deep.json              # Vue/Pinia 浅快照（本地-only）
│   └── <stateId>/
│       ├── dom-skeleton.json
│       ├── styles.json
│       ├── charts.json
│       └── shots/
├── shots/
│   ├── index.json
│   ├── regions.json
│   ├── masks.json
│   ├── freeze.json
│   ├── shell-1920x1080.png
│   ├── shell-800x655.png
│   ├── tea-info-1920x1080.png
│   └── tea-info-800x655.png
└── logs/
    └── probe.log
```

### 3.5 契约 schema

#### manifest.json

```json
{
  "schema": "replica-kit/v1",
  "runId": "run-...",
  "pageIdentity": { "shell": "/nanping/head/", "body": "/nanping/teaInfo/" },
  "captureMode": "profile-reuse",
  "profile": { "path": "<local>", "kind": "collector-run|edge-shared|dedicated" },
  "browser": { "name": "chromium|msedge", "version": "..." },
  "viewports": [
    { "id": "design-1920", "width": 1920, "height": 1080, "dpr": 1, "screen": { "width": 1920, "height": 1080 } },
    { "id": "compact-800", "width": 800, "height": 655, "dpr": 2, "screen": { "width": 800, "height": 655 } }
  ],
  "startedAt": "...",
  "finishedAt": "...",
  "counts": { "domNodes": 0, "cssRules": 0, "assets": 0, "echarts": 0, "mapLayers": 0, "states": 0, "shots": 0 },
  "degradations": [],
  "hashes": { "shell/dom.html": "sha256:...", "assets/index.json": "sha256:..." }
}
```

#### link.json

```json
{
  "schema": "replica-kit-link/v1",
  "runId": "run-...",
  "runDir": "<local>",
  "analysisIndexSha256": "...",
  "bundleManifestSha256": "...",
  "probeManifestSha256": "...",
  "pageIdentity": { "shell": "/nanping/head/", "body": "/nanping/teaInfo/" }
}
```

#### assets/index.json

```json
{
  "schema": "replica-assets/v1",
  "assets": [
    {
      "id": "a-0001",
      "url": "<sanitized>",
      "scope": "shell|tea-info|shared",
      "initiatorType": "img",
      "resourceType": "image",
      "mimeType": "image/png",
      "transferSize": 123,
      "decodedBodySize": 456,
      "sha256": "sha256:...",
      "status": "captured|metadata-only|blocked|error",
      "restricted": true,
      "localPath": "assets/blobs/a-0001.png",
      "reason": null
    }
  ],
  "counts": { "total": 0, "captured": 0, "metadataOnly": 0, "blocked": 0, "restricted": 0 },
  "truncated": false
}
```

#### styles.json

```json
{
  "schema": "replica-styles/v1",
  "scope": "shell|tea-info",
  "rootFontSize": 10,
  "properties": ["display", "position", "color", "background", "background-color", "background-image", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "border", "border-color", "border-radius", "box-shadow", "text-shadow", "opacity", "transform", "flex", "gap", "padding", "margin", "z-index", "overflow", "white-space", "box-sizing"],
  "nodes": [
    {
      "path": "body>div#app",
      "selector": "#app",
      "tag": "div",
      "id": "app",
      "classes": ["teaInfo"],
      "rect": [0, 0, 1920, 1080],
      "styles": { "display": "flex", "color": "rgb(255, 255, 255)" },
      "pseudo": { "::before": { "content": "none", "background-image": "..." } }
    }
  ],
  "truncated": false
}
```

#### css.json

```json
{
  "schema": "replica-css/v1",
  "scope": "shell",
  "sheets": [
    {
      "href": "<sanitized>",
      "media": "",
      "owner": "link|style",
      "readable": true,
      "ruleCount": 123,
      "file": "css/shell-001.css",
      "error": null
    }
  ],
  "unreadable": []
}
```

#### fonts.json

```json
{
  "schema": "replica-fonts/v1",
  "faces": [
    { "family": "PingFangSC", "weight": "400", "style": "normal", "status": "loaded", "src": ["<sanitized>"] }
  ],
  "loaded": ["PingFangSC"]
}
```

#### charts/echarts.json

```json
{
  "schema": "replica-echarts/v1",
  "instances": [
    {
      "id": "ec-1",
      "selector": "#chart-1",
      "width": 800,
      "height": 655,
      "capturedVia": "init-hook|getInstanceByDom|unavailable",
      "optionShape": { "series": [{ "type": "line", "name": "<str>" }], "xAxis": {}, "yAxis": {}, "legend": {} },
      "optionLocalOnly": true,
      "error": null
    }
  ]
}
```

#### map/leaflet.json

```json
{
  "schema": "replica-map/v1",
  "instances": [
    {
      "id": "map-1",
      "selector": ".leaflet-container",
      "center": [27.0, 118.0],
      "zoom": 7,
      "bounds": [[23.5, 115.8], [28.3, 120.9]],
      "capturedVia": "runtime|dom|unavailable",
      "layers": [
        { "name": "雷达", "type": "tile|geojson|canvas|image", "visible": false, "urlTemplate": "<sanitized>", "opacity": 1, "zIndex": 200 }
      ]
    }
  ],
  "config": { "mapconfig": "map/mapconfig.json", "mapStyle": "map/mapStyle_np.json" }
}
```

#### state/index.json

```json
{
  "schema": "replica-states/v1",
  "readOnly": true,
  "states": [
    {
      "id": "default",
      "label": "默认态",
      "status": "captured|failed|skipped",
      "actions": [],
      "doms": { "shell": "state/default/shell-dom-skeleton.json", "teaInfo": "state/default/tea-info-dom-skeleton.json" },
      "styles": { "shell": "state/default/shell-styles.json", "teaInfo": "state/default/tea-info-styles.json" },
      "charts": "state/default/charts.json",
      "shots": { "design-1920": "state/default/shots/1920x1080.png", "compact-800": "state/default/shots/800x655.png" }
    }
  ]
}
```

#### shots/index.json

```json
{
  "schema": "replica-shots/v1",
  "shots": [
    {
      "id": "tea-info-1920x1080",
      "scope": "shell|tea-info|composite",
      "viewport": "design-1920",
      "path": "shots/tea-info-1920x1080.png",
      "sha256": "sha256:...",
      "frozen": true,
      "masks": ["clock", "date", "weather-value", "chart-canvas", "map-dynamic"],
      "regions": ["body.tea-list", "body.weather", "body.map", "body.table"]
    }
  ]
}
```

### 3.6 命名与哈希

- 资源 id：`a-<4 hex>`（按首次出现稳定编号，不用原文件名）。
- 资源 blob 文件名：`a-0001.<ext>`；扩展名由 MIME/URL 推断，未知 `.bin`。
- CSS 文件：`css/<scope>-<3 digit>.css`。
- 状态目录：`state/<stateId>/`，`stateId` 为 `[a-z0-9-]+`。
- 截图：`<scope>-<viewportId>.png`；状态截图 `state/<stateId>/shots/<viewportId>.png`。
- 所有 JSON/文本 UTF-8；哈希 `sha256:<64 hex>`；`manifest.hashes` 覆盖所有产物（除自身）。
- `runId` 与页面身份必须出现在 `manifest.json` 与 `link.json`；禁止只靠目录名。
- 时间戳 ISO-8601 UTC；不写本地绝对路径到可外发字段（本地 `link.json` 可含，因不发布）。

### 3.7 状态走查配置

```json
{
  "schema": "replica-states-config/v1",
  "states": [
    { "id": "default", "label": "默认态", "actions": [] },
    { "id": "region-wuyishan", "label": "武夷山", "actions": [{ "type": "click", "scope": "tea-info", "target": { "text": "武夷山" } }] },
    { "id": "radar-on", "label": "雷达开", "actions": [{ "type": "click", "scope": "tea-info", "target": { "text": "雷达" } }] },
    { "id": "grid-rain", "label": "网格-累计降水", "actions": [
      { "type": "click", "scope": "tea-info", "target": { "text": "网格预报" } },
      { "type": "click", "scope": "tea-info", "target": { "text": "累计降水" } }
    ] },
    { "id": "terrain", "label": "地形图", "actions": [{ "type": "click", "scope": "tea-info", "target": { "text": "地形图" } }] },
    { "id": "legend", "label": "图例展开", "actions": [{ "type": "click", "scope": "tea-info", "target": { "text": "例" } }] },
    { "id": "table-right", "label": "逐小时表最右", "actions": [{ "type": "scroll", "scope": "tea-info", "target": { "selector": ".mel-scrollbar__wrap" }, "x": "max" }] }
  ]
}
```

- 只允许 `click` / `scroll`；禁止 `fill` / `press` / `submit` / 下载。
- 每个 state 从**重新加载后的默认态**开始（`reset: reload`），避免状态顺序耦合；登录态由持久 profile 保留。
- selector 解析必须记录候选数：`text` 精确匹配；候选 >1 时该 state 失败 `STATE_AMBIGUOUS`，**不猜第一个**。
- 每个 action 记录 `{type, target, candidateCount, status, durationMs, error}`。
- 状态失败继续下一个；不重试；若某 action 触发写操作（保存/提交/删除/退出），立即停止该 state 并记录 `STATE_WRITE_RISK`。
- 状态走查可能触发接口请求；不写入业务数据；不点击“保存/提交/删除/退出”。

### 3.8 脱敏规则

**URL**：

- query 键命中 `token|auth|session|signature|sign|key|ticket|code|credential|jwt` → 值替换 `<redacted>`；需要关联时 `sha256:<16>`。
- `hwUserToken` 一律 `<redacted>`（不保留指纹，避免会话关联）。
- `href/src/action/formaction` 与 CSS `url(...)` 同样处理。
- 不记录 Cookie/Authorization/Set-Cookie。

**DOM**：

- 本地 `dom.html`：移除 `<script>` 内容、`on*`、`value`、`srcdoc`；URL 属性脱敏；保留文本（本地-only，供复刻文案/结构参考），但**不进入 B 类包**。
- `dom-skeleton.json`：按 §2.2 规则，无文本/值/脚本/凭据。

**CSS**：

- 序列化规则；`url(...)` 脱敏；不执行/不求值。

**Assets**：

- `index.json` 只 URL/类型/尺寸/哈希/状态；`blobs/` 本地受限；不加 header/Cookie。
- `restricted:true` 的资源不得进入复刻构建产物或公网部署。
- **默认 `restricted:true`**：所有从目标站捕获的字节一律先视为受限，除非有明确的开源/自有授权证据。
- **契约与缓存分离**：`assets/index.json` 是交付契约（URL/类型/尺寸/哈希/status）；`assets/blobs/` 只是本地分析缓存，不随 `replica-kit` 外发、不进入复刻构建、不提交仓库。

**ECharts / Vue state**：

- `option` 与 `deep.json` 本地-only；`optionShape` 折叠数组、替换长字符串；token-like 键/值脱敏。
- 不导出到 `bundle/`；不提交仓库。

### 3.9 失败与降级

`status` 枚举：`captured | metadata-only | blocked | error | unavailable | skipped`。

`degradations[]` 条目：

```json
{ "code": "ECHARTS_UNAVAILABLE", "scope": "tea-info", "impact": "chart option 缺失；复刻仅能用截图+合成数据", "detail": "window.echarts not exposed" }
```

常见 code：

| code | 含义 | 复刻影响 |
|---|---|---|
| `PROFILE_NOT_FOUND` | 找不到 profile | 整体失败（退出码 2） |
| `PROFILE_LOCKED` | profile 被占用 | 整体失败（退出码 2）；等采集器退出后重跑 |
| `AUTH_REQUIRED` | 无登录态 | 整体失败（退出码 2）；用 `--login` |
| `PAGE_NOT_FOUND` | 壳页面未找到 | 整体失败（退出码 3） |
| `BODY_FRAME_NOT_FOUND` | 正文 iframe 未找到 | 壳层继续；正文标 unavailable |
| `CSS_UNREADABLE` | 跨域/安全限制 | 该样式表只留 href；用计算样式兜底 |
| `ASSET_BLOCKED` | 资源 403/CORS | 只登记 URL/状态；不重试 |
| `CANVAS_TAINTED` | canvas 污染 | 用截图裁切替代 |
| `ECHARTS_UNAVAILABLE` | 实例/option 不可得 | 用截图+DOM+数据；标降级 |
| `MAP_UNAVAILABLE` | Leaflet 实例不可得 | 用 DOM+配置推断；标降级 |
| `STATE_ACTION_FAILED` | 某状态动作失败 | 该状态 skipped；继续 |
| `DEEP_STATE_UNAVAILABLE` | Vue/Pinia 不可读 | deep.json 标 unavailable |
| `TRUNCATED` | 超出上限 | 记录 dropped 数 |

**不自动重试**；瞬时失败如实记录。整体退出码：P0 全失败 → 4；其他 → 0（带 degradations）。

**替代路径**：

| 缺失项 | 替代 | 登记 |
|---|---|---|
| `nav_bg.pag` / libpag | CSS 扫光 + 自绘静态 poster | `PAG_UNAVAILABLE`（不阻塞） |
| 天地图/蓝灰底图瓦片 | 不使用；本地用户提供 GeoJSON 代替 | `TILES_RESTRICTED` |
| `mapconfig.json` / `mapStyle_np.json` | 从 DOM/公开配置推断；复刻用 Leaflet 样式令牌 | `MAP_CONFIG_UNAVAILABLE` |
| ECharts option | 截图 + DOM + fixture 数据，手写 option | `ECHARTS_UNAVAILABLE` |
| 茶园照片 | CSS 渐变占位；不伪造照片 | `PHOTO_UNAVAILABLE` |
| CSS 全文 | 计算样式 + 公开 CSS 种子令牌 | `CSS_UNREADABLE` |
| 正文 iframe | 壳层继续；正文区域标降级 | `BODY_FRAME_NOT_FOUND` |

PAG/地图不可复用时，按 ADR-0007 直接走 CSS/SVG/本地 GeoJSON 降级，不引入受限原件或 libpag；降级在复刻 UI/报告中可见。

## 4. 复刻工程如何消费

`replica/evidence/pointer.json` 增加：

```json
{
  "schema": "replica-evidence-pointer/v1",
  "runId": "run-...",
  "analysis": { "path": "<local>", "indexSha256": "..." },
  "bundle": { "path": "<local>", "manifestSha256": "..." },
  "probe": { "path": "out/replica-kit/<runId>", "manifestSha256": "..." },
  "pageIdentity": { "shell": "/nanping/head/", "body": "/nanping/teaInfo/" },
  "capturedAt": "..."
}
```

映射：

| 复刻模块 | 消费 |
|---|---|
| `styles/tokens.*` | `styles.json` + `css.json` + `fonts.json`；人工归一为令牌 |
| 壳背景 | `map/*` + 本地 GeoJSON；`assets/index.json` 只作参考 |
| 茶园图片 | `assets/index.json` 中 `restricted` 图片；本地-only；缺失用渐变占位 |
| ECharts | `charts/echarts.json#optionShape` + fixture 数据 |
| Leaflet | `map/leaflet.json` + `mapconfig` + `mapStyle_np` |
| 状态/交互 | `state/index.json` + `state/<id>`；只读 |
| 视觉参考 | `shots/*` + `regions/masks/freeze` |
| DOM/class | `dom-skeleton.json`（collector）与 `dom.html`（local） |
| 逻辑补采 | `state/deep.json`（local-only，不直接进组件） |

- 复刻运行时**不依赖** `tools/replica-probe/`；probe 只是开发期工具。
- `assets/blobs/` 不进入构建；只允许人工确认后本地使用。
- 受限素材不进入 `replica/public/` 或 `dist/` 的公开部署。

## 5. 授权与边界

1. `replica-kit/` 默认**本地-only**，不进入采集器 `bundle/`、不提交仓库、不外发外部 AI。
2. `assets/blobs/` 内受限素材（PAG/字体/图标/背景/地图/照片）只登记 URL/尺寸/哈希；字节仅本地分析，不复刻分发。
3. 采集器 B 类包只新增 **DOM 骨架**（无文本/值/凭据），不新增原始 HTML/计算样式/图表数据。
4. 不改 ADR-0005 声明式边界；`domSkeleton` 作为 `STRUCTURAL` 的明确声明面，走 policy completeness 测试。
5. 不把复刻依赖注入采集器；`tools/replica-probe/` 独立 lockfile。
6. `hwUserToken` 在所有产物中 `<redacted>`；raw DOM 写盘前也必须脱敏。

## 6. 实现清单

### 采集器（#65 建议）

- [ ] `src/capture/assets.ts`：performance entries → `raw/meta/assets.json`；URL 脱敏、上限、跨域、finalize 接线。
- [ ] `src/capture/dom-skeleton.ts`：in-page 生成 skeleton；sanitizer（文本/脚本/值/URL/attrs）。
- [ ] `src/organize/evidence.ts`：`--also-dom-bundle` 时写 `analysis/evidence/dom/<snapId>/<frameRef>.json` + index。
- [ ] `src/organize/dom-skeleton-policy` 或 policy manifest：`domSkeleton` → `STRUCTURAL`。
- [ ] raw `--also-dom` URL 属性脱敏 + `dom-redactions.json`。
- [ ] schema CHANGELOG、manifest 统计、`verify:evidence` / `verify:v1` 接线。
- [ ] 测试：assets/dom skeleton/policy/上限/脱敏/可达性。

### sidecar（#66 建议）

- [ ] `tools/replica-probe/` 工程初始化（Node 20 + Playwright 1.63.0）。
- [ ] profile 解析/锁检测/`--login`。
- [ ] CDP viewport/screen 设置与恢复。
- [ ] P0：DOM/styles/CSS/fonts/assets/shots。
- [ ] P1：ECharts/Leaflet/mapconfig/canvas。
- [ ] P2：Vue/Pinia 浅快照 + states 走查。
- [ ] manifest/link/hashes/degradations。
- [ ] redaction 单测（token URL/DOM/CSS/option）。
- [ ] fixture 页面端到端（无真实站点）验证 schema。

## 7. 风险与未决

1. **profile 复用时机**：默认 per-run profile 在下一次采集 run 启动时被清；sidecar 必须在 run 结束后、下一次 run 前运行。文档与 CLI 必须明确提示；`--edge-shared-profile` 可避免。
2. **ECharts hook**：若 `echarts.init` 不在 `window`、实例不可枚举，option 只能 `unavailable`；复刻退化为截图+DOM+数据。
3. **Leaflet 实例**：`window.L` 不可得时只能从 DOM/配置推断；图层 URL 可能拿不到。
4. **Vue/Pinia 状态**：生产构建可能不暴露 `__vue_app__`/`$pinia`；P2 只能 best-effort。
5. **采集器 DOM skeleton 的 policy 工作量**：比 `assets.json` 大；若阻塞，可先交付 sidecar P0 解锁复刻，collector 票后补。
6. **raw DOM token**：现有 `--also-dom` 未脱敏；实现票必须先修，否则基线 run 可能把 `hwUserToken` 写进 raw。**这是 P0 安全项**。
7. **受限字节日志**：`assets/blobs/` 可能很大；需要配额（建议 200MB/run）与清理策略；不进 bundle。
8. **状态走查副作用**：只允许 click/scroll；仍可能触发请求；不点保存/提交/删除/退出。若某状态触发写操作，立即停止该状态并记录。
9. **跨域 iframe**：正文同源可读；若未来跨域，DOM/CSS 不可读，只能截图。
10. **采集器改动与 #54 的时序**：`assets.json`/DOM skeleton 实现票必须先于或并行 #54；否则基线 run 缺资源清单。sidecar 可在 #54 后单独补采。

## 8. HITL 记录

| 问题 | 用户选择 |
|---|---|
| 采集器改动 | 接受两项 additive |
| sidecar 落位 | `tools/replica-probe/` 独立包 |
| 登录态 | 复用采集器 profile |
| 补采深度 | P0 + P1 + P2 |
| 产物位置 | `out/replica-kit/<runId>/` |
| 受限素材 | 元数据 + 本地受限字节 |
| 失败策略 | 逐项记状态并继续 |
