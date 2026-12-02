@echo off
title MicroLIMS Lite
cd /d "%~dp0"
echo Starting MicroLIMS Lite...
echo.
echo   On this PC:          http://localhost:8000
echo   From other PCs:      http://%COMPUTERNAME%:8000
echo.
echo Keep this window open while people are using MicroLIMS Lite.
echo Close it (or press Ctrl+C) to stop the server.
echo.
start "" http://localhost:8000
MicroLimsLite.Api.exe
pause
