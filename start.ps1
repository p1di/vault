Write-Host "Starting Vault server at http://localhost:8080..." -ForegroundColor Cyan
Start-Process "http://localhost:8080"
wsl -d Ubuntu -u root -- bash -c "cd /mnt/c/Users/pd/.gemini/antigravity/scratch/bungleware-vault && ./server"
