@echo off
echo ========================================================
echo Starting Vault Server + Port Bridge + Tailscale Funnel
echo ========================================================
start "Vault Server (WSL)" "%~dp0start.bat"
timeout /t 2 /nobreak >nul
start "Vault 127.0.0.1:8080 Bridge" /min cmd /c python "%~dp0scripts\bridge_8080.py"
timeout /t 1 /nobreak >nul
"C:\Program Files\Tailscale\tailscale.exe" funnel --bg http://127.0.0.1:8080
echo.
"C:\Program Files\Tailscale\tailscale.exe" funnel status
pause
