@echo off
rem Right-click and "Run as administrator". Your data folder is NOT deleted.
sc stop "MicroLIMS Lite"
sc delete "MicroLIMS Lite"
netsh advfirewall firewall delete rule name="MicroLIMS Lite"
pause
