# Phase 4: Packaging & E2E - Pattern Map

**Mapped:** 2026-11-25
**Files analyzed:** 20 new/modified
**Analogs found:** 8 / 20 (this phase is mostly greenfield infra; RESEARCH.md snippets are the primary source for the rest)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `Dockerfile` (modify) | config | batch (build) | itself (`Dockerfile` skeleton) | exact (edit in place) |
| `.dockerignore` (modify) | config | n/a | itself | exact |
| `frontend/app/layout.tsx` (modify: next/font/local) | component | transform | itself (`layout.tsx` lines 1-15) | exact (edit in place) |
| `frontend/app/fonts/*.woff2` (new) | asset | n/a | none | none |
| `.gitattributes` (new) | config | n/a | none | none |
| `scripts/start_mac.sh` | utility (launcher) | request-response (health poll) | `.claude/hooks/gsd-session-state.sh` (style only) + RESEARCH Pattern 3 | style-only |
| `scripts/stop_mac.sh` | utility | batch | same | style-only |
| `scripts/start_windows.ps1` | utility | request-response | none (mirror of start_mac.sh, D-05) | none |
| `scripts/stop_windows.ps1` | utility | batch | none (mirror of stop_mac.sh) | none |
| `docker-compose.yml` (optional, root) | config | n/a | none | none |
| `test/docker-compose.test.yml` | config | batch | RESEARCH Pattern 5 | none in repo |
| `test/package.json`, `package-lock.json`, `tsconfig.json` | config | n/a | `frontend/package.json`, `frontend/tsconfig.json` | role-match |
| `test/playwright.config.ts` | config | n/a | RESEARCH Pattern 4 | none in repo |
| `test/e2e/helpers.ts` | utility | request-response | none | none |
| `test/e2e/proxy.ts` | utility | streaming | RESEARCH Pattern 6 sketch | none in repo |
| `test/e2e/01..06-*.spec.ts` | test | request-response / streaming | testid hooks in `frontend/components/*`; mock triggers in `backend/app/llm/mock.py` | partial |

## Pattern Assignments

### `Dockerfile` (config, build) - edit in place

**Analog:** current `Dockerfile` lines 1-19. Keep unchanged: both stages, uv copy line 10, ENV line 11, `uv sync --frozen --no-dev --no-install-project` line 14, `COPY backend/app`, static copy line 16.

**Lines to change** (lines 1 and 19):
```dockerfile
# line 1: drop "Skeleton ... Phase 4" comment
# line 19 currently:
CMD ["uv", "run", "--no-sync", "uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "3"]
# target (RESEARCH Pattern 1): uvicorn as PID 1
ENV PATH="/app/.venv/bin:$PATH"
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2).status==200 else 1)"
CMD ["uvicorn","app.main:create_app","--factory","--host","0.0.0.0","--port","8000","--timeout-graceful-shutdown","3"]
```
Keep `--timeout-graceful-shutdown 3` (documented in `backend/app/main.py` lines 1-9). Stay root (Pitfall 4). `COPY backend/README.md` is required by pyproject, so do not ignore it.

### `.dockerignore` (modify)

Current (lines 1-12): `.git`, `**/node_modules`, `frontend/.next`, `frontend/out`, `test`, `db`, `.env`, `**/__pycache__`, `.planning`, `**/.venv`, `**/.pytest_cache`, `**/.ruff_cache`. Style: one glob per line, no comments. Optionally append `.github`, `planning`, `backend/tests`. Note: `test` already keeps Playwright out; the test compose builds with `context: ..` so it uses this same ignore file.

### `frontend/app/layout.tsx` (OPS-01 blocker fix)

**Analog:** itself, lines 1-15 (current `next/font/google`):
```tsx
import { Inter, JetBrains_Mono } from "next/font/google";
const inter = Inter({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-inter" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-jetbrains" });
```
Replace with `next/font/local` while keeping `variable: "--font-inter"` / `"--font-jetbrains"` and the line 25 `className={`${inter.variable} ${jetbrains.variable}`}` unchanged so `globals.css` is untouched:
```tsx
import localFont from "next/font/local";
const inter = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", weight: "100 900", variable: "--font-inter" });
const jetbrains = localFont({ src: "./fonts/jetbrains-mono-latin-wght-normal.woff2", weight: "100 800", variable: "--font-jetbrains" });
```
Frontend tests live in `frontend/tests/*.test.tsx` (vitest, `npm test`); re-run after change. Fontsource filenames are an assumption (A1); verify or commit woff2 directly.

### `scripts/start_mac.sh` and `scripts/stop_mac.sh` (utility)

**Analog (style only):** `.claude/hooks/gsd-session-state.sh` lines 1-2 use `#!/usr/bin/env bash`, header comment block, `if [ ... ]; then exit 0; fi` plain-bracket tests. No project launcher script exists; follow RESEARCH Pattern 3 order verbatim: cd to repo root, parse `--build`, docker present and `docker info`, `.env` copy from `.env.example` + warn, image check (`docker image inspect finally`), `docker rm -f finally || true` BEFORE port check, port check, `docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally`, 60x1s health poll, print URL, open browser.

Health poll to copy (RESEARCH "Code Examples"):
```bash
for i in $(seq 1 60); do
  curl -fsS http://localhost:8000/api/health >/dev/null 2>&1 && ok=1 && break
  sleep 1
done
[ "${ok:-0}" = 1 ] || { echo "FinAlly did not become healthy; run: docker logs finally" >&2; exit 1; }
```
Use `set -euo pipefail`; commit with `git update-index --chmod=+x`. Stop script: `docker rm -f finally >/dev/null 2>&1 || true`, print confirmation noting volume kept, never `docker volume rm`.

### `scripts/start_windows.ps1` / `stop_windows.ps1` (utility)

No analog. Mirror bash step-for-step with identical messages (D-05). Use `$ErrorActionPreference = "Stop"`, `$PSScriptRoot` for repo root, check `$LASTEXITCODE` after each docker call, `-Build` switch. Health poll (RESEARCH):
```powershell
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try { Invoke-RestMethod -Uri http://localhost:8000/api/health -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep 1 }
}
if (-not $ok) { Write-Error "FinAlly did not become healthy; run: docker logs finally"; exit 1 }
```
Port check: `Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue`. Open browser: `Start-Process http://localhost:8000`. Add `.gitattributes` with `*.sh text eol=lf`.

### `test/docker-compose.test.yml` (config)

No repo analog; copy RESEARCH Pattern 5 as written. Load-bearing points: `build: { context: .., dockerfile: Dockerfile }`; `LLM_MOCK: "true"`; `OPENAI_API_KEY: ""` and `MASSIVE_API_KEY: ""` explicit empty (03-SECURITY.md); `tmpfs: [/app/db]`; `SIMULATOR_SEED: "42"`; `SIMULATOR_EVENT_PROBABILITY: "0"`; no `env_file`; e2e service image `mcr.microsoft.com/playwright:v1.65.1-noble`, `ipc: host`, `init: true`, volumes `.:/work` plus anonymous `/work/node_modules`, `depends_on: service_healthy`. Env var names match `.env.example` lines 1-21.

### `test/package.json`, `tsconfig.json`

**Analog:** `frontend/package.json` (has `"test": "vitest run"` line 11) and `frontend/tsconfig.json` (strict, `moduleResolution: bundler`, `skipLibCheck`). Pin `@playwright/test` exactly at 1.65.1 (equal to image tag), commit lockfile. Delete the stray macOS `test/node_modules` (gitignored; compose masks it). `.gitignore` lines 216-217 already ignore `test/playwright-report/` and `test/test-results/`.

### `test/playwright.config.ts`

Copy RESEARCH Pattern 4 verbatim (workers 1, `baseURL: process.env.BASE_URL ?? "http://localhost:8000"`, trace/screenshot on failure, viewport 1440x900, chromium only).

### `test/e2e/proxy.ts` (utility, streaming)

Copy RESEARCH "TCP proxy fixture (sketch)". Used only by spec 06. Timebox a `context.setOffline` spike first (Open Question 1).

### `test/e2e/*.spec.ts` (tests)

Use real hooks; no analog specs exist. Verified testids from the codebase:
- `connection-indicator` with `data-status` of `live | reconnecting | offline` (`frontend/components/ConnectionIndicator.tsx` lines 20-24; `connecting` maps to `reconnecting`).
- `data-source-badge` (`DataSourceBadge.tsx` line 14), `main-chart` (`MainChart.tsx` line 121), `pnl-waiting`, `pnl-error`, `pnl-retry` (`PnlPanel.tsx`).
- Remaining ids from CONTEXT.md code_context: `watchlist-row-{T}`, `watchlist-add-input/-button`, `watchlist-remove-{T}`, `trade-*`, `position-row-{T}`, `position-qty-{T}`, `heatmap`, `heatmap-tile-{T}`, `pnl-chart`, `chat-input/-send/-message/-action`. RESEARCH also cites `header-cash`, `header-total-value`, `price-AAPL`, `sparkline-AAPL`, `trade-success[data-side]`: grep these in `frontend/components` before writing assertions.
- Chat mock triggers: `backend/app/llm/mock.py` ("buy 2 MSFT", `mock:error`). Avoid `mock:chain`.
- Spec flow table: RESEARCH "E2E spec design". Do not assert exact prices; do not rely on the 30s snapshot timer.

Typical spec shape (new, no analog):
```ts
import { test, expect } from "@playwright/test";
test("fresh start", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("connection-indicator")).toHaveAttribute("data-status", "live");
  await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(10);
});
```

## Shared Patterns

### Health endpoint as readiness probe
**Source:** `backend/app/api/health.py` lines 9-17 -> returns `{"status":"ok","market_data":source.name,"data":...}` at `GET /api/health`.
**Apply to:** Dockerfile HEALTHCHECK, compose healthcheck, both start scripts.

### Secret hygiene
**Source:** `.dockerignore` line 7 (`.env`), 03-SECURITY.md.
**Apply to:** Dockerfile (never COPY `.env`), test compose (blank keys, no env_file), scripts (`--env-file` at run time only).

### Same runtime command in all contexts
`docker run -d --name finally -v finally-data:/app/db -p 8000:8000 --env-file .env finally` (PLAN.md section 11). Scripts and optional root `docker-compose.yml` must use the `finally-data` named volume and image/container name `finally`. Test compose must never use that volume or `./db`.

### Env vars
**Source:** `.env.example`; `DB_PATH` / `STATIC_DIR` set in `Dockerfile` line 11. Test overrides: `LLM_MOCK`, `SIMULATOR_SEED`, `SIMULATOR_EVENT_PROBABILITY`.

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `scripts/*.sh` / `*.ps1` | utility | request-response | Repo has no launcher scripts; use RESEARCH Pattern 3 |
| `test/docker-compose.test.yml`, root `docker-compose.yml` | config | n/a | No compose files exist |
| `test/playwright.config.ts`, `test/e2e/*` | test | n/a | No Playwright sources exist (only partial `test/node_modules`) |
| `frontend/app/fonts/*.woff2`, `.gitattributes` | asset/config | n/a | New |

## Metadata

**Analog search scope:** repo root, `scripts/`, `test/`, `.github/`, `.claude/hooks/`, `frontend/app`, `frontend/components`, `backend/app/main.py`, `backend/app/api/health.py`
**Files scanned:** ~15 read or grepped (excluding venv/node_modules)
**Pattern extraction date:** 2026-11-25
