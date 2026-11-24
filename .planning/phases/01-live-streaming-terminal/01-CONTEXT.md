# Phase 1: Live Streaming Terminal - Context

**Gathered:** 2026-11-24
**Status:** Ready for planning

<domain>
## Phase Boundary

User opens `http://localhost:8000` (served by uvicorn; a skeleton Dockerfile proves the single-image path) and sees a smooth, live, dark trading terminal: a header with cash / total value / connection status, a streaming watchlist (price flash, daily change %, sparklines) they can add to and remove from, and a main chart for the selected ticker.

Backend scope: repo cleanup (FND-01), `PriceCache` batched version bump (FND-02), SQLite lazy init + seed (DB-01..03), FastAPI app shell with health, SSE mounted, static export serving, JSON 404 for unknown `/api/*` (APP-01..03), watchlist API with source sync and pending state (WATCH-01..05).

Frontend scope: UI-01..07, UI-10.

NOT in this phase: trading, trade bar, positions/P&L math, heatmap and P&L chart content (Phase 2); chat (Phase 3); final Dockerfile, scripts, E2E (Phase 4).

</domain>

<decisions>
## Implementation Decisions

The user chose not to discuss gray areas and asked Claude to decide "based on what best in class looks like" (Bloomberg / TradingView / modern pro terminals). All decisions below are Claude's, made on that basis. They are locked for planning unless research finds a hard technical blocker.

### Terminal Layout
- **D-01:** CSS grid with named areas, designed for the **final** layout now so later phases drop in without restructuring:
  - Top: full-width header bar (~48px).
  - Left column (~340-380px, fixed): watchlist panel, full height.
  - Center: main chart (top, ~55-60% of height); below it a portfolio row reserved for Positions / Heatmap / P&L (Phase 2) and a trade bar slot (Phase 2).
  - Right: chat dock slot (Phase 3, collapsible).
- **D-02:** Phase 1 renders header, watchlist, and main chart. The Phase 2 portfolio row renders as titled panels showing their genuine zero-position empty states (e.g. "No positions yet") — these are the same empty states they will have on a fresh account, so nothing looks stubbed. Trade bar and chat dock are not rendered in Phase 1; the grid collapses those areas.
- **D-03:** Panels: `#1a1a2e`-family surfaces on a `#0d1117` page, 1px muted gray borders, small uppercase panel titles (~11px, letter-spaced, muted). Tight padding — data density over whitespace. No pure black, no drop shadows.
- **D-04:** Responsive: desktop-first (≥1280px full layout). 768-1279px: watchlist narrows; below 1024px the watchlist stacks above the chart. Must stay functional on tablet, not optimized.

### Typography & Number Formatting
- **D-05:** UI text in a clean sans (Inter via `next/font`, self-hosted, works with static export); all numbers in a monospace face with `font-variant-numeric: tabular-nums` (e.g. JetBrains Mono via `next/font`) so digits don't jitter as prices change.
- **D-06:** Prices: 2 decimals, thousands separators (`Intl.NumberFormat`). Currency: `$10,000.00`. Percentages: signed, 2 decimals (`+1.23%`, `-0.45%`). Unknown values render as an em dash `—`, never `NaN`, `$0.00`, or blank.

### Watchlist Row
- **D-07:** Columns, left to right: ticker symbol (bold, white) · sparkline · last price · daily change % . Row height ~32-36px. Header row with small column labels.
- **D-08:** **Flash covers the price cell only, not the whole row** (pro-terminal convention; whole-row flashing across 10+ rows every 500ms is visually noisy). Green (uptick) / red (downtick) background tint at ~25-30% opacity that fades to transparent over ~500ms. Price text stays neutral white.
- **D-09:** Flash is applied imperatively (Web Animations API or class toggle + forced reflow) so it re-triggers reliably on consecutive same-direction ticks. Flash fires only when the price differs from the **previously rendered** price for that ticker. No flash on the first price received for a ticker, and no flash on the first frame after (re)connect — prevents flash storms.
- **D-10:** Daily change % text colored green/red by sign (neutral gray at exactly 0 or unknown). Uses `day_change_percent` from the SSE payload (baseline = first-seen price in simulator mode; previous close for Massive). The simulator baseline starting at 0.00% is accepted (seeded baseline is deferred POL-03).
- **D-11:** Sparkline: hand-rolled inline SVG polyline (~80×24px), no axes, no chart library instance per row. Stroke colored by day-change sign. Shows the full session since page load, downsampled to fit the width. Per-ticker history buffer capped (~2 hours of ticks) to bound memory.
- **D-12:** Selected row: subtle highlighted background plus a 2px left accent bar in blue `#209dd7`. Hover: slight background lift. Whole row is clickable to select.

### Main Chart
- **D-13:** Lightweight Charts v5 **area series**: `#209dd7` line with a soft gradient fill fading to transparent. Dark grid lines at low contrast, price scale on the right, time axis showing `HH:MM:SS`, crosshair enabled with price/time labels.
- **D-14:** Data: the selected ticker's ticks since page load (from the shared frontend price store, so switching tickers shows already-accumulated history instantly), bucketed to one point per second (last price in the second) to satisfy strictly-ascending timestamps. Live updates via `series.update()`, never full `setData` per tick. Chart follows real time unless the user has scrolled back.
- **D-15:** Chart header strip: ticker symbol, last price (large, monospace), day change $ and % (colored). A muted caption notes the chart covers "since page load" (no backend price history exists).
- **D-16:** Default selection: first ticker in the watchlist. If the selected ticker is removed, select the next/first remaining ticker. Empty watchlist → chart area shows an empty state prompting to add a ticker.

### Watchlist Editing
- **D-17:** Compact "Add ticker" input pinned at the top of the watchlist panel; input auto-uppercases; Enter submits (plus a small `+` button). Client-side format check mirrors `normalize_ticker` rules; server is the source of truth.
- **D-18:** Errors appear inline under the input in red, small text, auto-clearing on next keystroke (e.g. "Invalid ticker", "AAPL is already on your watchlist"). Non-optimistic add (wait for 2xx, then insert row) — the API is local and fast, and this avoids rollback flicker.
- **D-19:** Remove: an `×` icon appears on row hover (and on keyboard focus) at the row's right edge; click removes immediately, no confirmation (consistent with the no-confirmation trading philosophy).
- **D-20:** Pending ticker (added but no price yet): row shows the ticker, `—` for price and change, an empty sparkline area, and a small muted pulsing "pending" label. It transitions to a normal row on first price with no flash.

### Header & Connection Status
- **D-21:** Header left: "FinAlly" wordmark with accent yellow `#ecad0a`. Header right: Total Value (prominent), Cash, then the connection indicator.
- **D-22:** Connection indicator = colored dot + short uppercase label: green "LIVE" (EventSource open), yellow "RECONNECTING" (connecting after having been open, or after an error), red "OFFLINE" (closed / not recovering). Status is driven by EventSource state and the client's manual-reconnect logic (EventSource does not retry after `CLOSED`), not by message staleness (Massive mode legitimately ticks every ~15s).
- **D-23:** While disconnected/reconnecting, price cells dim (~60% opacity) to signal staleness; they restore on the first fresh frame (without flashing).
- **D-24:** Header values come from real data: Phase 1 ships a read-only `GET /api/portfolio` returning the PLAN.md response shape (cash, positions `[]`, total value) so the header shows real cash ($10,000 on a fresh DB) and total value. Phase 2 completes valuation/P&L (PORT-06) on the same shape. Before first load, header values show a skeleton shimmer, not `$0.00`.

### Streaming Architecture (frontend, locked by research/core value)
- **D-25:** One app-wide `EventSource` (singleton, StrictMode-safe) listening via `addEventListener("prices", ...)`, feeding an external Zustand store. Components subscribe with per-ticker selectors; memoized rows; only changed rows re-render. No React Context for prices.
- **D-26:** The SSE stream may include tickers not on the watchlist (held positions, WATCH-04). The watchlist panel renders membership from `GET /api/watchlist`; all SSE prices are kept in the store for valuation.

### Testability
- **D-27:** Add stable `data-testid` attributes now for Phase 4 E2E: watchlist rows (`watchlist-row-{TICKER}`), price cells, change cells, add input, remove buttons, connection indicator (with status as a data attribute), header cash and total value, main chart container.
- **D-28:** Tests are written alongside code in this phase: pytest for DB init/seed, watchlist API (status codes, normalization, duplicates, pending), health, JSON 404, and the `PriceCache` batching (tests first, existing 155 market tests stay green); Vitest for the price store, flash trigger rules (no flash on first/reconnect frame), and number formatting.

### Claude's Discretion
- Exact pixel sizes, spacing, grid proportions, and color shades within the PLAN.md palette.
- Downsampling algorithm and buffer cap for sparklines/chart history.
- Dev workflow for running Next.js against the backend (built export served by FastAPI vs env-gated CORS for `next dev`) — planner's choice.
- Backend internals (schema details within PLAN.md §7, repository layout, lifespan ordering, router factory signatures) — follow `.planning/research/ARCHITECTURE.md`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Product spec (locked contract)
- `planning/PLAN.md` — §2 UX & visual design/colors, §3 architecture, §4 directory structure, §6 market data & SSE, §7 database schema & seed data, §8 API endpoints, §10 frontend design, §11 Docker
- `.planning/PROJECT.md` — core value, constraints, key decisions
- `.planning/REQUIREMENTS.md` — FND-01/02, DB-01..03, APP-01..03, WATCH-01..05, UI-01..07, UI-10; "Recorded Deviations from PLAN.md" table
- `.planning/ROADMAP.md` — Phase 1 goal and success criteria

### Existing market data layer
- `planning/MARKET_DATA_SUMMARY.md` — what's built, design changes C1-C7, test suite
- `planning/MARKET_DATA_DESIGN.md` — §3-4 `PriceUpdate`/`reference_price`/day change, §10 SSE frame format, §11-12 how API routes should use the market layer
- `backend/app/market/` — `cache.py` (PriceCache, version), `stream.py` (create_stream_router, named `prices` events, `retry`, `: ping`), `interface.py` (normalize_ticker, MarketDataSource), `factory.py`, `seed_prices.py`, `models.py`

### Research
- `.planning/research/SUMMARY.md` — stack versions, phase implications, open decisions (resolved in REQUIREMENTS.md)
- `.planning/research/STACK.md` — Next 16 / React 19 / TS ~5.9 / Tailwind 4 / Zustand 5 / Lightweight Charts 5 / Vitest 5 versions and setup notes
- `.planning/research/ARCHITECTURE.md` — create_app/lifespan wiring, router factories, tracked tickers, static mount ordering
- `.planning/research/PITFALLS.md` — re-render storms, flash re-trigger, EventSource singleton/CLOSED handling, static export routing, SQLite on the event loop, Lightweight Charts timestamps
- `.planning/research/FEATURES.md` — watchlist/header/chart table-stakes behavior

### Codebase map
- `.planning/codebase/CONVENTIONS.md` — Python naming, ruff, error handling, `create_*` factories
- `.planning/codebase/TESTING.md` — pytest patterns, run commands
- `.planning/codebase/CONCERNS.md` — committed `test/` artifacts, stale stub packages
- `.planning/codebase/ARCHITECTURE.md` — anti-patterns (never read prices from source; always normalize tickers; no module-level routers)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `app.market` public API: `PriceCache`, `PriceUpdate`, `MarketDataSource`, `MarketDataConfig`, `normalize_ticker`, `create_market_data_source`, `create_stream_router` — the app shell wires these, nothing re-implemented.
- `create_stream_router(cache)` already serves `GET /api/stream/prices` with named `prices` events, `id:` lines, `retry: 1000`, and 15s `: ping` heartbeats — just mount it.
- `PriceUpdate.to_dict()` already includes `price`, `previous_price`, `timestamp`, `direction`, `reference_price`, `day_change`, `day_change_percent` — everything the watchlist row needs.
- `normalize_ticker()` — use in the watchlist API before any DB/source call.
- `seed_prices.py` — the 10 default tickers align with PLAN.md seed watchlist.

### Established Patterns
- Router/source factories with explicit dependencies, no module-level singletons; one `PriceCache` per app.
- `PriceCache.update()` currently bumps `version` per ticker → FND-02 adds a batched bump per simulator step (tests first; touches validated code).
- Sources: `start()` once only; `add_ticker`/`remove_ticker` async; Simulator seeds cache immediately on add, Massive polls early.
- Tests in `backend/tests/` mirroring `app/`, `Test*` classes, inline objects, seeded RNG, tiny intervals.

### Integration Points
- New `backend/app/main.py` (`create_app()`, lifespan): init DB → read tracked tickers (watchlist ∪ positions) → `source.start()` → mount routers → mount static last (guarded on directory existence).
- `backend/app/{api,db,services,llm}/` and `backend/tests/{api,db,llm,services}/` contain only stale `__pycache__` — delete and recreate cleanly (FND-01).
- `test/` has 184 tracked artifact files (`node_modules`, `playwright-report`, `test-results`) — untrack (FND-01).
- `frontend/` is empty — new Next.js static-export project; build output copied into the backend's static directory.

</code_context>

<specifics>
## Specific Ideas

- Reference aesthetic: Bloomberg terminal density + TradingView chart polish. "Every pixel earns its place."
- Flash: price-cell tint only, ~500ms fade, imperative re-trigger.
- Sparklines: hand-rolled SVG, not a chart lib per row.
- Connection indicator: dot + LIVE / RECONNECTING / OFFLINE label.

</specifics>

<deferred>
## Deferred Ideas

- Clicking a ticker prefills the trade bar (POL-01) — v2
- Stronger flash for shock events (POL-02) — v2
- Seeded simulator daily-change baseline (POL-03) — v2
- Keyboard shortcuts / ticker search (POL-04) — v2
- SIM/LIVE data-source badge (POL-05) — v2

</deferred>

---

*Phase: 01-live-streaming-terminal*
*Context gathered: 2026-11-24*
