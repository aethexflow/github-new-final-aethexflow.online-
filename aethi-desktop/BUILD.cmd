@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
set "PYTHON="
if not "%~1"=="" set "PYTHON=%~1"
if not defined PYTHON for /f "delims=" %%P in ('py -3 -c "import sys;print(sys.executable)" 2^>nul') do if not defined PYTHON set "PYTHON=%%P"
if not defined PYTHON for /f "delims=" %%P in ('where python 2^>nul') do if not defined PYTHON set "PYTHON=%%P"
if not defined PYTHON goto no_python
"%PYTHON%" -c "import sys,struct,tkinter; assert sys.platform=='win32' and struct.calcsize('P')==8 and sys.version_info >= (3,10)" || goto no_python
if not exist ".buildenv\Scripts\python.exe" "%PYTHON%" -m venv .buildenv || goto fail
set "VENV=%CD%\.buildenv\Scripts\python.exe"
if not exist "LOCAL_RESOURCES" mkdir "LOCAL_RESOURCES"
rem First reuse installed dependencies and local wheels; download only if missing.
"%VENV%" -m pip install --disable-pip-version-check --find-links "%CD%\LOCAL_RESOURCES" -r "%CD%\requirements-build.txt" || goto fail
"%VENV%" -m PyInstaller --noconfirm --clean --onefile --windowed --name Aethi --distpath ".build-candidate" --add-data "..\tool-packs\research-media;tool-packs\research-media" --collect-all uiautomation --collect-all vosk --collect-all sounddevice --collect-all _sounddevice_data --collect-all comtypes Aethi.py || goto fail
if not exist ".build-candidate\Aethi.exe" goto fail
if exist ".build-candidate\runtime-check.json" del ".build-candidate\runtime-check.json"
start "" /wait ".build-candidate\Aethi.exe" --build-self-test "%CD%\.build-candidate\runtime-check.json"
if errorlevel 1 goto fail
"%VENV%" -c "import json;from pathlib import Path;d=json.loads(Path('.build-candidate/runtime-check.json').read_text(encoding='utf-8'));assert d.get('ok') and d.get('frozen') and d.get('version')=='1.8.0',d" || goto fail
if not exist "dist" mkdir "dist"
move /Y ".build-candidate\Aethi.exe" "dist\Aethi.exe" >nul || goto fail
echo.
echo Build completed: %CD%\dist\Aethi.exe
echo Publish only the EXE, not source or local data. Windows runtime verification is separate.
pause
exit /b 0
:no_python
echo Select a compatible 64-bit Windows Python with Tk. Example: BUILD.cmd "C:\Python312\python.exe"
:fail
echo Build failed. Read the error above. No new release is claimed.
pause
exit /b 1
