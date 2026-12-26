@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys, tkinter; assert sys.version_info >= (3,10)" >nul 2>nul
  if not errorlevel 1 (py -3 main.py & goto done)
)
where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys, tkinter; assert sys.version_info >= (3,10)" >nul 2>nul
  if not errorlevel 1 (python main.py & goto done)
)
echo Install Python 3.10 or later with Tkinter, or run main.py using your existing compatible Python.
pause
exit /b 1
:done
if errorlevel 1 pause
