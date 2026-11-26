# Phase 1: Live Streaming Terminal - Research

**Researched:** 2026-11-24
**Domain:** FastAPI + SQLite shell around an existing market-data layer; Next.js 16 static-export SPA (Zustand, Lightweight Charts v5, Tailwind v4)
**Confidence:** HIGH (the toolchain was built and tested in a scratch project this session; the FastAPI static/SSE/shutdown behavior was measured with a throwaway app)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
The user chose not to discuss gray areas and asked Claude to decide "based on what best in class looks like" (Bloomberg / TradingView / modern pro terminals). All decisions below are locked for planning unless research finds a hard technical blocker (none found).

**Terminal Layout**
- **D-01:** CSS grid with named areas, designed for the **final** layout now so later phases drop in without restructuring: Top: full-width header bar (~48px). Left column (~340-380px, fixed): watchlist panel, full height. Center: main chart (top, ~55-60% of height); below it a portfolio row reserved for Positions / Heatmap / P&L (Phase 2) and a trade bar slot (Phase 2). Right: chat dock slot (Phase 3, collapsible).
- **D-02:** Phase 1 renders header, watchlist, and main chart. The Phase 2 portfolio row renders as titled panels showing their genuine zero-position empty states (e.g. "No positions yet") — the same empty states they will have on a fresh account, so nothing looks stubbed. Trade bar and chat dock are not rendered in Phase 1; the grid collapses those areas.
- **D-03:** Panels: `#1a1a2e`-family surfaces on a `#0d1117` page, 1px muted gray borders, small uppercase panel titles (~11px, letter-spaced, muted). Tight padding — data density over whitespace. No pure black, no drop shadows.
- **D-04:** Responsive: desktop-first (>=1280px full layout). 768-1279px: watchlist narrows; below 1024px the watchlist stacks above the chart. Must stay functional on tablet, not optimized.

**Typography & Number Formatting**
- **D-05:** UI text in a clean sans (Inter via `next/font`, self-hosted, works with static export); all numbers in a monospace face with `font-variant-numeric: tabular-nums` (e.g. JetBrains Mono via `next/font`) so digits don't jitter as prices change.
- **D-06:** Prices: 2 decimals, thousands separators (`Intl.NumberFormat`). Currency: `$10,000.00`. Percentages: signed, 2 decimals (`+1.23%`, `-0.45%`). Unknown values render as an em dash `—`, never `NaN`, `$0.00`, or blank.

**Watchlist Row**
- **D-07:** Columns, left to right: ticker symbol (bold, white) · sparkline · last price · daily change %. Row height ~32-36px. Header row with small column labels.
- **D-08:** **Flash covers the price cell only, not the whole row.** Green (uptick) / red (downtick) background tint at ~25-30% opacity that fades to transparent over ~500ms. Price text stays neutral white.
- **D-09:** Flash is applied imperatively (Web Animations API or class toggle + forced reflow) so it re-triggers reliably on consecutive same-direction ticks. Flash fires only when the price differs from the **previously rendered** price for that ticker. No flash on the first price received for a ticker, and no flash on the first frame after (re)connect — prevents flash storms.
- **D-10:** Daily change % text colored green/red by sign (neutral gray at exactly 0 or unknown). Uses `day_change_percent` from the SSE payload (baseline = first-seen price in simulator mode; previous close for Massive). The simulator baseline starting at 0.00% is accepted (seeded baseline is deferred POL-03).
- **D-11:** Sparkline: hand-rolled inline SVG polyline (~80x24px), no axes, no chart library instance per row. Stroke colored by day-change sign. Shows the full session since page load, downsampled to fit the width. Per-ticker history buffer capped (~2 hours of ticks) to bound memory.
- **D-12:** Selected row: subtle highlighted background plus a 2px left accent bar in blue `#209dd7`. Hover: slight background lift. Whole row is clickable to select.

**Main Chart**
- **D-13:** Lightweight Charts v5 **area series**: `#209dd7` line with a soft gradient fill fading to transparent. Dark grid lines at low contrast, price scale on the right, time axis showing `HH:MM:SS`, crosshair enabled with price/time labels.
- **D-14:** Data: the selected ticker's ticks since page load (from the shared frontend price store, so switching tickers shows already-accumulated history instantly), bucketed to one point per second (last price in the second) to satisfy strictly-ascending timestamps. Live updates via `series.update()`, never full `setData` per tick. Chart follows real time unless the user has scrolled back.
- **D-15:** Chart header strip: ticker symbol, last price (large, monospace), day change $ and % (colored). A muted caption notes the chart covers "since page load" (no backend price history exists).
- **D-16:** Default selection: first ticker in the watchlist. If the selected ticker is removed, select the next/first remaining ticker. Empty watchlist → chart area shows an empty state prompting to add a ticker.

**Watchlist Editing**
- **D-17:** Compact "Add ticker" input pinned at the top of the watchlist panel; input auto-uppercases; Enter submits (plus a small `+` button). Client-side format check mirrors `normalize_ticker` rules; server is the source of truth.
- **D-18:** Errors appear inline under the input in red, small text, auto-clearing on next keystroke (e.g. "Invalid ticker", "AAPL is already on your watchlist"). Non-optimistic add (wait for 2xx, then insert row).
- **D-19:** Remove: an `×` icon appears on row hover (and on keyboard focus) at the row's right edge; click removes immediately, no confirmation.
- **D-20:** Pending ticker (added but no price yet): row shows the ticker, `—` for price and change, an empty sparkline area, and a small muted pulsing "pending" label. It transitions to a normal row on first price with no flash.

**Header & Connection Status**
- **D-21:** Header left: "FinAlly" wordmark with accent yellow `#ecad0a`. Header right: Total Value (prominent), Cash, then the connection indicator.
- **D-22:** Connection indicator = colored dot + short uppercase label: green "LIVE" (EventSource open), yellow "RECONNECTING" (connecting after having been open, or after an error), red "OFFLINE" (closed / not recovering). Status is driven by EventSource state and the client's manual-reconnect logic (EventSource does not retry after `CLOSED`), not by message staleness (Massive mode legitimately ticks every ~15s).
- **D-23:** While disconnected/reconnecting, price cells dim (~60% opacity) to signal staleness; they restore on the first fresh frame (without flashing).
- **D-24:** Header values come from real data: Phase 1 ships a read-only `GET /api/portfolio` returning the PLAN.md response shape (cash, positions `[]`, total value) so the header shows real cash ($10,000 on a fresh DB) and total value. Phase 2 completes valuation/P&L (PORT-06) on the same shape. Before first load, header values show a skeleton shimmer, not `$0.00`.

**Streaming Architecture (frontend)**
- **D-25:** One app-wide `EventSource` (singleton, StrictMode-safe) listening via `addEventListener("prices", ...)`, feeding an external Zustand store. Components subscribe with per-ticker selectors; memoized rows; only changed rows re-render. No React Context for prices.
- **D-26:** The SSE stream may include tickers not on the watchlist (held positions, WATCH-04). The watchlist panel renders membership from `GET /api/watchlist`; all SSE prices are kept in the store for valuation.

**Testability**
- **D-27:** Add stable `data-testid` attributes now for Phase 4 E2E (full list in 01-UI-SPEC.md "data-testid Contract").
- **D-28:** Tests are written alongside code in this phase: pytest for DB init/seed, watchlist API (status codes, normalization, duplicates, pending), health, JSON 404, and the `PriceCache` batching (tests first, existing 155 market tests stay green); Vitest for the price store, flash trigger rules (no flash on first/reconnect frame), and number formatting.

### Claude's Discretion
- Exact pixel sizes, spacing, grid proportions, and color shades within the PLAN.md palette.
- Downsampling algorithm and buffer cap for sparklines/chart history.
- Dev workflow for running Next.js against the backend (built export served by FastAPI vs env-gated CORS for `next dev`) — planner's choice.
- Backend internals (schema details within PLAN.md §7, repository layout, lifespan ordering, router factory signatures) — follow `.planning/research/ARCHITECTURE.md`.

### Deferred Ideas (OUT OF SCOPE)
- Clicking a ticker prefills the trade bar (POL-01) — v2
- Stronger flash for shock events (POL-02) — v2
- Seeded simulator daily-change baseline (POL-03) — v2
- Keyboard shortcuts / ticker search (POL-04) — v2
- SIM/LIVE data-source badge (POL-05) — v2
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| FND-01 | Repo clean for scaffolding | "Repo cleanup" section: `git rm -r --cached` on `test/` artifacts, `.gitignore` additions, delete stale stub dirs, `.dockerignore` |
| FND-02 | `PriceCache` bumps version once per simulator step | "FND-02 design": new `update_many()`; `update()` untouched so the 155 tests stay green |
| DB-01 | Lazy create of `db/finally.db` with PLAN §7 schema | "SQLite" pattern: `CREATE TABLE IF NOT EXISTS`, WAL, parent-dir creation |
| DB-02 | Fresh DB seeded (cash $10,000, 10 tickers) | Seed keyed on absence of `users_profile` row, single transaction |
| DB-03 | Persistence across restarts | Re-init idempotence test; named volume; WAL caveats |
| APP-01 | Single FastAPI app: REST + SSE + static + JSON 404 | "Static serving + JSON 404" (measured behavior) and route order |
| APP-02 | `GET /api/health` | Trivial no-DB handler; Docker HEALTHCHECK later |
| APP-03 | SSE never stalls, shutdown doesn't hang | `--timeout-graceful-shutdown` (measured: hangs forever without it), sync `def` handlers/`to_thread` |
| WATCH-01..05 | Watchlist API, tracked = watchlist ∪ positions, pending | "Watchlist service" section; status-code table |
| UI-01..07, UI-10 | Terminal UI | Frontend stack, store/flash/EventSource/chart patterns, Validation map |
</phase_requirements>

## Summary

The stack in `.planning/research/STACK.md` is confirmed installable and working together today: a scratch Next 16.4.6 project with React 19.3.1, Tailwind 4.3.5 (`@tailwindcss/postcss`), `next/font/google` (Inter + JetBrains Mono), lightweight-charts 5.3.0, zustand 5.1.0 built to a static `out/` export, and Vitest 5.1.1 + jsdom 31 + RTL 16 ran a passing component/store test. `next build` needs network access for Google Fonts at build time (it self-hosts the woff2 files into `out/_next/static/media`). No hard blockers were found against any locked decision.

Backend behavior was measured with a throwaway FastAPI app wired like the planned `create_app()`: `StaticFiles(html=True)` mounted at `/` serves `index.html` for `/` and the Next `404.html` (HTML, status 404) for unknown paths, so a JSON 404 catch-all must be registered for **both** `/api` and `/api/{path:path}` before the mount. Uvicorn **hangs indefinitely** on SIGTERM while an SSE client is connected unless `--timeout-graceful-shutdown N` is passed (measured: still alive after 11s without it; exits in ~3.3s with `--timeout-graceful-shutdown 3`, and the lifespan shutdown still runs). The `PriceCache` batching (FND-02) is best done by adding a new `update_many()` method and leaving `update()` byte-for-byte intact, which keeps all 155 existing tests green by construction.

**Primary recommendation:** Build backend first (cleanup → cache batching with tests first → DB → `create_app` with routers/catch-all/static → watchlist → portfolio read-only), then the frontend with all flash/status rules living in a pure, unit-testable store reducer, and a skeleton Dockerfile last. Run uvicorn with `--factory app.main:create_app --timeout-graceful-shutdown 5`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Price generation and cache | API / Backend (market layer) | — | Existing `PriceCache`/source; sole writer |
| SSE price push | API / Backend | Browser (EventSource) | Server snapshots on cache version change; client reconnect logic owns status |
| Flash / change-direction decision | Browser | — | Must compare against the *previously rendered* price and suppress on reconnect (client state) |
| Sparkline / chart history | Browser (Zustand) | — | No backend history exists; accumulated since page load |
| Watchlist persistence + membership | Database / Storage | API / Backend | SQLite is source of truth; API validates (`normalize_ticker`) and syncs the source |
| Tracked-ticker set (watchlist ∪ positions) | API / Backend (service) | Database | Backend tells the source what to track; frontend only filters by watchlist membership |
| Cash / total value | API / Backend (`GET /api/portfolio`) | Browser (recompute with live prices) | Server gives cash + positions; client re-values at 500ms ticks |
| Static export serving + JSON 404 | API / Backend (FastAPI) | CDN/Static (Next `out/`) | Single origin, single port |
| Theme / fonts | Browser (Tailwind `@theme`, `next/font`) | Frontend build | Self-hosted at build time |

## Standard Stack

### Core (versions verified against the npm/PyPI registries on 2026-11-24 and exercised in a scratch build)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| next | 16.4.6 | Static-export SPA (`output: "export"`) | Locked; build verified [VERIFIED: scratch `next build`] |
| react / react-dom | 19.3.1 | UI | Required by Next 16 [VERIFIED: npm registry] |
| typescript | ~5.9.3 | Types | Pin; `latest` on npm is 7.0.2 and must NOT be used [VERIFIED: npm view typescript version → 7.0.2; STACK.md rationale] |
| tailwindcss + @tailwindcss/postcss | 4.3.5 | CSS-first styling, `@theme` tokens | Verified in scratch build: `--color-bg` emitted into CSS, `bg-bg` utility generated |
| lightweight-charts | 5.3.0 | Main chart (AreaSeries) | v5 API verified against official docs [CITED: tradingview.github.io/lightweight-charts/docs/series-types] |
| zustand | 5.1.0 | External store, per-ticker selectors | Locked [VERIFIED: scratch vitest test with `act` + selector] |
| fastapi / uvicorn | lock: 0.128.7 / 0.40.0 (all behaviors below measured on these) | API + SSE + static | Already locked; upgrading is optional |
| sqlite3 | stdlib (3.49.1 locally) | Persistence | Locked decision in STACK.md |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| vitest | 5.1.1 | Frontend unit tests | Needs Node ^22.12 / ^24 / >=26 [VERIFIED: npm view vitest engines] |
| vite | ^8 (8.3.8) | Vitest transform engine; peer of plugin-react 6 | Install explicitly |
| @vitejs/plugin-react | 6.3.0 | JSX in Vitest | — |
| jsdom | 31.0.1 | DOM env | Works (scratch test passed) |
| @testing-library/react 16.3.3, /dom ^10 (10.4.2), /jest-dom 8.0.0, /user-event 14.6.13 | | Component tests | `@testing-library/dom` is a manual peer |
| @types/node | ^22 | Types | Match Docker Node 22 (npm `latest` is 26.x; do not use) |
| @types/react / react-dom | 19.3.0 | Types | — |
| httpx | >=0.28 | FastAPI `TestClient` | **Not in `backend/uv.lock` today** — must be added to the `dev` extra (`uv add --optional dev httpx`) |

clsx is optional; this phase's flash is imperative (WAAPI) so it is not needed. Skip it unless conditional classNames get unwieldy.

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `next/font/google` | `next/font/local` or `@fontsource/*` | Only if builds must run offline; `next/font/google` needs network at build time. UI-SPEC specifies `next/font/google` — keep it |
| Sync `def` routes (threadpool) | `async def` + `asyncio.to_thread` | Equivalent; pick one style per module. Sync `def` is simplest for sqlite3 |

**Installation:**
```bash
# frontend/ (versions verified to resolve together; scratch build + test passed)
npm i next@16.4.6 react@19.3.1 react-dom@19.3.1 lightweight-charts@5.3.0 zustand@5.1.0
npm i -D typescript@~5.9.3 @types/node@^22 @types/react@19.3.0 @types/react-dom@19.3.0 \
  tailwindcss@4.3.5 @tailwindcss/postcss@4.3.5 postcss \
  vitest@5.1.1 vite@^8 @vitejs/plugin-react@6.3.0 jsdom@31.0.1 \
  @testing-library/react@16.3.3 @testing-library/dom@^10 @testing-library/jest-dom@8.0.0 @testing-library/user-event@14.6.13
# backend/
cd backend && uv add --optional dev httpx
```
Commit `package-lock.json` (Docker uses `npm ci`). Local dev machine runs Node 26.13 (works); Docker stage must be `node:22-slim`.

## Package Legitimacy Audit

slopcheck could not be installed in this session (the install command was blocked by the permission classifier), so per protocol **every package is tagged `[ASSUMED]` for the slopcheck dimension** and the planner should add one `checkpoint:human-verify` before the first `npm install`/`uv add`. Mitigating evidence gathered: all packages below are the long-established, officially documented ones named in the project's STACK.md and official docs; `npm view <pkg> scripts.postinstall` returned empty for next, lightweight-charts, zustand, tailwindcss, @tailwindcss/postcss, vitest; repository URLs point to the official orgs (vercel/next.js, tradingview/lightweight-charts, pmndrs/zustand, tailwindlabs/tailwindcss, vitest-dev/vitest).

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| next, react, react-dom | npm | many yrs | very high | github.com/vercel/next.js, facebook/react | not run | Approved pending human-verify [ASSUMED] |
| lightweight-charts | npm | 7+ yrs | high | github.com/tradingview/lightweight-charts | not run | Approved pending human-verify [ASSUMED] |
| zustand | npm | 6+ yrs | very high | github.com/pmndrs/zustand | not run | Approved pending human-verify [ASSUMED] |
| tailwindcss, @tailwindcss/postcss | npm | many yrs | very high | github.com/tailwindlabs/tailwindcss | not run | Approved pending human-verify [ASSUMED] |
| vitest, vite, @vitejs/plugin-react, jsdom, @testing-library/* | npm | many yrs | very high | official orgs | not run | Approved pending human-verify [ASSUMED] |
| httpx | PyPI | 6+ yrs | very high | github.com/encode/httpx | not run | Approved pending human-verify [ASSUMED] |

**Packages removed due to slopcheck [SLOP] verdict:** none (check not run)
**Packages flagged [SUS]:** none known

## Architecture Patterns

### System Architecture Diagram

```
 Browser (http://localhost:8000)
 ┌──────────────────────────────────────────────────────────────────────┐
 │ page.tsx ('use client')                                              │
 │   ensureStream()  ──► EventSource singleton ──"prices" frames──┐     │
 │   fetch /api/watchlist, /api/portfolio ──► REST helpers         │     │
 │                                                                 ▼     │
 │   Zustand store: applyFrame(reducer) ── status, prices{}, flash{},    │
 │        history{ticker: ring}, watchlist[], portfolio                  │
 │      │ per-ticker selectors                                           │
 │      ├─► WatchlistRow(price cell + WAAPI flash, sparkline SVG)        │
 │      ├─► MainChart (LWC AreaSeries: setData once, update() per tick)  │
 │      └─► Header (cash/total, connection dot)                          │
 └───────────────▲─────────────────────────────────────┬────────────────┘
          SSE GET /api/stream/prices           REST /api/*
 ┌───────────────┴─────────────────────────────────────▼────────────────┐
 │ FastAPI create_app()  (1 uvicorn worker, --factory)                  │
 │  routers (in order): stream, health, watchlist, portfolio            │
 │  then: /api and /api/{path:path} JSON-404 catch-all                  │
 │  then: Mount("/", StaticFiles(html=True)) — only if dir exists       │
 │                                                                      │
 │  watchlist svc ─► sqlite3 (to threadpool) ─► db/finally.db           │
 │       │  add/remove_ticker                                           │
 │       ▼                                                              │
 │  MarketDataSource (sim | massive) ──update_many()──► PriceCache      │
 │                                  (version++ once per step)           │
 │  lifespan: init_db → tracked tickers → source.start → yield → stop   │
 └──────────────────────────────────────────────────────────────────────┘
```

### Recommended Project Structure
```
backend/
├── app/
│   ├── main.py            # create_app(config) + lifespan + static mount + catch-all
│   ├── config.py          # AppConfig dataclass (db_path, static_dir) from env, injectable in tests
│   ├── db/{__init__,schema.sql or schema.py,connection.py,repository.py}
│   ├── services/{watchlist.py,portfolio.py}   # no FastAPI imports; value_portfolio() pure
│   └── api/{health.py,watchlist.py,portfolio.py}   # create_*_router(deps) factories
└── tests/{db,api,services,market}/            # recreate the empty stale dirs with __init__.py
frontend/
├── app/{layout.tsx,page.tsx,globals.css}
├── components/{Header,WatchlistPanel,WatchlistRow,PriceCell,Sparkline,MainChart,PortfolioPanels,...}.tsx
├── lib/{store.ts,stream.ts,api.ts,format.ts,ticker.ts,downsample.ts}
├── tests/*.test.{ts,tsx}
├── vitest.config.mts, vitest.setup.ts, next.config.ts, postcss.config.mjs
Dockerfile (repo root), .dockerignore
```

### Pattern 1: Batched cache write (FND-02)
**What:** Add `PriceCache.update_many(items, timestamp=None) -> list[PriceUpdate]` that acquires the lock once, writes all tickers, and bumps `_version` exactly once (only if `items` non-empty). Leave `update()` untouched (still +1 per call). Switch `SimulatorDataSource._run_loop` (use one `time.time()` for the whole step) and `MassiveDataSource._poll` (collect parsed quotes, then one `update_many`; it needs a per-item `reference_price`, so accept items as `(ticker, price, reference_price|None)` tuples or a small dataclass) to it. Initial seeding in `start()` should also use one batched call so the first SSE frame is a complete snapshot.
**Why it works with existing tests (verified by reading them):** `test_cache.py` asserts `version == v0+1` per `update()` and `version == 8000` after 8×1000 `update()` calls — untouched. `test_simulator_source.py` only asserts `version > initial` and `version > initial + 2` over 5 steps at 10ms (still ≥ +5 with one bump per step; the 0.05s window is timing-sensitive on a slow CI — if flaky, widen the sleep rather than loosen the assertion semantics). `test_stream.py` writes via `cache.update` directly.
**Tests to write first (red):** (1) `update_many` of N tickers → `version == v0+1`; (2) empty dict → no bump; (3) every ticker in the batch is visible in a single `get_all()` taken after the bump; (4) simulator `step` over 10 tickers advances version by exactly 1 per loop iteration (use a stub-able interval + `source._cache.version` deltas across one step, or call a new `_apply_step()` helper); (5) `reference_price` preserved on later batches when omitted (parity with `update()`); (6) thread-safety: concurrent `update_many` + `get_all` never observes a half-applied batch.
**Note on partial-frame risk:** the SSE generator reads `price_cache.version` then `get_all()` (two lock acquisitions). With batching, a frame can contain a *newer* batch than its `id:` — benign (next loop sees a changed version and sends again) — never a half-applied batch.

### Pattern 2: App factory, route order, static serving
```python
# Source: measured with a throwaway app in this session (fastapi 0.128.7 / starlette 0.52.1 / uvicorn 0.40.0)
def create_app(config: AppConfig | None = None, *, source=None) -> FastAPI:
    config = config or AppConfig.from_env()
    cache = PriceCache()                      # created here, NOT in lifespan, so routers can capture it
    source = source or create_market_data_source(cache)

    @contextlib.asynccontextmanager
    async def lifespan(app):
        await asyncio.to_thread(init_db, config.db_path)
        tickers = await asyncio.to_thread(tracked_tickers, config.db_path)
        await source.start(tickers)
        try:
            yield
        finally:
            await source.stop()

    app = FastAPI(lifespan=lifespan)
    app.include_router(create_stream_router(cache))
    app.include_router(create_health_router(source))
    app.include_router(create_watchlist_router(...))
    app.include_router(create_portfolio_router(...))

    @app.api_route("/api", methods=ALL, include_in_schema=False)
    @app.api_route("/api/{path:path}", methods=ALL, include_in_schema=False)
    def api_not_found(path: str = ""):
        return JSONResponse({"detail": "Not found"}, status_code=404)

    if config.static_dir.is_dir():            # guard: tests/dev run without a build
        app.mount("/", StaticFiles(directory=config.static_dir, html=True), name="static")
    return app
```
Measured results: `/`→200 html; `/index.html`→200; `/_next/a.js`→200 `text/javascript`; `/api/nope`, `/api/nope/x`, `POST /api/health`→404 `application/json`; `/nope`→404 `text/html` (Next's `404.html`); **bare `/api` → HTML 404** unless the catch-all is also registered on `/api` itself (hence two decorators). A wrong method on a real API path returns the JSON 404 rather than 405 (acceptable; document it in a test so it is intentional).

### Pattern 3: SQLite lazy init and access
- Connection helper: `sqlite3.connect(path, timeout=5, check_same_thread=False)`; per connection `PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000`. `PRAGMA journal_mode=WAL` is persistent in the DB file, so set it once in `init_db`. `Path(db_path).parent.mkdir(parents=True, exist_ok=True)` first.
- Note `with conn:` only commits/rolls back; it does **not** close. Wrap in `contextlib.closing(...)` or a small `@contextmanager`.
- Schema: `CREATE TABLE IF NOT EXISTS` for all six PLAN §7 tables (positions/trades/snapshots/chat included now so Phase 2/3 add no migration), `UNIQUE(user_id, ticker)` on watchlist and positions, `user_id TEXT NOT NULL DEFAULT 'default'`.
- **Seed rule (pitfall):** seed the profile and the 10 tickers in ONE transaction **only if no `users_profile` row exists** (`INSERT OR IGNORE` the profile and check `cursor.rowcount == 1` before seeding the watchlist). Seeding "if watchlist is empty" would resurrect default tickers on every restart after a user removes them all. Default ticker order: AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX; preserve it via `added_at` timestamps strictly increasing (or an `ORDER BY added_at, rowid`) so D-16's "first ticker" is AAPL.
- Handlers: plain `def` route functions (FastAPI runs them in its threadpool) or `await asyncio.to_thread(...)`; never call sqlite3 directly inside `async def`. Lifespan init uses `to_thread`.
- Tracked tickers: `SELECT ticker FROM watchlist WHERE user_id=? UNION SELECT ticker FROM positions WHERE user_id=? AND quantity > 0`. Phase 1 has no trades, but the query and a `has_open_position(ticker)` helper are implemented and tested now (insert a position row directly in tests) because WATCH-04 is a Phase 1 requirement.
- Path config: do **not** derive the DB/static path from `__file__.parents[N]` alone — `backend/app/main.py` is two levels below the repo root locally but sits at `/app/app/main.py` in the container. Use `AppConfig` fields from env (`DB_PATH`, `STATIC_DIR`) with local-dev defaults (`<repo>/db/finally.db`, `<repo>/frontend/out`); the Dockerfile sets `DB_PATH=/app/db/finally.db` and `STATIC_DIR=/app/static`.

### Pattern 4: Watchlist service contract (recommended)
| Operation | Success | Errors |
|-----------|---------|--------|
| `GET /api/watchlist` | 200 `[{ticker, price, previous_price, day_change_percent, ...}]` in `added_at` order; `price: null` (pending) when `cache.get(ticker)` is None | — |
| `POST /api/watchlist {ticker}` | 201 with the same item shape | 400 invalid (`normalize_ticker` ValueError; also missing/non-string → use `ticker: str` body model but map pydantic 422 or normalize to 400 consistently), 409 duplicate |
| `DELETE /api/watchlist/{ticker}` | 200/204 | 400 invalid, 404 not on watchlist |
Order of operations: normalize → DB insert (409 on `IntegrityError`/existing) → `await source.add_ticker(t)`. Remove: normalize → DB delete (404 if rowcount 0) → `await source.remove_ticker(t)` **only if** `not has_open_position(t)` (WATCH-04), else leave it tracked and streaming. Under the simulator, add seeds the cache immediately (so `price` is non-null at once); the pending state is therefore only reachable with Massive or a fake source in tests — unit-test pending with a stub source that never writes the cache. Trading a pending ticker being rejected (WATCH-05 second half) is enforced in Phase 2's trade service; Phase 1 only exposes `price: null`.
`GET /api/portfolio` (read-only, D-24): `{cash_balance, total_value, total_unrealized_pnl, positions: []}` via a pure `value_portfolio(positions, cash, cache)` (price fallback to `avg_cost`) that Phase 2 extends without changing the shape.

### Pattern 5: Zustand store with the flash/status rules in a pure reducer (D-09, D-22, D-23, D-25)
Keep all rules in functions testable without a DOM:
```ts
// lib/store.ts (shape sketch)
type Status = "connecting" | "live" | "reconnecting" | "offline";   // UI shows connecting as RECONNECTING (UI-SPEC)
interface State {
  status: Status;
  baselineNext: boolean;                    // true after (re)open: next frame sets baseline, no flash
  prices: Record<string, number>;           // primitive prices -> Object.is selectors never spuriously re-render
  dayChangePct: Record<string, number | null>;
  flash: Record<string, { dir: "up" | "down"; seq: number }>;
  histVersion: Record<string, number>;      // bumps when a ticker's history changes
}
// history buffers live OUTSIDE React state in a Map<string, {t:number[],p:number[]}> (cap ~14,400)
export function applyFrame(s: State, frame: Record<string, WirePrice>): Partial<State> { ... }
```
Rules inside `applyFrame`: for each ticker, `prev = s.prices[t]`; emit a flash only when `!baselineNext && prev !== undefined && price !== prev`; always clear `baselineNext` after the first frame; append to history only when the price changed or the ticker is new. Selectors return **primitives** (`s.prices[t]`, `s.flash[t]?.seq`) or keep the previous object reference when a payload field set is unchanged; replacing every ticker object each frame would re-render all rows each tick (UI-04).
`PriceCell` subscribes to `flash[t]?.seq` and in an effect calls `el.animate([{backgroundColor: tint}, {backgroundColor: "transparent"}], {duration: 500, easing: "ease-out"})`, cancelling the previous animation first (re-trigger on consecutive same-direction ticks). Feature-detect `typeof el.animate === "function"` and `matchMedia("(prefers-reduced-motion: reduce)")`. **jsdom has no `Element.animate`** (verified: `typeof el.animate === "undefined"`), so component tests stub `HTMLElement.prototype.animate = vi.fn()` and the rule tests assert on the reducer output.

### Pattern 6: EventSource singleton with manual reconnect (D-22, StrictMode-safe)
```ts
// lib/stream.ts — module-level, app-lifetime; the effect only calls ensureStream(), never closes it
let es: EventSource | null = null, backoff = 1000, timer: number | undefined, everOpened = false;
export function ensureStream(url = "/api/stream/prices", factory = (u: string) => new EventSource(u)) {
  if (es) return;                                            // StrictMode double-invoke is a no-op
  open(url, factory);
}
function open(url, factory) {
  es = factory(url);
  store.setState({ status: everOpened ? "reconnecting" : "connecting" });
  es.onopen = () => { everOpened = true; backoff = 1000; store.setState({ status: "live", baselineNext: true }); };
  es.addEventListener("prices", (e) => store.setState((s) => applyFrame(s, JSON.parse((e as MessageEvent).data))));
  es.onerror = () => {
    if (es!.readyState === EventSource.CLOSED) {             // browser will NOT retry now
      es!.close(); es = null;
      store.setState({ status: "offline" });
      timer = window.setTimeout(() => { store.setState({ status: "reconnecting" }); open(url, factory); },
                                backoff);                    // 1s,2s,4s,... cap 10s
      backoff = Math.min(backoff * 2, 10000);
    } else {
      store.setState({ status: "reconnecting" });            // CONNECTING: native retry (server sends retry: 1000)
    }
  };
}
```
Server frames are named `prices` events, so `onmessage` never fires (mandatory `addEventListener`). Each frame is a **full snapshot of every tracked ticker** (including unwatched held ones, D-26). Inject the factory so Vitest can drive a fake EventSource (jsdom has none). Per UI-SPEC the initial state renders as RECONNECTING (yellow), never red. `data-status` values are `live|reconnecting|offline` (map `connecting`→`reconnecting` in the component).

### Pattern 7: Lightweight Charts v5 area chart in React 19 / Next static export
```ts
// Source: https://tradingview.github.io/lightweight-charts/docs/series-types and ISeriesApi/TimeScaleOptions docs; import path verified by a successful `next build`
"use client";
import { createChart, AreaSeries, ColorType, type UTCTimestamp, type IChartApi, type ISeriesApi } from "lightweight-charts";
useEffect(() => {
  const chart = createChart(ref.current!, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: "#1a1a2e" }, textColor: "#8b95a7", fontSize: 11, fontFamily: monoFamily },
    grid: { vertLines: { color: "#2d334880" }, horzLines: { color: "#2d334880" } },
    rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.08 } },
    timeScale: { timeVisible: true, secondsVisible: true },   // shiftVisibleRangeOnNewBar defaults to true
  });
  const series = chart.addSeries(AreaSeries, { lineColor: "#209dd7", lineWidth: 2,
    topColor: "rgba(32,157,215,0.28)", bottomColor: "rgba(32,157,215,0)" });
  chartRef.current = chart; seriesRef.current = series;
  return () => { chart.remove(); chartRef.current = null; seriesRef.current = null; };   // StrictMode-safe
}, []);
```
- **Follow real time vs scrolled back:** no custom logic needed. The time-scale option `shiftVisibleRangeOnNewBar` (default `true`) "moves the visible range right when new data arrives, but only if the last bar is already visible" [CITED: TimeScaleOptions docs]. Do not call `scrollToRealTime()` per tick (it animates and would yank a user who scrolled back). Optional: a small "jump to live" affordance calling `timeScale().scrollToRealTime()`.
- **`series.update(bar)`** requires `time >= last time`; equal time replaces the last point; an older time is an error [CITED: ISeriesApi docs]. So pass `{time: Math.floor(ts) as UTCTimestamp, value}` for every changed tick (same-second ticks overwrite — this *is* the "last price per second" bucketing), and **clamp** any `time < lastTime` to `lastTime` (Massive timestamps can lag or repeat). Format `HH:MM:SS` is the default for `timeVisible+secondsVisible` (times display in UTC unless a `localization.timeFormatter`/`tickMarkFormatter` converts to local — decide and test: use local-time formatters so the axis matches the user's clock).
- **Switching ticker:** effect keyed on selected ticker: `series.setData(bucketedHistory)` once, then `chart.timeScale().fitContent()` once, then live `update()`. Build the bucketed array with strictly ascending integer seconds (dedupe by `Map<sec, price>` keeping the last).
- Mount is client-only via `useEffect`; importing `lightweight-charts` at module level in a `"use client"` component prerendered fine in the static build [VERIFIED: scratch `next build`]. No `next/dynamic` needed.
- jsdom can't run canvas: `vi.mock("lightweight-charts")` in component tests; test the bucketing function directly.
- Container needs explicit height (`autoSize: true` reads container size; a 0-height parent renders nothing).

### Pattern 8: Tailwind v4 + `next/font` setup (verified)
`postcss.config.mjs`: `export default { plugins: { "@tailwindcss/postcss": {} } }`. `globals.css`: `@import "tailwindcss";` then `@theme { --color-page:#0d1117; --color-panel:#1a1a2e; ... --font-sans: var(--font-inter), ui-sans-serif, system-ui, sans-serif; --font-mono: var(--font-jetbrains), ui-monospace, monospace; }` using the exact token names from UI-SPEC (`--color-page`, `--color-panel`, `--color-panel-hover`, `--color-panel-selected`, `--color-line`, `--color-fg`, `--color-muted`, `--color-accent`, `--color-primary`, `--color-submit`, `--color-up`, `--color-down`, `--color-warn`). `layout.tsx`: `Inter({subsets:["latin"], variable:"--font-inter", weight:["400","600"]})`, `JetBrains_Mono({... variable:"--font-jetbrains", weight:["400","600"]})`, put both `.variable` classes on `<html>`. Verified output: woff2 files emitted into `out/_next/static/media`, and the theme variable appears in the built CSS. Add `font-variant-numeric: tabular-nums` via a `.num` utility or `tabular-nums` Tailwind class on every numeric cell.
`next.config.ts`: `{ output: "export", images: { unoptimized: true } }`. Keep `trailingSlash` at its default (false): a single page exports `index.html` + `404.html` and `StaticFiles(html=True)` serves them as measured above. `next build` auto-edits `tsconfig.json` (adds `.next/dev/types/**/*.ts` to `include`) — commit the result. The export also emits `__next.*.txt`, `index.txt`, `_not-found.html`: harmless.

### Anti-Patterns to Avoid
- **`update()` in a loop for batched writes** — each call bumps the version (the exact FND-02 defect).
- **Selecting whole price objects in rows** — new object identity every frame re-renders every row; select primitives.
- **Server-supplied `direction`/`previous_price` for flash** — D-09 requires comparison to the previously *rendered* price and suppression after reconnect, which only the client knows.
- **Closing the EventSource in effect cleanup** — StrictMode dev double-mount would flap the connection; use the idempotent singleton.
- **`app.mount("/")` before the catch-all/routers** — shadows `/api`; and a bare `/api` needs its own catch-all.
- **Seeding the watchlist when the table is empty** — resurrects deleted defaults (use the profile row as the "fresh DB" signal).
- **`__file__`-relative DB/static paths** — differ between repo and container.
- **GZip/BaseHTTPMiddleware on the app** — buffer or wrap SSE streams; add no middleware in Phase 1 (CORS only behind an explicit dev env flag).
- **Multiple uvicorn workers or `--reload` in the Dockerfile CMD.**

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Candle/area chart rendering, axes, crosshair | Canvas/SVG chart | lightweight-charts `AreaSeries` | Locked (D-13) |
| Time-scale "follow live unless scrolled" | Custom scroll tracking | `timeScale.shiftVisibleRangeOnNewBar` (default true) | Built-in semantics match D-14 exactly |
| Ticker normalization | New regex/validation server-side | `app.market.normalize_ticker` | Single source of truth; ValueError → 400 |
| SSE endpoint + heartbeat + retry | New StreamingResponse | `create_stream_router(cache)` | Built and tested |
| Number/currency formatting | String padding | `Intl.NumberFormat("en-US")` instances created once | D-06 |
| Static SPA serving | Custom file handler | `StaticFiles(html=True)` | Measured to work with the Next export |
| DB migrations | Alembic | `CREATE TABLE IF NOT EXISTS` string | PLAN: lazy init, no migrations |
| Flash fade | JS timers toggling classes | Web Animations API `el.animate` | Re-trigger via cancel + new animation |
| Sparkline | A chart lib per row | ~30-line SVG `<polyline>` with min/max normalization | D-11 (the only hand-rolled item, deliberately) |

## Runtime State Inventory

Phase 1 is greenfield scaffolding plus a repo cleanup; it is not a rename/refactor of runtime systems. Explicit answers for the cleanup (FND-01):

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None — no DB exists yet | none |
| Live service config | None | none |
| OS-registered state | None | none |
| Secrets/env vars | `.env` is gitignored; `.env.example` is committed and already documents the optional market vars | none (append `DB_PATH`, `STATIC_DIR` docs if added) |
| Build artifacts | Git-tracked: `test/node_modules/**` (≈182 files), `test/playwright-report/index.html`, `test/test-results/.last-run.json` (184 total). On disk only (gitignored `__pycache__`): `backend/app/{api,db,llm,services}/` and `backend/tests/{api,db,llm,services}/` contain only stale `.pyc` of modules that no longer exist | `git rm -r --cached test/node_modules test/playwright-report test/test-results`; extend `.gitignore` (below); `rm -rf` the stale dirs, then recreate those that Phase 1 needs (`app/{api,db,services}`, `tests/{api,db,services}`) with `__init__.py` (leave `llm` for Phase 3). An empty dir without `__init__.py` would still import as a namespace package, which is confusing |

`.gitignore` currently lacks: `node_modules/`, `frontend/.next/`, `frontend/out/`, `next-env.d.ts` (Next regenerates it), `test/playwright-report/`, `test/test-results/`, `db/*.db`, `db/*.db-wal`, `db/*.db-shm`, `*.tsbuildinfo`; keep `db/.gitkeep` tracked. Add `.dockerignore` (`.git`, `**/node_modules`, `frontend/.next`, `frontend/out`, `test`, `db`, `.env`, `**/__pycache__`, `.planning`, `**/.venv`). `.github/workflows/` contains only Claude review workflows (no CI referencing `test/`), so untracking is safe.

## Common Pitfalls

### Pitfall 1: Shutdown hangs with open SSE connections
**What goes wrong:** SIGTERM (docker stop) → "Waiting for connections to close" forever. **Measured:** still running after 11s; with `--timeout-graceful-shutdown 3` exit took 3.35s, lifespan teardown (`source.stop()`) ran, with a harmless CancelledError traceback in the log. **Avoid:** CMD `uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000 --timeout-graceful-shutdown 3` (and the same in the dev command). Docker's default stop grace is 10s, so keep the value well under it. Test: a pytest that starts uvicorn in a subprocess, connects an SSE client, sends SIGTERM, and asserts exit within ~N+2 s (marked slow; runs ~5 s).

### Pitfall 2: Unknown `/api` paths return HTML
Covered in Pattern 2: register the catch-all on both `/api` and `/api/{path:path}`, before the static mount.

### Pitfall 3: Chart `update()` throws on out-of-order time
Clamp to last time; never `setData` per tick (flicker + O(n)). Time values must be integers (`Math.floor`).

### Pitfall 4: Re-render storm
Each frame carries all tickers. Primitive selectors + `React.memo` rows; history in a non-React structure with a per-ticker version number; sparkline downsampled with a `useMemo` keyed on that version (14,400 points × 10 tickers is small but avoid re-deriving on unrelated renders).

### Pitfall 5: Flash storm on reconnect/first load
`baselineNext` flag set on every `onopen`; first frame only sets baseline; unit-test: frames [A], [A'], reconnect, [A''] → flashes only for A' (not A, not A'').

### Pitfall 6: Hydration mismatch
The page is prerendered at build time. Initial render must be deterministic (loading skeletons, `status: connecting`, no `Date.now()`/`Intl` of live values during first render); populate from the store only after mount.

### Pitfall 7: Vitest config warning / ESM
`vitest.config.ts` in a package without `"type":"module"` prints a Vite configLoader warning (seen in scratch). Name it `vitest.config.mts`. Vitest `include: ["tests/**/*.test.{ts,tsx}"]` so it does not pick up Playwright specs; E2E lives in `test/` anyway.

### Pitfall 8: pytest-asyncio + TestClient and lifespan
`TestClient(app)` only runs lifespan inside `with TestClient(app) as c:`. Tests must pass a `tmp_path` DB, a fast/seeded simulator (`MarketDataConfig(simulator_interval=0.05, simulator_seed=1)`), and `static_dir=None` or a tmp dir with a fake `index.html`/`404.html`. Without lifespan the stream router/cache still work (cache just stays empty).

### Pitfall 9: Time axis shows UTC
LWC treats timestamps as UTC; without a local formatter the axis shows UTC clock times. Provide `localization.timeFormatter` and `timeScale.tickMarkFormatter` (local `HH:MM:SS`) [ASSUMED: option names from training knowledge — verify against `LocalizationOptions`/`TimeScaleOptions` docs during implementation].

### Pitfall 10: SQLite WAL on bind mounts
WAL needs shared memory; on Docker Desktop bind mounts (virtiofs/gRPC-FUSE) it can misbehave. PLAN uses a **named volume**, which is fine. If scripts ever bind-mount `./db`, fall back to `journal_mode=DELETE` (single user, negligible cost) [ASSUMED].

## Code Examples

### Client ticker validation mirroring `normalize_ticker` (verified from `backend/app/market/interface.py`)
```ts
// lib/ticker.ts — Python: strip().upper(), len<=10, ^[A-Z][A-Z0-9]*(?:[.\-][A-Z0-9]+)?$
const TICKER_RE = /^[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)?$/;
export function normalizeTicker(raw: string): string | null {
  const t = raw.trim().toUpperCase();
  return t.length <= 10 && TICKER_RE.test(t) ? t : null;
}
```
Parity test: the same table of valid (`AAPL`, `brk.b`, `BF-B`, ` tsla `) and invalid (``, `1AB`, `A..B`, `AAAAAAAAAAA`, `A B`, `-A`) inputs is asserted in pytest (via `normalize_ticker`) and Vitest (via `normalizeTicker`). Python uses `str.upper()` (Unicode-aware) while JS uses ASCII-equivalent behavior for these inputs; the regex itself is ASCII-only so results agree for all practical inputs. The server remains the source of truth.

### Number formatting (D-06)
```ts
const price = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const fmtPrice = (n?: number | null) => (Number.isFinite(n) ? price.format(n!) : "—");
export const fmtUsd = (n?: number | null) => (Number.isFinite(n) ? usd.format(n!) : "—");
export const fmtPct = (n?: number | null) => !Number.isFinite(n) ? "—" : n === 0 ? "0.00%" : `${n! > 0 ? "+" : ""}${n!.toFixed(2)}%`;
```
Beware `-0.00` (e.g. `-0.004`): format after rounding and treat a rounded zero as unsigned neutral.

### Vitest config (verified in scratch)
```ts
// vitest.config.mts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({ plugins: [react()], test: { environment: "jsdom", globals: true,
  setupFiles: ["./vitest.setup.ts"], css: false, include: ["tests/**/*.test.{ts,tsx}"] } });
// vitest.setup.ts:  import "@testing-library/jest-dom/vitest";
```

### Skeleton Dockerfile (flags verified against local `uv` 0.9.10 `--help`; `ghcr.io/astral-sh/uv:0.13.9` manifest exists; image not built — Docker daemon was not running)
```dockerfile
FROM node:22-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build                      # produces /frontend/out (needs network for next/font/google)

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy DB_PATH=/app/db/finally.db STATIC_DIR=/app/static
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock backend/README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/app ./app
COPY --from=frontend /frontend/out ./static
EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "3"]
```
Notes: `backend/pyproject.toml` has `readme = "README.md"` and a hatchling build — with `--no-install-project` the readme is not needed, but keep it copied to be safe when a later `uv sync` installs the project. The `Dockerfile` lives at the repo root (build context = repo root). The Docker path is only a skeleton proof in Phase 1; the final Dockerfile/scripts are Phase 4. Treat "image builds and `/api/health` responds" as a manual/CI check that needs a running Docker daemon.

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| `chart.addAreaSeries()` / `addLineSeries()` | `chart.addSeries(AreaSeries, opts)` (v5) | Using the old names fails |
| `tailwind.config.js` + `@tailwind base` | `@import "tailwindcss"` + `@theme` + `@tailwindcss/postcss` | Verified working in Next 16 |
| FastAPI `@app.on_event` | `lifespan` context manager | Used in this plan |
| Next `next lint` / webpack default | Turbopack default build in Next 16 (build log shows "Turbopack") | Build works with PostCSS/Tailwind; no webpack config needed |

**Deprecated/outdated:** TypeScript 7 (npm `latest`) — ecosystem peers lag; stay on 5.9. Node 20 for Vitest 5 (needs 22.12+).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | slopcheck verdicts for all npm/PyPI packages (tool could not run) | Package Legitimacy Audit | Low (all are the long-established packages named in STACK.md); planner adds one human-verify checkpoint before first install |
| A2 | LWC option names `localization.timeFormatter` and `timeScale.tickMarkFormatter` for local-time axis | Pitfall 9 | Axis shows UTC; verify against LWC docs when implementing the chart |
| A3 | WAL on Docker bind mounts can misbehave; named volume is fine | Pitfall 10 | Low; only matters if scripts bind-mount `./db` |
| A4 | `uv run --no-sync` and `uv sync` flags behave the same on uv 0.13.9 (flags confirmed on 0.9.10 only; 0.13.9 manifest exists) | Dockerfile | Low; Docker build is a skeleton in this phase |
| A5 | `python:3.12-slim` + `uv sync --frozen` resolves the lock without extra OS packages (numpy wheels are manylinux) | Dockerfile | Medium-low; could not build the image (daemon down). Validate on first real build |

## Open Questions (RESOLVED)

1. **Docker image build was not exercised** (daemon not running in this session)
   - Known: uv flags and image tag exist; Next export and Python app work separately.
   - Unclear: end-to-end `docker build` + `docker run` with `/api/health`.
   - Recommendation: plan a manual-verification task at the end of the phase ("docker build -t finally . && docker run -p 8000:8000 finally && curl /api/health").
   - RESOLVED: Plan 01-09 builds the skeleton image and checks `/api/health` + restart persistence (auto when the daemon is up — it is running as of 2026-11-24 — otherwise at the human checkpoint).
2. **Watchlist add of nonsense-but-valid tickers** (e.g. `ZZZZ`): the simulator happily prices any well-formed symbol with a random seed price (50-300); Massive would leave it pending. Accepted for this phase (PITFALLS notes the "is it real" gap); no extra validation.
   - RESOLVED: Accepted as-is for Phase 1; format validation via `normalize_ticker` only (plans 01-03, 01-06).
3. **Local-time vs UTC axis** (Pitfall 9) — pick local; confirm formatter option names when coding.
   - RESOLVED: Local time; plan 01-07 implements the local-time axis formatter.
4. **Dev workflow:** recommend (a) `npm run build` then FastAPI serves `out/` (same origin as prod, SSE unbuffered); optional (b) `next dev` + env-gated CORS is not needed for this phase.
   - RESOLVED: Option (a) — build the export and serve it from FastAPI; no CORS (plans 01-03, 01-04, 01-09).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node / npm | Frontend build, Vitest | ✓ | 26.13.0 (Docker stage uses 22) | — |
| uv | Backend deps/tests | ✓ | 0.9.10 (latest on PyPI 0.13.9) | — |
| Python | Backend | ✓ | 3.13.3 local (project requires >=3.12; Docker 3.12) | — |
| SQLite | DB | ✓ | 3.49.1 (stdlib) | — |
| Docker CLI | Skeleton image check | ✓ CLI 29.9.2, **daemon not running** | — | Manual verification when Docker Desktop is started; not a blocker for code tasks |
| Network at `next build` | `next/font/google` | ✓ (build succeeded) | — | `next/font/local` if ever offline |
| Existing backend tests | FND-02 baseline | ✓ | 155 passed in 5.0s (`uv run --extra dev pytest -q`) | — |

**Missing dependencies with no fallback:** none. **Missing with fallback:** running Docker daemon (defer image build check).

## Validation Architecture

(`workflow.nyquist_validation` is `false` in config, but this section is included at the orchestrator's explicit request.)

### Test Framework
| Property | Value |
|----------|-------|
| Backend | pytest 8 + pytest-asyncio (`asyncio_mode = "auto"`) + FastAPI `TestClient` (needs `httpx` dev dep) |
| Frontend | Vitest 5.1.1 + jsdom 31 + RTL 16 + jest-dom 8 |
| Config files | `backend/pyproject.toml` (exists); `frontend/vitest.config.mts` + `vitest.setup.ts` (Wave 0) |
| Quick run | `cd backend && uv run --extra dev pytest -q tests/<area>` ; `cd frontend && npx vitest run <file>` |
| Full suite | `cd backend && uv run --extra dev pytest -q` (155 existing + new) ; `cd frontend && npx vitest run && npm run build` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FND-01 | `git ls-files test` has no node_modules/report/results; stale dirs gone; `.dockerignore` exists | smoke (shell) | `test -z "$(git ls-files test \| grep -E 'node_modules\|playwright-report\|test-results')" && test -f .dockerignore` | ❌ Wave 0 (verification command, not a test file) |
| FND-02 | `update_many` bumps version once; empty no-op; atomic visibility; simulator +1 per step; 155 existing green | unit | `uv run --extra dev pytest -q tests/market` | ❌ add to `tests/market/test_cache.py`, `test_simulator_source.py` |
| DB-01/02 | Fresh path → schema + profile $10,000 + 10 tickers in order; parent dir created | unit | `pytest -q tests/db/test_init.py` | ❌ Wave 0 |
| DB-03 | Re-init is idempotent; deleted ticker stays deleted after re-init; data survives reopen | unit | `pytest -q tests/db/test_init.py` | ❌ Wave 0 |
| APP-01 | JSON 404 for `/api`, `/api/x`, `/api/x/y`; static `/` served when dir exists; app builds without static dir | api | `pytest -q tests/api/test_app.py` | ❌ Wave 0 |
| APP-02 | `/api/health` 200 JSON | api | `pytest -q tests/api/test_health.py` | ❌ Wave 0 |
| APP-03 | No blocking calls: handlers are `def`/to_thread (review); SIGTERM with open SSE exits within timeout | integration (subprocess, slow) | `pytest -q tests/api/test_shutdown.py -m slow` | ❌ Wave 0 |
| WATCH-01..03 | List/add/remove status codes (200/201/400/404/409), ticker normalization (`" tsla "`→`TSLA`), source `add/remove_ticker` called | api | `pytest -q tests/api/test_watchlist.py` | ❌ Wave 0 |
| WATCH-04 | Removing a watchlisted ticker with an open position keeps source tracking; `tracked_tickers` = union | unit | `pytest -q tests/services/test_watchlist.py` | ❌ Wave 0 |
| WATCH-05 | Add with no cache price → item has `price: null` (stub source); list shows pending | api | `pytest -q tests/api/test_watchlist.py -k pending` | ❌ Wave 0 |
| (D-24) | `GET /api/portfolio` fresh → `cash_balance 10000.0`, `positions []`, `total_value 10000.0` | api | `pytest -q tests/api/test_portfolio.py` | ❌ Wave 0 |
| UI-02/04/10 | Store: frame ingest, primitive-selector stability, history cap, unknown → `—` formatting; rows don't re-render when their price is unchanged (render-count probe) | unit/component | `npx vitest run tests/store.test.ts tests/format.test.ts tests/WatchlistRow.test.tsx` | ❌ Wave 0 |
| UI-03 | Flash rules: none on first price, none on first frame after (re)open, up/down by price delta, seq increments on consecutive same-direction ticks | unit | `npx vitest run tests/flash.test.ts` | ❌ Wave 0 |
| UI-05 | Status transitions from a fake EventSource (open → live; error+CONNECTING → reconnecting; error+CLOSED → offline then backoff reopen); header shimmer until portfolio loads | unit/component | `npx vitest run tests/stream.test.ts tests/Header.test.tsx` | ❌ Wave 0 |
| UI-06 | Selecting a row switches chart ticker; default first; removed → next; empty → empty state; bucketing yields strictly ascending ints | unit/component (chart mocked) | `npx vitest run tests/chart-data.test.ts tests/selection.test.tsx` | ❌ Wave 0 |
| UI-07 | Add input: auto-uppercase, client regex, 400/409 error copy, Enter submits, error clears on keystroke; remove button calls DELETE | component (fetch mocked) | `npx vitest run tests/WatchlistPanel.test.tsx` | ❌ Wave 0 |
| UI-01 | Static build succeeds, theme tokens present | build | `cd frontend && npm run build && grep -q -- '--color-page' out/_next/static/chunks/*.css` | ❌ Wave 0 |
| UI-01/05/06 visuals, SSE smooth at 500ms | Human check of look/feel against UI-SPEC | manual | start backend + open `http://localhost:8000` | manual-only (visual) — full E2E is Phase 4 |
| Ticker parity | Same valid/invalid table in pytest and Vitest | unit | both suites | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** the touched area's quick command (`pytest -q tests/<area>` or `npx vitest run <file>`).
- **Per wave merge:** full backend suite (must keep the 155 market tests green) + `npx vitest run` + `npm run build`.
- **Phase gate:** full suites green, `npm run build` succeeds, `uvicorn` serves `/` and `/api/health`, manual visual check, and (when a Docker daemon is available) the skeleton image build + health check.

### Wave 0 Gaps
- [ ] `backend`: add `httpx` to the `dev` extra; create `tests/{db,api,services}/__init__.py` and a `conftest.py` fixture factory (`app_factory(tmp_path, source=None, static=None)` returning a `create_app` wired to a tmp DB and a seeded fast simulator or stub source).
- [ ] `frontend`: scaffold `package.json` (scripts: `dev`, `build`, `test`), `vitest.config.mts`, `vitest.setup.ts`, a fake-EventSource helper, and `HTMLElement.prototype.animate` stub in setup.
- [ ] Shared parity table for the ticker validators.

## Security Domain

`security_enforcement` is not disabled. Single-user, no-auth local app; scope is small.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|------------------|
| V2 Authentication / V3 Session | no (explicitly out of scope per PLAN: no login) | — |
| V4 Access Control | no (single user) | — |
| V5 Input Validation | yes | `normalize_ticker` + Pydantic body models on the server; client regex is advisory only |
| V6 Cryptography | no | — |
| V8/V14 Config | yes (light) | `.env` stays gitignored; no secrets in the image (`.dockerignore` excludes `.env`); pass via `--env-file` |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL injection via ticker | Tampering | Parameterized queries only (`?` placeholders) + `normalize_ticker` first |
| Path traversal via StaticFiles | Info disclosure | Starlette `StaticFiles` blocks traversal outside `directory`; mount only the export dir |
| XSS from server strings | Tampering | React escapes text; never use `dangerouslySetInnerHTML` for tickers/errors |
| Unbounded SSE connections / memory | DoS | Single-user; client history buffers capped (~14,400 pts/ticker) |
| CORS left open | Info disclosure | No CORS middleware by default; enable only behind an explicit dev env flag |

## Project Constraints (from CLAUDE.md)

- `planning/PLAN.md` is the locked product contract (colors, schema §7, endpoints §8, directory structure §4); deviations are only those recorded in REQUIREMENTS.md.
- Backend is a `uv` project in `backend/`; frontend is a self-contained Next.js TypeScript project in `frontend/` using a static export (`output: 'export'`) served by FastAPI on a single port 8000; SQLite at `db/finally.db`; SSE (not WebSockets); Tailwind for styling; `EventSource` for the stream.
- Python conventions (from codebase map): `create_*` router/source factories with explicit dependencies, no module-level routers/singletons, always normalize tickers, never read prices from the source (cache only), ruff (line length 100, rules E,F,I,N,W), tests in `backend/tests/` mirroring `app/` with `Test*` classes, seeded RNG and tiny intervals.
- Backend README/CLAUDE.md in `backend/` document the market API; update them when adding `update_many` (public `PriceCache` surface).
- `LLM_MOCK`, OpenRouter, chat, trading, final Dockerfile/scripts/E2E are out of scope for this phase.
- Commits: use the attribution line from the system reminder; do not commit `.env`.

## Sources

### Primary (HIGH confidence)
- Official Lightweight Charts docs — series types / AreaSeries v5 example, `ISeriesApi.update` ordering rules, `ITimeScaleApi`, `TimeScaleOptions` (`shiftVisibleRangeOnNewBar` default true, `timeVisible`, `secondsVisible`) — tradingview.github.io/lightweight-charts/docs
- Scratch project in this session (Next 16.4.6 / React 19.3.1 / Tailwind 4.3.5 / lightweight-charts 5.3.0 / zustand 5.1.0 / Vitest 5.1.1 build + test): static export, fonts, theme tokens, jsdom lacks `Element.animate`
- Throwaway FastAPI app (fastapi 0.128.7 / starlette 0.52.1 / uvicorn 0.40.0) wired to the real `app.market`: static serving, JSON 404 behaviors, SSE frames, SIGTERM behavior with/without `--timeout-graceful-shutdown`
- Repository code read: `backend/app/market/{cache,simulator,massive_client,stream,interface,factory}.py`, market tests, `pyproject.toml`, `.gitignore`, git-tracked file list
- npm registry (`npm view`, 2026-11-24): versions and engines listed above; PyPI uv latest 0.13.9; ghcr manifests for `astral-sh/uv` 0.13.9 and 0.9.10 return 200

### Secondary (MEDIUM confidence)
- `.planning/research/{STACK,ARCHITECTURE,PITFALLS,SUMMARY}.md` (prior project research; the previously "unverified" Lightweight Charts v5, Tailwind v4, Next export, and Vitest setup claims are now verified above)

### Tertiary (LOW confidence)
- Local-time axis formatter option names; WAL-on-bind-mount behavior (flagged in Assumptions Log)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — installed, built, and tested in scratch this session
- Architecture: HIGH — backend behaviors measured; frontend patterns follow verified APIs
- Pitfalls: HIGH for SSE shutdown / JSON 404 / jsdom WAAPI (measured); MEDIUM for chart time formatter and WAL notes

**Research date:** 2026-11-24
**Valid until:** ~2026-12-24 (stable stack; re-check npm versions if planning slips)
