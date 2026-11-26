# Phase 4: Packaging & E2E - Research

**Researched:** 2026-11-25
**Domain:** Docker packaging (uv + Next.js static export), bash/PowerShell launch scripts, Playwright E2E in docker-compose
**Confidence:** HIGH on repo facts (verified by running things); MEDIUM on Playwright/SSE tactics (spike recommended)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Build the image only when it does not exist yet or when `--build` is passed (`-Build` or equivalent on PowerShell). No source-change detection, and no rebuild on every start.
- **D-02:** Every start replaces the container: stop and remove any existing `finally` container, then run a new one. Re-running is always safe and always picks up `.env` changes. The `finally-data` volume is never removed or recreated by start.
- **D-03:** After `docker run`, poll `GET /api/health` until it is healthy, with a timeout of about 60s. Then print `http://localhost:8000` and open the default browser (`open` on macOS, `xdg-open` on Linux when available, `Start-Process` on Windows). On timeout, print a failure message with a hint to check `docker logs finally`, and exit non-zero.
- **D-04:** If `.env` is missing at the project root, copy `.env.example` to `.env`, then warn that AI chat needs a real `OPENAI_API_KEY`, and continue. The app still runs: simulator prices and trading work, and chat shows its not-configured copy because Phase 3 treats the placeholder key as unconfigured.
- **D-05:** The Mac and Windows scripts behave the same: same flags, same messages, same order of steps.

### Claude's Discretion
- **E2E state and isolation:** Each run starts on a fresh, throwaway DB (an ephemeral volume or a scratch `DB_PATH` in the test compose). It must never use the `finally-data` volume or `db/finally.db`. Pinning `SIMULATOR_SEED` is recommended. Tests may share state in a fixed order or reset between tests. A test-only reset endpoint is allowed only if env-gated and unreachable in the normal image.
- **SSE reconnection test:** Choose the approach (container restart, blocking the route in Playwright, or browser offline mode). Passing means `connection-indicator` leaves the connected state, then returns to connected, and prices update again.
- **E2E run surface:** `docker-compose.test.yml` in `test/` runs the app container plus a Playwright container (official Playwright image); no browser deps in the production image. Chromium only is fine. Keep traces and screenshots on failure. Running against a locally started app is optional.
- **Test environment secrets:** Test compose forces `LLM_MOCK=true` and must not pass a real `OPENAI_API_KEY` or `MASSIVE_API_KEY` to the app container (03-SECURITY.md stale-key warning).
- **Dockerfile finalization:** Build on the skeleton. HEALTHCHECK, non-root, `.dockerignore` fixes, layer caching are the planner's call, as long as the PLAN.md `docker run` command works unchanged.
- **Stop scripts:** Stop and remove the `finally` container if it exists, never remove the volume, succeed when nothing is running, print a short confirmation.
- **Edge cases not discussed:** Docker not installed or not running, port 8000 in use. Fail fast with a clear message.

### Deferred Ideas (OUT OF SCOPE)
None. Cloud deployment (Terraform for App Runner in `deploy/`) is a stretch goal and not part of this phase.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| OPS-01 | Single Docker image builds and serves app on 8000 | Dockerfile skeleton: Python stage verified working; frontend stage FAILS (Google Fonts, see Pitfall 1) |
| OPS-02 | `docker run -v finally-data:/app/db ...` persists data | `DB_PATH=/app/db/finally.db`; root user keeps existing volume writable (Pitfall 4) |
| OPS-03 | start/stop scripts (mac + windows), idempotent | Script patterns section; D-01..D-05 |
| OPS-04 | Simulator default when `MASSIVE_API_KEY` empty | Verified: container health returned `SimulatorDataSource` |
| OPS-05 | `.env.example` documents 3 variables | Already present and correct; verify-only |
| TEST-03 | Playwright E2E via `docker-compose.test.yml`, LLM_MOCK=true | Compose + spec design sections |
</phase_requirements>

## Summary

The existing Dockerfile skeleton is nearly right. I ran it: the **Python stage works** (uv sync --frozen, app starts, `/api/health` returns `{"status":"ok","market_data":"SimulatorDataSource",...}`, `/` returns 200 from `STATIC_DIR`, `/api/nope` returns JSON 404, `db/finally.db` created in `/app/db`). The **frontend stage fails** on `docker build` because `frontend/app/layout.tsx` uses `next/font/google` (Inter, JetBrains_Mono), which fetches from fonts.googleapis.com at build time. In this machine's Docker Desktop (HTTP proxy configured; Node's undici fetch ignores proxy env and times out) the fetch fails and the Turbopack build errors out. This is a real OPS-01 blocker and will recur on any proxied/offline/CI network. Fix: self-host the fonts (`next/font/local`, keeping the `--font-inter`/`--font-jetbrains` variable names so `globals.css` is untouched).

Everything else the E2E suite needs already exists: stable `data-testid`s, `connection-indicator[data-status=live|reconnecting|offline]`, `data-source-badge`, the keyword mock LLM, `/api/health`, lazy DB init and `STATIC_DIR` serving. No app code gaps beyond the font fix were found. The only design-heavy item is the SSE reconnection test: an already-open EventSource is not killed by `page.route` or reliably by `context.setOffline`, so recommend a tiny in-test TCP proxy (Node `net`) between browser and app that can sever and restore connections.

**Primary recommendation:** (1) self-host fonts so `docker build` works offline; (2) finalize Dockerfile (direct uvicorn, `PATH=/app/.venv/bin`, HEALTHCHECK via python urllib, stay root); (3) scripts per D-01..D-05; (4) `test/` Playwright project pinned to the same version as image `mcr.microsoft.com/playwright:v1.65.1-noble`, workers=1 serial specs, fresh tmpfs DB, SIMULATOR_SEED pinned; (5) SSE reconnect via an in-process TCP proxy fixture.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Serve static UI + API on :8000 | API / Backend (FastAPI StaticFiles) | CDN / Static (baked `/app/static`) | Single origin, `app.mount("/")` after API routes |
| Persistence across restarts | Database / Storage (SQLite on named volume) | Docker runtime | `finally-data:/app/db` |
| Readiness signal | API / Backend (`/api/health`) | Docker HEALTHCHECK, scripts | One endpoint for scripts, compose, and healthcheck |
| Launch/stop orchestration | Host scripts (bash/PowerShell) | Docker CLI | Wraps `docker build/run/rm` |
| E2E browser | Playwright container | App container via compose network | Keeps browsers out of prod image |
| Mock LLM | API / Backend (`LLM_MOCK`) | — | Deterministic triggers already implemented |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@playwright/test` | 1.65.1 (exact pin) | E2E runner in `test/` | [VERIFIED: npm view] latest 1.65.1; must equal image tag |
| `mcr.microsoft.com/playwright` | `v1.65.1-noble` | Container with Chromium + deps | [VERIFIED: docker manifest inspect] tag exists; official docs say match image tag to lib version [CITED: playwright.dev/docs/docker] |
| `ghcr.io/astral-sh/uv` | 0.13.9 (existing) | uv binary copy | already in skeleton, worked |
| node:22-slim / python:3.12-slim | existing | build / runtime | worked (npm ci OK) |
| `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` | 5.3.0 | woff2 files for `next/font/local` | [VERIFIED: npm view version] [ASSUMED: package legitimacy, slopcheck not run; they are the widely used Fontsource packages; planner may gate with a human-verify or instead commit woff2 files directly] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Fontsource packages | Commit woff2 files to `frontend/app/fonts/` | No new dependency/legitimacy question; larger repo diff. Either is fine. |
| In-test TCP proxy for SSE drop | `docker compose restart app` | Needs docker socket in Playwright container; more brittle |
| In-test TCP proxy | `context.setOffline(true)` | Unverified that it kills an established SSE stream; use only as fallback |

**Installation (test/):**
```bash
cd test && npm init -y   # then set private, scripts, and:
npm install -D --save-exact @playwright/test@1.65.1 typescript
```
Note `test/node_modules` currently holds a partial macOS install (`playwright`, `playwright-core`, `typescript`, no package.json). It is gitignored; delete/ignore it and mount an anonymous volume over `/work/node_modules` in compose so the container runs its own Linux `npm ci`.

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| @playwright/test | npm | years | very high | github.com/microsoft/playwright | not run | Approved (first-party, already installed in `test/node_modules`) [ASSUMED tag] |
| @fontsource-variable/inter | npm | years | high | github.com/fontsource/font-files | not run | [ASSUMED] gate or use committed woff2 instead |
| @fontsource-variable/jetbrains-mono | npm | years | high | github.com/fontsource/font-files | not run | [ASSUMED] same |

slopcheck was not run; all non-Playwright packages are tagged `[ASSUMED]`. Planner: either commit woff2 files (no dependency) or add a `checkpoint:human-verify` before installing Fontsource.

## Architecture Patterns

### System Architecture Diagram

```
User -> scripts/start_*.sh|ps1
          |  docker present? daemon up? port 8000 free? .env (copy example if absent)
          |  image missing or --build -> docker build -t finally .
          |  docker rm -f finally ; docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally
          |  poll GET /api/health (<=60s) -> print URL -> open browser
          v
 [container :8000] uvicorn -> FastAPI: /api/* routers (+ /api/stream/prices SSE) ; "/" StaticFiles(/app/static) ; SQLite /app/db/finally.db (volume)

E2E: docker compose -f test/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from e2e
  [app: image built from root Dockerfile, LLM_MOCK=true, keys blank, tmpfs /app/db, SIMULATOR_SEED]
        ^ healthcheck (/api/health)            ^ depends_on: service_healthy
  [e2e: playwright:v1.65.1-noble, npm ci, npx playwright test] -> (SSE spec only) in-process TCP proxy -> app:8000
        -> test/playwright-report, test/test-results (bind mount, gitignored already)
```

### Recommended Project Structure
```
scripts/{start_mac.sh,stop_mac.sh,start_windows.ps1,stop_windows.ps1}
docker-compose.yml            # optional convenience wrapper (named volume finally-data)
Dockerfile  .dockerignore
test/
  package.json  package-lock.json  playwright.config.ts  tsconfig.json
  docker-compose.test.yml
  e2e/{helpers.ts, proxy.ts, 01-fresh-start.spec.ts, 02-watchlist.spec.ts, 03-trading.spec.ts,
       04-portfolio-viz.spec.ts, 05-chat.spec.ts, 06-sse-reconnect.spec.ts}
frontend/app/fonts/ (if committing woff2)
```

### Pattern 1: Finalized Dockerfile (changes vs skeleton)
- Keep both stages, uv copy, `uv sync --frozen --no-dev --no-install-project`, `COPY backend/app`, static copy. Verified working.
- `ENV PATH="/app/.venv/bin:$PATH"` and `CMD ["uvicorn","app.main:create_app","--factory","--host","0.0.0.0","--port","8000","--timeout-graceful-shutdown","3"]`: uvicorn is PID 1, receives SIGTERM directly (fast `docker stop`). Keep `--timeout-graceful-shutdown 3` (main.py docstring: shutdown hangs on open SSE otherwise). `uv run --no-sync` also works (verified) so this is optional polish.
- `HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2).status==200 else 1)"` (slim image has no curl). [ASSUMED: syntax correct; planner should test]
- Cache order already good: lockfile layer before source copy; frontend `package*.json` before sources.
- `.dockerignore`: current content is adequate (`.git`, node_modules, frontend/.next, frontend/out, test, db, .env, .planning, venvs). Add `.github`, `planning`, `backend/tests`, `**/*.md` except `backend/README.md` is REQUIRED by `COPY backend/README.md` (pyproject readme) so do NOT ignore it.
- **Stay root** (see Pitfall 4).

### Pattern 2: Static export under FastAPI
`StaticFiles(directory, html=True)` mounted at `/` after API routes; `frontend/out` has `index.html`, `404.html`, `_next/`. Single-page app with no client routes, so no SPA fallback needed; verified `/` returns 200 in the container. Unknown `/api/*` returns JSON 404 via explicit catch-all. [VERIFIED: ran container]

### Pattern 3: start script flow (identical in bash and PowerShell, D-05)
1. `cd` to repo root (script dir/..). Parse flag `--build` / `-Build`.
2. `docker` on PATH? `docker info` succeeds? else print clear message, exit 1.
3. `.env` missing -> copy `.env.example`, warn about `OPENAI_API_KEY`.
4. Image check: `docker image inspect finally >/dev/null 2>&1` fails or `--build` -> `docker build -t finally .`
5. Port check: remove old container first (D-02) so its own port 8000 binding is freed, THEN check whether 8000 is still in use (`lsof -iTCP:8000 -sTCP:LISTEN` / `nc -z localhost 8000` on bash; `Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue` on PowerShell) and fail with message if something else holds it. Order matters, otherwise the script blocks on its own previous container.
6. `docker rm -f finally 2>/dev/null || true`; `docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally`.
7. Poll health ~60 x 1s (`curl -fs http://localhost:8000/api/health`; PowerShell `Invoke-RestMethod -TimeoutSec 2` in try/catch). On timeout: message "check `docker logs finally`", exit 1.
8. Print URL, open browser: `open` (Darwin), `xdg-open` if present (Linux), `Start-Process` (Windows). Skip opening silently if no opener.
Bash: `set -euo pipefail`; avoid `docker rm -f` failing under `set -e` with `|| true`. PowerShell: `$ErrorActionPreference = "Stop"` but check `$LASTEXITCODE` after each docker call (native commands do not throw). Stop script: `docker rm -f finally` (ignore absence), print "FinAlly stopped (data volume finally-data kept)". Never `docker volume rm`. Bash scripts need `chmod +x` committed (`git update-index --chmod=+x`).
Note: `--env-file .env` with Docker keeps quotes literally and does not strip comments inline; keep `.env.example` simple `KEY=value` lines (it already is).

### Pattern 4: Playwright config
```ts
// test/playwright.config.ts  (Source: playwright.dev/docs/test-configuration, [CITED])
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,                       // shared DB, ordered specs
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:8000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
```
Use a wide viewport: the layout is desktop-first and the chat dock may collapse at narrow widths (`chat-rail`/`chat-collapse` exist).

### Pattern 5: docker-compose.test.yml
```yaml
services:
  app:
    build: { context: .., dockerfile: Dockerfile }
    environment:
      LLM_MOCK: "true"
      OPENAI_API_KEY: ""          # explicit empty: a bare key name would inherit the host value
      MASSIVE_API_KEY: ""
      SIMULATOR_SEED: "42"
      SIMULATOR_EVENT_PROBABILITY: "0"
    tmpfs: [/app/db]              # fresh throwaway DB each run, never finally-data
    healthcheck: { test: ["CMD","python","-c","import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2)"], interval: 2s, timeout: 3s, retries: 30 }
  e2e:
    image: mcr.microsoft.com/playwright:v1.65.1-noble
    working_dir: /work
    ipc: host
    init: true
    depends_on: { app: { condition: service_healthy } }
    environment: { BASE_URL: "http://app:8000", CI: "1" }
    volumes: [".:/work", "/work/node_modules"]
    command: sh -c "npm ci && npx playwright test"
```
No `env_file` anywhere; do not pass the repo `.env` (it holds a real OpenAI key). [ASSUMED: tmpfs on `/app/db` works with sqlite WAL; it is standard Linux tmpfs so expected fine]. Run: `docker compose -f test/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from e2e`, then `down -v`. The `.:/work` mount is `test/` because compose paths are relative to the compose file. `PLAYWRIGHT_BROWSERS_PATH` is preset in the image, so no `playwright install` needed as long as lib version == image version (pin exactly).

### Pattern 6: SSE reconnection (recommended: in-process TCP proxy)
Facts from code: server sends `retry: 1000`; client `onerror` -> `setStatus("reconnecting")`; if failure persists 10s -> `offline`; `onopen` -> `markOpen()` -> `live`. `connection-indicator` exposes `data-status` = `live|reconnecting|offline`.
Problem: `page.route` only intercepts new requests, so it cannot cut the already-open stream; `context.setOffline` behaviour on an established stream is unverified (LOW). Reliable approach: a ~30-line Node `net` proxy started inside the Playwright container (worker-scoped fixture; workers=1), listening on e.g. port 8001 and forwarding to `app:8000`, with `sever()` (destroy all sockets + stop accepting/immediately destroy new ones) and `restore()`. The SSE spec uses `baseURL` = proxy for that test only (`test.use({ baseURL: "http://localhost:8001" })` or `browser.newContext({baseURL})`). Steps: goto, expect `connection-indicator` `data-status=live`, record `price-AAPL` text, `proxy.sever()`, expect status `reconnecting` (within a few seconds), `proxy.restore()`, expect `live` (backoff <= 10s, so allow 20s timeout), then expect `price-AAPL` text to change (poll `expect.poll` over ~10s; prices tick every 0.5s, so seed 42 with event prob 0 still changes). Fallback if the proxy proves awkward: spike `context.setOffline(true)` then `false` first; if the indicator leaves `live` it is far simpler, so planner should timebox a 10-minute spike of this before building the proxy. Server-side stream endpoint does not need changes.

### E2E spec design (against real testids; state is shared and ordered, workers=1)
| Spec | Steps / assertions |
|------|--------------------|
| 01 fresh start | goto `/`; 10 `watchlist-row-*` (AAPL,GOOGL,MSFT,AMZN,TSLA,NVDA,META,JPM,V,NFLX); `header-cash` shows `$10,000.00`; `header-total-value` same; `connection-indicator[data-status=live]`; `data-source-badge` visible (simulator); `price-AAPL` text changes over time; `sparkline-AAPL` present |
| 02 watchlist | `watchlist-add-input` fill `PYPL` + `watchlist-add-button` -> `watchlist-row-PYPL`; `watchlist-remove-PYPL` click -> row gone. (Check PYPL is in the simulator seed list or default price fallback; verify at plan time, else use a seeded ticker removed then re-added.) |
| 03 trading | `trade-ticker-input`=AAPL, `trade-quantity-input`=5, `trade-buy-button` -> `trade-success[data-side=buy]`, `position-row-AAPL`, `position-qty-AAPL`=5, `header-cash` < $10,000; sell 5 -> row disappears / cash restored minus price drift (assert cash > previous, don't assert exact) |
| 04 portfolio viz | buy a position first (self-contained), then `heatmap` + `heatmap-tile-AAPL` visible; `pnl-chart` visible and `pnl-waiting` absent (a trade records an immediate snapshot; panel needs snapshots+1>=2) |
| 05 chat (mock) | `chat-input` fill "buy 2 MSFT" -> `chat-send`; `chat-message` count grows; `chat-action[data-kind][data-status][data-ticker=MSFT]` visible; `position-row-MSFT` appears. Optionally `mock:error` path. Triggers from `backend/app/llm/mock.py` |
| 06 SSE reconnect | Pattern 6 |
Avoid exact price assertions (GBM). Do not depend on 30 s snapshot timer. Avoid `mock:chain` (needs META fresh).

### Anti-Patterns to Avoid
- Passing `OPENAI_API_KEY`/`MASSIVE_API_KEY` via compose without explicit empty value or via `env_file: ../.env`.
- Mounting `finally-data` or `./db` into the test app.
- Checking port 8000 before removing the previous `finally` container.
- Mismatching the `@playwright/test` version and image tag.
- Using `next/font/google` in a Docker build.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Browser + deps in CI | custom Dockerfile for Playwright | official `mcr.microsoft.com/playwright:vX-noble` | maintained deps |
| Waiting for app readiness | sleep loops in tests | compose `healthcheck` + `depends_on: service_healthy`; Playwright auto-wait / `expect.poll` | deterministic |
| Python deps in image | pip/venv manually | `uv sync --frozen` | already working |
| Fonts | runtime Google fetch | `next/font/local` w/ bundled woff2 | offline build |
| Mock LLM | new stub | existing `LLM_MOCK` triggers | exists |

## Runtime State Inventory
Not a rename/refactor phase. For awareness: this dev machine already has an image/container named `finally` (exited) and a `finally-data` volume (created by earlier runs, root-owned). The start script's `docker rm -f finally` will replace that old container; acceptable under D-02. `db/finally.db` on host is a dev DB and must not be touched by E2E (tmpfs satisfies this).

## Common Pitfalls

### Pitfall 1: Frontend Docker build fails on Google Fonts (VERIFIED, BLOCKER)
**What goes wrong:** `docker build` fails at `RUN npm run build`: "Failed to fetch Inter from Google Fonts" (exit 1, after `npm ci` succeeded). Host `curl` to fonts.googleapis.com works; inside the container Node's fetch times out because Docker Desktop routes through an HTTP proxy that undici does not honor.
**How to avoid:** replace `next/font/google` in `frontend/app/layout.tsx` with `next/font/local` pointing to woff2 files (variable fonts; weights 400/600 covered by the variable axis), keeping `variable: "--font-inter"` / `"--font-jetbrains"`. Then `docker build` needs no font network access. Re-run vitest (frontend tests) afterwards; confirm visual font is unchanged. This also makes the host `npm run build` offline-capable.
**Warning signs:** build log line "Failed to fetch ... from Google Fonts".

### Pitfall 2: Playwright version drift
Image has browsers for one exact version; `npm ci` with a caret range can pull a newer lib that wants different browser builds ("Executable doesn't exist"). Pin exact, commit `package-lock.json`.

### Pitfall 3: Chromium crashes in container
Use `ipc: host` and `init: true` (or `shm_size: 1gb`) [CITED: playwright.dev/docs/docker].

### Pitfall 4: Non-root + existing volume
Adding `USER app` makes `/app/db` unwritable for volumes already created root-owned (this machine's `finally-data` is one), producing sqlite "unable to open database file" on restart. Local single-user tool, no auth: stay root. If the planner insists on non-root, add an entrypoint that `chown`s `/app/db` first.

### Pitfall 5: EventSource hidden-tab pause
`stream.ts` closes the stream after 3 s when the tab is hidden. Headless Playwright pages are visible, so fine; do not open extra tabs and expect them to stay live.

### Pitfall 6: SSE and `docker stop`
Without `--timeout-graceful-shutdown 3` shutdown hangs on open SSE and `docker rm -f`/stop waits 10 s. Keep the flag.

### Pitfall 7: Windows specifics
`docker run --env-file` path and line endings: ensure `.ps1` works with `$PSScriptRoot`; `.sh` must have LF endings (add `.gitattributes` `*.sh text eol=lf`). PowerShell cannot be executed on this Mac (no `pwsh` check made); plan a manual/`pwsh` syntax check if available.

### Pitfall 8: Mock LLM quirk
Mock only acts on text patterns; "buy 2 MSFT" works, natural language like "please purchase" does not.

## Code Examples

### bash health poll
```bash
for i in $(seq 1 60); do
  curl -fsS http://localhost:8000/api/health >/dev/null 2>&1 && ok=1 && break
  sleep 1
done
[ "${ok:-0}" = 1 ] || { echo "FinAlly did not become healthy; run: docker logs finally" >&2; exit 1; }
```

### PowerShell equivalent
```powershell
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try { Invoke-RestMethod -Uri http://localhost:8000/api/health -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep 1 }
}
if (-not $ok) { Write-Error "FinAlly did not become healthy; run: docker logs finally"; exit 1 }
```

### next/font/local
```ts
// Source: nextjs.org/docs/app/api-reference/components/font#local-fonts [CITED]
import localFont from "next/font/local";
const inter = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", weight: "100 900", variable: "--font-inter" });
const jetbrains = localFont({ src: "./fonts/jetbrains-mono-latin-wght-normal.woff2", weight: "100 800", variable: "--font-jetbrains" });
```

### TCP proxy fixture (sketch)
```ts
import net from "node:net";
export function startProxy(listen: number, host: string, port: number) {
  const socks = new Set<net.Socket>(); let blocked = false;
  const srv = net.createServer((c) => {
    if (blocked) return c.destroy();
    const u = net.connect(port, host); socks.add(c); socks.add(u);
    c.pipe(u); u.pipe(c);
    for (const s of [c, u]) s.on("close", () => { socks.delete(c); socks.delete(u); c.destroy(); u.destroy(); }).on("error", () => {});
  }).listen(listen);
  return { sever() { blocked = true; socks.forEach((s) => s.destroy()); },
           restore() { blocked = false; }, close() { srv.close(); } };
}
```

## State of the Art
| Old | Current | Impact |
|-----|---------|--------|
| `docker-compose` v1 binary | `docker compose` (v2, Docker 29 here) | use the plugin syntax |
| `next/font/google` build-time fetch | self-hosted local fonts for hermetic builds | needed here |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Fontsource packages are legitimate and their woff2 file names are `inter-latin-wght-normal.woff2` / `jetbrains-mono-latin-wght-normal.woff2` | Standard Stack | Wrong filename; check `node_modules/@fontsource-variable/*/files/` or commit woff2 directly |
| A2 | `context.setOffline` may not sever an established EventSource | Pattern 6 | If it does work, simpler test; timebox a spike |
| A3 | tmpfs for `/app/db` works with SQLite (WAL) | Pattern 5 | Fall back to anonymous volume + `down -v` |
| A4 | HEALTHCHECK python one-liner syntax | Pattern 1 | Trivial; test it |
| A5 | PYPL addable in simulator (unknown ticker handling) | Spec 02 | Use a seed-list ticker instead |
| A6 | Windows scripts not executable on this Mac | Pitfall 7 | Needs manual verify or `pwsh` |

## Open Questions (RESOLVED)
1. **Does Playwright setOffline cut an open SSE stream?** Spike first (10 min); else use TCP proxy.
   RESOLVED (by design): 04-04 Task 2 runs the setOffline spike first and falls back to the TCP proxy approach if the open stream is not severed; either path is planned and verified there.
2. **Does PYPL/arbitrary ticker add work in simulator mode?** Check `watchlist` service + `seed_prices.py` at plan time; spec 02 depends on it.
   RESOLVED (verified in code): the simulator accepts arbitrary normalized tickers (`GBMSimulator._add_ticker_internal` gives unseeded tickers a random 50-300 start price and `DEFAULT_PARAMS`); 04-03 relies on this for the add/remove-PYPL spec.
3. **Does the P&L chart have a baseline snapshot on fresh start?** If `snapshots` empty the panel shows `pnl-empty` (so spec 01 must not assert `pnl-chart`; spec 04 buys first).
   RESOLVED: 04-03/04-04 assert `pnl-chart` only after a buy has recorded a snapshot; the fresh-start spec does not assert it.
4. **How is PowerShell (OPS-04) validated without Windows?** (from Environment Availability: pwsh not checked)
   RESOLVED: 04-02 Task 2 parse-checks and branch-tests the scripts in a pwsh 7 container; 04-05 Task 2 has an optional real-Windows step, and if it is skipped OPS-04 is recorded as "unverified on real Windows" rather than complete.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker (Desktop) | build, scripts, compose E2E | yes | 29.9.3 | none |
| docker compose v2 | E2E | yes (Docker 29 bundles) | - | none |
| mcr.microsoft.com/playwright:v1.65.1-noble | E2E | manifest exists (not pulled) | - | older tag + matching lib |
| Network from build container to Google Fonts | current Dockerfile | NO (proxy; fetch timeout) | - | self-host fonts (required fix) |
| npm registry from build container | `npm ci` | yes | - | - |
| pwsh | PowerShell script validation | not checked | - | manual review |

**Missing with no fallback:** none after the font fix.

## Validation Architecture
Skipped: `workflow.nyquist_validation` is `false` in `.planning/config.json`. (The phase deliverable is itself the E2E suite; verify with `docker compose -f test/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from e2e`, and manually: `scripts/start_mac.sh` twice, `stop_mac.sh`, restart and confirm data persists.)

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2/V3/V4 Auth/Session/Access | no | explicitly no-auth localhost app (CLAUDE.md) |
| V5 Input Validation | already handled in app | no new inputs this phase |
| V6 Cryptography | no | - |
| V14 Config / secrets | yes | never bake `.env` into image (`.dockerignore` has `.env`); test compose passes blank keys |

| Threat | STRIDE | Mitigation |
|--------|--------|------------|
| Secret leak into image layers | Info disclosure | keep `.env` in `.dockerignore`; use `--env-file` at run time only |
| Real API key used in tests (cost/stale key) | Info disclosure | explicit empty `OPENAI_API_KEY`/`MASSIVE_API_KEY`, `LLM_MOCK=true` in test compose |
| Port exposed to LAN | Elevation | consider `-p 127.0.0.1:8000:8000` in scripts; PLAN.md's literal command uses `-p 8000:8000` (still must work). Recommend scripts bind localhost since there is no auth [ASSUMED acceptable to user] |
| Supply chain (npm/fonts) | Tampering | `npm ci` with lockfile, exact Playwright pin, uv `--frozen` |

## Project Constraints (from CLAUDE.md)
- Single container, single port 8000, same-origin `/api/*`, SQLite at `db/finally.db` via `finally-data:/app/db`.
- Docker build is multi-stage Node 22 -> Python 3.12 (Node 22 deviation recorded).
- Python managed with uv; run tests via `cd backend && uv run pytest`; ruff line length 100.
- Dark theme, canvas charts (no change this phase).
- Work through GSD commands; PLAN.md `docker run` command must keep working unchanged.
- No Playwright in the production image; `.dockerignore` keeps `test/` out.

## Sources

### Primary (HIGH confidence)
- Repo files read: `Dockerfile`, `.dockerignore`, `.env.example`, `backend/app/main.py`, `backend/app/api/health.py`, `backend/app/config.py`, `backend/app/llm/mock.py`, `frontend/package.json`, `frontend/next.config.ts`, `frontend/app/layout.tsx`, `frontend/lib/stream.ts`, `frontend/components/*` (testids)
- Local experiments: `docker build` of full Dockerfile (failed at fonts), python stage built from a scratch copy and run (health, static, 404, db file confirmed); network probes inside node:22-slim; `docker manifest inspect mcr.microsoft.com/playwright:v1.65.1-noble`; `npm view` versions
- [Playwright Docker docs](https://playwright.dev/docs/docker) (version-matching, ipc host, init)

### Secondary (MEDIUM)
- Web search results on Playwright Docker tags and `ipc: host`

### Tertiary (LOW)
- `setOffline` vs established SSE behaviour (untested)

## Metadata
**Confidence breakdown:**
- Standard stack: HIGH (versions/manifest verified), packages for fonts ASSUMED
- Architecture: HIGH (ran the container)
- Pitfalls: HIGH for fonts/volume; MEDIUM for SSE approach

**Research date:** 2026-11-25
**Valid until:** 2026-12-25 (Playwright releases fast; re-check tag/version at implementation)
