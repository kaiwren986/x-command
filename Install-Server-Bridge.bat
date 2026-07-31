@echo off
setlocal
if "%~1"=="" (
  echo Usage: Install-Server-Bridge.bat C:\path\to\LivingUniverse
  exit /b 2
)
node "%~dp0tools\x-command-bridge.mjs" install --target "%~f1"
exit /b %ERRORLEVEL%
