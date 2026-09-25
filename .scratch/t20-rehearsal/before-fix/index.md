# 抽样清单索引（verify:sample 产出，供人工判断）

runId: run-2026-09-25T142908-c6bd

## T1 截图目视抽样（阈值 ≥3 张）— 实际 2 张
- [seq 34] (start) blobs/shot/snap-00001-v.png
- [seq 62] (last) blobs/shot/snap-00002-v.png

## T2 struct 盲读抽样（阈值 3 张）— 实际 2 张
- [seq 34] blobs/struct/snap-00001.json
- [seq 62] blobs/struct/snap-00002.json

## T3 关联链路抽验（阈值 ≥3 条）— 实际 0 条

## T4 视频连续性（机器事实，非结论）— 段数=1, 最大相邻间隔=0ms, 覆盖率=100.0%, 阈值内=true

## T5 覆盖抽验：发现未交互（阈值 ≥3 项）— 实际 1 项
- [link]  @ /lab

> 脚本只导出清单与计数，不代替人做目视 / 盲读 / 链路 / 覆盖四项判断。
