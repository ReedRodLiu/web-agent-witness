# 07 页面结构序列化格式 — 原型

> **状态：resolved（2026-09-05，用户 HITL 四项拍板）。定案见 [issues/07-dom-semantic-format.md](../../issues/07-dom-semantic-format.md) Answer 段与 map.md Decisions。本文件为原型归档说明。**

## 定案摘要

- **语义结构树 struct-v0.1 单留**：快照的页面结构记录只落语义树（`raw/blobs/struct/snap-<seq>.json`），原始 DOM 不默认采集（`--also-dom` 仅作对比开关）。外部 AI 读树即可理解页面（盲读实证），核查靠 path 回环 + 同 snap 截图。
- **护栏冻结**：maxNodes=1200 / maxDepth=24 / maxName=80 / maxAttrValue=120 / maxTextPerNode=200 / maxTextTotal=4000 / 表格前3行×6列（rows/cols/header 全量字段）/ 列表前5项（count 总量）/ maxFrames=8；kids 按文档序混排文本块 `{t}` 与元素节点；每节点 `ref`/`path`/`bbox` 三重定位。
- **特殊容器**：同源 iframe 页内内嵌；跨域 iframe `crossOrigin=1` + 顶层 `frames[]`（Playwright 枚举）+ `frameRef` 关联；canvas/svg 降级标注（w/h/fallback + note 指向截图），画布型页面语义近零为 V1 已接受上限。
- **体积**：JSON 明文落盘、gzip 不默认启用、budgetHit 感知截断。

## 文件

| 文件 | 说明 |
|---|---|
| `src/struct-walker.js` | 页内 ES5 只读语义树 walker（可 evaluate 自包含）+ Node 侧 `captureStruct`（主帧 + frames 枚举合并 + matchFrames）+ STRUCT_PARAMS/LEGEND |
| `src/start-capture.js` | 复用 06 底座（触发/去重/限流/落盘）+ struct 挂接 blobs/struct/ + `--sample` 单页采样模式 + selftest 40 断言 |
| `fixture.html` / `fixture-inner.html` / `cross-inner.html` / `cross-fixture.html` | 确定性自测页：landmark/表单/表格/列表/details/dialog/canvas/svg/同源+跨域 iframe/浮动布局复现区块 |
| `probe-echarts-shadow.js` / `probe-echarts-main.js` / `probe-struct-quick.js` | 根因探针（shadow DOM 排除、高 0 容器诊断、struct 快速解析） |

## 运行

```bash
node src/start-capture.js --selftest --headless      # 40 断言
node src/start-capture.js --sample <url|cross-fixture> --label <名> --outdir <目录>
node src/start-capture.js --url <站点> [--also-aria] [--also-dom]   # 完整采集（同 06）
```

慢水合 SPA 保护：`--sample` 空树自动 +5s 重采至多 2 轮。

## 体积实测（volume.json，重采后权威数字）

| 样本 | struct B | aria B | dom B | gzip struct B |
|---|---|---|---|---|
| saucedemo-login | 2923 | 287 | 2655 | 1658 |
| jqueryui-dialog | 41275 | 9870 | 29756 | 7229 |
| runoob-table | 80695 | 25592 | 135169 | 14075 |
| echarts-canvas | 12225 | 1397 | 81099 | 3235 |
| baidu-map | 4690 | 1162 | 391316 | 2043 |
| mdn-iframe-doc（6 frames） | 137210 | 147096 | 127980 | 14430 |
| smoke-osm（负样本） | 2814 | 362 | 659 | 1718 |

live（saucedemo GUI 全流程）：10/10 snap.mark 挂 struct，avg=6657B max=8584B；× 06 频率（18 kept/run）≈ 120KB/run；极端大页 ×18 ≈ 2.5MB/run（gzip 后 <1MB）。

## 已知边界（试读与审查实证）

1. **容器剪枝规则**：`display:none` 才整树剪枝；其余不可见（rect 退化/visibility/opacity）FLATTEN 透传——容器自身不落节点、子树按各自可见性落树。开发中发现并修复：float 布局 ul、全页 absolute 布局（echarts div#main 高 0）曾被整树误剪（S6 断言 + fixture 锁门）。
2. **画布型页面语义近零**：canvas 只记尺寸+标注，内容靠截图互补（baidu-map 盲读 2/5——设计上限已由用户拍板接受）。
3. **屏外元素无显式标记**：offscreen（如 runoob x=-408 抽屉）rect 有效即落树，V1 可选 offscreen flag。
4. **页内噪音照实采集**：编辑器 filler 字符等 DOM 噪音被记录（maxTextTotal 限流兜底）。
5. **慢水合 SPA**：稳定判据放行时页面可能未水合 → 空结构（sample 模式已加重采护栏；触发时序归 06 遗留「参数校准补样」）。
6. **legend 待补释义**（盲读 Q7 清单）：fallback 取值、overVisit、顶层 v:1、table.header=[] 时 sample[0] 含表头约定、srcdoc iframe frameUrl 与父页相同、name 截断规则。
7. **visibility:hidden 容器透传时隐藏文本上浮**：原型期近似，接受。
8. **root bbox 可能为高 0**（全页浮动布局页面的 body 真实形态），非采集伪影。

## 证据

`out/t07-cua-evidence/t07-20260905T1236-e7a1/`：manifest.md（采样/GUI/live 台账）、volume.json、samples/×7（struct/aria/dom/shot/meta）、live-structs/×10、blind-read-answers.md（LLM 盲读答卷）、blind-read-verification.md（截图对照验证：5/5 零实质偏差）。

审查：独立双轴 **PASS WITH NON-BLOCKING NOTES**（P4 manifest 同步已修；P5 timeline 首行 meta.session 为 06 沿袭、V1 必修；structAux/aria|dom 需 schema CHANGELOG 登记）。
