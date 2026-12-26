@echo off
cd /d "%~dp0platform"
call npm install || exit /b 1
call npm run check || exit /b 1
call npm run deploy -- --gateway --check || exit /b 1
echo Dry-run passed. Review target account before deploying.
pause
