@echo off
setlocal
title CIVIC - Dashboard and Velxio hardware
echo Starting CIVIC - four zones, dashboard and Velxio hardware simulation...
cd /d "%~dp0" || exit /b 1
if not exist "scripts\launch-demo.ps1" (
    echo Keep this launcher in the CIVIC project folder.
    pause
    exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "scripts\launch-demo.ps1" %*
if errorlevel 1 (
    echo CIVIC could not start. Check the message above.
    pause
    exit /b 1
)
exit /b 0
