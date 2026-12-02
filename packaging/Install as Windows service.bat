@echo off
rem Installs MicroLIMS Lite as a Windows service that starts automatically with the PC.
rem Right-click this file and choose "Run as administrator".
cd /d "%~dp0"
sc create "MicroLIMS Lite" binPath= "\"%~dp0MicroLimsLite.Api.exe\"" start= auto DisplayName= "MicroLIMS Lite"
sc description "MicroLIMS Lite" "Microbiology results tracking (web app on port 8000)"
sc start "MicroLIMS Lite"
netsh advfirewall firewall add rule name="MicroLIMS Lite" dir=in action=allow protocol=TCP localport=8000
echo.
echo Installed. Open http://localhost:8000 (or http://%COMPUTERNAME%:8000 from other PCs).
pause
