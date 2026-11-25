#!/usr/bin/env bash
# Stop and remove the FinAlly container (macOS/Linux). Keeps the data volume.
#
# Usage: scripts/stop_mac.sh
# Data lives in the `finally-data` Docker volume and is never touched here.
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed or not on PATH. Install Docker Desktop: https://www.docker.com/products/docker-desktop/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is installed but not running. Start Docker Desktop and try again." >&2
  exit 1
fi

if docker container inspect finally >/dev/null 2>&1; then
  docker rm -f finally >/dev/null
  echo "FinAlly stopped (data volume finally-data kept)."
else
  echo "FinAlly is not running (data volume finally-data kept)."
fi
exit 0
