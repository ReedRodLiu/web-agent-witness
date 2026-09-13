# 档案 Schema V0.1（数据契约 · 定稿）

> 状态：**Accepted（定稿）** ｜ 来源：工单「04 档案 Schema 与统一时间线」 ｜ 定稿日期：2026-09-04
> 拍板记录：用户于 2026-09-03 经 ask-matt 规范授权，**全部采纳《决策问题清单》Q1–Q9 推荐项**，无逐项偏差。
> 变更规则：F1–F7 冻结项**语义不可改，只能 additive**；任何追加在本文件 CHANGELOG 登记并 bump `v`。
> 关联文件：`docs/adr/0001-data-contract.md`（ADR 备忘）；草案原文 `prototypes/04-archive-schema/schema-v0.1-draft.md`（primary source，保留未动）。

---

## 0. 定案记录（Q1–Q9）

| # | 决策点 | 定案结论 |
|---|---|---|
| Q1 | Session 目录形态 | 每 run 独立目录 `run-<UTC时间>-<随机>`；内含 `raw/`（A 类原始未脱敏）+ `analysis/`（B 类脱敏）+ 根 `manifest.json`；补漏=新 run 新目录，合并语义交 09/11 |
| Q2 | runId 与文件命名 | runId=`run-<UTC紧凑>-<4hex>`（如 `run-2026-09-03T153000-8f3a`）；事件流一律 `*.ndjson`；负载入 `blobs/`；行内不重复 runId |
| Q3 | 时间线文件形态 | 操作/网络/快照/视频注册/meta 汇入**单条 `raw/timeline.ndjson`**（单 writer 全序 seq、大负载一律 blobs 外置、超 128MB 滚动续号） |
| Q4 | ts 字段形态 | 信封 `ts` = 裸 epoch 毫秒数字；原始刻度按需平铺 `tCDP{mono,wall}` / `tPerf`，不塞进 ts |
| Q5 | kind 命名空间 | 前缀化：`action.click` / `net.request` / `snap.mark` / `video.seg` / `meta.session` 等；内容字段完整继承 01/02，不改动 |
| Q6 | 页面级时钟校准 V1 必做 | 必做：每 page addInitScript 早捕 timeOrigin + Node 侧首步 evaluate 同步一次，样本写 `raw/meta/clock.json` |
| Q7 | Schema 正文落位 | 单文件 `docs/schema-v0.1.md`（本文件）；目录树/NDJSON 样例作为附录内联 |
| Q8 | CONTEXT.md 术语回写 | 回写 5 词：runId / 时间线 timeline / 负载外置 blobs+ref / 快照注册行 snap.mark / 操作事件（已执行） |
| Q9 | 对外交付包形态 | 最小交付物 = `analysis/` 整目录（入口 `analysis/index.json`，条目含指向 raw 的证据 seq）；A 类不外发（外发边界交 10） |

---

## 1. Session 目录布局与命名

一次 Session = 一个以 **runId** 命名的目录（Q1/Q2）：

```text
out/                                     ← 输出根（可配置）
└── run-2026-09-03T153000-8f3a/          ← 一次 Session = 一个 runId 目录
    ├── manifest.json                    ★ 档案身份证：runId/起止时间/采集对象(目标URL)/
    │                                      工具链版本/各通道启停与降级/统计/previousRuns(预留)
    │
    ├── raw/                             A 类 · 原始采集档案（capture 阶段直写，未脱敏，不外发）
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
        ├── pages/  flows/  endpoints/  correlation/  snapshots/  coverage/   ← 09 定案六清单
        ├── evidence/                   ← 14 定案：**可外发脱敏证据包**（ADR-0003 兑现；B 类自包含，
        │                                  evidence 双写：A 类 seq 内网溯源 + B 类可访问条目）
        │   └── （内部文件与格式由 14 定）
        └── redaction/                   ← 脱敏三件（10 定，additive）：rules.json（规则快照）/
                                           log.json（脱敏日志）/ review-checklist.md（截图视频人工复核清单）
```

要点与理由：

- **A/B 分离准则**：A 类 = capture 阶段**边采边写**的原始事实，语义是"证据、未脱敏、绝不外发"；B 类 = organize 阶段**从 A 派生**的分析版，语义是"交付物、脱敏、可直接丢给外部 AI"。同 run 共存但互不读写，organize 只读 raw 写 analysis——与"采集与整理分离"（开发计划 §4.4）一致。
- **元数据单一落点 `manifest.json`（根）**：一次 Session 只有一个权威元数据（runId、时间、采集对象、工具链版本、通道策略与降级、统计），capture 开始时创建、结束时 finalize。`raw/meta/clock.json` 是唯一例外——它是供 organize 复核的**校准数据**，语义不同于档案描述信息。
- **命名规范**：事件流一律 `*.ndjson`（追加写、逐行 JSON）；负载一律进 `blobs/` 用 `ref` 引用；不把 runId 塞进每个文件名（目录名已承载），行内用全局 `seq` 定位。
- **证据可追溯链**（开发计划 §15）：B 类各条目（页面/流程/接口）需能在 organize 时记录 `evidence → raw/timeline.ndjson 的 seq` 指针，因此 §2 要求 seq 全局唯一、append-only 不回收。

> 评审过未采纳：A1（多 run 累积仓库 `out/<平台>/runs/` + 共享 analysis）——把 11 的多 run 合并语义提前压进 V1；A2（manifest 下沉 raw）——capture 期定位 run 元数据多走一层。

---

## 2. 统一时间线主文件

**逻辑与物理都统一**：capture 期全部来源（注入事件、Playwright/CDP 事件、快照触发、screencast 分段）在 Node 主进程汇聚为**单一 writer 串行 append**，天然给出全局唯一 `seq`；除大负载外**每行内联完整内容**，不做指针跳转。

- 为什么统一进一条：08 的"操作→请求→页面变化"关联需要同一条可排序线；外部 AI 只读一个文件即得会话故事线；seq 全局唯一成为整个档案的可追溯锚点（§1）。
- **大负载一律外置 blobs/（行内 `ref`）**：网络 body（02 已定）、截图、结构序列化、视频段。快照/视频在时间线里只落**注册行**（`snap.mark` / `video.seg`，含元数据与 ref），内容不进主文件——避免一行 MB 级、毁掉流式读取。
- **滚动分片**：主文件超 128MB 后滚动 `timeline-000001.ndjson → timeline-000002.ndjson…`，seq 跨片连续不重置；崩溃恢复=从最大片末尾续写，读取=按序号拼接后按 seq 重排（08 读取器职责）。
- **快照为何入线**：快照是"某时刻状态"，必须有时间锚点才能回答"用户看到什么时发生了什么"；快照**内容**（截图+结构）永远外置 blobs（03/07 格式），入线的只有 `snap.mark` 行（触发原因、why、byActionSeq、shot/struct 的 ref）。

### 统一信封（时间线每一行的公共骨架，v0.1 冻结 F3）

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
| `console.*` | （预留命名空间，原「本版可不开」已作废；**V1 已纳入，见 CHANGELOG 工单 16 追记**） | §5.8 现场记录 | 工单 16 定案 |

### 负载规则（blobs 外置判据）

| 数据 | 判据 | 去向 |
|---|---|---|
| 网络 body | 02 已定：白名单 + 配额；内联上限 256KB，超限 `ref → blobs/body/` | body 独立 `net.body` 行，`for` 指向其 `net.request` 的 seq |
| 截图 / 结构 | 一律外置（01 value 截断 4000 属行内文本，不适用此规则） | `blobs/shot/` `blobs/struct/`，由 `snap.mark` 引 |
| 视频段 | 一律外置（.webm 已落盘） | `blobs/video/`，由 `video.seg` 引 |

### 一行 NDJSON 样例（正文节选，其余类推）

```jsonc
// meta.session —— 会话首行（AI 第一眼读它，含时钟与工具信息）
// runId：目录名即 run-<UTC>-<4hex>；本行是唯一允许内联 runId 的行（其余行不重复，用全局 seq 定位）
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

---

## 3. 统一时钟

单一 **epoch 毫秒主轴** + 行内保留**各来源原始刻度** + `meta/clock.json` 存校准样本（Q4/Q6）。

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

---

## 4. 冻结边界与追加通道

### 本版（v0.1）冻结 —— 语义不可再改，只能 additive

> additive 规则：后续工单**允许**新增可选字段与新 kind、允许在 frozen kind 上挂内容字段；**禁止**删除/重定义本表字段的语义。任何追加须在本文件登记 CHANGELOG 并 bump `v`。

| # | 冻结项 | 理由（难改/多方引用） |
|---|---|---|
| F1 | 目录语义：A 类 `raw/`=未脱敏证据不外发 / B 类 `analysis/`=脱敏交付；runId 独立目录；`manifest.json` 在根 | 采集→整理→外发的整条管线与 09/10/11 均按其布局，后期调整牵一发动全身 |
| F2 | `timeline.ndjson` 行式契约：NDJSON / UTF-8 / append-only / seq 全序 / 首行 meta.session | 01/02 两路事件 + 后续 06/08 均写入；崩溃恢复与流式读取依赖 append-only |
| F3 | 信封字段 `v/seq/kind/ts/recv/page` 的语义与类型 | 每个 kind 的写入器与读取器都按它解析；08 关联、09 整理、11 覆盖共用 |
| F4 | `action.*` 全部 12 个 kind 的名称与内容字段（继承 01 定案 + 用户 F4/F6/F7 拍板） | 01 已实证、语义层注入代码已实现，rename 成本高 |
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
| 13 | capture-time 高危秘密阻断：A 类**值形态**约定（指纹 / 占位 / 形态标签）与拦截点 | additive 值形态约定（不新 kind，收窄值语义；ADR-0002） |
| 14 | B 类证据包落点 + `evidence` 字段双写（A 类 seq 内网溯源 + B 类可访问条目） | additive 目录与字段（ADR-0003） |
| 15 | `download.*` 命名空间（下载行为与产出文件记录） | 新 kind（additive） |
| 16 | `console.*` / `storage.*` 命名空间（是否纳入 V1 由 16 实测定案） | 新 kind（additive），**V1 已纳入（见 CHANGELOG 工单 16 定案），原「本版仍不开」表述作废** |
| 17 | 多页面 / 多窗口 / 多 frame 归属字段与口径细化 | additive 字段与口径 |
| 18 | 降级原因码词表、体积与配额参数落 `manifest.json` | additive 字段 |
| 19 | `snap.mark.why` 结果态新取值 + 值指纹（若采用） | additive 字段 |
| §5.8/12 | `console.*` 命名空间、缺口清单核对字段 | 新 kind + additive 字段 |

---

## 5. 消费方可读性（组织对比与最小交付物）

目标："最终要可直接丢给外部 AI"。评审过的三种组织：

| 维度 | S-a 单文件 | S-b 索引文件 + 分片明细 | S-c 分片目录（每通道独立） |
|---|---|---|---|
| AI 读取入口数 | 1（一条线读完） | 2+（先索引再跳明细） | 多（自行跨文件重组） |
| 多通道事件重组成本 | 零（天然全序） | 低（索引给序） | **高**（seq 分文件，需自行 interleave） |
| 单文件体积控制 | 靠滚动分片（seq 续号） | 优（索引永远小） | 优（各文件独立小） |
| 崩溃安全 | append-only + 续写 | 好（分片隔离） | 好（分片隔离） |
| 09 organize / 08 关联读取 | 单文件流式，最简 | 需两段读 | 需多文件并行 + 自排序 |
| "给 AI 一口气看懂" | **最好** | 可（需 AI 主动跟进索引） | 差（AI 需先拼时间线） |

**定案（Q3 + Q9）——两层入口，A/B 分离交付**：

1. **capture 层（A 类）**：AI/工具的第一入口是 `raw/timeline.ndjson`（一行一个事实、seq 全序、可流式）。主文件保持"KB 级/行"，MB 级负载全部 `ref` 外置（§2 负载规则），AI 可**单文件线性读完整个会话故事**，按需用 `ref` 深挖。
2. **交付层（B 类）**：对外"直接丢给 AI"的**最小交付物 = `analysis/` 整目录**（入口 `analysis/index.json`：平台概览/页面清单/流程清单/接口表/覆盖报告 + 指向 raw 的 `evidence` seq）。外部 AI 默认只读 analysis；需要原始核查时才按证据指针回 raw 取对应 seq 行与 blobs。A 类不外发（脱敏边界由 10 裁定是否产出 A 的脱敏副本）。
3. **manifest.json 双重角色**：机器校验清单 + 人类/AI 的第一段"摘要说明"（runId、起止、目标、工具、降级、统计、该往哪读）。

---

## 附录 A：与 01/02/03 结论的差异清单（已确认，属"落名/整合修订"）

| # | 差异 | 理由 |
|---|---|---|
| D1（vs 01） | 信封去掉行内 `sid`；改为目录名 runId + 全局 seq 标识会话 | 统一时间线单文件后行内 sid 冗余；11 合并场景另加 `run` 字段（F3 未冻结） |
| D2（vs 01） | 裸 kind（`click`…）前缀化为 `action.*` | 统一时间线需区分 action/net/snap 来源；01 已授权 04 采纳修订，内容字段不改 |
| D3（vs 02） | 网络记录从"独立 network-*.ndjson"并入统一 `timeline.ndjson` | 单一 writer 全序 seq 是 08 关联与证据追溯的锚点；02 的 seq/配额/外置结构全部保留 |
| D4（vs 02） | `ts` 由对象 `{epochMs,monoSec,wallMs}` 改为裸 epoch ms + `tCDP`/`tPerf` 平铺 | 90% 行无 CDP 刻度，平铺让主文件精简直白 |
| D5（vs 03） | `video.seg` 注册行进时间线（03 只定通道与分段，未定注册方式） | 时间线需要能回答"某时刻是否有连续视觉"；.webm 仍外置 blobs/video，不违反 03 |

## 附录 B：术语定案（已回写 CONTEXT.md glossary）

本版定案并回写 5 个术语：**runId / 时间线 timeline / 负载外置 blobs+ref / 快照注册行 snap.mark / 操作事件（与 01"操作事件流"合并）**。释义见 `CONTEXT.md` → 核心词汇（glossary）。

## CHANGELOG

- **v0.1（2026-09-04）**：首次定稿。工单 04 经 Q1–Q9 用户授权拍板后落定；F1–F7 冻结。
- **v0.1 追记（2026-09-06，工单 08 定案，additive）**：① `net.request` 新增 `byActionSeq`（capture 期到达序「最近操作」标注，非因果语义；因果关联全部由 organize/analysis 侧承载，布局归 09）；② 实现口径澄清：`net.response` 在 `requestfinished` 时落行并含完整 `timing{start, requestStart, responseStart, responseEnd}`（epoch ms）——`request` 事件时刻 `timing()` 不可得（startTime=−1 实证），02 §6「response 事件写 + timing 供 08 join」据此落实现口径，02 冻结语义不变；③ `snap.mark.byActionSeq`（06 先例）语义精确化为「最近操作标注」（见 CONTEXT.md glossary）。信封 `v` 维持 1（与 06/07 追记先例一致）。
- **v0.1 追记（2026-09-06，工单 09 定案，additive）**：**B 类 `analysis/` 内部布局定稿**（§1 目录树「内部文件与格式由 09 定」的兑现；入口 = `analysis/index.json` 冻结不变）：`index.json`（唯一入口：概览/统计/entries 指针/vocabulary/redaction 声明）+ `pages.json` / `flows.json` / `endpoints.json` / `correlation.json`（08 因果关联独立承载落点，候选因果分级词表）/ `snapshots.json`（跨时间身份分组 + slimmed 瘦身映射）/ `coverage.json`（覆盖报告：resultUnobserved / 灰区对 / 无归因接口 / 未归类页 / 已知盲区）；每条目带 `evidence`（raw/timeline.ndjson 的 seq 数组，Q9 契约）。B 类产物字段语义见 CONTEXT.md glossary（页面身份 / 快照瘦身 / 结果态缺失标注 / B 类六清单）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-06，工单 10 定案，additive）**：**B 类脱敏落点与声明定稿**（§1 目录树「外发时 B 类脱敏资源的存放由 10 定」的兑现）：① `analysis/redaction/` 三件——`rules.json`（本 run 实际生效规则集快照，必落盘）、`log.json`（脱敏日志，每条 `{medium, where, rule, action, valueFp}`，与 A 类原文 seq / B 类脱敏值三方对应，不含原值）、`review-checklist.md`（截图/视频外传前人工复核清单——截图/视频不做自动脱敏，用户裁定）；② `index.json.redaction` 声明字段精确化为 `{profile, rulesFile, log, mediaCoverage{textAuto[], manualReview[]}, stats}`；③ `action.input.value` 最终上限粒度定案（01 F7 / 04 预留闭环）：A 类维持 4000 截断 + 密码掩码 + 空值不落，B 类 organize 期对 input.value / submit.fields 全量过脱敏规则（具名控件键名规则、匿名控件值形态兜底）。脱敏发生在整理期 B 类侧，A 类 raw 不改动（F1 语义不变）；四档动作词表（drop/placeholder/hash/mask）见 CONTEXT.md glossary。信封 `v` 维持 1。
- **v0.1 追记（2026-09-06，Post-Wayfinder 审计 · ADR-0002，additive · 语义收窄）**：**A 类值形态收窄——高危秘密类目在 A 类也只落不可逆指纹**。① 定义两个不可混用的概念：**capture-time secret suppression**（采集期、写盘之前，高危秘密原值**永不写盘**，只落 `sha256:前8` 同值同指纹 + 形态标签）与 **export-time redaction**（10 已定案，整理期对全部敏感字段走四档动作，不变）；② 高危秘密类目 = 密码 / Authorization / Cookie / Set-Cookie / Session Secret / Token / API Key / 明确 Secret（含 JWT、Bearer、Access Key 等形态）；③ **F1 语义收窄**：A 类仍为「仅内网、不外发、原始事实」，但**不再保证任意值的原值都在**——高危秘密类目在 A 类中只以指纹存在；F1 的目录语义、外发边界、runId 独立性不变；④ **适用边界**：截图与视频**不适用** capture-time（无法在入口判定），沿用 10 的人工复核清单，落地形态为"命中标记 + 外传前人工复核"；⑤ 规则来源复用 10 的规则三件套，仅调用时机提前；capture 期覆盖 header 名 / URL query 键名 / 键名规则 / 高置信值形态，body 扫描深度与误伤率由工单 13 实测定案（允许据实测收窄范围，须回写 ADR-0002）。
- **v0.1 追记（2026-09-06，Post-Wayfinder 审计 · ADR-0003，additive · 兑现 §1 预留项）**：**B 类必须自包含，evidence 不得悬空**。① `analysis/` 在 09 六清单之外增加**证据包**落点（§1 目录树中预留的 `analysis/… evidence/` 正式兑现；目录组织与索引格式由工单 14 定案），六清单 → **七清单**；② `evidence` 字段**双写**：保留指向 A 类 `raw/timeline.ndjson` 的 seq（内网溯源）**且**必须指向 B 类证据包内可访问条目（外发必达），仅有前者视为不合格；③ `analysis/index.json` 增加 `selfContained` 声明与证据入口；④ 证据包内容为已脱敏副本（操作事件 / 网络请求与响应元数据 / 结构证据 / 页面截图 / 页面状态 / 网络 body 摘要 / 视频引用等），裁剪规则与体积上限由工单 14 实测定案；判据 = 「可访问、自洽、两跳以内读到」；⑤ 证据包内每个视觉（截图/视频）引用必须能在 `analysis/redaction/review-checklist.md` 中被定位。
- **v0.1 追记（2026-09-06，工单 11 定案，additive）**：**coverage.json 覆盖报告扩展定稿**（09「coverage 暴露」骨架的 additive 扩展，09 既有 stats/gaps/knownBlindSpots 不动）：① `discovery[]` 元素级发现条目——`{kind, zone, name, path, href, pageId, status: interacted|discovered-only, seenInSnaps[], interactions[]}`，run 内键 = (页面身份, 归一路径)，**name 不进键**（name 随状态可变，如徽标计数；仅作展示属性并按 10 脱敏）；② `reportView` 七类覆盖视图（§9：已访问菜单 / 发现未访问菜单 / 点击过按钮 / 出现未点击按钮 / 访问过页面（引用 pages.json）/ 打开过弹窗（引用 dialogOpen 身份组）/ 未探索业务入口）；③ `runs[]` 会话链——`{runId, role: base|gap-fill, gapFillFor?}`，多轮补漏在覆盖报告视图层合并（站点级 rollup：跨 run 键 = pagePath + 归一路径，证据保留全部 pageId/snaps/seq；五类转移 already-interacted / promoted-by-gap-fill / new-in-delta-and-interacted / new-in-delta-discovered-only / still-uncovered），原始档案不物理合并；④ **01/07 路径归一规则**（对齐前置，V1 实现侧统一，不改 01 F 语义与 07 冻结格式）：01 `action.target.path` 为「子先父后、` < ` 分隔、id 带 class」，07 `struct.path` 为「父先子后、`>` 分隔、tag#id 或 :nth」——对齐前统一为：倒序反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class 后缀；对齐链五级 = exact-path → ancestor-path（区域级点击归最近交互祖先）→ name 精确 → 末段 id 感知宽松 → 跨页 path+name 兜底，未命中如实记 unmatched（`element-not-in-any-snap` / `region-click-no-interactive-ancestor`）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-06，工单 13 定案，additive · A 类值形态约定）**：**capture-time 高危秘密阻断的 A 类值形态定稿**（§4 表中 13 行「A 类值形态约定」的兑现，ADR-0002 实测回写）：① **A 类值形态约定**：高危秘密类目在 A 类（`raw/timeline.ndjson`、`blobs/`）中只以 **`sha256:前8` 指纹 + 形态标签**存在——形态标签实测形态 `bearer:sha256:xxxxxxxx` / `cookie:sha256:xxxxxxxx` / `jwt` 等（让读档方认出「此处原为令牌」），同值同指纹（保跨请求/跨介质关联），密码类走 `<password>` 占位符；② **拦截点** = capture writer 三个写盘前（request 的 headers/url/postData、response 头、requestfinished 后 body 落盘前），不改浏览器实际请求（F5 通道语义不变）；③ **body 扫描上限 128KB**（工单 13 实测：全量扫描代价随体积近似线性，100KB≈0.37ms/请求；header/url 扫描 +0.03ms/请求量级），超限跳过全量扫描、已知高危 MIME 仍扫；④ 请求侧 Cookie 经 `context.cookies()` 补捕获（`request.headers()` 不暴露自动附加 Cookie）；⑤ 误伤 0/20（20 形似值实证，键名命中不算误伤）；⑥ 断言脚本形态 `assertNoPlaintextSecrets(rawDir)`（工单 22 复用，验收清单 §2.10 判据⑥ 的脚本载体）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-06，工单 14 定案，additive · B 类证据包落点定稿）**：**§1 目录树 `analysis/evidence/` 的内部布局与 evidence 双写字段定稿**（ADR-0003 判据「可访问、自洽、两跳以内读到」的实测兑现）：① **evidence/ 内部布局**（按类型分文件 + seq 索引）：`actions.ndjson`（操作事件行副本）/ `network.ndjson`（网络元数据行副本）/ `page-states.ndjson`（页面状态锚点行：why/important/截图与结构树引用）/ `structs/`（结构树副本）/ `screenshots/`（页身份代表 + important 全留）/ `body-digests.ndjson`（body 摘要，按需）/ `net-ws.ndjson`（WS 帧，按需）/ 视频段引用（形态预留）/ `index.json`（证据包入口：介质表 + 导航说明 + seqIndex）；② **evidence 双写字段**：六清单条目保留 `evidence:[seq]`（内网溯源）+ 新增 `evidencePack:["evidence/<file>#<seq>",…]`（外发必达，两跳内可读），correlation 条目加 `actionPack`/`reqPack`；③ **顶层 `index.json` 追加**：`selfContained:true` 声明 + `entries.evidence`（七清单兑现，六清单→七清单）+ `redaction.sourceNote`（来源诚实标注，禁止静默覆盖上游标注）；④ **体积**：默认档实测 7.15MB（97.7min 会话）、极限裁剪档 4.40MB，**整包软上限 50MB**（超出提示切裁剪档；真实 10 分钟会话样本到位后可再校准）；⑤ **脱敏一致性**：evidence 层全量过 10 规则 + 六清单 URL 类字段过 netUrl 通道 + 视觉引用全部可在 review-checklist.md 定位 + 诚实标注保留（不得覆盖上游「未脱敏」声明）；⑥ **断言脚本形态 `assertEvidenceReachable(analysisDir)`**（七类检查 A–G，工单 22 复用，验收清单 §2.10 判据⑦ 的脚本载体）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-08，工单 21 接线，additive · 不改冻结语义）**：**B 类 `index.json`（analysis/index.json 与 evidence/index.json）新增并列键 `rawCompletedAt`**。背景：`generatedAt` 在 21 接线层已被归一化为「原始记录的截止时刻」（由原始时间轴最大时间戳确定性推导，详见 21 `src/determinism.js`），其键名 `generatedAt` 易误读为「整理程序运行时刻」。采用 **additive** 修法——保留 `generatedAt`（确定性值，冻结语义不动），**并列新增** `rawCompletedAt` 取同一数值，键名直白表达语义；21 的 verify-report.json 一并写入 `rawCompletedAt`。本改动仅新增可选键、不改任何冻结字段语义，schema v0.1 契约不受影响。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 15 定案，additive · 新 kind）**：**`download.record` kind 定稿**（§4 表中 15 行「`download.*` 命名空间」的兑现，下载行为与产出文件记录）：① **kind**：`download.record`（单 kind + `state` 字段承载生命周期，信封继承 01 含 `seq`；A 类 raw 内网记录，B 类外发只留元数据）；② **内容字段**（必记 = `downloadId` / `url`（已 capture-time 阻断）/ `suggestedFilename`（A 类原值）+ `suggestedFilenameRedacted`（organize 期 10 掩码预览，外发用）/ `sourceType`（content-disposition / a-download-blob / form-submit / token-url）/ `state`（started/finished/canceled/failed/interrupted）/ `triggerSeq`（byActionSeq 到达序，非因果）/ `requestSeq`（blob 下载为 null）/ `size` / `sha256` / `magicBytes`（前 16 字节 hex）/ `textHeadSample`（文本类 ≤256B）/ `savedPath`（策略 B/C 时 ref 指向 `blobs/download/`）/ `error` / `stage`（browser/archival））；③ **文件保存策略**（用户拍板）：A 校验和+嗅探默认（`sha256`+魔数+文本头采样，不存完整文件，无上限）/ B 完整落盘白名单（≤5MB 文本 csv/json/xml，会话聚合 ≤50MB 与 18 共用）/ C 采样截断兜底（≥50MB 存前 ≤1MB）；④ **下载请求网络形态**：有 `net.request`+`net.response`（status 200 带 Content-Disposition）但**无 `net.requestfinished`**（body 被浏览器导文件）——net 缺口为下载请求数（实测）；关联=url 相等配对 requestSeq、triggerSeq 指向最近 action；⑤ **脱敏联动**：下载 URL 鉴权参数走 ADR-0002 capture-time（原值 0 命中实测），文件名身份标识走 10 值规则 export-time 掩码；⑥ **外发默认**（用户拍板）：下载文件内容不进外发包（evidence 包），只留 `download.record` 元数据；≤5MB 非敏感文本白名单可外发（须过 10 规则 + 14 判据，V1 按需启用）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 19 定案，additive · 不改冻结语义）**：**结果态快照保护——capture 侧三层 additive 机制定稿**（§4 表中 19 行「snap.mark.why 结果态新取值 + 值指纹（若采用）」的兑现）：① `snap.mark.why` **新增取值 `after-response`**（白名单响应结束点挂"待观察"，页面稳定后经 no-change 前置门才建快照；additive 追加到 06 定案 why 清单，既有取值语义不变）；② **快照决策留痕新增值指纹维度**（additive 字段，随 keep/skip 决策落盘）：`valueFp`（表格/列表文本指纹）与 `valueChanged`/`vSim`（值变化标记/值相似度）——值指纹仅供 D1/D2 去重旁路判断与 09 M3 联动输入，**不参与结构去重外的拍照决策，不改 SIM_THRESHOLD=0.92 语义**；③ **submit-before 后宽限免 min-interval**：`SUBMIT_GRACE_MS=5000` 内临时免除 min-interval 压制（专修 F4 快返回，仅提交后窄窗口，不扩大普通限流范围）；④ **结果态兜底三件套**（additive 命名空间 `ADD.*`，在 06 kept 决策之后做二次压缩，不改 06 keep 决策）：`same-value`（相邻同值合并）/ `result-merge`（结果态短间隔合并 `RESULT_MIN_GAP_MS=1000`）/ `result-cap`（每分钟结果态上限 `RESULT_CAP_PER_MIN=15`，原型初值待 V1 标定）；⑤ **新快照行携带 `bySubmitSeq`**（08 byActionSeq 之外的 submit 到达序标注，additive）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 16 定案，additive · 新 kind，兑现 §4 表 16 行）**：**`console.*` 与 `storage.*` 命名空间定稿**（§4 表中 16 行「console.*/storage.* 是否纳入 V1 由 16 实测定案、本版仍不开」的兑现——现定案 **V1 纳入**）：① **`console.entry`**（主 kind，单条 console 事件）：字段 `level`（error/warn/log/info/debug/verbose/undefined）/ `text`（值形态兜底脱敏）/ `argsPreview`（序列化 ≤3 层、单值 ≤2KB）/ `url`+`location{line,col}` / `page` / `ts` / `seq`；**档位**（用户拍板）= error/warn 全留，log/info/debug 采样 + 会话总量配额 1–2MB（超则丢弃/降采样，配额记 manifest 降级码），单条 ≤4KB 截断；V1 只开 `page.on('console')` + `pageerror` 单通道（CDP Runtime/Log 与 page.on 高度重叠、双开≈体积翻倍，stackTrace 需要时补 Runtime 并去重）。② **`storage.snapshot`**（随快照采集，用户拍板 = 时点 ②随快照 + ③CDP）：字段 = 逐键 `{key, valueType, valueLen}`；**秘密键 capture 期只落 `sha256:前8` 指纹 / `<password>` 占位符**（13 联动，原值零明文断言）；**非秘密键不落值**（只记类型+长度，防 MB 级业务缓存撑爆档案）；`storage.cookies` 子行（CDP `Network.getCookies`：name/value(指纹)/domain/path/httpOnly/secure/sameSite/expires——HttpOnly 仅此通道可取）；③ 与 13 网络层 Cookie 拦截图的关系：双来源合并去重（V1 实现口径）。④ **13 引擎缺口登记**：storage 通道 password 键漏拦（KR10 jsonKey 靶向未进 storageKey 索引）已登 13 Comments——V1 实现期修复（KR10 加 storageKey 或 suppressStorage 兼查 jsonKey），22 的 raw 全量零明文扫描须覆盖 storage 通道复核。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 09 BLOCK-1 修复，additive · 不改冻结语义 · 信封 `v` 维持 1）**：**`console.entry` 的 `text`/`argsPreview` capture-time 值形态抑制落地（ADR-0002 拦截点②「console 的 text/argsPreview」）**：① **复用票 10 导出的同一 `fingerprint8`（同值同指纹）**，**不另造第二套规则引擎**——本票只补 console 通道这一处，完整规则集（ADR-0002 三层 OR：高置信值形态 + 高危头名 + URL/JSON/storage 键名）由**票 11 吸收/统一**；② **值形态识别最小集合**（ADR-0002 列举的高置信形态，本票落地）：私钥块 `-----BEGIN … PRIVATE KEY-----` / `Bearer <token>` / `AKIA…`（AWS Access Key）/ `JWT`（三段 base64url 点分）/ `key=value`（键名命中秘密键词表 password|passwd|pwd|secret|token|api_?key|access_?key|client_?secret|authorization|auth|private_?key）；③ **落盘形态与 storage 通道一致**：一般秘密 → `sha256:前8`，**密码类**(password/passwd/pwd) → `<password>` 占位符；④ `argsPreview` 递归抑制，并对「对象秘密键」做最小兜底（命中秘密键名的字符串值同样落占位符/指纹，覆盖 `console.log({password:'…'})` 形态）；⑤ **局限（如实登记，归票 11）**：无法识别「无键名的裸随机串」（如 `console.log('REALSECRET')` 的 argsPreview 字符串叶子，无 `key=value`/JWT/Bearer 等形态可锚定）；URL/JSON/storage 键名这一层的完整覆盖（如 `?token=` query、JSON 对象值的深度判定、header 名匹配）由票 11 统一处理——本票仅对 console 通道 `text` 与 `argsPreview` 做值形态兜底，不扩大通道间差异。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 18 定案，additive · 兑现 §4 表 18 行）**：**体积预算与降级原因码词表定稿**（§4 表中 18 行「降级原因码词表、体积与配额参数落 manifest.json」的兑现）：① **manifest 新增 `degrade[]` 数组**（每条 `{code, atSeq?, reason, recoveredAt?, action}`，命名空间 **`capture.degrade`**，14 码定稿——disk.low-water / video.seg-full / video.quota-exceeded / video.encoder-fail / body.cap-10mb（注：实测不可达、工程走 body.evicted）/ body.evicted / body.session-quota / snap.long-oversize / snap.viewport-oversize / struct.budget-hit / net.quota / console.quota / session.crash-recovered / session.seal-repaired）；② **拍板口径（用户 HITL）**：自动停/自动丢一律改「提醒 + 记 degrade 码 + 人工决策」；console.quota 沿用 16 拍板丢弃/降采样；struct.budget-hit 属 07 冻结机制；session.* 两码记录 21 事件于 degrade[]（不重写 21 的 capture.status/sealReason 字段值，additive 落点仅 degrade[]）；③ **体积与配额参数（用户拍板）**：视频单段 300MB（03 stop() 轮转）、视频会话 **2GiB 软上限**（弹提醒不强制停，可选 854×480 续录作 V1 选项）、body 会话配额 **200MB 软配额**（提醒不强制丢，02 悬空项回填）、长图单张提醒阈值 10MB（提醒不丢仍落盘）、**磁盘水位不做自动分级降级**（写满风险由 21 崩溃三道安全网兜底）、视口图提醒阈值 5MB（实测 P95 378KB 未触发）、net 元数据提醒阈值 50MB（不自动丢）；④ **启动档位（用户拍板）**：标准档（视频开 1280×720 q80 + 全通道 + body 200MB 提醒，30min≈227MB/2h≈909MB）与轻量档（视频关/长图关/body 50MB，30min≈3.6MB/2h≈14MB）；⑤ 实测量级登记：视口 png P50 65.4KB/P95 378KB、struct P50 8.4KB/P95 17KB、视频 ≈930kbps、body 可靠读取 ≤5MB（≥10MB inspector 逐出）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 17 定案，additive · 归属/门禁语义澄清）**：**多标签/多窗口/多 frame 归属与门禁定稿**（兑现「Not yet specified」多标签归属 + 05 buildFloatUi frame 门禁遗留）：① **归属语义澄清**（不改信封 page 字段，明确使用规则）：时间线行按 `page.url`+`pageId` 各行归属（多页并存实测 0 串页）；`page-open`/`page-close` 为多标签归属锚点（Node 侧监听，含 opener 关系记录）；**快照/截图只拍活动页**（用户拍板：后台页不拍不录，「全拍」为可选开关）——快照行的 page 指向触发页；② **popup 判别**（用户拍板）：`window.open` 业务弹窗 = 独立 page 生命周期（`page-open` + opener），页内模态 = `dialog.open`/`dialog.close`（06 语义）——两种 kind 不互误（实测 0）；③ **frame 门禁**（用户拍板）：采集悬浮控件（buildFloatUi）**只在顶层 frame 渲染**（`window!==window.top` return），事件监听保持全 frame 注入（01 语义不变）——iframe 内操作照常记录；④ **结束语义确认**（05 Q4 维持）：多标签「关最后窗（context close）才 seal」，中间窗只记 `page-close`；float-stop 路径「seal=末行」契约由 V1 finalizing 门禁覆盖（06 S1 先例）；⑤ **覆盖率口径补充**（11 联动，用户拍板）：多页并存时报告主视图 = 站点级全局合并、保留页面身份明细、采集工具 UI（`#ac-float` 等）一律排除；⑥ **additive 观察**：`context.addInitScript` 走隔离 world 可注入跨域 frame（实测捕获跨域 iframe 点击）——01 Answer「跨域 frame 注入失败」为 contentDocument 直读语境的保守表述，V1 以 17 观察为准（跨域注入覆盖 + CSP 严格站点视觉层兜底）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 20 定案，additive · 参数修订与可配置化）**：**三组参数校准与可配置化定稿**（兑现「待补样」参数包，含冻结值修订——MAX_WAIT_MS 修订见 **ADR-0004**）：① **MAX_WAIT_MS 默认 3000 → 8000**（首个被真实数据挑战成功的冻结值：55 run/319 snap 真实反例 max=7302ms + 形态靶场 longList/chunked 全命中 3000 截断提前拍照；探索区间 5000–8000，V1 长会话标定后 config 下调不需再 ADR；稳定判据机制不变只改上限值）；② **维持冻结（20 实测安全）**：QUIET_SIG_MS=800 / QUIET_ANY_MS=300 / MIN_INTERVAL_MS=2000 / PRE_MS=150 / POST_MS=1500 / TIME_ADJACENCY=300ms / IDENT_TH=0.92（审查口径修正：21 个跨关键词搜索对按 09 语义本应分离，0.92 正确；同页跨状态过分割 47% 缓解方向=合并启发式，非降阈）/ FLOW_GAP_MS=300000 / ENTER_NEAR_MS=10000 / STEP_ACTION_BACK_MS=60000；③ **manifest 新增 `params` 对象**（additive，审计/复算用）：三组 11 参数实际生效值 + `source`（default/override）+ `schemaVersion`——对应 `config/params.json`（V1 实现期落地，运行期可覆盖，不硬编码常量）；④ 待补样登记（V1）：>3s 慢接口压力、{hash} 真实命中、FLOW_* 真实多段长停顿、MAX_WAIT 长会话标定。信封 `v` 维持 1。

- **v0.1 追记（2026-09-09，工单 23 定案，additive · B 类 flows/coverage 语义扩展）**：**M3 `resultUnobserved` 判据反证输入与 `step.resultEvidence` 字段定稿**（09 M3 结果态缺失标注语义的 additive 扩展——19 修复后 capture 侧已能拍到结果态，本追记让 B 类侧判据消费 19 留下的证据，消除「值变身份不变」型更新的误报；F1–F7 与 09 冻结语义不变）：① **`flows.json` 步级字段语义扩展**：`step.resultUnobserved` 判定不再只依据「submit 后第一张 kept 快照身份是否变化」——当该快照身份未变（冻结判据命中缺口）时，新增**反证评估**：若本片段内提交后存在 19 机制拍到的结果态证据，则该步不报缺口；② **证据输入（additive，全部来自既有 `snap.mark` 行内嵌字段，无新 kind、无新文件）**：主证据 = `snap.result.bySubmitSeq === 本 submit.seq`（19 bySubmitSeq 字段，结果态锚点自归因，无窗全段搜索）；辅证据 = `snap.why ∈ {dom-change, after-response}` 且 `snap.valueFp.changed > 0`（上界 = 下一 submit.ts，绕开 submit-before 残差）；③ **新增可选字段 `step.resultEvidence`**（仅当反证命中时附加）：`{snapSeq, why, submitSeq, via: result-anchor|value-fp, bySubmitSeq?, valueChanged?}`——老数据（无证据字段）不产生该字段，`resultUnobserved` 行为与冻结版逐字节一致；④ **下游自动收敛**：`coverage.gaps.resultUnobserved` 与 `index.summary.flows.resultUnobserved` 由 `flows.flows` 派生（09 build-archive），随扩展自动更新，无需改 build-archive 语义；⑤ 回归口径登记：真没拍到（capture 侧确无结果态快照）时仍如实报缺口，19 index 自报的 `resultCovered` 不作判据（扩展只信时间线实际证据）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-12，V1 票 02 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**V1 崩溃安全网与统一时间线的可观察契约面登记**（本票未改任何冻结语义与字段——`raw/timeline.ndjson` 主文件名、信封 `v/seq/kind/ts/recv/page`、`meta.session`/`meta.seal` 既有字段、seq 全局单调、128MB 滚动阈值一律不动；仅补登记既有实现已产出、此前未逐项登记的 additive 契约面）：① **时间线主文件命名口径（回到本文件字面）**：主文件**恒为** `raw/timeline.ndjson`（Q3/F2 字面口径，§1 目录树与验收清单引用不变），**仅当超过 128MB 阈值滚动时**才依次续号 `timeline-000001.ndjson → timeline-000002.ndjson → …`，seq 跨片连续不重置；读取时 `timeline.ndjson` 视为第 1 片且**恒排最前**（与编号片并存时顺序确定）；向后兼容读取遗留的纯编号分片 run（票 01 之前/之中的产物，无 `timeline.ndjson`）。② **新 kind `meta.integrity`**：崩溃恢复留痕行（撕裂尾行被强杀截断、坏字节已原样隔离；仅读时间线的消费方也能看到），内容字段 `issue / detail / tornBytes / quarantine / quarantineBase / badJsonRows / repairedAt`；**写于补写 seal 之前**（seal = 末行契约不变）。③ **新文件（均在 `raw/meta/`）**：`integrity.json`（机器可读完整性摘要，organize 消费）、`torn-tail-<6位序号>.bin`（隔离的撕裂尾行原始字节，字节零丢失）、`.capture.lock`（活动采集锁，含 pid；采集启动写、正常 finalize 删）。④ **`meta.session.clock` 内嵌精简校准快照**：`{timeOrigin, syncedAt, nodeNow, perfNow, offsetMs}`；启动期被结束信号抢先导致首步校准缺席时为 `null`（见 ⑦）。⑤ **`manifest.capture.status ∈ {running, sealed, crash-recovered}`**：崩溃补封口的 run 记 `crash-recovered`（不与正常封存混为一谈）。⑥ **`meta.seal` 的崩溃/截断标注**：补封口 = `repaired:true / repairedAt / repairedBy / note`（注明「非采集进程原笔」）；启动期截断 = `degraded:true / note`（见 ⑦）。⑦ **启动期截断的如实标注**：结束信号在主页面首步时钟校准前抢先（关窗/回车/悬浮停止，三入口同路 finalize）时，**首行 `meta.session` 仍恒先于 `meta.seal` 落盘**（首行门保证，不出现「首行 = meta.seal」的坏档），`meta.session.clock` 为 `null`、`meta.seal` 带 `degraded:true` + `note`、`manifest.capture` 带 `bootPreempted:true / droppedAfterSeal:N`。⑧ **`quarantine` / `tornTail.fileRel` 的路径基准**：一律**相对 run 目录下的 `raw/`**，并以 `quarantineBase:"raw"` **显式声明**（时间线内 `meta.integrity` 行与 `raw/meta/integrity.json` 双落点）——工单 21 原型用「相对 run 目录」的写法，同名不同基准会误导消费方，故显式声明。⑨ **补封口范围收窄**：启动扫描**只对「本工具监管过的 run」**（残留 `.capture.lock` 或 `manifest.capture.status === 'running'`）补封口，不越权改写历史/原型档案；**不可恢复 run**（写了锁/manifest 但未写出任何时间线行）无可封口内容 → 只清理残留活动锁并把 `capture.status` 纠偏为 `crash-recovered`（不补 seal；扫描返回值只统计真正写入过 seal 的 run）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 03 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**操作捕获全通道与悬浮控件的可观察契约面登记**（本票未改任何冻结语义：§4 的 12 个 `action.*` kind 名与「完全继承 01 表」的口径、信封 `v/seq/kind/ts/recv/page`、seq 全局单调、128MB 滚动阈值一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面）：① **12 个 `action.*` 的内容字段（沿用 §4「完全继承 01 表」，仅把落在时间线上的字段名逐项登记）**：`click`/`contextmenu` 带 `target{tag,name?,role?,href?,ctrlType?,path}` 及可选 `clickCount`（`event.detail>1`）、`mods`（修饰键数组）、`ctxText`（匿名裸元素所在语义区域文字，`name` 缺席时的补录，F4 语义）；`input`/`change` 带 `target{...,value}`（`input.value` ≤4000 截断、密码类一律 `<password>`、空值不落）；`submit` 带 `target{tag:'FORM',name?,action?,path}` 与 `fields[]{name,type,value}`（≤40 条、单值 ≤80、密码字段 `<password>`、file 只记个数）；`focus`/`paste` 带 `target{...}`，其中 `paste` **只带 `valueLen`、不带任何内容字段**（F6）；`key` 带 `key`（纯修饰键不落、Ctrl/Meta 组合记 `Ctrl+<K>`/`Meta+<K>` 语义串、Escape 单列、输入区内 Enter 不重复）；`route` 无内容字段（新路由由信封 `page.url` 承载）；`nav`/`page-open`/`page-close` 由 Node 侧页面生命周期产生（带 `page`；`page-close` 的 `page.url` 为 `"(closed)"`）。② **页内注入行的字段 `frameDepth`**（number，顶层 frame=0、iframe 内=1…；与 §2 一行样例既有的 `frameDepth` 同口径，本票落地为真实产出）——**口径澄清（修正既有表述）**：`frameDepth` 只出现在**页内注入脚本产出的行**（`action.click`/`input`/`change`/`submit`/`focus`/`key`/`paste`/`contextmenu`/`route` 等由 `buildInjectScript` 注入页面后发出的行）；Node 侧页面生命周期行（`action.nav`/`action.page-open`/`action.page-close`）与 `meta.*` 行**不携带** `frameDepth`（Node 侧无 frame 概念，统一缺省不写）。故此处原为「信封追加字段」的写法不准确，更正为「页内注入行的字段」。③ **`action.note`（业务备注）内容字段 `note`**（string ≤2000；**无 `target`**，故不进「已交互」控件名单；复用 `action.*` 信封与全局 seq）——**provisional 登记**：§4 表「05 行」声明 `action.note` 的「内容字段 05 出」，本票按票 03 checklist① 先行落地（悬浮控件「添加备注」按钮），最终字段口径待票 05 与 HITL 确认，**不视为冻结**。④ **传输层可观察面**：`manifest.capture.transport{binding,fallback}`——`binding` = CDP `Runtime.addBinding` 主通道（`context.exposeBinding('__acSend')`）到达并被处理的记录数，`fallback` = 本地 fetch collector（127.0.0.1 随机端口 `/ac`）回退通道到达数；**本层只解决采集器自身事件出口**，对被采集页面的网络不做任何抓取（`net.*` 属票 04）。⑤ **降噪（可观察行为，01 F3/F5/F6 既有语义的落地）**：`isTrusted===false` 的事件一律不落；空值不落；修饰键处理见 ①。⑥ **悬浮控件（视觉层可观察契约）**：仅**顶层 frame** 渲染 1 个（全 frame 事件注入保留，iframe 内操作照常进时间线）；采集器自身 UI 的事件一律不进操作事件流；全部样式经 CSSOM 逐元素显式声明（`!important`），对比度实测 ≥4.5:1，且在 `style-src 'none'` 的 CSP 严格站点上仍生效。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 03 修复：shadow DOM 操作漏采/错误归属，additive · 不改冻结语义）**：**操作对象取值方向修正 + shadow DOM（Web Components）覆盖边界 + 已知局限登记**（本票未改任何冻结语义：§4 的 12 个 `action.*` kind 名与语义、信封 `v/seq/kind/ts/recv/page`、seq 全局单调、128MB 滚动阈值一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面与已知局限）：
  ① **`target.path` 口径方向（点名：方向修正，非单纯追加）**：实现落地为「**子先父后、` < ` 分隔、id 带 class**」（例：`button#submit < form#login < body`）；相对早期文档中曾出现的「父先子后 ` > ` 分隔」写法，**本票（票 03）实现时即改为**该方向（首轮提交 `53c8a04` 落地，本票随后的 shadow 修复提交未改动 `pathOf`），特此点名，便于审计。该方向对齐工单 11 追记（schema-v0.1.md:234「01 `action.target.path` 为子先父后、` < ` 分隔、id 带 class」）与 01 原型，故方向正确；但属对既有产出的不兼容修正，消费方升级时须注意旧档/旧解读可能用反方向。
  ② **`target.path` 唯一性边界（已知局限）**：元素带 `id` 时 path 只有 1 段、反转是恒等操作（无歧义）；但**无 id 的多同类兄弟**（真 run 的 `div.menu-item`、`li` 等）会产生**多段同名 path**，倒序反转后 `querySelector` 命中「第一个」而非被操作的那一个——path 在多同类兄弟时**不保证唯一**。唯一性由工单 11 的对齐链（`:nth-of-type(N)` → `:nth(N)` → id 段去 class 后缀）负责；**本票只保证「路径可解析、可倒序还原为祖先链」，不保证跨同类兄弟唯一**。
  ③ **PNA 局限（已知未验证项）**：公网 `https` 页面 → `127.0.0.1` 的 fetch 回退会被 Chromium **Private Network Access** 拦截，该场景下回退通道**不可用**；主通道（CDP binding）不受影响。登记为**已知未验证项**：消费方读 `transport.fallback:0` 时**不得**推断「回退可用但没必要」——可能恰是 PNA 拦截导致回退为 0；回退可用性判定须结合主通道与页面协议（http 内网站点回退正常，https 公网站点回退被 PNA 阻断）。
  ④ **`frameDepth` 口径修正**：见上一条（V1 票 03 接线）追记 ② 的更正——`frameDepth` 仅**页内注入行**携带，Node 侧 `action.nav`/`action.page-open`/`action.page-close` 与 `meta.*` 行**不带**（Node 侧无 frame 概念）。
  ⑤ **shadow DOM 覆盖边界（通用机制，不特判组件名/选择器）**：操作对象一律经 `event.composedPath()[0]`（光 DOM 下与 `e.target` 等价）取内层真实控件，解决 `retargeting` 导致 shadow 内点击被记成宿主、输入类事件丢失的问题。有两类事件**到不了 document**，故另以 `attachShadow` 补丁逐 shadow root 挂监听：(a) `composed:false` 事件（`submit`/`change`/`blur`）不跨 shadow 边界；(b) 实测 Chromium：焦点在同一 shadow root 内移动时 `focusin`（composed:true）也不冒泡到 document。两条监听用同一 `once()` 去重（document 捕获先于 shadow 捕获 → 同一 Event 只处理一次），`composed:true` 的 click/input/focus 仍恰好一条、**不重复计数**。
     - **已覆盖（open）**：页面经 `attachShadow({mode:'open'})` 创建的 open shadow root（含 `customElements` 构造期创建）；document-start 注入的补丁先于组件定义生效，故能 hook 住；该形态下 document / 外层视角 `composedPath()[0]` 已是内层控件，直接归因正确。
     - **已覆盖（closed；含对首版不实陈述的更正）**：**closed** shadow root（`attachShadow({mode:'closed'})`）的 `composed:true` 操作**归因正确**（本追记首版曾笼统写「已覆盖 open/closed」，经复核实测**与事实不符**，现更正并附修复与回归测试）。更正理由：closed 模式下 document / 外层视角的 `composedPath()` 被**截断到宿主**（连 `path[0]` 都是宿主，与 open 不同），故首版仅靠 `composedPath()[0]` 会把 closed 内 click/input/focus 等 **错误归属到宿主**。修复（通用机制，不特判）：`attachShadow` 补丁记下 `mode==='closed'` 的宿主（弱集合）；document / 外层监听遇「`composedPath()[0]` 是已知 closed 宿主」即**放弃归因**（不占去重名额），把归因权交给该 root **内部**的监听（那里 `composedPath()[0]` 才是内层控件）→ closed 内 `composed:true` 操作**恰好 1 条且归属内层控件**；若内层监听因故未生效，由延迟兜底**按宿主保底补记 1 条**（最坏按宿主归属，绝不静默丢失整条操作）。`composed:false`（`submit`/`change`/`blur`）本就不跨 closed 边界到 document，一直只由内层监听归因，本就正确。回归测试见 `tests/shadow-dom.test.ts`：closed 内**真实点击**断言 `target.tag` 为内层 `button`（非宿主 `x-closed`）、记录数恰好 1；另有一例断言「内层监听未挂上时按宿主保底补记恰好 1 条」（经变异测试确认为真断言，非恒真）。
     - **仍未覆盖（如实登记，非缺陷逃逸）**：① **声明式 shadow DOM**（HTML 内联 `<template shadowrootmode>`）——由解析器建根、不经过 `attachShadow`，补丁 hook 不到；② 注入前已存在、且非经 `attachShadow` 创建的旧 shadow root（极少见）；③ 嵌套 shadow（open 套 open）的多层 `retargeting` 由 `composedPath()[0]` 处理；**closed 套 closed 的嵌套本次未单独实测**，登记为**未验证项**（理论上「closed 宿主放弃归因 → 更内层 root 归因」链路同样适用，但未取证，不作保证）。上述未覆盖/未验证形态下的 shadow 内操作可能仍漏采或错误归属，属已知边界，待后续工单（若确需）补 declarative shadow DOM 支持。
  ⑥ **实现侧收口的可观察面（本票一并落地的 additive 字段，供审计与实证）**：`manifest.capture.sealReason` 新增可区分值 `float-stop-fallback`（兜底入口，与「真点悬浮按钮」的 `float-stop` 区分，A9 门禁薄弱面收口）；`manifest.capture.transport` 新增 `bindingStatus`（枚举 `ok`/`unavailable`/`not-attempted`，binding 安装失败如实降级为 fetch 回退并记录）；`manifest.capture` 新增 `droppedNoTimestamp`（无有效 `ts` 被丢弃的行数，与 `droppedAfterSeal` 同范式：计数 + 告警 + 落 manifest，不静默丢）；桥判定加固（`window.__acSend` 仅取启动时身份且发送时校验身份，宿主自造同名全局不再被误当桥、改走 fetch 回退，不静默全丢）。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 04 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**网络采集通道（`net.*`，含 WS/SSE 帧级）的可观察契约面登记**（本票未改任何冻结语义：`net.*` 8 个 kind 名与 F5 通道策略语义、信封 `v/seq/kind/ts/recv/page`、时钟主轴 F6、seq 全局单调、128MB 滚动阈值、10MB/5MB/200MB/128KB/256KB 等冻结配额一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面，并登记 2 处**待 HITL 裁定**的契约冲突）：
  ① **`net.request` 内容字段（additive 列名）**：`requestId`（本 run 内唯一的请求短 id，如 `r1`）、`url`、`method`、`resourceType`（Playwright 枚举）、`headers`（`request.headers()`，不含浏览器自动附加的 Cookie——请求侧 Cookie 补捕获归 13/ADR-0002）、`isNavigationRequest`、`byActionSeq`（**到达序「最近操作」标注，非因果**，08 定案；在**请求事件时刻**取样，落行延后不污染语义）、`pageId`、可选 `frameId`（来自 CDP `requestWillBeSent.frameId`）、可选 `cdpRequestId`、可选 `tCDP{mono,wall}`（CDP 原始刻度，见 ⑦）。
  ② **`net.response` 落行时机与内容字段**：**在 `requestfinished` 时落行**（08 additive 澄清口径，`request` 事件时刻 `timing()` 不可得），字段 `requestId`/`url`/`resourceType`/`status`/`statusText`/`headers`/`mimeType`/`fromServiceWorker`/`sizes{requestBody,requestHeaders,responseBody,responseHeaders}`/`timing{start,requestStart,responseStart,responseEnd}`（**全部为 epoch 毫秒**：`start` = Resource Timing `startTime`，其余三字段 = `startTime + 相对偏移`）/`byActionSeq`（**响应事件时刻**取样）/`pageId`，可选 `frameId`/`cdpRequestId`/`tCDP`/`fromDiskCache`（CDP）/`noRequestFinished:true`。
  ③ **`noRequestFinished:true`（additive 字段 + 落行兜底）**：只拿到 response、始终没有 `requestfinished` 的请求（**下载请求** / SSE 这类永不结束的流），由收尾 `flush()` 补落一行 `net.response` 并带该标注——兑换「白名单内每次交互都有 `net.request` + `net.response`」，同时作为「下载请求无 `requestfinished`」现象的**如实记录**（`download.record` 本体归票 10，本票不实现）。`manifest.capture.network.noRequestFinished` 计数同口径。
  ④ **`net.body` 内容字段**：`for` = 该请求的 `requestId`（**F5：`net.body.for→request`**；因启停窗口内 seq 尚未定序，故以请求短 id 承载，另并列 `forSeq` 给已定序的 `net.request` 行 seq）、`dir`（枚举 `request`/`response`，区分请求体与响应体）、`url`/`resourceType`/`requestId`、`truncated`、`reason`（`cap-10mb`/`evicted`）、`detail`（人可读原因）、`size{decoded,declared}`、`encoding`（`utf8`/`binary`）、`sha256`、`ref{file,sha256,size}`（**行内只留 ref，内容一律外置 `raw/blobs/body/`**，F7）、`mimeType`、`byActionSeq`。
  ⑤ **`net.failed` 内容字段**：`requestId`/`url`/`resourceType`/`errorText`（Playwright `failure().errorText`）/`hadResponse`（已拿到响应后才失败时为 true）/`source`（WS 帧级错误时为 `ws`）/`byActionSeq`。
  ⑥ **WS 帧级（`net.ws.open` / `net.ws.frame` / `net.ws.close`）走 CDP `webSocket*`**：字段 `cdpRequestId`、`wsUrl`、`direction`（`sent`/`received`，02 §6 草案名）、`opcode`、`size`、`truncated`、`payload{text}`（文本帧）或 `payload{base64}`（二进制帧，CDP 约定）、`handshakeStatus`（open 行，实测 101）；**`src` 标注**（本票取值 `ws` / `sse`，标注该行的**信号来源通道**）+ **`tsSrc` 标注**（取 `cdp-mono`，标注帧级时间戳来源；原型 08 先例字段名）——**帧级时间戳并列，不做 payload 语义关联**（不臆测推送含义，spec §B 不变量 7）；`net.ws.close` 如实只带关闭时刻（CDP 该事件不给 code/reason，需注入 patch 才可得，本票不做）。
  ⑦ **`tCDP{mono,wall}` 与 mono→epoch 折算口径**：`net.request` 的 `mono`/`wall` 取自 CDP `requestWillBeSent`（原始刻度）；`net.response` 取自 `responseReceived`（该事件无 `wallTime` → `wall` 由**本 target 的 offset 中位数**折算）；WS/SSE 帧只有 monotonic（`wall` 由握手样本 / 中位数折算）。offset 样本 = `wallTime×1000 − timestamp×1000`（逐请求采样，逐 target 取中位数），中位数与样本数落 `manifest.capture.network.cdpOffsetMedianMs`/`cdpOffsetSamples` 供复核；信封 `ts` 恒为 epoch 毫秒主轴（F6），**绝不用 `recv` 顶替**。实测折算偏差 ≤0.5ms（`tests/network-capture.test.ts` 判据⑦）。
  ⑧ **CDP 配对机制（实现细节，非契约）**：Playwright 高层事件与 raw CDP 事件走**两条独立 CDP 会话**，实测 Chromium 把 `requestWillBeSent` 晚于 Playwright `request` 事件投递，故实现采用**双向配对**（Playwright 先到则挂起，等 CDP 事件补全 `tCDP`/`frameId` 后落行；宽限 100ms 后如实落行并计入 `tCdpUnmatched`，**不伪造刻度**）；`net.request` 行在其 `net.response`/`net.failed` 行**之前**保序落盘。
  ⑨ **`manifest.degrade[]` 由 capture 侧落码（兑现 18 定案）**：本票登记三条网络相关降级码 `body.cap-10mb`（体积 > 逐请求上限 10MB）/ `body.evicted`（体积 > 可靠读取上界 5MB；或读取实际失败：inspector 逐出 / 超时）/ `body.session-quota`（会话累计 > 200MB **软配额**，`action:"notify-only"` **提醒不强制丢**）；每条 `{code, atSeq?, reason, action}`，**越界必同时落一条 `net.body` 截断行**（`truncated:true` + `reason`），不静默失败。测试注入点：环境变量 `AC_NET_LIMITS_JSON`（**冻结默认值不变**，仅测试用小阈值触发，同票 02 `maxFileBytes` 范式）。
  ⑩ **新增 `manifest.capture.network` 统计块（additive，只出事实）**：`request`/`response`/`failed`/`bodies`/`wsOpen`/`wsFrame`/`wsClose`/`sseMsg`/`bodiesBytes`/`sessionQuotaHit`/`noRequestFinished`/`bodyReadFailures`/`tCdpUnmatched`/`cdpAttachFailures`/`cdpOffsetMedianMs`/`cdpOffsetSamples`/`pages[{pageId,url}]`/`limits`/`whitelist`/`bodyWhitelist`；`manifest.capture.channels.network` 由 `false` 置 `true`。
  ⑪ **两处 additive 接缝（供票 11 统一阻断，本票不注册实现）**：`TimelineWriter.setBlobSanitizer(fn)`（ADR-0002 第 3 个拦截点「body 落盘前」——`ref` 行改不了 blob 字节，故大负载内容扫描必须在写盘前；实测「先改写再哈希」生效，见 `tests/network-body-policy.test.ts`）；`SessionBoot` 新增可选 `onRowWritten(input,row)` 回调（让 Node 侧知道缓冲行在补写时才定序的最终 `seq`，本票用于 `byActionSeq` 与 `net.body.forSeq`）。
  ⑫ **登记冲突（不自行裁定，报 HITL）**：**(a) body 白名单口径**——§4 表 F5 与 02 §4.2 定「body 白名单 = `xhr`/`fetch`/`eventsource`，`document` 只记元数据」，而 spec §2.3 写作「body 白名单 = `xhr`/`fetch`/`eventsource`/`document`」；本票按**权威顺序取 F5**（body 不含 `document`，`document` 仍记完整元数据），**未擅自扩大**，待 HITL 裁定（spec §6 V1 必修 8「`document` 型提交纳入评估」若需纳入须改 F5，属契约变更）。**(b) `src` 字段同名不同域**——CONTEXT.md glossary 的 `src` 是**分析侧**信号源分类（`single`/`multi:N`/`ws`/`other`，08 定案），本票在 capture 侧 `net.ws.*`/`net.sse.msg` 行用同名 `src` 标注**信号来源通道**（`ws`/`sse`）；两者同名不同域，已显式登记，若 HITL 判定需区分可改名（如 `chan`）。**(c) 未验证边界**：WS/SSE 只取得**本地靶场样本**（真实 Chromium 网络栈 + 真实 CDP 事件，但非真实公网站点），**不得声称已在真实 WS/SSE 站点验证**；`body.cap-10mb`/`body.evicted` 的真实大 body 逐出行为亦未实测（本票由注入阈值触发）。信封 `v` 维持 1。
- **v0.1 追记（2026-09-12，V1 票 05 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**快照触发、稳定判据与截图；手动保存与备注的可观察契约面登记**（本票未改任何冻结语义：`snap.mark` kind 名与 §4 表「内容字段由 06 定稿」的口径、§4 表 F1–F7、`action.*` 12 个 kind 名与语义、信封 `v/seq/kind/ts/recv/page`、时钟主轴 F6、seq 全局单调、128MB 滚动阈值、spec §7 冻结值总表 11 参数一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面）：
  ① **`snap.mark` 内容字段（06 定案的兑现，additive 列名）**：`snapshotId`（本 run 内递增短 id，形如 `snap-00001`；与截图文件编号同源，消除「±1 错位」）/ `why`（触发源：`nav` / `dom-change` / `submit-before` / `route` / `dialog-open` / `dialog-close` / `menu-open` / `menu-close` / `expand-open` / `expand-close` / `tab-switch` / `dropdown-change` / `edit-enter` / `edit-exit` / `manual-save`）/ `important`（`1` = 重要态，旁路结构相似度去重与 min-interval 限流）/ `stable{waitMs, quietSig, quietAny, longQuiet, netInflight, readyState}`（稳定判据读数：`waitMs` = 从候选建立到拍照的毫秒数；`quietSig`/`quietAny`/`longQuiet` = 距「上次显著变化 / 上次任意变化 / 上次长任务结束」的毫秒数，**状态 0 = 「从未发生」记 `null`**，06 S2 口径）/ `sim{score, threshold, decision, prevSeq}`（结构指纹相似度、阈值、决策 `keep` / `bypass-important` / `bypass-manual`、上一次 kept 快照的 seq）/ `shot.ref{file, sha256, size}`（视口截图外置指针；`file` 为**相对 `raw/`** 的 `blobs/shot/snap-<id>-v.png`，F7 外置判据）/ `routeInfo{type, from, to}`（仅 route 触发行；`type ∈ path|query`——path = 重要态、query 只记录、hash/same 不建快照）/ `byActionSeq`（到达序「最近操作」标注，非因果，08 先例）。**`snap.mark.struct` 本票为结构性接缝**：`struct-v0.1` 语义树（07 定案）序列化不在票 05 范围，行内如实写 `struct.ref = null` + `struct.pendingTicket = "06"`（不静默留空、不假装已填）。
  ② **`action.note`（业务备注）口径由 provisional 转定稿**（§4 表「05 行」声明「内容字段 05 出」的兑现）：内容字段 **`note`**（string，上限 **2000 字符**，超限截断并加省略号 `…`）；**保留换行**（业务备注常为多行：`\r\n`→`\n`、行内连续空白折叠为单空格、最多保留一个空行、去首尾空白）；**无 `target`**（非页面控件交互，不进「已交互」控件名单）；复用 `action.*` 信封与全局 seq，与操作流同线、可被后续关联。相对票 03 的 provisional 口径**唯一差异 = 换行不再被通用 `cap()` 折叠**（票 03 会把多行压成一行）。
  ③ **`manifest.params` 落盘（20 定案兑现）**：`{schemaVersion, source, file, fileLoaded, overrideApplied, snapshot{4}, attribution{3}, organize{4}, sources{<group>{<param>:"default"|"override"}}}`——三组 11 参数的实际生效值 + 逐参数来源 + schema 版本。内置默认 = spec §7 冻结值总表（含 ADR-0004 修订后的 `MAX_WAIT_MS=8000`）；`config/params.json` 与运行期覆盖（环境变量 `AC_PARAMS_JSON`，分组合并）只做加法，**非法值（非有限正数）/ 配置损坏一律回落冻结值**；`file` 只记相对路径 `config/params.json`（不含宿主绝对路径）。`SIM_THRESHOLD=0.92` **不属**这 11 个参数（06 冻结、代码内常量），只暴露内部构造注入点供测试。
  ④ **新文件 `raw/meta/snapshots.json`（快照决策留痕）**：`{schema, runId, purpose, params, simThreshold, decisions[], summary}`；`decisions` 每条 `{ts, page, why, important, decision, skipReason?, sim?, threshold?, prevSeq?, seq?, waited?, error?}`（`decision ∈ keep|keep-important|skip|fail`）——**被去重（`skipReason:"dup"`）与被限流（`skipReason:"min-interval"`）逐条留痕**，兑现「快照不因相似度高或来得太密而被悄悄吞掉」；与验收清单 §2.10 检查对象（`raw/meta/snapshots.json`）一致。
  ⑤ **`manifest.capture.snapshot` 统计块（additive，只出事实）**：`{kept, skipped, failed, shots, shotsBytes, oversize, inactiveSkipped, decisionsWritten, skipReasons{}, why{}, decisionsFile}`；`manifest.capture.channels.snapshot` 由 `false` 置 `true`（票 04 立的通道位）。
  ⑥ **降级码 `snap.viewport-oversize` 由 capture 侧落码（18 定案兑现）**：视口截图体积超 **5MB** 提醒阈值 → 记码 + 计数，**提醒不丢、文件仍落盘并被 `ref` 引用**（不复用外码表、不新增码，14 码冻结不变）。
  ⑦ **结构指纹算法（实现细节，非契约；阈值才是冻结值）**：token = 文档序多重集 `<depth>/<tag>[#id][.首个语义 class][@role][+aria-expanded]`——**不含文本内容**（06 去重是「结构相似度」去重；文本/值变化型更新的处理归 19 → V1 票 08 的值指纹），排除采集器自身 UI（`#ac-float` 子树）与 `script/style/noscript/template/head/meta/link/title`；相似度 = **Ruzicka 多重集 Jaccard**（`Σmin/Σmax`，同构 = 1.0）。算法不冻结，只要求「同构 → 1.0、差异越大越低」。
  ⑧ **本票不做（边界如实登记，防误读）**：`struct.ref`（07 定案语义树 / 票 06）不在本票；视频与长图（03/07）不在本票——本票**只做视口截图**；结果态保护（`after-response` 触发 / 值指纹 `valueFp` / `SUBMIT_GRACE_MS` / 限流兜底三件套 / `bySubmitSeq`，19 定案 → V1 票 08）不在本票——本票只落**基础四触发**与 `submit-before`。
  ⑨ **参数/机制的可配置化边界**：`QUIET_SIG_MS` / `QUIET_ANY_MS` / `MIN_INTERVAL_MS` / `MAX_WAIT_MS` 四项经 `config/params.json` 可配（默认值 = 冻结值，改默认须走 ADR）；`SIM_THRESHOLD`、`POLL_MS`、`NET_WAIT_CAP_MS`（网络在途等待上限）、`VIEWPORT_OVERSIZE_BYTES` 属代码内常量（**非** 11 参数），仅暴露内部构造注入点供测试，**不进入 manifest 契约的冻结语义**。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 06 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**结构序列化 `struct-v0.1`（含 legend 释义）的可观察契约面登记**（本票未改任何冻结语义：§4 表 06/07 两行「`snap.mark` 内容字段」「`blobs/struct/` 内部文件格式」的口径、F1–F7 冻结项、信封 `v/seq/kind/ts/recv/page`、seq 全局单调、128MB 滚动阈值、spec §7 冻结护栏（`maxNodes=1200` / `maxDepth=24` / 表格 3×6 / 列表前 5 / 单文本块 4000）一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面，并登记 1 处**须 HITL 复核的口径取舍**）：
  ① **`snap.mark.struct` 内容字段（票 05 留的接缝已填实，additive 列名）**：`ref{file,sha256,size}`（结构文件外置指针，`file` 为**相对 `raw/`** 的 `blobs/struct/snap-<id>.json`；票 05 的 `ref:null` + `pendingTicket:"06"` 占位形态**已不再产出**）/ `format`（恒 `"struct-v0.1"`）/ `budgetHit`（bool，读档方据此感知树被截断）/ `nodes`（实际落树节点数）/ `frames`（跨域 frame 独立树数）/ `landmarks`（地标数）/ `domRef{file,sha256,size}`（**仅 `--also-dom` 时**出现，指向 `blobs/dom/snap-<id>.html`）/ `error`（结构建立/写盘失败时**如实标注**，该快照仍保留截图与行，不静默、不假装已填）。结构序列化失败**不判该快照失败**，计入 `manifest.capture.snapshot.structFailed`。
  ② **结构文件（`raw/blobs/struct/snap-<id>.json`）内部形态（07 定案「blobs 文件格式不进时间线」，此处登记为可读契约面）**：顶层 `{format:"struct-v0.1", v:1, capturedAt, url, title, viewport{width,height}|null, guardrails{}, legend{}, tree, landmarks[], dialogOpen, frames[], meta}`；
     - `tree`：**以 body 为根**（`ref="e0"` / `path="body"` / `bbox`），`kids` **按文档序混排**文本块 `{t}` 与元素节点（相邻关系即数组顺序）；
     - 节点字段：`ref`（树内短 id e0/e1…）/ `path`（CSS 短路径，可 `querySelector` 回环）/ `bbox[x,y,w,h]`（视口坐标）/ `pathTrunc`（=1 表示极深 DOM 未达锚点、**不可**回环）/ `role` / `name`（可访问名，截断 `maxName=80`）/ `value`（控件值，截断 120）/ `options` / `level`（heading 级别）/ `count`（列表**总量**）/ `table{rows,cols,header,sample}`（`rows` = 表格行总数**含表头行**；`cols` = 首行列数；`header` ≤ 6 列；`sample` = 表体前 3 行 × 前 6 列）/ `kids`；
     - 特殊容器：同源 iframe → `sameOrigin:1` + `kids` 内嵌其文档语义树；跨域 iframe → `crossOrigin:1`（页内读不到属正常，节点**不带** `kids`）+ 由 Node 侧 `page.frames()` 独立成树放入顶层 `frames[]`，经节点上的 `frameRef` 双向关联；`frameUrl` = src 解析后的绝对 URL（srcdoc iframe 与父页相同，属正常）；canvas / svg → 降级标注 `w` / `h` / `fallback`（0/1）+ `note` 指向**同 snap 截图**（画布型页面语义近零为 V1 已接受上限）；
     - `frames[]` 元素：`{ref:"f<n>", url, parentUrl, crossOrigin:1, tree, meta}`（仅**跨域** frame；同源 frame 已在主树内嵌，不重复成树；枚举失败如实登记 `tree:null` + `meta.error`）；
     - `meta`：`{visited, nodes, textChars, hidden, budgetHit(0/1), budgetReason("nodes"|"depth"|null), overVisit(0/1)}`；
     - `guardrails`：本次实际生效的护栏数值（默认 = 冻结值；测试注入时更小，读档方据此判断截断阈值）；
     - **JSON 明文落盘，gzip 不默认启用**（07 定案）。
  ③ **`path` 方向口径（点名：与 `action.target.path` 相反）**：`struct.path` 为「**父先子后、`>` 分隔**」（段 = `tag` / `tag#id` / `tag:nth-of-type(N)`，可直接 `document.querySelector`），与票 03 落地的 `action.target.path`「子先父后、` < ` 分隔」**方向相反**——两者不可混用；工单 11 追记的对齐链（反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class）据此对读。信封 `v` 维持 1。
  ④ **新增对比件落点（`--also-dom` 仅对比开关，兑现 07 遗留 3「structAux 超出 04 目录树列举，须 CHANGELOG 登记」）**：`raw/blobs/dom/snap-<id>.html`（主文档 `documentElement.outerHTML`）。**默认不产出**（07 定案「语义树单留」，DOM 不默认落盘）；仅在传 `--also-dom` 时产出，且行内以 `struct.domRef` 引（F7 外置判据）。
  ⑤ **护栏与降级**：护栏为**代码内冻结常量**（`maxNodes 1200` / `maxDepth 24` / `maxName 80` / `maxAttrValue 120` / `maxTextPerNode 4000` / `maxTextTotal 4000` / `maxTableRows 3` / `maxTableCols 6` / `maxListItem 5` / `maxFrames 8` / `visitCap 6000`），**不进 `manifest.params`**（20 定案的 11 参数之外）；仅暴露内部构造注入点 env `AC_STRUCT_LIMITS_JSON`（**冻结默认值不变**，同票 04 `AC_NET_LIMITS_JSON` 范式），注入的偏离如实登记在 `raw/meta/snapshots.json` 的 `struct.limitOverrides`。触达预算 → 登记降级码 **`struct.budget-hit`**（18 定案 14 码之一，`action:"notify-only"`，**提醒不丢、树以截断形态落盘**）。
  ⑥ **`manifest.capture` 与决策留痕（additive，只出事实）**：`manifest.capture.channels.struct = true`；`manifest.capture.snapshot` 增 `{structs, structsBytes, structFailed, structBudgetHit, structFrames, structDomWritten, structDir:"raw/blobs/struct/"}`；`raw/meta/snapshots.json` 增 `struct{enabled, alsoDom, written, writtenBytes, failed, budgetHit, frames, domWritten, dir, limitOverrides}`。
  ⑦ **须 HITL 复核的口径取舍（不自行裁定）**：spec §7 冻结值总表 + 本票 checklist 均写「**单文本块 4000**」，而工单 07 Answer Q2 记「`maxTextPerNode=200` / `maxTextTotal=4000`」。本票按**权威顺序取 spec §7（冻结值总表）**，实现为 `maxTextPerNode=4000`、`maxTextTotal=4000`；若 HITL 判定应回到 07 的「单块 200 / 总量 4000」，改常量即可（属冻结值解释差异，非结构变更）。另：`canvas.fallback` 语义取「元素内是否有回退内容（HTML 回退文本**或**子元素）」（07 原型为「有子**元素**」），使「`<canvas>您的浏览器不支持</canvas>`」这类回退文本能被如实标注为 `1`。信封 `v` 维持 1。
  ⑧ **结构产物的 capture-time 秘密阻断（ADR-0002 对新增文本介质的落地，本票实测修复）**：结构树是 capture 侧**直写**的文本介质，绕开 `setRowSanitizer`；故其 **URL 型字段**（`url` / `frames[].url` / `frames[].parentUrl` / 节点 `href` / 节点 `frameUrl`）在**写盘前**经与时间线行**同一**鉴权参数阻断实现处理（键名命中 → `sha256:前8` 指纹；实现由组合根注入，票 10 最小实现，将由票 11 统一，**不新起规则引擎**）；**密码类控件** `value` 只落 `<password>` 占位符（有值才落、空值不落，与 `action.input` 同口径）。实测：结构产物全量字节扫 `?token=` / `?signature=` 原值命中 **0**（`tests/struct-serialization.test.ts` 判据⑩）。**已知边界**：`--also-dom` 的 DOM 对比件（默认关闭）不做 capture-time 阻断，属 A 类原始材料，脱敏归 export-time（票 10 文本介质规则）；若 HITL 要求，须走 10/13 的文本介质规则并回写 ADR-0002。
- **v0.1 追记（2026-09-12，V1 票 10 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**`download.record` 下载行为记录的可观察契约面登记**（本票未改任何冻结语义：`download.record` 的 kind 名与「单 kind + `state` 承载生命周期」口径、`sourceType` 四值、`state` 五值、`sha256`/`magicBytes`（前 16 字节 hex）/`textHeadSample`（≤256B）口径、spec §7 冻结阈值（≤5MB 白名单 / 会话 ≤50MB / ≥50MB 存 ≤1MB）、信封 `v/seq/kind/ts/recv/page`、seq 全局单调、128MB 滚动阈值一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面，并登记 1 处**须 HITL 裁定的口径收窄**）：
  ① **`download.record` 行的落盘形态（工单15 追记②「内容字段」的兑现）**：生命周期 = **同一 `downloadId` 的多条行**（`state` 承载：`started` → 终态 `finished`/`canceled`/`failed`/`interrupted`），**每一条生命周期行都带齐全部必记字段**（未知值如实写 `null`，不留空、不省略）：`downloadId` / `url` / `suggestedFilename` / `suggestedFilenameRedacted` / `sourceType` / `triggerSeq` / `requestSeq` / `size` / `sha256` / `magicBytes` / `textHeadSample` / `savedPath` / `error` / `stage`（+ `state` 本身）。additive 追加字段：`ext`（由 `suggestedFilename` 派生的扩展名，非法/含路径分隔符记 `null`）、`requestResourceType`、`contentDisposition`（响应头原文）、`follows`（终态行回指其 `started` 行 seq）、`savePolicy`（`full`/`sample`/`none`）、`saveReason`（人可读策略原因）、`truncated`（采样截断标记）、`sampleBytes`、`detail`（人可读补充，失败/可疑行）。**`savedPath` 的路径基准 = 相对 `raw/`**（如 `blobs/download-<sha8>.<ext>`），**绝不写宿主绝对路径**。
  ② **落盘文件命名（预置口径的落地，与票 04 body 同范式）**：策略 B/C 落盘走 `TimelineWriter.writeBlob`，文件名 `blobs/download-<sha256前8>.<ext>`（与票 04 实测产出的 `blobs/body-<sha8>.<ext>` 同一范式；§1 目录树写的 `blobs/body/`、`blobs/download/` 为**子目录示例**，实现落在 blobs 根、以 `ref.file` 承载定位，语义一致）。**落盘一律经同一写盘出口**，故 ADR-0002 的 blob 写盘前接缝（`setBlobSanitizer`）对下载内容同样生效。
  ③ **`manifest.capture.download` 统计块（additive，只出事实）**：`{records, started, finished, canceled, failed, interrupted, bySourceType{}, saved{full,sample,none}, savedBytes, fullSaveSkippedByQuota, suspectedWithoutEvent, listeners{page,context,duplicates}, limitations[], policy{whitelistMaxBytes, sessionQuotaBytes, largeThresholdBytes, sampleBytes, textWhitelist[], magicBytesLen, textHeadSampleBytes}}`；`listeners` = page 级 / context 级两处 `on('download')` 各自的到达数与去重掉的重复数（挂载实证：两处都可靠触发，同一 `Download` 对象按身份去重、绝不重复落行）；`manifest.capture.channels.download` 由 `false` 置 `true`（票 05 立的通道位）。
  ④ **`limitations[]`（真值声明，防「假装能抓」）**：如实声明「**「另存为」系统对话框无法捕获**」（Playwright 自动接管下载、不弹系统对话框；用户浏览器设为「每次都询问保存位置」时该下载不派发 download 事件）+ 样本来源边界（本地靶场，非真实公网业务站点）。
  ⑤ **下载请求的 `net.*` 形态（票 04 追记③的兑现与补强）**：下载请求（`Content-Disposition: attachment` 的**导航**请求）实测形态 = `net.request` + `net.response`（200）→ `net.failed(net::ERR_ABORTED)` → `download` 事件，**始终无 `requestfinished`**。本票补强两点：**(a)** 该 `net.response` 由网络通道在失败路径上如实补落并带 `noRequestFinished:true`（兑现「白名单内每次交互都有 request+response」）；**(b)** 该 `net.failed` **新增 additive 字段 `expectedDownload:true`**——已配对下载的 `ERR_ABORTED` 是预期行为，**不作为普通网络异常**（`manifest.capture.network.failed` 计数仍等于 `net.failed` 行数，另给 `manifest.capture.network.expectedDownload` 单列计数，故票 04「计数与行数一致」不变量不变）。
  ⑥ **`triggerSeq` / `requestSeq` 口径**：`triggerSeq` = 到达序「最近操作」标注（与 `byActionSeq` 同语义，**非因果**），在 `download` 事件时刻取样，回指最近一条 `action.*` 行；`requestSeq` 用 **URL 相等**与对应 `net.request` 行配对（`requestSeq < download.record.seq`），**blob 下载（`blob:` scheme，无网络请求）恒为 `null`**。
  ⑦ **「预期下载但无 download 事件」的可疑记录（additive 行为，非新 kind）**：响应带 `Content-Disposition: attachment` 的**导航**请求在宽限窗（`DOWNLOAD_CANDIDATE_GRACE_MS=1500`，代码内常量）内未派发 `download` 事件时，落一条 `state:"failed"`、`stage:"browser"`、`error:"no-download-event"`、`suspected:true` 的 `download.record` 行（`downloadId` 形如 `dl-suspected-<n>`）——兑现 checklist⑩「浏览器拦截无 download 事件」的如实记录。**触发面被收窄**（仅导航型 CD 响应；宽限窗、`suspected` 标记均显式可见），避免把「fetch 读取带 CD 的响应」误记为下载失败。
  ⑧ **capture-time 窄范围 URL 阻断（ADR-0002 拦截点①的最小实现，暂记，待票 11 吸收）**：下载 URL 的**鉴权类 query 参数值**（键名 `token`/`auth`/`authorization`/`signature`/`sign`/`secret`/`access_token`/`refresh_token`/`api_key`/`apikey`/`session`/`sessionid`/`sid`，仅按键名匹配、**幂等**）在 **writer 写盘前**改写为 `sha256:前8`（`?token=<原值>` → `?token=sha256%3Axxxxxxxx`，同值同指纹）；改写范围仅 **URL 型字段**三类：`url`、`page.url`、`target.href`（操作行记录的链接本身即下载 URL）。实测 raw 全量字节扫该 URL 鉴权参数原值 **命中 0**。**明确标注**：这是**范围极窄的最小实现**，将由**票 11** 的规则集吸收/统一（不构成第二套规则引擎、不覆盖 header/body）。
  ⑨ **须 HITL 裁定的口径收窄（不自行裁定）**：`suggestedFilenameRedacted` 在工单15 追记②中写明是「**organize 期 10 掩码预览**（外发用）」，而本票在 **capture 期**即落一个**预览值**（`previewRedactedFilename`，最小实现：仅手机号 `138****1234` 与 IPv4 `192.168.*.*` 两类形状）以保证必记字段齐备、字段语义可自洽。**若 HITL 判定该字段必须由 organize 期权威产出**（本票落 `null` + 由 15/16 回填），须改本票实现——属**口径待裁定**，暂按「capture 期预览、organize 期权威覆盖」登记。
  ⑩ **测试注入点（生产默认关闭，与 `AC_NET_LIMITS_JSON` 同范式）**：`AC_DOWNLOAD_LIMITS_JSON`（小阈值触发会话聚合/采样分支，**冻结默认值不变**）；`AC_DOWNLOAD_FAULT_JSON`（`{browserFailure, archivalFailure}`，驱动 `failed(stage=browser|archival)` 两条失败分支）。**已知未验证边界**：本环境真实 Chromium 把「服务端中途断开」一律报为 `canceled`，**未取到真实的「浏览器侧非 canceled 失败」样本**，故 `failed(stage=browser)` 由注入驱动（如实登记，不冒充靶场触发）；`failed(stage=archival)` 亦为注入。信封 `v` 维持 1。




- **v0.1 追记（2026-09-12，V1 票 07 接线，additive · 不改冻结语义 · 兑现 §4「任何追加须在本文件登记 CHANGELOG」）**：**视频与长图、体积预算与 `degrade[]` 的可观察契约面登记**（本票未改任何冻结语义：`video.seg` 的 kind 名与 §2 kind 表已冻结的 `seg`/`path`/`startMs`/`endMs`/`size` 字段、F1–F7、信封 `v/seq/kind/ts/recv/page`、seq 全局单调、128MB 滚动阈值、spec §7 冻结值（视频 1280×720 q80 / 单段 300MB / 会话 2GiB / 长图分块 16384px / 长图提醒 10MB / 轻量档 body 50MB）一律不动；仅补登记实现已产出、此前未逐项列名的 additive 契约面，并登记 2 处**缺口**与 1 处**须 HITL 复核的口径**）：
  ① **视频通道（03 定案兑现，additive 列名）**：主通道 = `page.screencast`（Playwright 自带 ffmpeg 编 WebM/VP8），**`stop()` 分段落盘**——每段 = 一次 `start() → stop()`，`stop()` 返回时 `.webm` 才写入 `raw/blobs/video/seg-000NN.webm`（实测：录制中该路径不存在，`stop()` 后出现且可解码、时长非零）。行内字段：`seg`（自 1 递增）/ `path`（**相对 `raw/`** 的 `blobs/video/seg-000NN.webm`）/ `startMs` / `endMs`（epoch ms）/ `size`（字节），`.webm` 一律外置，行内不含宿主绝对路径。
  ② **轮转与配额的语义落地（18 定案口径的实测实现，不改冻结值）**：因 screencast 产物**只在 `stop()` 时物化**，「单段达 300MB」无法在录制中途由文件大小观测——故轮转预算 = 用**已完成分段的实测码率**外推（`bytesPerMs = size / elapsed`，下一次轮转时刻 = `segMaxBytes / bytesPerMs`，下限 `minSegmentMs`）。分段收尾后若体积确已 ≥ 上限 → 记 `video.seg-full`（`action:"rotate"`，**提醒 + 记码 + 继续录**），并在下一段真正开始时置该条目的 `recoveredAt`；会话累计 ≥ 2GiB → 记 `video.quota-exceeded`（`action:"notify-only"`，**不强制停**，继续录制）；`start()`/`stop()` 抛错或落盘为空 → 记 `video.encoder-fail`（`action:"record-and-continue"`，**不自动停整个采集**）。
  ③ **`DegradeEntry.recoveredAt` 的落地**：`capture/degrade.ts` 新增 `recover(code, atMs)`（additive），把最后一次以该码登记条目的 `recoveredAt` 置为恢复时刻；未登记过该码则无操作。条目形状仍为 18 定案冻结的 `{code, atSeq?, reason, recoveredAt?, action}`。
  ④ **长图（fullPage）分块低频补拍（07 定案兑现，additive 字段）**：`snap.mark` 新增可选字段 **`longShot`**（仅当本次补拍发生）：`{chunkCount, chunks[{index, y, heightPx, ref{file,sha256,size}}], pageHeightPx, pageWidthPx, chunkPx, reminderBytes, oversize}`。分块阈值 `chunkPx` = 冻结 **16384**（§2.7「≥16384px 需分块」）→ 块数 = `ceil(pageHeightPx / chunkPx)`；落盘命名（§1 目录树 `-full.jpg` 口径）：单块 `blobs/shot/snap-<id>-full.jpg`、多块 `blobs/shot/snap-<id>-full-NN.jpg`；单块 ≥ 冻结提醒阈值 **10MB** → 记 `snap.long-oversize`（`action:"notify-only"`，**提醒不丢、仍落盘**并被行内 `ref` 引用）。实现口径：`page.screenshot({fullPage:true, clip:{x,y,width,height}, type:'jpeg'})`（实测 `fullPage` + 文档坐标 `clip` 可精确切块）。**触发面与低频**由实现内闸门保证、属代码内常量（非冻结值）：①**页面高度 ≥ `chunkPx`（16384）才补拍**——spec §2.7 的原话是「longPage（≥16384px）分块低频补拍，连续视觉由视频兜底」，故普通页面（< 16384px）由视口截图 + 视频覆盖，不额外落整页长图；②同一 page 两次补拍之间有最小间隔闸门（默认 30s）。
  ⑤ **启动档位的可观察面（18 定案④兑现）**：`manifest.capture.profile ∈ {standard, light}`；`manifest.capture.channels.video` / `channels.longShot` 由档位决定（标准档开、轻量档关）；轻量档的 body 会话软配额 = **50MB**（标准档 200MB，落 `manifest.capture.network.limits.sessionBodyQuotaBytes`）。档位只决定「哪些可选通道开 / body 配额多大」，不改其它通道语义。
  ⑥ **`manifest.capture.degradeDeclarations[]`（判据⑪：堵 Ticket 22 审查 S-3 的 N/A 逃逸口）**：可选通道（`video` / `longShot`）**必须**在 manifest 留显式声明，每条 `{channel, enabled, status, reason, evidence, action}`，`status ∈ {enabled-with-evidence, enabled-no-evidence, disabled-by-profile}`，`evidence` 为计数/目录（只出事实）。核验方据此判「有证据 / 有通道但无证据 / 按档位关闭」，**不得写 `N/A`**。本字段与 `degrade[]` 并列（`degrade[]` 只承载真实发生的降级事件；档位关闭是策略而非降级，故不占用 14 码）。
  ⑦ **`manifest.capture.video` / `manifest.capture.longShot` 统计块（additive，只出事实）**：`video{enabled, preset{width,height,quality}, limits, segments, segmentsBytes, rotations, segFull, quotaHit, quotaAtBytes, encoderFails, encoderBroken, measuredBytesPerMs, maxGapMs, spanMs, dir, lastError}`；`longShot{enabled, limits, shots, chunks, bytes, oversize, maxPageHeightPx, dir}`；`manifest.capture.snapshot` 增 `{longShots, longShotChunks, longShotBytes, longShotOversize}`；`raw/meta/snapshots.json` 增 `longShot{enabled, shots, chunks, bytes, oversize, dir}`。
  ⑧ **测试注入点（生产默认关闭，与 `AC_NET_LIMITS_JSON` / `AC_STRUCT_LIMITS_JSON` 同范式）**：`AC_VIDEO_LIMITS_JSON`（小阈值触发轮转/会话配额）、`AC_LONG_SHOT_LIMITS_JSON`（小阈值触发分块与提醒阈值）、`AC_VIDEO_FAULT_JSON`（`{encoderFail:true}` 驱动 `video.encoder-fail`，因真实环境难以确定性制造 screencast 启动失败）；档位入口 `--profile <standard|light>` / `AC_PROFILE`。**冻结默认值一律不变**，注入值如实回显在 `manifest.capture.video.limits` / `longShot.limits`。
  ⑨ **已知边界（如实登记，不得当作已验证）**：视频/长图样本全部来自本地靶场（真实 Chromium + 真实 Playwright screencast，但**非真实公网业务站点**）；`video.encoder-fail` 分支由注入驱动、未取到真实编码器失败样本；分块长图在**真实超长业务页**（含大量 DOM 节点 / 懒加载）上的表现未取证（本票靶场为低节点数超高文档，刻意让「分块」本身成为被断言对象）。**视频分段收尾设有界等待**（代码内常量 10s）：Playwright 的 screencast `stop`/`saveAs` 走 `kNoTimeout`，页面卡在未完成导航时可能长时间不返回；封口契约优先，超时即记 `video.encoder-fail` 并继续收尾（不静默）。
  ⑩ **登记的两处 14 码缺口（不自行发明码、不改冻结词表）**：`disk.low-water` **刻意不产出**（18 定案：磁盘水位不做自动分级降级，写满风险由崩溃安全网兜底）；`net.quota`（spec §2.12「net 元数据提醒 50MB」）**当前无产出方**——网络通道已落 `body.session-quota`（body 配额），但 net 元数据配额提醒未实现，如实登记为缺口，待后续票或 HITL 指派。信封 `v` 维持 1。

- **v0.1 追记（2026-09-12，V1 票 07 修复：轮转预算保守化、长图触发面、`net.quota` 产出方，additive · 不改冻结语义 · 信封 `v` 维持 1）**：**独立双轴审核 BLOCK 的收口**（本票未改任何冻结语义：视频 1280×720 q80 / 单段 300MB / 会话 2GiB / 长图分块 16384px / 长图提醒 10MB / 轻量档 body 50MB / net 元数据 50MB 一律不动；`video.seg` 的 kind 名与 `seg/path/startMs/endMs/size` 字段、14 码词表、F1–F7 一律不动）。本次改动与**如实登记的口径/后果**如下：
  ① **轮转预算保守化（BLOCK-1）**：`bytesPerMs` 由「取**上一段**实测码率」改为「取**历史最大值**」（`bytesPerMs = max(seed, 各段实测 size/elapsed)`），并给单段预算加**硬时间上限** `MAX_SEGMENT_BUDGET_MS = 60000`（代码内常量，非冻结值）。**如实补记超限后果（不粉饰）**：原「用上一段实测码率外推下一段时长预算」的机制，在「实测码率**低估**下一段」时（典型：静默启动页测得极低码率 → 预算被撑到极长 → 页面随即变活跃、真实码率跳升）可使单段体积**远超** `segMaxBytes`——审核在注入 `segMaxBytes=15000` 下实测到 **8.8×（seg1=131239 字节）** 与失败样本 **29×（seg2=437639 字节）**；同机制在冻结 300MB 下理论可达 GB 级。故本节不写「无法精确停在 300MB」这一轻描淡写口径，而**如实登记「外推预算可使单段体积远超 `segMaxBytes`，属真实缺陷」**。收口手段 = ①历史最大码率保守化 + ②60s 硬时间上限（使单段时长有界、从而体积有界）+ ③**新增上界断言**（见 ⑤）。**残留边界（如实登记）**：当「`segMaxBytes / bytesPerMs < minSegmentMs`」（仅在小阈值**注入**的测试态出现；生产冻结值下 300MB / 930kbps ≈ 45min ≫ 5s 下限，下限不主导）时，`minSegmentMs` 下限项主导单段时长，单段体积由 `minSegmentMs × 码率` 决定，可能仍 > `segMaxBytes`——这是下限防抖与「按体积设上限」的固有张力，生产不受影响；测试已改用 `minSegmentMs=50` 使「字节预算」而非「下限」主导（代表生产情形）。**硬上限的运行后果亦如实登记**：单段时长恒 ≤60s，故 930kbps 下单段约 7MB/段、远低于 300MB 软上限——即轮转节奏由「尽量接近 300MB 才轮转」变为「**至多 60s 一段**」，单段体积**宁小勿大**（更保守），代价是同样会话时长的**分段数增多**（`video.seg` 行与 `.webm` 文件更多）。这是「以有界时长换取有界体积」的有意取舍。
  ② **`video.seg-full` 登记口径（BLOCK-1）**：由「固定 `once:true`（只记首次）」改为**每条轮转各登记一条**（`once:false`），使 `manifest.degrade[]` 中 `video.seg-full` 的**条数 == `manifest.capture.video.segFull` 计数**（修复前为 `segFull=5` 却只有 1 条记录、且 `recoveredAt` 被后续轮转反复覆写）；每条在**下一段真正开始**时标注其**自身**的 `recoveredAt`（逐次恢复、互不覆写）。**`action` 措辞改为 `rotate-recorded`**（原 `rotate` 会暗示「因达上限而主动轮转」，与事实不符——实际是**段收尾后才发现超限的事后追认**，非事前上限强制）；`reason` 明写「第 N 次」「事后追认」。14 码词表未动，`action` 词表仍**不含** `auto-stop`/`auto-drop`（判据⑧）。
  ③ **长图触发面口径（HITL 裁定，登记以便复核）**：实现此前把 spec §2.7 的「longPage（≥16384px）分块低频补拍」读作「**只有** ≥16384px 的页面才补长图」（`minPageHeightPx=16384`），致**真实业务页（几乎不可能 ≥16384px）永不补长图**，与「长页面有补充长图」的意图相悖。**按裁定改为**：**16384px 只决定「是否分块」，不决定「是否拍」**——**普通页面（文档高度 > 视口高度，即页面可滚动）也低频补一张 fullPage 长图**（不设 16384 门槛）；`≥16384px` 仍切成多块（冻结分块逻辑与 16384 不变；单块 `-full.jpg`、多块 `-full-01.jpg`… 命名不变）。**低频闸门** = 同页两次补拍的最小间隔 `minIntervalMs`（代码内常量，默认 **30s**，可经 `AC_LONG_SHOT_LIMITS_JSON` 注入；经该注入面把原 `minPageHeightPx` 换为 `minOverflowPx`，默认 **0** = 只要可滚动就拍）——避免给每个 run 平添大图/拖慢；注入点与默认值变化属**代码内常量**范畴，**不改变**冻结语义。
  ④ **`net.quota` 补产出方（缺口闭合）**：网络通道侧补上**net 元数据体积提醒**——累计已落行的 `net.request` / `net.response` 行元数据体积达 **50MB 软阈值**（`NET_META_QUOTA_BYTES_DEFAULT`，冻结默认不变；测试经 `AC_NET_LIMITS_JSON.sessionMetaQuotaBytes` 注入小阈值走**同一代码路径**）时记 `net.quota`（`action:"notify-only"`，**提醒不强制丢**——元数据继续如实采集，不丢弃、不降采样），与判据⑧口径一致。与票 04 的 `body.session-quota`（**body 字节**配额，落 `net.body` 行）**是两回事**，两者并存。`manifest.capture.network` 增 `metaBytes` / `metaQuotaHit`（additive，只出事实）。**据此，14 码中唯一「不产出」的只剩 `disk.low-water`（判据⑩：有意不产出）**。
  ⑤ **新增测试注入点与断言口径（additive，冻结默认值不变）**：`AC_VIDEO_LIMITS_JSON` 增 **`bytesPerMsSeed`**（码率种子，默认 = 930kbps 量级 `DEFAULT_BYTES_PER_MS`），使轮转节奏**可预测**（否则首段码率随页面活动度漂移，断言不稳定）；`video.seg.size` **上界断言** = 「单段 ≤ `segMaxBytes × SEG_SIZE_ACCEPT_MARGIN`」，余量取 **2.5×**（代码内常量 `SEG_SIZE_ACCEPT_MARGIN`，非冻结值）：轮转按历史最大码率外推、`stop()` 才物化，无法事前精确停在 `segMaxBytes`；溢出主要来自「检查节拍（下限 50ms）+ stop 时延」叠加「码率跳升」，理论最坏 ≈ 1.8–2.0，本机实测（seed=116.25）最坏 **1.40–1.45×**；2.5× 吸收跨 run 方差，且足以把审核实证的 8.8×–29× 判 FAIL（变异测试确认：撤销保守化+硬上限后该断言以 **4.32×** FAIL）。`video.seg-full` 登记一致性、长图触发面另有独立断言族；反向 fixture（构造缺陷产物）逐条确认真实可 FAIL。
  ⑥ **测试确定性（BLOCK-2）**：审核实证标准档验收测试 ~50% 失败，两类来源——(a)「配额越界后仍产出分段」断言**依赖实测码率**、不可确定复现；(b) 子进程 `exit=1`（连不录屏的轻量档也失败）属**环境级 flake**。**收口**：(a) 以 `bytesPerMsSeed` 种子使轮转节奏可预测，并把断言收敛到**确实受保证的不变量**（`quota.action==='notify-only'` + 配额越界后仍存在后续分段 + run 正常封存）；(b) 实测定位到一处**测试脚手架级真根因**并修复——`capture-child` 启动时对浏览器 profile 目录（`profile/<runDir basename>`）做 `rmSync`，上一次执行的**同名 run** 的 Chromium 若仍持有该 profile，Windows 下会 `EPERM: rmdir`（子进程 exit=1）**或** `rmSync` 长时间阻塞（表现为子进程 300s 被杀、输出为空）；验收测试的 run 目录名据此**唯一化**（拼进程/时间标记），profile 不再跨次复用。**如实登记仍存在的环境边界**：本票测试含录屏、显著偏重，密集 headful 下子进程**偶发**启动挂起/非零退出（随机端口撞 Chromium 禁端口、Chromium fast-fail `exit=3221226505`、宿主负载高时浏览器启动变慢），**属环境级、与本票代码无因果关系**（实证：最轻的 `video.encoder-fail` 用例——不录屏、零 `video.seg`——亦曾同样被打挂）；测试已尽量与录制节奏解耦，但**不声称**已消除该环境 flake（首次失败应先重跑确认）。
  ⑦ **冻结值自检（重申未改）**：视频 1280×720 / quality 80、单段 300MB、会话 2GiB、长图提醒 10MB、**≥16384px 分块**、轻量档 body 50MB、net 元数据 50MB —— 一概不动；本追记只登记 `action` 措辞、登记粒度、触发面与注入点等**非冻结**实现口径。信封 `v` 维持 1。
- **v0.1 追记（2026-09-13，V1 票 03 修复：匿名控件 `target.path` 兄弟消歧，additive · 不改冻结语义 · 信封 `v` 维持 1）**：**独立稳定化审计 N3 的收口——`action.target.path` 生成语义强化，在采集源头保证「可定位回被点元素」**（本票未改任何冻结语义：`action.target.path` 的「子先父后、` < ` 分隔、id 段带 class、≤5 层、遇 id 截断」方向与上限、12 个 `action.*` kind 名与语义、信封 `v/seq/kind/ts/recv/page` 一律不动；`target` 字段形状不变，仅在**段内**依既有 `tag` / `tag.class` 之外**按需**追加 CSS 兼容的 `:nth-of-type(k)`）：① **规则（additive）**：逐层攀爬时（余者不变），段基形 = `tag + firstClass(node)`；**仅当**该段在**父元素的元素子节点中不唯一**时追加 `:nth-of-type(k)`——判据镜像 `.cls` 选择器语义：同 `tagName`，且 class 非空时须 `classList.contains(cls)`；`k` = node 在**同 tag** 兄弟中的 1-based 序号（`previousElementSibling` 同 tag 计数）。**唯一段保持原形不加序号**（不机械给每层加位置，保 path 稳定）；**id 段恒唯一、永不追加序号**（仍为 `tag#id` + class，行为不变）。② **为何充分（附边界登记）**：`tag:nth-of-type(k)` 恰匹配父元素子节点中的一个，故该段兄弟唯一；**当攀爬在 5 层封顶之前抵达 `id` / `body` / `html` 锚点**时，唯一性沿整条 path 复合，倒序反转 → `' > '` 连接后 `querySelector` 命中**被操作的那一个**元素。**已知边界（如实登记，非本票引入）**：若链在**触及锚点之前**已达 `≤5 层` 封顶（如 `body > div.container > div.b > div.c > div.d > div.e > span.leaf` 这类深链），该 path **不锚定到文档根**，跨子树同形链仍可能让 `querySelector` 命中同名同类的**另一个**元素；此为 `≤5 层` 冻结方言的既有边界，**本票不修**——修法须动冻结方言（提高层数上限，或如 struct-v0.1 的 `pathTrunc` / `…>` 那样显式标注不可回环），两者都需 HITL 走 ADR，不由实现票擅自决定。独立审核已实测复现（两棵结构完全相同的深链各含一个 `span.leaf`，点第二个 → 记录 `span.leaf < div.e < div.d < div.c < div.b`，反转后命中第一个）。③ **对既有登记的修正（点名）**：本文件 2026-09-12「V1 票 03 修复」追记 ②（本文件「`target.path` 唯一性边界（已知局限）」一段）曾登记「唯一性由工单 11 的对齐链负责；本票只保证可倒序还原为祖先链，**不保证跨同类兄弟唯一**」；本条**取代**该局限——消歧信息在**采集源头**产出，**不延后给 11 对齐链**。该历史段作为既有登记保留不改（本文件只允许 CHANGELOG 追加修订）。④ **实证（真实 Chromium，探针复现原缺陷）**：实验页 `#anon-zone` 内两个无 id 的兄弟 `<span class="ghost-action">`，**点第二个**——旧口径记 `span.ghost-action < div#anon-zone`，反转 `div#anon-zone > span.ghost-action` 经 `querySelector` 静默命中**第一个**（FAIL 未命中被点元素；若判据仅比 tag/class 则无法察觉——这正是原缺陷逃逸检测的原因）；新口径记 `span.ghost-action:nth-of-type(2) < div#anon-zone`，反转 `div#anon-zone > span.ghost-action:nth-of-type(2)` 命中**被点（带客观标记）的那个** span。回归测试 `tests/action-capture.test.ts` 新增「兄弟探针」子测试：点前以 `data-audit-picked` 标记目标元素，断言定位元素**携带标记**（非仅 tag/class）；并设**反向对照**（剥去 `:nth-of-type(...)` 后缀后必须**不**命中被点元素，证明判据非恒真）。同类风险面（工具栏图标按钮 / 行内操作按钮 / button group 等「同 tag + 同 class + 无 id」）一并覆盖。信封 `v` 维持 1。
- **v0.1 追记（2026-09-13，V1 票 11 接线：capture-time 高危秘密阻断统一规则引擎，additive · 不改冻结语义 · 信封 `v` 维持 1）**：**capture-time 阻断（spec §2.10 / ADR-0002 / 工单 13 Answer）V1 落地的可观察契约面登记**（本票未改任何冻结语义：三层判据词表与形态以工单 13 Answer 为权威、body 扫描上限 128KB = spec §7 冻结值、`sha256:前8` 指纹口径、`<password>` 占位符、信封 `v/seq/kind/ts/recv/page` 一律不动；票 09/10 既有窄规则被统一引擎**等效或更强吸收**，既有测试全绿）：① **`manifest.capture.suppression`（additive，只出事实）**：统一引擎命中计数（`urlHits` / `headerHits` / `keyValueHits` / `bodySkippedOversize` 等）+ 本次实际生效规则指纹 `rulesFingerprint` + 覆盖状态（`overrideApplied` / `overrideFile` / `overrideFileLoaded`）+ `passwordPlaceholder` + `bodyScanCapBytes`。**run 规则快照的权威落点不变** = `analysis/redaction/rules.json`（10 定案，票 15 organize 期产出）；capture 侧不发明新档案位置。用户覆盖接缝 = `config/suppress-overrides.json`（**配置文件非档案**，缺省不存在；覆盖生效时 `rulesFingerprint` 随之变化并被断言）。② **`net.request.requestCookies`（additive）**：请求侧 Cookie 经 `context.cookies()` 补捕获，行内 `[{name, value:"sha256:前8"}]`，与 `storage.cookies` 同值同指纹。③ **落盘形态登记与 1 处字面偏差（HITL 知情）**：authorization 头值 → `bearer:sha256:前8` / `jwt:` 标签形态；**cookie 值形态 = 保名 + 裸 `sha256:前8`（不加 `cookie:` 标签）**——与本文件 2026-09-06 追记的字面示例 `cookie:sha256:xxxxxxxx` 存在标签形态偏差，实现取「与票 09 `storage.cookies` 冻结形态同形、同值同形优先于示例标签」，标签语义由头名/键名承载（独立审核裁定不阻塞）。④ **`target.path` 未锚定边界的消费侧口径（补全 2026-09-13 票 03 修复追记 ② 登记的边界）**：`target.path` 是候选定位依据**之一**，**不是所有场景下的全局唯一 identity**——链在 ≤5 层封顶仍未遇 `id`/`body`/`html` 锚点时为「未锚定 path」，消费方**必须**结合档案内其他证据消歧（实证可用的组合：信封 `page.url` 页面归属、`target.tag`/`target.name` ↔ struct 节点对位、`target.path` 链 ↔ struct `path` 链逐段对位、`ctxText` ↔ struct 最近具名祖先名、struct `bbox`/`ref` 三重定位）或**显式 unresolved**（不得猜测、不得按数组顺序冒充语义消歧）。硬探针实证（`/ambiguity-lab`：两子树 id 锚在第 6 层、局部链同形、两条 action 行 `target.path` 逐字节相同、反转 `querySelector` 命中错误元素；archive-only 消费器可靠恢复两个真目标；证据不足的镜像孪生场景显式 unresolved）→ **`ARCHIVE EVIDENCE SUFFICIENT`**；证据组合登记于 PROGRESS，供票 12/14/17 整理侧消费。⑤ **裸随机串边界重申**：无键名锚定的裸随机串不属工单 13 Answer ② 的高置信值形态，引擎**刻意不拦**（强拦必然误伤订单号/UUID/时间戳等形似值）；console 裸随机串据此登记为**既有边界**而非缺口。信封 `v` 维持 1。
