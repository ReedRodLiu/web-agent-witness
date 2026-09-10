@echo off
rem 工单22 Vertical Slice 一键体验：靶场 → 采集 → 结束 → 自动整理 → 出包
rem 用法：双击本文件（默认人工结束 + 自动起本地靶场），或 cmd /c start.cmd [参数同 run-session.js]
cd /d %~dp0
node src\run-session.js %*
pause
