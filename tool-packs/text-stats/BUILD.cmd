@echo off
cd /d "%~dp0"
py -3 -m pip show pyinstaller >nul 2>&1 || py -3 -m pip install pyinstaller || exit /b 1
py -3 -m PyInstaller --noconfirm --onefile --console --name TextStats text_stats.py || exit /b 1
copy /Y dist\TextStats.exe TextStats.exe || exit /b 1
echo Select tool.json in Aethi Install tool pack to register.
