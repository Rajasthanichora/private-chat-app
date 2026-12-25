@echo off
title Stopping LocalChat Server
cd /d "%~dp0"

echo.
echo Stopping LocalChat server...
call pm2 delete localchat >nul 2>nul
if %errorlevel%==0 (
  echo LocalChat server STOPPED.
) else (
  echo LocalChat server was not running.
)
echo.
call pm2 list
pause
