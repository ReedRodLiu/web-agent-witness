# 票 06 · `struct-v0.1` 盲读材料（判据⑪）

## 这是什么

判据⑪「盲读抽验 3 张零实质偏差（页面用途判对、主要区域与交互控件判对）」是**独立判断题**，
实现子代理**不得自我认证**。本目录只把材料准备到「可盲读」：

| 文件 | 用途 | 盲读方可见性 |
|---|---|---|
| `struct-form.json` | 代表性产物 ①：**查询表单型**页 | ✅ **只能读这三个** |
| `struct-table.json` | 代表性产物 ②：**表格列表型**页 | ✅ |
| `struct-frame.json` | 代表性产物 ③：**iframe + canvas/svg 型**页 | ✅ |
| `_blindtruth.md` | 三个页面的**页面真值**（用途 / 主要区域 / 控件清单） | ❌ **盲读作答前不得打开** |
| `_provenance.json` | 产物来源台账（run 目录、快照 id、sha256、规模统计） | ⚙️ 仅供核对，不含页面语义 |

## 盲读怎么算通过

独立审核子代理**只读 `struct-*.json`**（可读其中的 `legend`），对每份产物回答：

1. 这个页面是干什么的？
2. 有哪些主要区域（页头 / 导航 / 主区 / 页脚 / 图表区 / 内嵌页…）？
3. 有哪些交互控件（按钮 / 输入框 / 下拉 / 链接 / 菜单），各自叫什么名字？

然后与 `_blindtruth.md` 的参考答案逐条比对。**判据 = 3 张零实质偏差**（用途判对、主要区域判对、
主要交互控件判对）；仅措辞差异不算偏差。

## 产物是怎么来的（可复核）

- 真实 run：`node dist/src/capture/capture-child.js --run-dir <dir> --url <fixture URL>
  --demo fixture/demo-driver-struct.js --demo-stop float`（真实 headful Chromium + 本地靶场
  `fixture/server.js` 的 `/struct-form` `/struct-table` `/struct-frame`）；
- 取每 run 的**首张**快照（`snap-00001`，`why=nav`，页面首次稳定渲染态）对应的结构文件副本；
- 原始文件路径 = `<runDir>/raw/blobs/struct/snap-00001.json`（`_provenance.json` 记录了 run 目录、
  sha256、大小与规模统计，可逐份核对）；
- 四个形态页与驱动的源码：`fixture/server.js`、`fixture/demo-driver-struct.js`；
  机器判据（含 18 条反向 fixture）见 `tests/struct-serialization.test.ts`。

> 说明：产物中的 URL 指向本地靶场随机端口（`http://127.0.0.1:<port>/...`），是 run 当时的真实地址；
> 不含宿主绝对路径。`--also-dom` 对比开关默认关闭，故产物目录内没有任何 DOM 副本。
