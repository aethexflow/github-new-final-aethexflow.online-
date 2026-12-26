@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0owner-tools\smart-builder\cli.py" build-aethi "%~dp0." %*
  goto done
)
where python >nul 2>nul || (echo Existing Python 3.10+ required. & exit /b 1)
python "%~dp0owner-tools\smart-builder\cli.py" build-aethi "%~dp0." %*
:done
set "RC=%errorlevel%"
if not "%RC%"=="0" pause
exit /b %RC%
