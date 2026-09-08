@echo off
rem 工单21 接线原型：一键 采集 → 结束 → 自动整理 → 出包（业务人员入口）
rem 用法：双击本文件（默认人工结束），或 cmd /c start.cmd [参数同 run-session.js]
cd /d %~dp0
node src\run-session.js %*
pause
