@echo off
setlocal
cd /d "%~dp0"
call npm --prefix platform install || exit /b 1
call npm run build || exit /b 1
call npm run deploy || exit /b 1
