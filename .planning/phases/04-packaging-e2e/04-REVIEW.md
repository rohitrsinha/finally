---
phase: 04-packaging-e2e
reviewed: 2026-11-26T18:45:00Z
depth: standard
files_reviewed: 23
files_reviewed_list:
  - .dockerignore
  - .gitattributes
  - Dockerfile
  - docker-compose.yml
  - frontend/app/fonts/README.md
  - frontend/app/layout.tsx
  - scripts/start_mac.sh
  - scripts/start_windows.ps1
  - scripts/stop_mac.sh
  - scripts/stop_windows.ps1
  - test/docker-compose.test.yml
  - test/e2e/01-fresh-start.spec.ts
  - test/e2e/02-watchlist.spec.ts
  - test/e2e/03-trading.spec.ts
  - test/e2e/04-portfolio-viz.spec.ts
  - test/e2e/05-chat.spec.ts
  - test/e2e/06-sse-reconnect.spec.ts
  - test/e2e/helpers.ts
  - test/e2e/proxy.ts
  - test/package.json
  - test/playwright.config.ts
  - test/run_e2e.sh
  - test/tsconfig.json
findings:
  critical: 0
  warning: 0
  info: 10
  total: 10
status: issues_found
---

# Phase 4: Code Review Report (re-review after fixes)

**Reviewed:** 2026-11-26T18:45:00Z
**Depth:** standard
**Files Reviewed:** 23
**Status:** issues_found (Info only)

## Narrative Findings (AI reviewer)

## Summary

This re-review covers the packaging and E2E files after the WR-01 to WR-04 fixes (commits 27b2dcd, 03e0738, 41b3c33, d39b5a9). I focused on the changed areas and checked them for regressions.

- **WR-01 (fresh-start spec):** Verified against `frontend/components/PriceCell.tsx:43`. `data-price` is omitted while `price === undefined`, so the `/\d/` wait captures a real SSE price before the change is asserted. `Sparkline.tsx:31` emits `data-points={count}`, so the `>= 2` poll proves the sparkline is filling. `Number(null)` gives 0, so a missing attribute keeps polling instead of passing. The fix is correct.
- **WR-02 (argument passing):** `entrypoint: ["sh","-c","... exec npx playwright test \"$$@\"","sh"]` with `command: []` passes arguments from `docker compose run e2e "$@"` as `$1..$n`. `$$` is the correct Compose escape. Under `/bin/bash` 3.2.57 I confirmed two things: `"$@"` with zero arguments under `set -u` does not trip "unbound variable", and `$?` in the `else` branch of `if cmd` holds `cmd`'s exit status. The runner's exit-code handling is correct.
- **WR-03 (error surfacing):** Both start scripts now report `.env` copy failures and `docker run` failures. PowerShell's `> $null` drops only stdout.
- **WR-04 (health wait):** The 60s wall-clock deadline uses `SECONDS` (bash 3.2 compatible) and `Get-Date`. The container-exit check runs after each failed probe in both scripts.
- **PowerShell parameter binding:** Checked in a `pwsh` container. Both `-Build` and `--build` bind to `$Build` correctly.
- **D-05 (identical messages):** All user-facing messages are byte-identical across `start_mac.sh`/`start_windows.ps1` and `stop_mac.sh`/`stop_windows.ps1`. This includes the new `Could not create .env from .env.example; see the output above.` and `FinAlly container exited during startup; last log lines:`. The only difference is the usage line, which names each platform's own script. All four scripts are pure ASCII. `.gitattributes` gives CRLF for `.ps1` files on checkout, which Windows PowerShell 5.1 needs.

I found no Critical or Warning issues. The remaining items are Info: robustness and maintainability notes, several carried over from the previous review because they are still present.

## Info

### IN-01: Fail-fast check treats a failed `docker inspect` as "container exited"

**File:** `scripts/start_mac.sh:74`, `scripts/start_windows.ps1:95-96`
**Issue:** stderr is discarded, and anything other than `true` (including empty output when the Docker CLI or daemon briefly fails) is treated as a crash. A short Docker Desktop hiccup would print "container exited during startup" and exit 1 while the container is actually still starting. This is unlikely, and the message is followed by `docker logs`, so the user can still diagnose it.
**Fix:** Only fail fast on a definite `false`:
```bash
state="$(docker inspect -f '{{.State.Running}}' finally 2>/dev/null || echo unknown)"
if [ "$state" = "false" ]; then ...
```
Apply the same change in PowerShell (`if ("$running".Trim() -eq "false")`). The 60s deadline still covers the "unknown" case. Keep the messages identical.

### IN-02: The runner's failure branch always says "server logs", even when the build failed

**File:** `test/run_e2e.sh:13-17`
**Issue:** If `up --build` fails at the image build stage, no server container exists. The runner prints "E2E server failed to start or become healthy; server logs:" followed by empty `compose logs` output. The build error is shown above it, so this is only cosmetic. There is also no `trap` for INT/TERM. Teardown relies on `docker compose` exiting normally (not by signal) when the user presses Ctrl-C, and on `--force-recreate` cleaning up on the next run.
**Fix:** Optionally use `trap '"${compose[@]}" down -v --remove-orphans' EXIT` instead of the inline `down`, and word the message as "failed to build, start or become healthy".

### IN-03: The E2E container writes root-owned reports into the bind-mounted `test/` directory

**File:** `test/docker-compose.test.yml:37-38`
**Issue:** The Playwright image runs as root and writes `test/test-results/` and `test/playwright-report/` through the `.:/work` bind mount. On Linux hosts (not Docker Desktop) these files are root-owned, and a later local `npx playwright test` fails with EACCES when it clears `test-results`. Both paths are gitignored, so only local use is affected.
**Fix:** Add `user: "${UID:-1000}:${GID:-1000}"` and set `HOME=/tmp` for npm, or `chown` the outputs at the end of the entrypoint.

### IN-04: The heatmap `data-sign` regex accepts values the frontend never emits (carried over)

**File:** `test/e2e/04-portfolio-viz.spec.ts:16`
**Issue:** The regex lists nine possible values. A future regression that emits, for example, "neutral" instead of the real sign vocabulary would still pass.
**Fix:** Match only the values `Heatmap.tsx:110` actually produces (from `signOf`: `up|down|flat`).

### IN-05: `afterAll` dereferences an undefined proxy if `beforeAll` fails (carried over)

**File:** `test/e2e/06-sse-reconnect.spec.ts:6,13-15`
**Issue:** If `startProxy` rejects (for example, port 8001 is busy), `proxy` stays unassigned and `afterAll` throws a TypeError, which hides the real failure.
**Fix:** `let proxy: Proxy | undefined;` and `await proxy?.close();`.

### IN-06: Proxy port 8001 is hard-coded (carried over)

**File:** `test/e2e/06-sse-reconnect.spec.ts:10`
**Issue:** Local (non-Docker) runs fail if anything is already on port 8001.
**Fix:** Listen on port 0 and read `server.address().port` in `startProxy`.

### IN-07: `readUsd` returns NaN in the header error state (carried over)

**File:** `test/e2e/helpers.ts:8-12`
**Issue:** When the portfolio fetch fails, `data-loading` becomes "false" while the text is a placeholder, so `Number(...)` returns NaN. The trading spec's comparisons then fail with an unclear "NaN < 10000" message.
**Fix:** `expect(Number.isFinite(n)).toBe(true)` inside `readUsd`, or wait for `/\$\d/` text first.

### IN-08: The specs depend on run order and on one shared fresh DB, and `forbidOnly` is not set (carried over plus new note)

**File:** `test/playwright.config.ts:6-9`
**Issue:** `01-fresh-start` asserts `$10,000.00`, and `05-chat` assumes PYPL was removed by `02`. Running a single later spec against a used DB, or reordering the files, breaks these assumptions. The e2e container also sets `CI=1`, but the config never uses it, so a stray `test.only` would silently cut the suite down to one test.
**Fix:** Add `forbidOnly: !!process.env.CI`, and document the ordering dependency at the top of each spec that relies on it.

### IN-09: `.dockerignore` and the compose wrapper (carried over)

**File:** `.dockerignore:7`, `docker-compose.yml:5-12`
**Issue:** Only the root `.env` is excluded, so a `frontend/.env*` or `backend/.env*` added later would be copied into the build context. `docker compose up` reuses an existing `finally` image without rebuilding. It also conflicts by `container_name` with a container started by the start scripts. `env_file.required` needs Compose 2.24 or later.
**Fix:** Use `**/.env` and `**/.env.*` together with `!.env.example`. Document `docker compose up --build`, and that the wrapper and the scripts are mutually exclusive.

### IN-10: The runtime image runs as root (accepted decision, not re-raised)

**File:** `Dockerfile:9-20`
**Issue:** There is no `USER` directive. This is a recorded project decision (previous WR-05 was skipped): the user's existing `finally-data` volume is root-owned, so switching to non-root would break it. See `04-REVIEW-FIX.md`. Listed only for traceability.
**Fix:** None now. If non-root is ever adopted, add a one-time `chown` migration step for `/app/db`.

---

_Reviewed: 2026-11-26T18:45:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
