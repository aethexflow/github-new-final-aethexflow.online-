@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
set "SCRIPT=%~dp0owner-tools\smart-builder\Release_Builder.py"
if not exist "%SCRIPT%" (
  echo Release Builder source missing. Extract the entire package.
  pause
  exit /b 1
)
where py >nul 2>nul
if errorlevel 1 goto direct
for %%V in (3.12 3.11 3.13 3.14 3.10) do (
  py -%%V -c "import sys,tkinter; assert sys.version_info >= (3,10); r=tkinter.Tk(); r.withdraw(); r.update_idletasks(); r.destroy()" >nul 2>nul
  if not errorlevel 1 (
    py -%%V "%SCRIPT%"
    goto done
  )
)
py -3 -c "import sys,tkinter; assert sys.version_info >= (3,10); r=tkinter.Tk(); r.withdraw(); r.update_idletasks(); r.destroy()" >nul 2>nul
if not errorlevel 1 (
  py -3 "%SCRIPT%"
  goto done
)
:direct
where python >nul 2>nul
if errorlevel 1 goto fail
python -c "import sys,tkinter; assert sys.version_info >= (3,10); r=tkinter.Tk(); r.withdraw(); r.update_idletasks(); r.destroy()" >nul 2>nul
if errorlevel 1 goto fail
python "%SCRIPT%"
goto done
:fail
echo Existing Python 3.10+ with Tkinter is required. Node.js 22+ is required for deployment.
pause
exit /b 1
:done
set "RC=%errorlevel%"
if not "%RC%"=="0" pause
exit /b %RC%
