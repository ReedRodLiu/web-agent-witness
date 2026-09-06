# 备注事件候选 JSON 形状（草稿 · 供 05 拍板）

> 本文件给出两类候选事件行的**同构 JSON 形状**，供用户在演示回看与拍板时对照。
> 落点决策（Q6）：推荐 `action.note` 复用 `action.*` 信封；`snap.mark` 由 04/06 定内容字段。
> 以下字段均原语化，符合 04 信封 `v·seq·kind·ts·recv·page` + 可选 `ref`。

## 1. 手动业务备注 `action.note`（推荐落点）

```jsonc
{
  "v": 1,
  "seq": 47,
  "kind": "action.note",          // 05 新增；复用 action.* 命名空间
  "ts": 1788420000000,            // 备注提交时刻（epoch ms）
  "recv": 1788420000003,
  "page": { "url": "https://example.biz/console/rain", "title": "雨情列表" },
  "note": "这一步是进入查询页之前的入口，注意要先选时间范围",
  "attachSnapshot": false,        // 是否同时绑定一次状态快照（见下方 snap.mark）
  "frameDepth": 0
}
```

备选（若拍板走独立命名空间 `note.*`）：
```jsonc
{ "v":1, "seq":47, "kind":"note.business", "ts":…, "recv":…, "page":{…}, "note":"…" }
```

## 2. 手动保存 `snap.mark`（与 04/06 衔接）

```jsonc
{
  "v": 1,
  "seq": 52,
  "kind": "snap.mark",            // 04 已预留命名空间，内容字段由 06 定稿
  "ts": 1788420060000,
  "recv": 1788420060002,
  "page": { "url": "https://example.biz/console/rain", "title": "雨情列表" },
  "why": "manual-save",           // 触发原因：用户主动手动保存（区别于 06 自动触发）
  "byActionSeq": 46,              // 绑定到最近一条操作事件 seq（若 UI 可取得；原型期可省）
  "shot": { "file": "raw/blobs/shot/snap-00052.png" },  // 截图外置 ref（脚手架已实做）
  "frameDepth": 0
}
```

> 06 后续可能在 `snap.mark` 增挂 `struct{ref}`（结构序列化）、`stable` 判据等字段——本脚手架仅先落 `shot` 让闭环可见，遵循 04「frozen 骨架上 additive」纪律。

## 3. 结束采集 `meta.stop`（05 自定义信号）

```jsonc
{
  "v": 1,
  "seq": 88,
  "kind": "meta.stop",            // 05 结束信号；finalize 流程据此收尾
  "ts": 1788420120000,
  "recv": 1788420120001,
  "page": { "url": "https://example.biz/console/rain" }
}
```
（注：正式结束末行统一为 04 的 `meta.seal`，含 `reason`/`count`；`meta.stop` 仅为触发信号，可由 Node 侧在 finalize 时合并。）
