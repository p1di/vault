@echo off
echo ========================================================
echo Enabling Tailscale Funnel for Vault (http://127.0.0.1:8080)...
echo Your public https://^<device^>.^<tailnet^>.ts.net URL stays permanent!
echo ========================================================
"C:\Program Files\Tailscale\tailscale.exe" funnel --bg http://127.0.0.1:8080
echo.
"C:\Program Files\Tailscale\tailscale.exe" funnel status
pause
