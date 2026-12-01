@echo off
setlocal
echo ========================================================
echo        Setup ngrok Free Persistent Domain for Vault
echo ========================================================
echo.
echo Step 1: Sign up for free at https://ngrok.com (No CC needed)
echo Step 2: Claim your free static domain at:
echo         https://dashboard.ngrok.com/cloud-edge/domains
echo Step 3: Get your Authtoken at:
echo         https://dashboard.ngrok.com/get-started/your-authtoken
echo.
set /p TOKEN="Enter your ngrok Authtoken: "
if "%TOKEN%"=="" (
    echo Authtoken cannot be empty.
    pause
    exit /b 1
)

set /p DOMAIN="Enter your static domain (e.g. yourname.ngrok-free.app): "
if "%DOMAIN%"=="" (
    echo Domain cannot be empty.
    pause
    exit /b 1
)

"%~dp0ngrok.exe" config add-authtoken %TOKEN%

(
    echo @echo off
    echo echo Starting ngrok with static domain: %DOMAIN%...
    echo "%~dp0ngrok.exe" http --domain=%DOMAIN% 8080
    echo pause
) > "%~dp0start-ngrok.bat"

echo.
echo ========================================================
echo Setup complete! Configuration saved to start-ngrok.bat
echo Starting ngrok tunnel now...
echo ========================================================
"%~dp0start-ngrok.bat"
