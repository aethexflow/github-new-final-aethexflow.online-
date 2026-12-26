@echo off
cd /d "%~dp0platform"
call npm install || exit /b 1
call npm run check || exit /b 1
echo This updates the existing Cloudflare gateway and applies its additive schema.
echo Only run if this source is the selected live baseline and Wrangler is logged in.
choice /M "Deploy gateway to existing Cloudflare account"
if errorlevel 2 exit /b 0
call npm run deploy -- --gateway || exit /b 1
pause
