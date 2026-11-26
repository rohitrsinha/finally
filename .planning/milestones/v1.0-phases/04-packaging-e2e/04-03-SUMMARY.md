---
phase: 04-packaging-e2e
plan: 03
subsystem: testing
tags: [playwright, docker-compose, e2e]
requires:
  - phase: 04-01
    provides: Dockerfile with HEALTHCHECK
provides:
  - isolated one-command E2E harness (test/run_e2e.sh)
  - specs for fresh start, watchlist add/remove, buy/sell
affects: [04-04 e2e specs]
tech-stack:
  added: ["@playwright/test 1.65.1", "typescript 5.9.3", "@types/node 22.20.5"]
  patterns: [compose app + Playwright image with matching version, tmpfs DB, empty API keys]
key-files:
  created: [test/package.json, test/package-lock.json, test/tsconfig.json, test/playwright.config.ts, test/docker-compose.test.yml, test/run_e2e.sh, test/e2e/helpers.ts, test/e2e/01-fresh-start.spec.ts, test/e2e/02-watchlist.spec.ts, test/e2e/03-trading.spec.ts]
key-decisions:
  - "Compose service named `server` (not `app`) because Chromium force-upgrades http://app to HTTPS via .app HSTS preload"
requirements-completed: [TEST-03]
duration: 15min
completed: 2026-11-25
---

# Phase 4 Plan 03: E2E harness Summary

`bash test/run_e2e.sh` builds the image, runs it on a tmpfs DB with LLM_MOCK=true and blank API keys (no published ports), runs 3 Playwright specs in the official container, and always tears down.

## Tasks
1. Harness + fresh-start spec: ddd8005
2. Watchlist and trading specs: 50e593b

## Verification
- `npm run typecheck` clean.
- Leak check: `config` with fake host keys gives 0 matches of the fake keys; no env_file, finally-data, ./db, or ports in non-comment lines.
- Two consecutive runs of `bash test/run_e2e.sh`: both exit 0, `3 passed` (5.0s and 6.2s).
- No finally-e2e containers left; `finally-data` volume intact; dev server on 8000 untouched.

## Deviations from Plan
**[Rule 1 - Bug] Service renamed app -> server.** First run failed with `net::ERR_SSL_PROTOCOL_ERROR at http://app:8000/` because `.app` is HSTS-preloaded. Renamed the compose service and BASE_URL host to `server`; commented in the compose file.

## Known Stubs
None.

## Threat Flags
None.

## Self-Check: PASSED
