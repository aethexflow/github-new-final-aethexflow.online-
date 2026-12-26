@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0owner-tools\smart-builder\cli.py" login "%~dp0." %*
  goto done
)
python "%~dp0owner-tools\smart-builder\cli.py" login "%~dp0." %*
:done
set "RC=%errorlevel%"
pause
exit /b %RC%
