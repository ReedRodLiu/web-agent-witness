# 工单 18 原型（采集期体积与性能预算）

throwaway 原型，仅供主审验与用户拍板，**不写 V1 框架代码、不改任何冻结档位数值**。

## 目录
- `scripts/stat-offline.js` — 离线统计 out/（只读）各通道体积分布
- `scripts/measure-video.js` `measure-body.js` `measure-longshot.js` — 缺失通道新实测（本地靶场）
- `scripts/perf-test.js` — 性能实测（基线 vs 带采集）
- `scripts/degrade-sim.js` — 超限/磁盘水位降级链路验证
- `scripts/calc-conversion.js` — Q2 会话总量换算表（可复算）
- `fixtures/local-server.js` — 本地靶场（重表格/长列表/canvas/长页/XHR）
- `data/*.json` — 全部测量/统计结果落盘
- `out/` — 实测产物与样本证据（注明来源路径）

## 运行方式
```bash
export NODE_PATH="D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules"
cd D:/development/网页采集/.scratch/v1-roadmap/prototypes/18-capture-volume-budget
node scripts/stat-offline.js
PORT=18775 node scripts/measure-video.js
PORT=18776 node scripts/measure-body.js
PORT=18777 node scripts/measure-longshot.js
PORT=18778 node scripts/perf-test.js
PORT=18779 node scripts/degrade-sim.js
node scripts/calc-conversion.js
```
环境：Node 22.22.2、Playwright 1.63.0（07 原型 node_modules，只读引用）、Edge 153 channel msedge、headless。
注：本机 Playwright 期望 ffmpeg-1011，已把缓存 ffmpeg-1010 复制为 ffmpeg-1011（仅 AppData 缓存，未触动仓库/冻结原型）。

## 纪律遵守
- out/ 仅统计、未写入；仅复制 1 张 png + 1 份 struct 进 `out/samples/` 作证据并注明来源。
- 冻结数值（1280×720/q80/10MB/0.92 等）未改动，未改触发语义。
- 全部 DEMO 假数据，无真实凭证、未采内网。
