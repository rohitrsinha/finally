#!/usr/bin/env bash
# Launch FinAlly in a single Docker container (macOS/Linux).
#
# Usage: scripts/start_mac.sh [--build]
#   --build   force a rebuild of the `finally` image
#
# Set FINALLY_NO_OPEN=1 to skip opening the browser (used by automated checks).
# Data lives in the `finally-data` Docker volume and survives stop/start.
set -euo pipefail

cd "$(dirname "$0")/.."

BUILD=0
for arg in "$@"; do
  case "$arg" in
    --build) BUILD=1 ;;
    *)
      echo "Usage: scripts/start_mac.sh [--build]" >&2
      exit 2
      ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed or not on PATH. Install Docker Desktop: https://www.docker.com/products/docker-desktop/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is installed but not running. Start Docker Desktop and try again." >&2
  exit 1
fi

if [ ! -f .env ]; then
  if ! cp .env.example .env; then
    echo "Could not create .env from .env.example; see the output above." >&2
    exit 1
  fi
  echo "No .env found; created .env from .env.example."
  echo "WARNING: AI chat needs a real OPENAI_API_KEY in .env (prices and trading work without it)."
fi

if [ "$BUILD" = "1" ] || ! docker image inspect finally >/dev/null 2>&1; then
  echo "Building the finally image (this can take a few minutes)..."
  if ! docker build -t finally .; then
    echo "Docker build failed; see the output above." >&2
    exit 1
  fi
fi

# Remove our own old container first so it does not count as "port busy".
docker rm -f finally >/dev/null 2>&1 || true

if (exec 3<>/dev/tcp/127.0.0.1/8000) 2>/dev/null; then
  echo "Port 8000 is already in use by another process. Stop it and run this script again." >&2
  exit 1
fi

echo "Starting FinAlly..."
if ! docker run -d --name finally -v finally-data:/app/db -p 127.0.0.1:8000:8000 --env-file .env finally >/dev/null; then
  echo "docker run failed; see the output above." >&2
  exit 1
fi

echo "Waiting for FinAlly to become healthy..."
healthy=0
# Wall-clock deadline so the "60s" below is accurate regardless of per-request timeouts.
deadline=$((SECONDS + 60))
while [ "$SECONDS" -lt "$deadline" ]; do
  if curl -fsS --max-time 2 http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
    healthy=1
    break
  fi
  # Fail fast if the container already died (bad .env, app crash) instead of waiting it out.
  if [ "$(docker inspect -f '{{.State.Running}}' finally 2>/dev/null)" != "true" ]; then
    echo "FinAlly container exited during startup; last log lines:" >&2
    docker logs --tail 50 finally >&2 || true
    exit 1
  fi
  sleep 1
done
if [ "$healthy" != "1" ]; then
  echo "FinAlly did not become healthy within 60s; run: docker logs finally" >&2
  exit 1
fi

echo "FinAlly is running at http://localhost:8000"

if [ "${FINALLY_NO_OPEN:-}" != "1" ]; then
  case "$(uname -s)" in
    Darwin) open "http://localhost:8000" >/dev/null 2>&1 || true ;;
    Linux)
      if command -v xdg-open >/dev/null 2>&1; then
        xdg-open "http://localhost:8000" >/dev/null 2>&1 || true
      fi
      ;;
  esac
fi
exit 0
