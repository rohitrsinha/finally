---
phase: 04-packaging-e2e
plan: 05
subsystem: verification
tags: [phase-gate, docker, e2e, human-verify]
requires:
  - phase: 04-04
    provides: full E2E suite
provides:
  - Phase 4 gate results and human verification of one-command launch and persistence
affects: []
key-files:
  created: []
  modified: [.planning/REQUIREMENTS.md]
key-decisions:
  - "OPS-04 kept not-complete: Windows scripts never run on real Windows"
requirements-completed: [OPS-01, OPS-02, OPS-03, OPS-05, TEST-03]
duration: n/a
completed: 2026-11-26
---

# Phase 4 Plan 05: Phase gate and human verification Summary

Automated gate passed and the user approved one-command launch, live visuals, idempotent re-run, and stop/start persistence on macOS. Windows was not tested, so OPS-04 stays partially verified.

## Task 1: Automated phase gate (no commit, read-only)
- Backend pytest: 554 passed; ruff clean
- Frontend vitest: 31 files / 279 tests passed; `npm run build` succeeded
- Test typecheck clean
- `bash test/run_e2e.sh`: exit 0, `7 passed` on two consecutive runs (27.6s, 47.7s)
- Literal `docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally`: /api/health ok after brief startup connection resets, `/` 200, simulator source; container removed afterwards
- Data safety: host db/finally.db sha256 identical before/after; finally-data volume present; GET requests only
- End state: no finally container running, port 8000 free
- The user's local dev server on port 8000 was stopped at their request before the checks.

## Task 2: Human verification (approved for steps 1-5)
Approved: one-command launch, live visuals, idempotent re-run, and stop/start persistence of position, cash, watchlist and chat. Step 6 (real Windows) was NOT tested.

## OPS-04 status: partially verified, unverified on real Windows
Evidence is from 04-02 only: PowerShell 7 in a pwsh container (parse OK, bad flag exit 2, no-docker exit 1). Windows PowerShell 5.1 was never exercised. OPS-04 was reverted to not-complete in REQUIREMENTS.md (plan 04-02 had marked it complete). OPS-01, OPS-02, OPS-03, OPS-05, TEST-03 are complete.

## Deviations from Plan
None. The only change was the REQUIREMENTS.md correction for OPS-04, per the checkpoint instructions.

## Issues / Follow-ups
- Running `scripts/start_mac.sh` while the app is already running opens another browser window or tab. This follows D-03 (every start opens the browser after health passes) combined with D-02 (every start replaces the container). It is not a failure. Possible refinement: skip opening the browser on re-runs, or keep `FINALLY_NO_OPEN=1` as the opt-out.
- Run the Windows scripts on a real Windows machine (PowerShell 5.1) to close OPS-04.

## Self-Check: PASSED
