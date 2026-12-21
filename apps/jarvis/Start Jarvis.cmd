@echo off
chcp 65001 >nul
title Jarvis
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or newer from https://nodejs.org and open this again. & pause & exit /b 1)
if not exist node_modules\motion (call npm ci || (pause & exit /b 1))
node local\start.js %*
pause
