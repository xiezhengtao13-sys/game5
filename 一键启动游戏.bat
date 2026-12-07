@echo off
chcp 65001 >nul
title 王权纪元：圣域争霸 - 一键启动
cd /d "%~dp0"

if exist "dist\index.html" (
    echo [王权纪元] 正在浏览器中打开离线单文件版本...
    start "" "dist\index.html"
    exit /b 0
)

where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 未找到 dist\index.html 且未检测到 Node.js / npm。
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [王权纪元] 首次运行，正在安装依赖...
    call npm install
)

echo [王权纪元] 正在启动本地开发服务器...
call npm run dev
