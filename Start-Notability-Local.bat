@echo off
setlocal
cd /d "%~dp0"

if exist "%~dp0node_modules\electron\dist\electron.exe" (
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0electron\main.cjs"
  exit /b 0
)

set "PORT=18420"
set "URL=http://127.0.0.1:%PORT%"

powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 '%URL%/api/health' | Out-Null; exit 0 } catch { exit 1 }"
if %ERRORLEVEL% NEQ 0 (
  start "" /B node "%~dp0server\index.mjs"
  for /l %%i in (1,1,20) do (
    powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 '%URL%/api/health' | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 300; exit 1 }"
    if %ERRORLEVEL% EQU 0 goto ready
  )
)

:ready
start "" "%~dp0FolioWindow.exe"
exit /b 0
