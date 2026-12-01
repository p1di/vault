@echo off
echo ========================================================
echo Starting Vault Server + Persistent ngrok Tunnel
echo URL: https://showman-obtain-snuggle.ngrok-free.dev
echo ========================================================
start "Vault Server" "%~dp0start.bat"
timeout /t 2 /nobreak >nul
start "ngrok Tunnel" "%~dp0start-ngrok.bat"
