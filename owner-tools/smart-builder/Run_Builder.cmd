@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto direct
py -3 -c "import sys,tkinter; assert sys.version_info >= (3,10)" >nul 2>nul
if not errorlevel 1 (py -3 "%~dp0main.py" %* & goto done)
for %%V in (3.14 3.13 3.12 3.11 3.10) do (
  py -%%V -c "import tkinter" >nul 2>nul
  if not errorlevel 1 (py -%%V "%~dp0main.py" %* & goto done)
)
:direct
where python >nul 2>nul
if errorlevel 1 goto fail
python -c "import sys,tkinter; assert sys.version_info >= (3,10)" >nul 2>nul
if not errorlevel 1 (python "%~dp0main.py" %* & goto done)
:fail
echo Compatible Python 3.10+ with Tkinter not detected. Run main.py with an existing Python executable.
pause
exit /b 1
:done
set "RC=%errorlevel%"
if not "%RC%"=="0" pause
exit /b %RC%
