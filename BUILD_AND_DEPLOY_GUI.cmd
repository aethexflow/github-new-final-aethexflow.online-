@echo off
cd /d "%~dp0"
call "%~dp0START_BUILDER.cmd"
exit /b %errorlevel%
