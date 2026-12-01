@echo off
echo ========================================================
echo Starting Cloudflare Tunnel for Vault (port 8080)...
echo No credit card or account needed!
echo Look below for your public https://*.trycloudflare.com URL
echo ========================================================
"%~dp0cloudflared.exe" tunnel --url http://localhost:8080
pause
