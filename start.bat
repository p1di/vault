@echo off
echo Starting Vault server...
wsl -d Ubuntu -u root -- bash -c "cd /mnt/c/Users/pd/.gemini/antigravity/scratch/bungleware-vault && ./server"
pause
