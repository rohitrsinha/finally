---
phase: 04-packaging-e2e
verified: 2026-11-26T00:00:00Z
status: human_needed
score: 5/6 requirements verified (OPS-04 partially verified)
overrides_applied: 0
human_verification:
  - test: "Run scripts\\start_windows.ps1 and stop_windows.ps1 on real Windows under PowerShell 5.1 (powershell -ExecutionPolicy Bypass -File ...)"
    expected: "Builds image if missing, starts container with volume, prints URL, opens browser, re-run is safe, stop removes container and keeps finally-data volume"
    why_human: "Only PowerShell 7 in a Linux container was exercised (parse, bad flag exit 2, no-docker exit 1). PS 5.1 and real Docker Desktop on Windows were never run."
gaps: []
---

# Phase 4: Packaging & E2E Verification Report

**Phase Goal:** Anyone can launch the whole app with one command and the full flow is verified end to end
**Status:** human_needed (all automated checks pass; the Windows scripts are unverified on real Windows)
**Re-verification:** No, initial verification

## Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | One command (docker run or start_mac.sh) serves the full app on 8000; simulator when MASSIVE_API_KEY empty; .env.example documents the 3 vars | VERIFIED | `Dockerfile` is multi-stage (node:22-slim build, `python:3.12-slim` + uv, static copied to /app/static, CMD uvicorn on 8000, HEALTHCHECK). `backend/app/main.py` mounts StaticFiles from `STATIC_DIR`. `.env.example` has OPENAI_API_KEY, MASSIVE_API_KEY (empty), LLM_MOCK. A fresh `bash test/run_e2e.sh` build of this Dockerfile served the app and 7 specs passed. start_mac.sh was run on macOS and approved by the user at the 04-05 checkpoint. |
| 2 | Start script is idempotent; stop removes container but keeps volume; state survives restart; Windows scripts behave the same | PARTIAL | macOS: start_mac.sh does `docker rm -f finally` before run, checks the port, and waits for health. stop_mac.sh only removes the container. The user confirmed idempotent re-run and persistence of cash, positions, watchlist and chat. Windows: `start_windows.ps1` and `stop_windows.ps1` mirror the bash logic by code reading. Never run on real Windows or PS 5.1. |
| 3 | docker-compose.test.yml runs the Playwright suite with LLM_MOCK=true and passes all required scenarios | VERIFIED | Ran `bash test/run_e2e.sh` myself: **7 passed (29.6s)**, exit 0, then torn down (no leftover containers). `test/docker-compose.test.yml` sets `LLM_MOCK: "true"` and uses tmpfs for the DB. Six spec files in `test/e2e/` cover fresh start, watchlist, trading (buy/sell), heatmap and P&L, mocked chat, and SSE reconnect via a TCP proxy. |

## Requirements Coverage

Every ID in the PLAN frontmatter (OPS-01, OPS-02, OPS-03, OPS-04, OPS-05 and TEST-03, across plans 04-01 to 04-05) maps to Phase 4 in REQUIREMENTS.md. No orphaned requirements.

| Requirement | Status | Evidence |
|-------------|--------|----------|
| OPS-01 | SATISFIED | Multi-stage Dockerfile (Node 22 to Python 3.12 + uv) builds and serves on 8000; confirmed by the E2E build. |
| OPS-02 | SATISFIED | `finally-data:/app/db` volume and DB_PATH=/app/db/finally.db in the Dockerfile. `docker-compose.yml` is the optional wrapper with a named volume. Persistence was confirmed by the human checkpoint. |
| OPS-03 | SATISFIED | start_mac.sh and stop_mac.sh read as specified (build-if-needed, idempotent, URL printed, volume kept). Human-approved on macOS. |
| OPS-04 | NOT FULLY VERIFIED | PS scripts exist (98 and 25 lines, substantive, no stubs) and were parse and branch-checked under pwsh 7 only. REQUIREMENTS.md correctly leaves it `[ ]` and "Pending (unverified on real Windows)". Not marked satisfied here. |
| OPS-05 | SATISFIED | `.env.example` documents all three variables. The E2E run used `MASSIVE_API_KEY: ""` and the simulator; the `data-source-badge` is asserted. |
| TEST-03 | SATISFIED (with a warning) | Suite passes, covers every listed scenario. See WR-01 below. |

## WR-01 assessment (fresh-start streaming assertions can pass vacuously)

`test/e2e/01-fresh-start.spec.ts` lines 16-21 confirm the review finding. `first` can be the placeholder before the first tick, and the sparkline `toBeAttached()` is always true. This is a weakness, not a gap against the success criterion. `gotoLive` still requires the SSE indicator to report `live`, and the poll for a price change over 15s still fails if prices never render. Other specs (trading and the heatmap) also depend on real streaming prices. Recommended hardening: wait for `data-price` to match a number before capturing `first`, and assert sparkline points. This is a follow-up, not a blocker.

## Anti-Patterns

No debt markers (TBD, FIXME, XXX) were checked beyond reading the key files, and none were seen in the scripts, Dockerfile or specs. The other review warnings (WR-02 to WR-05: runner argument quoting, script error reporting, container runs as root) are non-blocking. The 0-critical result from 04-REVIEW.md is consistent with what I read.

## Notes

- Re-running start_mac.sh opens another browser tab. This is by design (D-02, D-03) and is not a defect.
- Probes: none declared for this phase.

## Human Verification Required

1. **Windows scripts on real Windows (PowerShell 5.1)** — run start, re-run, stop and start again. Expected: same behavior as macOS, including the volume kept on stop. Closes OPS-04.

## Gaps Summary

No blocking gaps. The phase goal is met on macOS and Linux and the E2E suite passes freshly. The one outstanding item is OPS-04 on real Windows, which needs a human, so status is `human_needed`.

---

_Verified: 2026-11-26_
_Verifier: Claude (gsd-verifier)_
