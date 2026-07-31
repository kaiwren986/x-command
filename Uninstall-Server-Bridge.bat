@echo off
setlocal
if "%~1"=="" (
  echo Usage: Uninstall-Server-Bridge.bat C:\path\to\LivingUniverse
  exit /b 2
)
node "%~dp0tools\x-command-bridge.mjs" uninstall --target "%~f1"
exit /b %ERRORLEVEL%
