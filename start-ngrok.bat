@echo off
echo ========================================================
echo Starting ngrok tunnel with your permanent static domain:
echo https://showman-obtain-snuggle.ngrok-free.dev
echo ========================================================
"%~dp0ngrok.exe" http 8080 --url https://showman-obtain-snuggle.ngrok-free.dev
pause
