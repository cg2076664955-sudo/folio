@echo off
setlocal
cd /d "%~dp0"

set "FOLIO_HOST=0.0.0.0"
set "PORT=18420"

echo ==================================================
echo   Folio LAN Server (for iPad app connection)
echo ==================================================
echo.
powershell -NoProfile -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike '*Loopback*' } | Select-Object -ExpandProperty IPAddress; foreach ($ip in $ips) { Write-Host ('  iPad Server URL:  http://' + $ip + ':18420') -ForegroundColor Cyan }"
echo.
echo Keep this window open while using Folio on iPad.
echo.
node "%~dp0server\index.mjs"
