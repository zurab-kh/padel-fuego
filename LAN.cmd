@echo off
setlocal
cd /d "%~dp0"
set "PORT="
set "DATABASE_URL="
set "DATA_FILE="
set "TELEGRAM_BOT_TOKEN="
set "RENDER_EXTERNAL_URL="
if exist "runtime\node.exe" (
  "runtime\node.exe" scripts\play.cjs --lan %*
) else (
  node scripts\play.cjs --lan %*
)
if errorlevel 1 pause
