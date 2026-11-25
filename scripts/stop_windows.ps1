# Stop and remove the FinAlly container (Windows PowerShell). Keeps the data volume.
#
# Usage: scripts\stop_windows.ps1
# Data lives in the `finally-data` Docker volume and is never touched here.

Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "Docker is not installed or not on PATH. Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
    exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker is installed but not running. Start Docker Desktop and try again."
    exit 1
}

docker container inspect finally *> $null
if ($LASTEXITCODE -eq 0) {
    docker rm -f finally *> $null
    Write-Host "FinAlly stopped (data volume finally-data kept)."
} else {
    Write-Host "FinAlly is not running (data volume finally-data kept)."
}
exit 0
