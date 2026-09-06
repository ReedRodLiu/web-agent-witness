# 档案 Schema V0.1 草案（工单 04 · AFK prep 起草版）

> 状态：**草案，未定案**。本文件由工单 04 的起草子代理在 AFK prep 阶段产出，只做草案与资料整理；
> 所有开放点（编号 Q1…Qn）汇总于同目录《决策问题清单.md》，**必须由用户在会话中逐项拍板**后方可定稿。
>
> 一致性声明：除文末「与 NN 结论的差异」清单中显式标注处外，本草案继承 01/02/03 已定案结论，不另起炉灶。

## 0. 输入继承（已定案结论的快表）

| 来源 | 已定案结论（本草案的输入） |
|---|---|
| 01 操作捕获 | 操作事件流 = 注入式 DOM 监听；信封 `{v, sid, seq, ts, recv, kind, page{url,title?}, frameDepth?}`；12 个事件名（click/contextmenu、input、change、submit、focus、key、paste、nav、route、page-open、page-close）；值一律字符串/数值原语不嵌套富对象；F4 裸元素→`ctxText` 不占 name、F6 paste 记 `valueLen`、F7 匿名控件 `target.path` 定位、value 截断 4000（上限/脱敏粒度交 10）。内容字段以 01 表为基线，04 采纳修订。 |
| 02 网络 | Playwright 高层事件主通道 + 每页 raw CDP Network 增强；body 仅 xhr/fetch/eventsource 白名单、逐请求 10MB + 会话配额、`requestfinished` 后异步读盘加超时；WS 帧走 CDP `webSocket*`；NDJSON 追加写、行内 seq 全序、大 body 引用 `blobs/` 外置；SSE `eventSourceMessageReceived`。 |
| 03 视频 | `page.screencast` 主通道（1280×720 / quality 80 / VP8 WebM）；每 5 分钟 `stop()`→`start()` 分段落盘；viewport 截图由 06 触发、fullPage≥16384px 分块；视频只兜底不作为唯一来源。 |
| 开发计划 | 输出分 **A 类原始采集档案**（可追溯、不外发）与 **B 类 AI 分析版档案**（整理+脱敏+结构化、可外发）；"少打扰、少重复、尽量完整、原始证据可追溯、输出方便 AI 使用"。 |

---

## §1 Session 目录布局与命名（子问题 1）

### R1（推荐）：单 run 目录 + `raw/` 与 `analysis/` 双子目录，`manifest.json` 置于根

一次 Session = 一个以 **runId** 命名的目录。runId 建议格式 `run-<UTC yyyyMMdd-HHmmss>-<4位随机>`（例：`run-2026-09-03T153000-8f3a`），全局唯一、人类与机器均可读；后续 11 补漏会话是**新 runId 新目录**，合并发生在 organize 阶段（不在 capture 期互写）。

```text
out/                                     ← 输出根（可配置）
└── run-2026-09-03T153000-8f3a/          ← 一次 Session = 一个 runId 目录
    ├── manifest.json                    ★ 档案身份证：runId/起止时间/采集对象(目标URL)/
    │                                      工具链版本/各通道启停与降级/统计/previousRuns(预留)
    │
    ├── raw/                             A 类 · 原始采集档案（capture 阶段直写，未脱敏）
    │   ├── meta/
    │   │   └── clock.json               ★ 时钟校准样本（§3，organize 复核用）
    │   ├── timeline.ndjson              ★ 统一时间线主文件（seq 全序；见 §2；过大滚动分片）
    │   ├── blobs/                       大负载外置区（时间线行内只给 ref）
    │   │   ├── body/                    网络 body（02 白名单资源；body-<sha256 前8>.json/.bin）
    │   │   ├── shot/                    快照截图（snap-<id>-v.png 视口 / -full.jpg 长图）
    │   │   ├── struct/                  07 结构序列化（snap-<id>.json）
    │   │   └── video/                   screencast 分段（seg-00001.webm …）
    │   └── logs/                        （预留 §5.8 现场记录：console 等，格式待后续工单）
    │
    └── analysis/                        B 类 · AI 分析版档案（organize 派生：整理/去重/脱敏/结构化）
        ├── index.json                   ★ B 类唯一入口（09 细化内部；04 只冻结"入口 = index.json"）
        ├── pages/  flows/  apis/  coverage/ evidence/   ← 内部文件与格式由 09 定
        └── （外发时 B 类脱敏资源的存放由 10 定，本版不预判）
```

要点与理由：

- **A/B 分离准则**：A 类 = capture 阶段**边采边写**的原始事实，语义是"证据、未脱敏、绝不外发"；B 类 = organize 阶段**从 A 派生**的分析版，语义是"交付物、脱敏、可直接丢给外部 AI"。同 run 共存但互不读写，organize 只读 raw 写 analysis——与"采集与整理分离"（开发计划 §4.4）一致。
- **元数据单一落点 `manifest.json`（根）**：一次 Session 只有一个权威元数据（runId、时间、采集对象、工具链版本、通道策略与降级、统计），capture 开始时创建、结束时 finalize；避免"元数据散落各子目录"导致不一致。`raw/meta/clock.json` 是唯一例外——它是供 organize 复核的**校准数据**，语义不同于档案描述信息。
- **命名规范**：事件流一律 `*.ndjson`（追加写、逐行 JSON）；负载一律进 `blobs/` 用 `ref` 引用；不把 runId 塞进每个文件名（目录名已承载），行内用全局 `seq` 定位。
- **证据可追溯链**（开发计划 §15）：B 类各条目（页面/流程/接口）需能在 organize 时记录 `evidence → raw/timeline.ndjson 的 seq` 指针，因此 §2 要求 seq 全局唯一、append-only 不回收。

**备选 A1（多 run 累积仓库）**：`out/<平台名>/runs/<runId>…` + 跨 run 共享 `analysis/` 累积目录。适合"多次采集同一平台"的强归并需求，但把 11 的多 run 合并语义提前压进 V1 目录结构。
**备选 A2（manifest 下沉 raw）**：A 类自包含（raw/manifest.json），根只留 analysis。适合"A/B 物理分离打包"，但 capture 期想定位 run 元数据要多走一层。

> 开放点：Q1（目录形态）、Q2（runId 格式与文件命名风格）。

---

## §2 统一时间线主文件（子问题 2）

### R2（推荐）：操作 / 网络 / 快照 / 视频注册 / meta 汇入**一条统一时间线** `raw/timeline.ndjson`

**逻辑与物理都统一**：capture 期全部来源（注入事件、Playwright/CDP 事件、快照触发、screencast 分段）在 Node 主进程汇聚为**单一 writer 串行 append**，天然给出全局唯一 `seq`；除大负载外**每行内联完整内容**，不做指针跳转。

- 为什么统一进一条：08 的"操作→请求→页面变化"关联需要同一条可排序线；外部 AI 只读一个文件即得会话故事线；seq 全局唯一成为整个档案的可追溯锚点（§1）。
- 为什么正文单文件可行：V1 单会话 ≤ ~1h、人工操作事件量级为千、网络请求万级，每行 KB 内，主文件预计 ≤ 数十 MB，单文件可控。
- **大负载一律外置 blobs/（行内 `ref`）**：网络 body（02 已定）、截图、结构序列化、视频段。快照/视频在时间线里只落**注册行**（`snap.mark` / `video.seg`，含元数据与 ref），内容不进主文件——避免一行 MB 级、毁掉流式读取。
- **滚动分片**：主文件超过阈值（建议 128MB，候选）后滚动 `timeline-000001.ndjson → timeline-000002.ndjson…`，seq 跨片连续不重置；崩溃恢复=从最大片末尾续写，读取=按序号拼接后按 seq 重排即可（08 读取器职责）。
- **快照为何入线**：快照是"某时刻状态"，必须有时间锚点才能回答"用户看到什么时发生了什么"；但快照**内容**（截图+结构）永远是外置 blobs（03/07 格式），入线的只有 `snap.mark` 行（触发原因、why、byActionSeq、shot/struct 的 ref）。

### 统一信封（时间线每一行的公共骨架，v0.1 冻结）

| 字段 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `v` | int | ✓ | Schema 版本 = 1 |
| `seq` | int | ✓ | 会话内全局单调递增（单 writer 分配）；**可追溯锚点**，08/10/11 引用它 |
| `kind` | string | ✓ | 命名空间式 kind：`action.*` / `net.*` / `snap.*` / `video.*` / `meta.*` / `console.*`（见 kind 表） |
| `ts` | number | ✓ | epoch 毫秒（统一主时钟，§3）；各来源原始刻度放附加字段 `tCDP` / `tPerf`，不塞进 ts |
| `recv` | number | ✓ | Node 侧到达时刻（epoch ms）；仅监控/粗粒度兜底，**不参与精确对齐**（02 §5.3） |
| `page` | object | ✓ | `{url, title?}` 归属页面（url 为主 key） |
| `pageId` / `frameId` | string | 条件 | CDP/多标签层归属（02 §5；manifest 记 pageId→url 映射）；单标签可缺省 |
| `ref` | object | 负载行 | `{file, sha256?, size?, offset?, length?}` 指向 `raw/blobs/…`（见负载规则） |
| `run` | string | 追加 | 多 run 合并时标来源（**预留给 11**，本版不写） |

### kind 命名空间表（内容字段继承来源，只加前缀）

| 命名空间 | kind | 内容字段来源 | 定稿归属 |
|---|---|---|---|
| `action.*` | `action.click` `action.contextmenu` `action.input` `action.change` `action.submit` `action.focus` `action.key` `action.paste` `action.nav` `action.route` `action.page-open` `action.page-close` | **完全继承 01 表**（target/value/key/valueLen/ctxText/path…，值一律原语） | 01 已冻结 + 04 落名 |
| `net.*` | `net.request` `net.response` `net.body` `net.failed` `net.ws.open` `net.ws.frame` `net.ws.close` `net.sse.msg` | **完全继承 02 §6 字段草案**（requestId/status/sizes/timing/opcode…） | 02 已冻结 + 04 落名 |
| `snap.*` | `snap.mark` | 快照触发行：`snapshotId`、`why`、`byActionSeq?`、`shot{ref}`、`struct{ref}` | 内容字段由 **06** 定稿 |
| `video.*` | `video.seg` | 分段注册行：`seg`、`path`、`startMs`、`endMs`、`size` | 03 已定通道，注册行字段 04 本版定 |
| `meta.*` | `meta.session`（首行）`meta.clock` `meta.policy` `meta.seal`（末行：正常结束/崩溃 + 统计） | 02 §6 会话级记录 | 04 本版定，字段吸收 02 |
| `console.*` | （预留命名空间，本版可不开） | §5.8 现场记录 | 待后续工单 |

> 与 01 差异：01 交付的是**裸 kind**（`click`/`input`…），04 前缀化为 `action.*` 以在统一时间线里区分来源、避免裸 `nav` 与 `net.*` 混淆——内容字段一字不改，属"落名修订"，01 已授权 04 采纳修订。

### 负载规则（blobs 外置判据）

| 数据 | 判据（候选） | 去向 |
|---|---|---|
| 网络 body | 02 已定：白名单 + 配额；内联上限（建议 256KB）内可内联 `body` 字段，超限 `ref → blobs/body/` | body 独立 `net.body` 行，`for` 指向其 `net.request` 的 seq |
| 截图 / 结构 | 一律外置（01 value 截断 4000 属行内文本，不适用此规则） | `blobs/shot/` `blobs/struct/`，由 `snap.mark` 引 |
| 视频段 | 一律外置（.webm 已落盘） | `blobs/video/`，由 `video.seg` 引 |

### 一行 NDJSON 样例（正文节选，其余类推）

```jsonc
// meta.session —— 会话首行（AI 第一眼读它，含时钟与工具信息）
{"v":1,"seq":1,"kind":"meta.session","ts":1788416000000,"recv":1788416000000,
 "page":{"url":"about:blank"},"runId":"run-2026-09-03T153000-8f3a",
 "startedAt":1788416000000,"targetUrl":"https://example.biz/console","tool":{"playwright":"1.59.0","chromium":"140.0.7000.0","capture":"v0.1.0"}}

// action.click —— 01 语义化操作（信封 + 01 内容字段，页内时钟折算见 §3）
{"v":1,"seq":12,"kind":"action.click","ts":1788416103200,"recv":1788416103202,
 "page":{"url":"https://example.biz/console/rain","title":"雨情列表"},
 "tPerf":1234567.8,
 "target":{"tag":"a","name":"查询","href":"/api/rain?page=2","path":"a.menu-query"},"frameDepth":0}

// net.request —— 02 网络元数据（net.* 行带 CDP 原始刻度）
{"v":1,"seq":203,"kind":"net.request","ts":1788416124100,"recv":1788416124101,
 "page":{"url":"https://example.biz/console/rain"},"pageId":"p0","frameId":"F0",
 "tCDP":{"mono":1234567.89,"wall":1788416124.1},
 "requestId":"r9","url":"https://example.biz/api/rain?page=2","method":"GET",
 "resourceType":"xhr","initiator":{"type":"fetch"}}
```

> 文件组织形式的三方案对比（子问题 5 的横向依据）见 §5。

> 开放点：Q3（时间线形态，含滚动/内联阈值）、Q4（ts 形态）、Q5（kind 前缀化）。

---

## §3 统一时钟（子问题 3）

### 结论骨架：单一 **epoch 毫秒主轴** + 行内保留**各来源原始刻度** + `meta/clock.json` 存校准样本

存在三类钟，本版统一折算到 epoch ms 的 `ts`，同时原样保留原始刻度供 organize 复核（不损失精度）：

| 来源 | 原始刻度 | 折算到 epoch 的方法 | 行内保留字段 |
|---|---|---|---|
| 注入脚本 DOM 事件（01） | 页面 `performance.now()`（相对 page 的 timeOrigin） | `epoch = page.timeOrigin + perfNow`；page 的 timeOrigin 在 addInitScript 早期捕获一次，Node 侧首步 `evaluate` 同步校准样本 | `tPerf`（perfNow 原值） |
| CDP 网络/WS 事件（02） | CDP monotonic `timestamp`(s)；`requestWillBeSent.wallTime` 成对给 epoch | `epoch ≈ mono×1000 + offset`，offset 由 wallTime 与 mono 对齐逐请求采样、每 target 取中位数 | `tCDP.mono` / `tCDP.wall` |
| DOM/快照侧观察（06） | 页面 `performance.now()` | 同注入脚本：页面事件一律带 `tPerf` + page timeOrigin 折算 | `tPerf` |
| Node 事件到达（各通道兜底） | `Date.now()` | 已是 epoch | `recv`（只用监控，不用做精确 join） |

- **禁止**用 `recv`（Node 到达时刻）代替事件自带时钟做关联——02 §5 明确这是 ms 级带抖动的粗粒度值。
- 跨 frame：跨域 iframe 有独立 timeOrigin，需要带 `frameId` 区分归属；V1 以同源平台为主，风险低但字段已留（02 §5）。
- **`raw/meta/clock.json`（权威校准记录）**：每 page 一行 `{pageId, timeOrigin, syncedAt, nodeNow, perfNow, offsetSamples[]}` + 会话汇总 offset；organize（09）与消费方可据此**修正**历史行的 ts，而非重采。
- 首行 `meta.session` 内嵌精简校准快照（timeOrigin + 单次同步样本），供"只读 timeline.ndjson 也能粗对齐"的场景。

> 与 02 差异：02 字段草案把三种刻度并成 `ts:{epochMs, monoSec, wallMs}` 对象；本草案改为主 ts = 裸 epoch ms + 原始刻度平铺到 `tCDP`/`tPerf`——理由是主文件主体（操作/快照）并无 CDP 刻度，只有 `net.*`/`snap.*` 行才需要，平铺使 90% 行保持精简、AI 排序比对最直白。此为开放点 Q4。

> 开放点：Q4（ts 形态）、Q6（页面级校准是否作为 V1 必做项——与 CDP 增强会话捆绑实现的成本权衡）。

---

## §4 冻结边界与 Schema 落位（子问题 4）

### 本版（v0.1）冻结 —— 语义不可再改，只能 additive

> additive 规则：后续工单**允许**新增可选字段与新 kind、允许在 frozen kind 上挂内容字段；**禁止**删除/重定义本表字段的语义。任何追加须在本文件登记 CHANGELOG 并 bump `v`。

| # | 冻结项 | 理由（难改/多方引用） |
|---|---|---|
| F1 | 目录语义：A 类 `raw/`=未脱敏证据不外发 / B 类 `analysis/`=脱敏交付；runId 独立目录；`manifest.json` 在根 | 采集→整理→外发的整条管线与 09/10/11 均按其布局，后期调整牵一发动全身 |
| F2 | `timeline.ndjson` 行式契约：NDJSON / UTF-8 / append-only / seq 全序 / 首行 meta.session | 01/02 两路事件 + 后续 06/08 均写入；崩溃恢复与流式读取依赖 append-only |
| F3 | 信封字段 `v/seq/kind/ts/recv/page` 的语义与类型 | 每个 kind 的写入器与读取器都按它解析；08 关联、09 整理、11 覆盖共用 |
| F4 | `action.*` 全部 12 个 kind 的名称与内容字段（继承 01 定案 + 用户 F4/F6/F7 拍板） | 01 已实证、语义层注入代码（capture.js）已实现，rename 成本高 |
| F5 | `net.*` 通道策略语义：body 白名单（xhr/fetch/eventsource）、逐请求 10MB/会话配额、`requestfinished` 后异步读盘、`net.body.for→request` | 02 调研的防挂/防驱逐结论是采集可靠性的底线，改它可能重新引入挂起与 OOM |
| F6 | 时钟主轴 = epoch ms + 原始刻度随行保留 + `meta/clock.json` 权威 | 跨通道 join 的唯一共同坐标系；后期再改需全量重算 ts |
| F7 | 负载外置判据：单值可能 ≥1MB 的数据只允许 `blobs/` ref，不内联 | 保持主文件可流式读取；截图/结构/视频的格式本身不冻结（07） |

### 允许后续工单追加（在 frozen 骨架上挂字段 / 新 kind / 新内容）

| 工单 | 追加内容 | 落点 |
|---|---|---|
| 05 | `action.note`（手动业务备注）kind + 与快照绑定 | 新 kind（`action.*` 或独立 `note.*` 由 05 定），内容字段 05 出 |
| 06 | `snap.mark` 内容字段（why/稳定判据参数）、快照触发元数据 | 挂 `snap.*` kind，改 kind 表不碰信封 |
| 07 | `blobs/struct/` 内部文件格式 | blobs 文件格式，**不进时间线**（04 只冻结 ref 机制） |
| 08 | 关联落点：`net.request`/`action.*` 追加 `cause`/`effect` 候选标注字段，或独立关联表文件（由 08 定） | additive 字段 / 独立文件二选一，04 均允许 |
| 09 | B 类 `analysis/` 内部（pages/flows/apis/coverage 清单 + evidence 指针） | B 类布局由 09 细化，04 只冻结入口 = `analysis/index.json` |
| 10 | 脱敏：B 类导出形态、脱敏日志、`action.input.value` 的最终上限粒度（01 F7 遗留） | B 类产物 + 字段值策略，不动 A 类结构 |
| 11 | `run` 来源字段（多 run 合并）、跨 run 去重与覆盖报告 | 信封 `run?` 已预留（F3 未冻结它） |
| §5.8/12 | `console.*` 命名空间、缺口清单核对字段 | 新 kind + additive 字段 |

### Schema 文档在仓库的落位（建议，待用户拍板）

- **正文文档**：建议定稿后放 **`docs/schema-v0.1.md`**（与 `CONTEXT.md`、开发计划同级，最高可见性；map.md Destination 要求落地的"档案 Schema V0.1（数据契约）"即此文件）。备选：`docs/schema/v0.1/` 目录（拆分目录布局/时间线/时钟三文件）——目前文档体量尚小，单文件更易维护。
- 目录树样例与 NDJSON 样例作为正文附录内联，不单独建文件。
- 术语增补（domain-modeling 纪律）：草案涉及待定案新词 —— **runId / 时间线 timeline / 操作事件（action event）/ 负载外置 blobs + ref / 快照注册行 snap.mark**。其中 `时间线` 与 `blobs/ref` 为 glossary 尚无的新词；`操作事件` 拟与 01 术语 `操作事件流` 合并定案。定案后回写 `CONTEXT.md` glossary（本草案文末附候选词条表，待用户确认后由 domain-modeling 回写）。
- ADR：若用户在拍板中对某一条（如 ts 形态）改动较大、需要长期备忘，则落 `docs/adr/ADR-0001-data-contract.md`；否则正文文档即够，不强制 ADR。

> 开放点：Q7（落位）、Q8（术语回写清单确认）。

---

## §5 消费方可读性：时间线文件组织（子问题 5）

目标："最终要可直接丢给外部 AI"。对三种组织的对比与推荐：

| 维度 | S-a 单文件 | S-b 索引文件 + 分片明细 | S-c 分片目录（每通道独立） |
|---|---|---|---|
| AI 读取入口数 | 1（一条线读完） | 2+（先索引再跳明细） | 多（自行跨文件重组） |
| 多通道事件重组成本 | 零（天然全序） | 低（索引给序） | **高**（seq 分文件，需自行 interleave） |
| 单文件体积控制 | 靠滚动分片（seq 续号） | 优（索引永远小） | 优（各文件独立小） |
| 崩溃安全 | append-only + 续写 | 好（分片隔离） | 好（分片隔离） |
| 09 organize / 08 关联读取 | 单文件流式，最简 | 需两段读 | 需多文件并行 + 自排序 |
| "给 AI 一口气看懂" | **最好** | 可（需 AI 主动跟进索引） | 差（AI 需先拼时间线） |

### R5（推荐）：主单文件（S-a）+ blobs 外置 + 滚动分片 + 两层入口

1. **capture 层（A 类）**：AI/工具的第一入口是 `raw/timeline.ndjson`（一行一个事实、seq 全序、可流式）。主文件保持"KB 级/行"，MB 级负载全部 `ref` 外置（§2 负载规则），因此 AI 可**单文件线性读完整个会话故事**，按需用 `ref` 深挖。
2. **交付层（B 类）**：对外"直接丢给 AI"的**最小交付物 = `analysis/` 整目录**（入口 `analysis/index.json`：平台概览/页面清单/流程清单/接口表/覆盖报告 + 指向 raw 的 `evidence` seq）。外部 AI 默认只读 analysis；需要原始核查时才按证据指针回 raw 取对应 seq 行与 blobs。A 类不外发（脱敏边界由 10 裁定是否产出 A 的脱敏副本）。
3. **manifest.json 双重角色**：机器校验清单 + 人类/AI 的第一段"摘要说明"（runId、起止、目标、工具、降级、统计、该往哪读）。

> 备选 R5'：若用户预期"外部 AI 常常会收到一个不含 raw 的纯 B 包"，则 B 类应在 `index.json` 内嵌每个页面的证据摘要（而非只给 raw 指针）——这改变 B 类体积预算，由 09/10 拍板，04 只把两种消费形态摆给用户。

> 开放点：Q9（外发包形态：B-only vs B+脱敏 A）。

---

## 6. 与 NN 结论的差异（显式清单，供用户复核）

| # | 差异 | 理由 |
|---|---|---|
| D1（vs 01） | 信封去掉行内 `sid`；改为目录名 runId + 全局 seq 标识会话 | 统一时间线单文件后行内 sid 冗余；11 合并场景另加 `run` 字段（F3 未冻结） |
| D2（vs 01） | 裸 kind（`click`…）前缀化为 `action.*` | 统一时间线需区分 action/net/snap 来源；01 已授权 04 采纳修订，内容字段不改 |
| D3（vs 02） | 网络记录从"独立 network-*.ndjson"并入统一 `timeline.ndjson`（02 原文：NDJSON 时间线分片） | 单一 writer 全序 seq 是 08 关联与证据追溯的锚点；02 的 seq/配额/外置结构全部保留 |
| D4（vs 02） | `ts` 由对象 `{epochMs,monoSec,wallMs}` 改为裸 epoch ms + `tCDP`/`tPerf` 平铺 | 90% 行无 CDP 刻度，平铺让主文件精简直白（§3，开放点 Q4） |
| D5（vs 03） | `video.seg` 注册行进时间线（03 只定通道与分段，未定注册方式） | 时间线需要能回答"某时刻是否有连续视觉"；.webm 仍外置 blobs/video，不违反 03 |

## 7. CONTEXT.md glossary 候选新词（待回写，未定案）

| 候选词 | 建议释义 | 关联 |
|---|---|---|
| runId | 一次采集 Session 的唯一标识，也即档案根目录名 | 04 本草案定义 |
| 时间线 / timeline | capture 期所有记录（操作/网络/快照/视频注册/meta）按全局 seq 汇入的单一 NDJSON 事件流文件 | 04 定义；08 join 基础 |
| 负载外置 blobs / ref | 体积超限的内容（body/截图/结构/视频）不内联时间线，存 blobs 目录、行内仅给 ref | 02 起、04 落名 |
| 快照注册行 snap.mark | 时间线上代表"某次状态快照发生"的元数据行，内容外置 shot/struct | 06 细化 |
| 操作事件（action event） | 与 01"操作事件流"合并定案：一次用户操作在语义层的记录 | 01 已有"操作事件流"，建议合并 |

> 上述词条是否成立、释义是否准确，随用户拍板后由 domain-modeling 统一回写 CONTEXT.md。
