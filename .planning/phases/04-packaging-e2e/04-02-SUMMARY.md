---
phase: 04-packaging-e2e
plan: 02
subsystem: infra
tags: [bash, powershell, docker, launcher]
requires:
  - phase: 04-01
    provides: finally image, /api/health
provides:
  - one-command idempotent start/stop scripts for macOS/Linux and Windows
affects: [04-packaging-e2e e2e plans]
key-files:
  created: [scripts/start_mac.sh, scripts/stop_mac.sh, scripts/start_windows.ps1, scripts/stop_windows.ps1, .gitattributes]
key-decisions:
  - "Container published on 127.0.0.1:8000 only (no-auth app)"
  - "Port check runs after removing our own old container"
requirements-completed: [OPS-03, OPS-04]
duration: 25min
completed: 2026-11-25
---

# Phase 4 Plan 02: Start/stop scripts Summary

Idempotent bash and PowerShell launchers (build-if-missing, replace container, port check, 60s health wait, browser open) with stop scripts that keep the `finally-data` volume.

## Commits
- d981301: bash scripts + .gitattributes (mode 100755 for both)
- 6855885: PowerShell scripts

## Verification
- `bash -n` OK (shellcheck not installed). No docker on PATH: both bash scripts exit 1 with the no-docker message. `--bogus`: exit 2 with usage.
- Real script, `--build`: image rebuilt successfully, then correctly refused with the port-busy message (exit 1). Port 8000 is held by a pre-existing host process, `uv run uvicorn app.main:create_app --port 8000` (PID 13400, started about an hour before my run, not by me). I did not kill it.
- Because of that, the remaining live checks used a scratch copy of the scripts with only the host side of the port changed to 18000 (container port stays 8000), against the real `finally-data` volume, GET requests only:
  - First start exit 0 with starting/waiting/ready messages. Second start exit 0 with no build message and exactly 1 container.
  - Stop: exit 0, container gone, `finally-data` still present. Second stop: exit 0, "not running" message.
  - Before and after snapshots identical (cash 8250.3, GOOGL 10, 11 watchlist tickers, 4 chat messages).
  - Port busy (python http.server on 18000): exit 1 with the port-busy message.
  - Missing `.env` (scratch dir with only `.env.example`): created `.env`, printed both messages, healthy, exit 0. The real `.env` was not touched.
- PowerShell, in `mcr.microsoft.com/powershell@sha256:810c4f1e0c9d23022c3ec18c50a6205ee4b60766f1739d329b2948df1fd7d5b0` (`--network none`, scripts mounted read-only): both files parse with zero errors; `--bogus` exit 2 with usage; start and stop with no docker CLI both exit 1 with the no-docker message.
- Message parity grep: all MSG strings are present verbatim in both bash and PowerShell scripts. No forbidden constructs in the .ps1 files.
- Not run: a live PowerShell run against Docker. 04-05's human checkpoint covers the Windows run.

## Deviations from Plan
- The real-port (8000) live runs were replaced by the 18000 scratch copy, because of the foreign host process on 8000 (see above). The real script's port-busy branch was exercised for real by that process. The scratch copy's ready message still prints 8000, since only the host-side port was substituted.

## Known Stubs
None.

## Threat Flags
None.

## Notes for the user
- A host uvicorn on port 8000 will block `scripts/start_mac.sh` until it is stopped.
- No `finally` container is left running; scratch files cleaned up.

## Self-Check: PASSED
