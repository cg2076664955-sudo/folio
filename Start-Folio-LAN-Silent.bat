@echo off
setlocal
cd /d "%~dp0"

set "FOLIO_HOST=0.0.0.0"
set "PORT=18420"

powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '0.0.0.0' -or $_.LocalAddress -eq '::' }; if ($c) { exit 0 } else { exit 1 }"
if %ERRORLEVEL% EQU 0 exit /b 0

powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
node "%~dp0server\index.mjs"
