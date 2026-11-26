#!/usr/bin/env bash
# One-command E2E runner: builds the app, runs Playwright in a container, always tears down.
# Arguments are passed to `playwright test` unchanged, e.g. bash run_e2e.sh -g "fresh start"
set -uo pipefail
cd "$(dirname "$0")"
compose=(docker compose -f docker-compose.test.yml)

code=0
if "${compose[@]}" up -d --build --force-recreate --wait server; then
  # Pass "$@" as real argv (not a flattened string) so quoted args survive intact.
  "${compose[@]}" run --rm --no-deps -T e2e "$@"
  code=$?
else
  code=$?
  echo "E2E server failed to start or become healthy; server logs:" >&2
  "${compose[@]}" logs server >&2
fi
"${compose[@]}" down -v --remove-orphans
exit "$code"
