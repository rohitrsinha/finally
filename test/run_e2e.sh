#!/usr/bin/env bash
# One-command E2E runner: builds the app, runs Playwright in a container, always tears down.
set -uo pipefail
cd "$(dirname "$0")"
export PW_ARGS="$*"
docker compose -f docker-compose.test.yml up --build --force-recreate \
  --abort-on-container-exit --exit-code-from e2e
code=$?
docker compose -f docker-compose.test.yml down -v --remove-orphans
exit "$code"
