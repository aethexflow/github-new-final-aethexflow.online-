@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title AethexFlow - Hardware ID

set "HWID="
for /f "usebackq delims=" %%H in (`powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $root=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64); try { $k=$root.OpenSubKey('SOFTWARE\Microsoft\Cryptography'); if($null -eq $k){throw 'Machine ID registry key unavailable'}; try { $id=[string]$k.GetValue('MachineGuid') } finally { $k.Dispose() } } finally { $root.Dispose() }; if([string]::IsNullOrWhiteSpace($id)){throw 'MachineGuid unavailable'}; $normalized=$id.Trim().ToLowerInvariant(); $sha=[System.Security.Cryptography.SHA256]::Create(); try { $bytes=[System.Text.Encoding]::UTF8.GetBytes($normalized); $hash=$sha.ComputeHash($bytes) } finally { $sha.Dispose() }; [BitConverter]::ToString($hash).Replace('-','').ToLowerInvariant()"`) do set "HWID=%%H"

if not defined HWID (
  echo.
  echo ERROR: Could not read the Windows machine ID.
  echo Run this file on the same Windows PC that will activate the software.
  echo.
  pause
  exit /b 1
)

echo.
echo AethexFlow Hardware ID
echo ----------------------
echo %HWID%
echo.
>nul 2>&1 echo %HWID%| clip
if errorlevel 1 (
  echo Copy the Hardware ID above manually.
) else (
  echo Copied to clipboard.
)
echo.
pause
exit /b 0
