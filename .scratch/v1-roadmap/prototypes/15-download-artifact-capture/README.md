# 工单 15 原型：下载行为与产出文件记录（throwaway）

> 执行子代理产出物，**仅原型证据，不含 V1 框架代码**，不下技术定案（定案归用户）。

## 目录结构
- `range-server.js` —— 本地靶场 mock server（四类下载 + 三档大小 + 失败端点）
- `capture-demo.js` —— Playwright 触发真实下载 + 合成 `timeline.ndjson`（带 seq）+ 文件保存策略实测
- `redact-filename.js` —— 文件名身份类掩码预览（只读 10 的 rules-draft.json）
- `assert.js` —— 复用 13 的 `assertNoPlaintextSecrets` 断言零明文 + 四类齐全 + seq 完整 + 配额表
- `out/raw/timeline.ndjson` —— 合成时间线（含 `download.record` 行）
- `out/raw/blobs/download/` —— 配额实验落盘样本
- `out/experiments/quota.json` `scenarios.json` —— 实测数据

## 运行
```bash
NODE="C:/Users/lyx37/.workbuddy/binaries/node/versions/22.22.2-2/node.exe"
$NODE capture-demo.js
$NODE assert.js
```

## 复用的既有原型（只读，未修改）
- `13-capture-time-suppression/rules-capture-time.js` → `suppressUrl`（下载 URL 鉴权参数 capture-time 阻断）
- `13-capture-time-suppression/assert-no-plaintext.js` → `assertNoPlaintextSecrets`（零明文硬断言）
- `10-redaction-scope/rules-draft.json` → 文件名身份类值规则（VR01/02/03/04）
