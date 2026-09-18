# 外传前人工复核清单（截图 / 视频）

> 生成：整理阶段 export-time redaction（工单 10 定案：**截图与视频不做自动模糊**，外传前由人工逐张过目；
> ADR-0002：视觉介质不适用 capture-time 阻断——命中标记 + 复核，不是采集期抹除）。
> 本清单与 `index.json` 的 `redaction.mediaCoverage.manualReview` 一一对应。
> **规则命中标记 ≠ 完整敏感清单**：画面文字无法自动判定，未标记的截图/视频同样须外传前人工过目。
> `ref` 相对 run 目录 `raw/`（A 类原始档案，内网留存、不外发；外发包由出包侧承载等价物）。

## 截图（screenshot）：共 5 张，规则命中标记 0 张

| # | ref（A 类 raw/，内网留存） | 包内路径（B 类证据包） | snapshotId | snap seq | 命中数 |
|---|-----|-----|------------|----------|--------|
| 1 | blobs/shot/snap-00001-v.png | evidence/screenshots/snap-00001-v.png | snap-00001 | 35 | 0 |
| 2 | blobs/shot/snap-00002-v.png | evidence/screenshots/snap-00002-v.png | snap-00002 | 63 | 0 |
| 3 | blobs/shot/snap-00003-v.png | evidence/screenshots/snap-00003-v.png | snap-00003 | 77 | 0 |
| 4 | blobs/shot/snap-00004-v.png | evidence/screenshots/snap-00004-v.png | snap-00004 | 84 | 0 |
| 5 | (仅证据包内存在) | evidence/screenshots/snap-00001-full.jpg | snap-00001 | 0 | 0 |

本 run 规则快照未命中任何文本敏感形态（按截图窗口归集）；**这不代表画面无敏感信息**——全部截图仍须外传前逐张过目。

## 视频（video）：共 1 段，规则命中标记 0 段

| # | ref | seg | 时间窗 (startMs–endMs) | 命中数 |
|---|-----|-----|------------------------|--------|
| 1 | blobs/video/seg-00001.webm | 1 | 1789600966290–1789600970181 | 0 |

本 run 规则快照未命中任何文本敏感形态（按视频时间窗归集）；**这不代表画面无敏感信息**——全部视频仍须外传前逐段过目。

## 未归窗 / 无证据锚（seq）的命中

- rule KR15 · medium struct · mask · valueFp sha256:d74738e2 · where evidence/actions.ndjson#/rows/7/fields/0/value（该 B 类位置无 evidence 锚，回查 where 指针核对）
- rule KR15 · medium netBody · mask · valueFp sha256:d74738e2 · where evidence/body-digests.ndjson#/rows/0/digest/sample/username（该 B 类位置无 evidence 锚，回查 where 指针核对）

## 外发纪律

- A 类 `raw/` 不外发；本清单与 `analysis/` 其余文件构成 B 类交付单元。
- 外发包（票 16/18）内每个视觉引用必须能在本清单中被定位（ADR-0003 ⑤）。
