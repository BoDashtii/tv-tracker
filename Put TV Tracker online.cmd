@echo off
title Put TV Tracker online
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" cloud\put-online.mjs
echo.
pause
