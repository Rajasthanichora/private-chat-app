@echo off
title LocalChat Server (RUNNING - PM2 Auto-Restart)
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing local dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js is installed.
    pause
    exit /b 1
  )
)

where pm2 >nul 2>nul
if errorlevel 1 (
  echo [WARN] PM2 not found, falling back to direct node server.js...
  start "" "http://localhost:3000"
  node server.js
  pause
  exit /b 0
)

echo.
echo ==================================================
echo   LocalChat Server is STARTING (PM2 Auto-Restart)
echo   - Starts ONLY when you click start.bat
echo   - If server crashes, PM2 restarts it auto
echo   - Run stop.bat to completely STOP the server
echo ==================================================
echo.

call pm2 describe localchat >nul 2>nul
if %errorlevel%==0 (
  call pm2 restart localchat
) else (
  call pm2 start ecosystem.config.js
)

echo.
call pm2 list
start "" "http://localhost:3000"

echo.
echo Live logs below (closing this window keeps PM2 running; run stop.bat to stop):
echo.
call pm2 logs localchat --lines 20
pause
