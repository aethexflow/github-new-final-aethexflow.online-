@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "TARGET=https://github.com/aethexflow/github-new-final-aethexflow.online-.git"
where git >nul 2>&1 || (echo Install Git for Windows first. & exit /b 1)
if not exist ".git" (
  git init -b main || exit /b 1
)
for /f "delims=" %%I in ('git branch --show-current') do set "BRANCH=%%I"
if not "%BRANCH%"=="main" (
  echo Refusing to push a branch other than main.
  exit /b 1
)
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  git remote add origin "%TARGET%" || exit /b 1
)
for /f "delims=" %%I in ('git remote get-url origin') do set "ACTUAL=%%I"
if not "%ACTUAL%"=="%TARGET%" (
  echo Existing origin is different. No changes pushed.
  exit /b 1
)
echo This pushes the complete source to the specified PUBLIC GitHub repository.
choice /c YN /m "Continue"
if errorlevel 2 exit /b 1
git ls-remote --exit-code origin refs/heads/main >nul
set "REMOTE_STATUS=%ERRORLEVEL%"
if "%REMOTE_STATUS%"=="0" goto existing
if "%REMOTE_STATUS%"=="2" goto stage
echo GitHub authentication or connectivity failed. Sign in via Git Credential Manager.
exit /b 1
:existing
git fetch origin main || exit /b 1
git merge-base --is-ancestor FETCH_HEAD HEAD
if errorlevel 1 (
  echo Remote has commits not present locally. No overwrite or force push performed.
  echo Clone or integrate the existing branch before retrying.
  exit /b 1
)
:stage
git add -A || exit /b 1
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "AethexFlow AAA 2.7.1 with Wrangler build and CI" || exit /b 1
)
git push -u origin main || exit /b 1
echo Push succeeded: %TARGET%
exit /b 0
