@echo off
cd /d %~dp0
node dist\src\orchestrator\run-session.js %*
pause
