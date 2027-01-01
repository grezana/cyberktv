@echo off
setlocal
cd /d "%~dp0"
title CyberKTV
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 18 or later from https://nodejs.org and open this file again.
  pause
  exit /b 1
)
node -e "if (+process.versions.node.split('.')[0] < 18) process.exit(1)"
if errorlevel 1 (
  echo Please update Node.js to version 18 or later.
  pause
  exit /b 1
)
node -e "for(const dep of Object.keys(require('./package.json').dependencies))require.resolve(dep)" >nul 2>&1
if errorlevel 1 (
  echo Installing CyberKTV dependencies...
  call npm.cmd install --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (
    echo Installation failed. Check the internet connection and try again.
    pause
    exit /b 1
  )
)
node launch.js
if errorlevel 1 pause
