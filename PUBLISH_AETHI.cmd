@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
node publish-aethi.mjs %*
if errorlevel 1 (echo Upload failed. Check the message above. & pause & exit /b 1)
pause
