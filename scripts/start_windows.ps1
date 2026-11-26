# Launch FinAlly in a single Docker container (Windows PowerShell).
#
# Usage: scripts\start_windows.ps1 [-Build]
#   -Build    force a rebuild of the `finally` image (also accepts --build)
# Run with: powershell -ExecutionPolicy Bypass -File scripts\start_windows.ps1
#
# Set FINALLY_NO_OPEN=1 to skip opening the browser (used by automated checks).
# Data lives in the `finally-data` Docker volume and survives stop/start.
param(
    [switch]$Build,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)

Set-Location (Split-Path -Parent $PSScriptRoot)

foreach ($arg in $Rest) {
    if ($arg -eq "--build") {
        $Build = $true
    } else {
        Write-Host 'Usage: scripts\start_windows.ps1 [-Build]'
        exit 2
    }
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "Docker is not installed or not on PATH. Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
    exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker is installed but not running. Start Docker Desktop and try again."
    exit 1
}

if (-not (Test-Path ".env")) {
    try {
        Copy-Item ".env.example" ".env" -ErrorAction Stop
    } catch {
        Write-Host $_.Exception.Message
        Write-Host "Could not create .env from .env.example; see the output above."
        exit 1
    }
    Write-Host "No .env found; created .env from .env.example."
    Write-Host "WARNING: AI chat needs a real OPENAI_API_KEY in .env (prices and trading work without it)."
}

docker image inspect finally *> $null
$imageMissing = ($LASTEXITCODE -ne 0)
if ($Build -or $imageMissing) {
    Write-Host "Building the finally image (this can take a few minutes)..."
    docker build -t finally .
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Docker build failed; see the output above."
        exit 1
    }
}

# Remove our own old container first so it does not count as "port busy".
docker rm -f finally *> $null

$portBusy = $false
$client = New-Object System.Net.Sockets.TcpClient
try {
    $client.Connect("127.0.0.1", 8000)
    $portBusy = $true
} catch {
    $portBusy = $false
} finally {
    $client.Close()
}
if ($portBusy) {
    Write-Host "Port 8000 is already in use by another process. Stop it and run this script again."
    exit 1
}

Write-Host "Starting FinAlly..."
docker run -d --name finally -v finally-data:/app/db -p 127.0.0.1:8000:8000 --env-file .env finally > $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "docker run failed; see the output above."
    exit 1
}

Write-Host "Waiting for FinAlly to become healthy..."
$healthy = $false
# Wall-clock deadline so the "60s" below is accurate regardless of per-request timeouts.
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
    try {
        Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2 | Out-Null
        $healthy = $true
        break
    } catch {
    }
    # Fail fast if the container already died (bad .env, app crash) instead of waiting it out.
    $running = docker inspect -f '{{.State.Running}}' finally 2> $null
    if ("$running".Trim() -ne "true") {
        Write-Host "FinAlly container exited during startup; last log lines:"
        docker logs --tail 50 finally
        exit 1
    }
    Start-Sleep -Seconds 1
}
if (-not $healthy) {
    Write-Host "FinAlly did not become healthy within 60s; run: docker logs finally"
    exit 1
}

Write-Host "FinAlly is running at http://localhost:8000"

if ($env:FINALLY_NO_OPEN -ne "1") {
    Start-Process "http://localhost:8000"
}
exit 0
