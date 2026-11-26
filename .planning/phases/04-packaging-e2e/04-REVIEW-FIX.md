---
phase: 04-packaging-e2e
fixed_at: 2026-11-26T12:20:00Z
review_path: .planning/phases/04-packaging-e2e/04-REVIEW.md
iteration: 1
findings_in_scope: 5
fixed: 4
skipped: 1
status: partial
---

# Phase 4: Code Review Fix Report

**Fixed at:** 2026-11-26T12:20:00Z
**Source review:** .planning/phases/04-packaging-e2e/04-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 5 (WR-01 to WR-05; Info findings out of scope)
- Fixed: 4
- Skipped: 1

**Verification:** `bash -n` on `scripts/start_mac.sh` and `test/run_e2e.sh`; `start_windows.ps1` parsed cleanly with the PowerShell AST parser in a throwaway `mcr.microsoft.com/powershell` container (still pure ASCII with CRLF line endings); `cd test && npm run typecheck` passed; `bash test/run_e2e.sh` ended with **7 passed**. A quoted-argument run (`bash test/run_e2e.sh -g "fresh start"`) selected exactly 1 test. No containers were left running. Port 8000, the `finally-data` volume, `db/finally.db` and `.env` were not touched.

## Fixed Issues

### WR-01: Two fresh-start assertions pass without proving streaming

**Files modified:** `test/e2e/01-fresh-start.spec.ts`
**Commit:** 27b2dcd
**Applied fix:** The test now waits for `price-AAPL` to have a numeric `data-price`, which is only set after a real SSE tick, so the em-dash placeholder is never used as the baseline. It then polls `data-price` until the value changes. The sparkline check now polls `data-points` until it is at least 2, instead of only checking that the `<svg>` exists.

### WR-02: PW_ARGS is word-split and glob-expanded inside the container

**Files modified:** `test/run_e2e.sh`, `test/docker-compose.test.yml`
**Commit:** 03e0738
**Applied fix:** Removed `PW_ARGS`. The `e2e` service now has `entrypoint: ["sh", "-c", "npm ci ... && exec npx playwright test \"$$@\"", "sh"]` and `command: []`, so arguments arrive as a real argv. The runner now:
1. Starts the server with `up -d --build --force-recreate --wait server`.
2. Runs `docker compose run --rm --no-deps -T e2e "$@"`.
3. Always runs `down -v --remove-orphans` and exits with the e2e exit code.

If the server never becomes healthy, the runner prints the server logs and exits non-zero.

### WR-03: The Windows start script hides `docker run` errors but tells the user to "see the output above"

**Files modified:** `scripts/start_windows.ps1`, `scripts/start_mac.sh`
**Commit:** 41b3c33
**Applied fix:**
- **`docker run` output (PowerShell):** Changed `*> $null` to `> $null`. stdout (the container ID) is still discarded, but stderr now reaches the console, which matches the bash script.
- **`.env` copy (PowerShell):** `Copy-Item` now uses `-ErrorAction Stop` inside try/catch. On failure the script prints the exception, then `Could not create .env from .env.example; see the output above.`, and exits 1.
- **`.env` copy (bash):** Added the same check around `cp`, with the byte-identical message (D-05).

### WR-04: The health wait does not notice a crashed container and understates its timeout

**Files modified:** `scripts/start_mac.sh`, `scripts/start_windows.ps1`
**Commit:** d39b5a9
**Applied fix:** Both scripts now use a 60s wall-clock deadline (`SECONDS` in bash, `Get-Date` in PowerShell) instead of 60 iterations, so the existing "within 60s" message is accurate (D-03). After each failed health probe, the scripts run `docker inspect -f '{{.State.Running}}' finally`. If the container is not running, they print `FinAlly container exited during startup; last log lines:` (byte-identical in both scripts) and `docker logs --tail 50 finally`, then exit 1. The bash fail-fast path was exercised against a throwaway exited container (not named `finally`): it exited in about 0.15s and printed the container logs. The PowerShell runtime path was only parse-checked; it was not executed on Windows.

## Skipped Issues

### WR-05: The runtime image runs as root

**File:** `Dockerfile:9-20`
**Reason:** Skipped by a recorded project decision. The container stays root because the user's existing `finally-data` volume is root-owned, and switching to a non-root `USER` would break access to it. See `.planning/phases/04-packaging-e2e/04-RESEARCH.md` and `04-01-SUMMARY.md`.
**Original issue:** There is no `USER` directive, so uvicorn, the LLM client and the SQLite writer run as root inside the container. Volume files are created root-owned, which makes a later move to non-root a migration problem.

---

_Fixed: 2026-11-26T12:20:00Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
