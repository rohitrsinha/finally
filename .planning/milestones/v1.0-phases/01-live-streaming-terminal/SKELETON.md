# Walking Skeleton — FinAlly (AI Trading Workstation)

**Phase:** 1
**Generated:** 2026-11-24

## Capability Proven End-to-End

A user opens `http://localhost:8000`, served by one uvicorn process, and sees the 10 seeded watchlist tickers (read from SQLite) streaming live simulated prices over SSE with flashing price cells, plus a connection indicator. They can add a ticker, which is written to SQLite, synced to the market source, and starts streaming.

Proof points:
- `backend/tests/test_skeleton_e2e.py` (plan 01-04): a real uvicorn subprocess serves `/`, `/api/health`, `/api/watchlist` (10 seeded tickers with live prices), a JSON 404, and an SSE `event: prices` frame, then exits within the shutdown bound on SIGTERM with an SSE client still connected.
- Plan 01-05: the browser renders that stream into the terminal.
- Plan 01-06: a real UI write path (Add ticker → `POST /api/watchlist` → SQLite → market source), checked with curl against a running server.
- Plan 01-09: a skeleton Docker image and human visual check.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Frontend framework | Next.js 16.4.6 static export (`output: "export"`), React 19.3.1, TypeScript ~5.9.3 | PLAN.md requires a static export served by FastAPI: one origin, one port, no CORS. TS 7 avoided because ecosystem peer versions lag behind it |
| Styling / fonts | Tailwind 4.3.5 CSS-first `@theme` tokens (UI-SPEC names); Inter + JetBrains Mono via `next/font/google`, self-hosted at build | Verified in a scratch build; tabular mono numbers stop digits from jittering |
| Client state | Zustand 5 external store; one pure `applyFrame` reducer owns the flash, baseline, stale, and history rules; components use per-ticker primitive selectors; price history kept in a module-level Map capped at 14,400 points | Only changed rows re-render (UI-04), and the rules are unit-testable without a DOM |
| Streaming | One app-wide `EventSource` singleton (StrictMode-safe) listening on the named `prices` event, with manual exponential backoff after `CLOSED` | The SSE router already exists. Connection status comes from EventSource state, not from message staleness |
| Charts | Lightweight Charts 5.3.0 `AreaSeries` for the main chart; hand-rolled SVG polyline for sparklines | Canvas performance where it matters, and no chart instance per row |
| Backend framework | FastAPI app factory `create_app(config=None, *, source=None, market_config=None)` run with `uvicorn --factory --timeout-graceful-shutdown 3`, single worker | Dependencies are injectable for tests. Without the graceful-shutdown timeout, uvicorn hangs on open SSE clients (measured in research) |
| Route order | Routers: stream, health, watchlist, portfolio; then a JSON 404 catch-all on `/api` and `/api/{path:path}`; then `StaticFiles(html=True)` at `/`, mounted only if the directory exists | Measured: without this order, unknown API paths return HTML |
| Data layer | stdlib `sqlite3`, WAL, `CREATE TABLE IF NOT EXISTS` for all six PLAN.md §7 tables (with `user_id`), lazy `init_db` in lifespan. Seeding runs only when the profile row is newly inserted. Sync `def` handlers or `asyncio.to_thread`, never sqlite on the event loop | PLAN.md says lazy init with no migrations. Later phases add no schema migration |
| Market data | Existing `app.market` layer: `PriceCache` is the only price source of truth. Batched `update_many` gives one version bump per step. Tracked tickers = watchlist ∪ open positions | Consistent SSE frames (FND-02); held tickers stay priced (WATCH-04) |
| Config | `AppConfig.from_env()`: `DB_PATH` (default `<repo>/db/finally.db`), `STATIC_DIR` (default `<repo>/frontend/out`); Docker sets `/app/db/finally.db` and `/app/static` | Paths differ between the repo and the container, so they are never derived from `__file__` alone at runtime |
| Auth | None: single user, `user_id = "default"` | PLAN.md: no login. The schema still allows multiple users later |
| Deployment target | Local: build the export, then FastAPI serves `frontend/out` on port 8000. Skeleton Docker image: `node:22-slim` → `python:3.12-slim` + uv 0.13.9 | Single container, single port. Node 22 because Vitest 5 requires it |
| Directory layout | `backend/app/{market,db,services,api}` + `main.py`/`config.py`; tests mirror under `backend/tests/{market,db,services,api}`. Services contain no FastAPI imports. Routers come from `create_*_router(deps)` factories. `frontend/{app,components,lib,tests}` | Follows the existing market-layer conventions (factories, no module-level singletons) |
| Testing | Backend: pytest + pytest-asyncio + FastAPI TestClient (httpx), plus one subprocess E2E test. Frontend: Vitest 5 + jsdom + RTL, with WAAPI and lightweight-charts mocked | Fast and deterministic. The Playwright E2E suite is Phase 4 |
| Test hooks | Stable `data-testid` contract from UI-SPEC (rows, price/change cells, add/remove, connection indicator with `data-status`, header values, chart) | Phase 4 E2E relies on these hooks without renegotiating them |

## Stack Touched in Phase 1

- [x] Project scaffold: Next.js + Tailwind + Vitest (01-03); uv backend with httpx test client (01-01)
- [x] Routing: `/api/health`, `/api/watchlist` (GET/POST/DELETE), `/api/portfolio` (GET), `/api/stream/prices` (SSE), static `/`, JSON 404 for `/api/*`
- [x] Database: real read (seeded watchlist, cash) and real write (lazy seed on init; add/remove watchlist from the UI)
- [x] UI: interactive elements wired to the API (add ticker form → POST, remove × → DELETE, row select → chart)
- [x] Deployment: documented local full-stack run (`npm run build` + `uvicorn app.main:create_app --factory ...`) plus a skeleton Dockerfile (built when a Docker daemon is available)

## Out of Scope (Deferred to Later Slices)

- Trading (`POST /api/portfolio/trade`), position math beyond read-only valuation, portfolio snapshots, `/api/portfolio/history`: Phase 2
- Trade bar, positions table rows, heatmap content, P&L chart content: Phase 2 (the grid areas and empty states exist now)
- LLM chat, `/api/chat`, chat dock, suggestion chips: Phase 3
- Final Dockerfile hardening, start/stop scripts, `docker-compose`, Playwright E2E: Phase 4
- CORS / `next dev` proxy workflow: not needed (single origin)
- v2 polish: clicking a ticker prefills the trade bar, stronger shock flash, seeded day-change baseline, keyboard shortcuts, SIM/LIVE badge (POL-01..05)
- Authentication and multi-user support

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without changing its architectural decisions:

- Phase 2: User buys and sells at the live price and watches positions, the heatmap, and the P&L chart update. Extends `GET /api/portfolio` (same shape) and fills the reserved portfolio-row and trade-bar grid areas
- Phase 3: User chats with FinAlly, which executes trades and watchlist changes inline. Reuses the Phase 2 trade service and the watchlist service; fills the reserved chat column
- Phase 4: Anyone launches the app with one command (final Dockerfile and scripts), and the full flow is verified end to end with Playwright using the `data-testid` contract
