---
phase: 04-packaging-e2e
reviewed: 2026-11-26T00:00:00Z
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
  warning: 5
  info: 7
  total: 12
status: issues_found
---

# Phase 4: Code Review Report

**Reviewed:** 2026-11-26T00:00:00Z
**Depth:** standard
**Files Reviewed:** 23
**Status:** issues_found

## Summary

I reviewed the Docker packaging (Dockerfile, .dockerignore, compose), the bash and PowerShell start/stop scripts, and the Playwright E2E harness (compose file, runner, config, specs, helpers, TCP proxy). I also checked them against the backend and frontend code they depend on: `backend/app/config.py` (DB_PATH/STATIC_DIR), `backend/app/llm/mock.py` (the mock regexes match the chat spec prompts), and the frontend test IDs (`Header.tsx`, `PriceCell.tsx`, `Sparkline.tsx`, `Heatmap.tsx`, `PnlPanel.tsx`/`PnlChart.tsx`, `ChatActionRow.tsx`, `ConnectionIndicator.tsx`).

The core packaging is sound:
- The env var names match `AppConfig.from_env`.
- The fonts and `test/package-lock.json` are tracked, so `npm ci` and an offline font build work.
- The Playwright image and `@playwright/test` versions match.
- Ports bind to 127.0.0.1, which fits a no-auth app.
- `.gitattributes` gives `.sh` files LF and `.ps1` files CRLF line endings.
- The `.ps1` files are pure ASCII, so PowerShell 5.1 reads them correctly without a BOM.

I could not prove any blocker. The findings are:
- Two E2E assertions that pass without proving anything.
- Argument quoting in the E2E runner.
- Misleading or missing error reporting in the start scripts.
- The image running as root.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: Two fresh-start assertions pass without proving streaming

**File:** `test/e2e/01-fresh-start.spec.ts:16-21`
**Issue:**
- **Price check (lines 16-19):** `gotoLive` only waits for `connection-indicator[data-status=live]`. It does not wait for a price to render. `PriceCell` renders `fmtPrice(undefined)` (an em-dash placeholder) until the first SSE tick for that ticker arrives. If `first` is captured before then, it is the placeholder, and `.not.toBe(first)` passes on the first real price. The test never shows that the price changes over time.
- **Sparkline check (line 21):** `Sparkline.tsx` always renders the `<svg data-testid="sparkline-AAPL">`, even with 0 points. So `toBeAttached()` is always true and says nothing about sparklines filling in.

**Fix:**
```ts
const price = page.getByTestId("price-AAPL");
await expect(price).toHaveAttribute("data-price", /\d/);          // first real tick
const first = await price.getAttribute("data-price");
await expect.poll(() => price.getAttribute("data-price"), { timeout: 15_000 }).not.toBe(first);

await expect
  .poll(async () => Number(await page.getByTestId("sparkline-AAPL").getAttribute("data-points")), { timeout: 15_000 })
  .toBeGreaterThanOrEqual(2);
```

### WR-02: PW_ARGS is word-split and glob-expanded inside the container

**File:** `test/run_e2e.sh:5`, `test/docker-compose.test.yml:37,41`
**Issue:**
- `export PW_ARGS="$*"` flattens the arguments into one string.
- The container runs `sh -c "... npx playwright test $$PW_ARGS"` with the variable unquoted, so the string is re-split on whitespace and glob-expanded.
- A common call like `bash run_e2e.sh -g "fresh start"` becomes `-g fresh start`. Playwright then treats `start` as a file filter and runs the wrong tests or none.
- Shell metacharacters in the arguments are also interpreted by the container shell.

**Fix:** Pass the arguments through as a real argv instead of a flattened string. For example, have the runner call `docker compose run --rm e2e npx playwright test "$@"` after `up -d --wait server`. Or keep a fixed `command:` and pass arguments after the service name. As a stopgap, document that PW_ARGS must not contain spaces inside an argument.

### WR-03: The Windows start script hides `docker run` errors but tells the user to "see the output above"

**File:** `scripts/start_windows.ps1:71-74` (also `:36`)
**Issue:**
- `docker run ... *> $null` throws away stderr as well as stdout. When the run fails (bad `.env` syntax, name conflict, port bind error), the user only sees "docker run failed; see the output above.", and there is no output above.
- The bash version redirects only stdout, so its message is accurate. The two platforms behave differently.
- Line 36: `Copy-Item ".env.example" ".env"` is not checked. If the copy fails, a non-terminating error is printed and the script continues. It then reports a misleading `docker run --env-file .env` failure.

**Fix:**
```powershell
docker run -d --name finally -v finally-data:/app/db -p 127.0.0.1:8000:8000 --env-file .env finally > $null
if ($LASTEXITCODE -ne 0) { Write-Host "docker run failed; see the output above."; exit 1 }
...
Copy-Item ".env.example" ".env" -ErrorAction Stop
```

### WR-04: The health wait does not notice a crashed container and understates its timeout

**File:** `scripts/start_mac.sh:61-73`, `scripts/start_windows.ps1:77-91`
**Issue:**
- If the container exits on startup (bad env, app import error, volume permission problem), the loop keeps polling for the whole wait.
- Each iteration can take `--max-time 2` / `-TimeoutSec 2` plus a 1s sleep, so the real worst case is about 180s, not the "60s" the message prints.
- Meanwhile the container is already dead and `docker logs finally` would show why.

**Fix:** Inside the loop, check the container state and stop early with the logs. Report the real deadline.
```bash
if [ "$(docker inspect -f '{{.State.Running}}' finally 2>/dev/null)" != "true" ]; then
  echo "FinAlly container exited during startup:" >&2; docker logs --tail 50 finally >&2; exit 1
fi
```
(The PowerShell equivalent is `docker inspect -f '{{.State.Running}}' finally`.)

### WR-05: The runtime image runs as root

**File:** `Dockerfile:9-20`
**Issue:**
- There is no `USER` directive, so uvicorn, the LLM client, and the SQLite writer all run as root inside the container.
- The app has no auth and auto-executes LLM-directed actions. Any future path or exec bug therefore runs with full container privileges.
- The `finally-data` volume files are also created root-owned, which makes a later move to a non-root user a migration problem.

**Fix:**
```dockerfile
RUN useradd --system --uid 10001 app && mkdir -p /app/db && chown -R app:app /app/db
USER app
```
Named volumes take the ownership of the image directory on first mount. Existing root-owned volumes need a one-time `chown` (or an entrypoint that fixes ownership).

## Info

### IN-01: The heatmap `data-sign` regex accepts values the frontend never emits

**File:** `test/e2e/04-portfolio-viz.spec.ts:16`
**Issue:** `signOf` in `frontend/lib/format.ts:62` only returns `up | down | flat`. The regex also allows `gain|loss|neutral|positive|negative|zero`, so a contract change to any of those would go unnoticed.
**Fix:** Use `/^(up|down|flat)$/`.

### IN-02: `afterAll` dereferences an undefined proxy if `beforeAll` fails

**File:** `test/e2e/06-sse-reconnect.spec.ts:6,13-15`
**Issue:** If `startProxy` rejects (for example, port 8001 is busy), `proxy` stays undefined. `proxy.close()` then throws a TypeError that hides the real error.
**Fix:** Use `let proxy: Proxy | undefined;` and `await proxy?.close();` (and `proxy?.restore()` in `finally`).

### IN-03: The proxy port 8001 is hard-coded

**File:** `test/e2e/06-sse-reconnect.spec.ts:10`
**Issue:** This works inside the e2e container, but a host run (the default `BASE_URL=http://localhost:8000`) fails if 8001 is in use.
**Fix:** Listen on port 0 and read `server.address().port` in `startProxy`.

### IN-04: `readUsd` returns NaN when the header shows its error state

**File:** `test/e2e/helpers.ts:8-12`
**Issue:** `Header.tsx` renders an em-dash with `data-loading="false"` when the portfolio fetch fails. `Number("—")` is `NaN`, so the comparisons fail with unclear messages.
**Fix:** Assert `Number.isFinite(n)` with a clear message before returning.

### IN-05: The specs depend on order and on a fresh DB

**File:** `test/playwright.config.ts:7-8`, `test/e2e/01-fresh-start.spec.ts:12-13`
**Issue:** The config comment documents this, but `npm test` against a local dev server with an existing `db/finally.db` fails at the `$10,000.00` assertions.
**Fix:** Add a note to `test/package.json`'s `test` script or the README that host runs need a fresh DB, or skip the cash assertions when `BASE_URL` is not the compose server.

### IN-06: `.dockerignore` only excludes the root `.env`

**File:** `.dockerignore:7`
**Issue:** `frontend/.env.local` and similar files are copied by `COPY frontend/ ./` and can be baked into the static build if they hold `NEXT_PUBLIC_*` values.
**Fix:** Add `**/.env` and `**/.env.*` (and re-include `!.env.example` if it is ever needed).

### IN-07: The compose wrapper can serve a stale image, and `env_file.required` needs a recent Compose

**File:** `docker-compose.yml:5-12`
**Issue:**
- With both `build: .` and `image: finally` set, `docker compose up` reuses an existing `finally` image even after source changes, and does not rebuild.
- The long-form `env_file` with `required: false` needs Docker Compose 2.24 or newer. Older versions reject the file.
- `scripts/start_mac.sh` also assumes `curl` is installed without checking for it.

**Fix:** Document `docker compose up --build`, and note the minimum Compose version in the file header.

---

_Reviewed: 2026-11-26T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
