@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0platform"
where node >nul 2>nul || (echo Install Node.js 22 or newer. & exit /b 1)
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || exit /b 1
call npm install || goto fail
call npm run check || goto fail
call npm run check:attachments || goto fail
call npm run check:consolidated || goto fail
call npm run deploy:all -- --recipes --check || goto fail
echo Dry-run completed. Nothing was deployed or imported remotely.
pause
exit /b 0
:fail
echo Check failed. Read the error above.
pause
exit /b 1
