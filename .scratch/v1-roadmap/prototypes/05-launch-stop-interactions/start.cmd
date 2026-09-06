@echo off
rem 工单05 原型薄包装（Q1 定案：npm start 为主，start.cmd 仅作双击壳，不改脚本形态）
cd /d %~dp0
node src/start-capture.js %*
pause
