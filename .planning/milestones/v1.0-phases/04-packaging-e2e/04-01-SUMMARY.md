---
phase: 04-packaging-e2e
plan: 01
subsystem: infra
tags: [docker, next-font, healthcheck, compose]
requires:
  - phase: 03
    provides: full backend and frontend app
provides:
  - self-hosted fonts (no network font fetch at build)
  - final multi-stage Dockerfile with HEALTHCHECK, uvicorn as PID 1
  - optional docker-compose.yml using named volume finally-data
affects: [04-packaging-e2e scripts and e2e plans]
tech-stack:
  added: []
  patterns: [next/font/local with variable woff2, exec-form HEALTHCHECK via python urllib]
key-files:
  created: [frontend/app/fonts/Inter-latin-wght.woff2, frontend/app/fonts/JetBrainsMono-latin-wght.woff2, frontend/app/fonts/README.md, docker-compose.yml]
  modified: [frontend/app/layout.tsx, Dockerfile, .dockerignore]
key-decisions:
  - "Fonts copied from cached prior build output; no new dependency"
  - "Container stays root so existing root-owned finally-data volume is writable"
requirements-completed: [OPS-01, OPS-02, OPS-05]
duration: 20min
completed: 2026-11-25
---

# Phase 4 Plan 01: Docker packaging Summary

Self-hosted woff2 fonts via next/font/local, a finalized Dockerfile (uvicorn PID 1, HEALTHCHECK), and a localhost-bound compose wrapper, verified with a scratch-volume persistence round-trip.

## Tasks
1. Fonts: commit c74bb8f. `npm test` 279/279 passed; `npm run build` OK; `--font-inter` present in built CSS; globals.css untouched. The RED docker check (`--target frontend`) printed no Google Fonts error in my run (output was filtered and inconclusive); fix applied regardless.
2. Docker: commit bb599ba.

## Verification results (scratch container finally-verify, volume finally-verify-data, port 18000)
- `docker build -t finally .` succeeded; no "Google Fonts" in log.
- /api/health: `{"status":"ok","market_data":"SimulatorDataSource",...simulated:true}`; `/` 200 with `<html`; `/api/nope` returns `{"detail":"Not found"}` 404.
- Docker health status reached `healthy`.
- Wrote AAPL buy 1, watchlist PYPL (201), chat "hello" (mock). After `docker rm -f` and re-run on same volume: AAPL qty 1 position, cash 9809.93, PYPL in watchlist, 2 chat history messages.
- `docker stop` with SSE client attached: 3.3s.
- compose `config` shows `name: finally-data` and `container_name: finally`.
- Cleanup done: container and finally-verify-data removed; `finally-data` still present and untouched.

## Deviations from Plan
None - plan executed as written.

## Known Stubs
None.

## Threat Flags
None.

## Self-Check: PASSED
