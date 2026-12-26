@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0platform"
where node >nul 2>nul || (echo Install Node.js 22 or newer. & exit /b 1)
node -e "if(+process.versions.node.split('.')[0]<22)process.exit(1)" || (echo Node.js 22 or newer required. & exit /b 1)
call npm install || goto fail
call npm run check || goto fail
call npm run check:attachments || goto fail
call npm run check:consolidated || goto fail
call npx --no-install wrangler whoami || (echo Sign in with: cd platform then npx wrangler login & goto fail)
echo.
echo Deploy AethexFlow gateway, automation, video-plan, owner-admin and import D1 recipes.
echo Review the displayed account and configured D1, KV, R2 identifiers before proceeding.
choice /M "Deploy to the selected Cloudflare account"
if errorlevel 2 exit /b 0
call npm run deploy:all -- --recipes || goto fail
echo.
echo Deploy commands succeeded. Now verify routes, secrets, AI and Aethi pairing using START_HERE.md.
pause
exit /b 0
:fail
echo Deployment did not finish. Review the error above. No completion is claimed.
pause
exit /b 1
