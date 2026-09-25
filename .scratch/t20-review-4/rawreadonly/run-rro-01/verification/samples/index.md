# 抽样清单索引（verify:sample 产出，供人工判断）

runId: run-rro-01

## T1 截图目视抽样（阈值 ≥3 张）— 实际 1 张
- [seq 13] (start) blobs/shot/snap-00001-v.png

## T2 struct 盲读抽样（阈值 3 张）— 实际 1 张
- [seq 13] blobs/struct/snap-00001.json

## T3 关联链路抽验（正向链路；阈值 ≥3 条真实链路，仅正向计）— 实际 0 条

## T3b 反向信号源分类（src，供交叉核对，不计入 T3 条数）— 实际 1 条
- snapSeq=13 basis=— src=single evidence=[13,5]

## T4 视频连续性（机器事实，非结论）— 段数=1, 最大相邻间隔=0ms, 覆盖率=100.0%, 阈值内=true

## T5 覆盖抽验：发现未交互（阈值 ≥3 项）— 实际 0 项

> 脚本只导出清单与计数，不代替人做目视 / 盲读 / 链路 / 覆盖四项判断。
