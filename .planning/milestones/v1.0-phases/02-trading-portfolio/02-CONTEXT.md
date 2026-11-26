# Phase 2: Trading & Portfolio - Context

**Gathered:** 2026-11-24
**Status:** Ready for planning

<domain>
## Phase Boundary

User can buy and sell shares at the live price from a trade bar and watch the result in a positions table, a portfolio heatmap, and a P&L chart, all updating in real time.

Backend scope: market-order trade execution (PORT-01..05: buy/sell, fractional quantities, validation, trade log, weighted avg cost, full-close), full portfolio valuation on the existing `GET /api/portfolio` shape (PORT-06), portfolio snapshots every 30s plus immediately after each trade (PORT-07), and `GET /api/portfolio/history` (PORT-08).

Frontend scope: trade bar (UI-08), positions table (UI-09), heatmap/treemap (VIS-01), P&L chart (VIS-02).

Also in scope (user-approved carry-over fixes from the Phase 1 code review, `.planning/phases/01-live-streaming-terminal/01-REVIEW.md`): WR-01, WR-02, WR-04, WR-05 — see D-17..D-20.

NOT in this phase: AI chat or chat-driven trades (Phase 3 — but the trade service built here is the single path Phase 3 reuses); final Docker/E2E (Phase 4); trade bar prefill from selected ticker (POL-01, v2).

</domain>

<decisions>
## Implementation Decisions

### Trade Bar & Feedback
- **D-01:** Trade bar sits in the slot reserved in Phase 1 (Phase 1 D-01): a thin full-width strip between the main chart and the portfolio row. One line: ticker input, quantity input, Buy button, Sell button. Market orders only, instant fill, no confirmation dialog (PLAN.md).
- **D-02:** Quantity precision: up to 4 decimal places (min 0.0001 shares). The backend quantizes quantities to 4 dp and compares with an epsilon so selling a full position removes the row exactly (no dust positions). Non-positive, non-finite, more than 4 dp, or absurdly large quantities are rejected (PORT-03).
- **D-03:** Fill confirmation = both (a) a short inline success line under the trade bar, e.g. `Bought 5 AAPL @ $190.12` / `Sold 2.5 MSFT @ $415.30`, green, fading after ~3s, and (b) a brief highlight on the affected position row in the positions table. Errors (insufficient cash, insufficient shares, no current price, invalid quantity, invalid ticker) appear inline in red in the same line and change nothing (PORT-04, UI-08).
- **D-04:** After a successful trade: keep the ticker value, clear the quantity field (prevents accidental double-submit). After an error: keep both fields so the user can correct them.
- **D-05:** Buy and Sell buttons follow the existing palette: submit-style buttons use purple `#753991` (PLAN.md); Buy/Sell may carry a subtle green/red accent (border or text) to distinguish them — exact styling is Claude's discretion within the UI-SPEC palette.

### Positions Table
- **D-06:** Columns: ticker, quantity, avg cost, current price, market value (qty × price), unrealized P&L ($), % change — PLAN.md's six plus Market Value.
- **D-07:** Sort by market value, descending. Order is stable: it re-sorts only when the portfolio is refetched (after a trade / periodic refresh), NOT on every price tick, so rows never jump around while prices stream.
- **D-08:** Clicking a position row selects that ticker in the main chart (same selection state and blue accent as the watchlist). Works for held tickers that are not on the watchlist (their prices still stream — WATCH-04).
- **D-09:** P&L $ and % cells recolor green/red/neutral by sign as prices update — no flash animation (flashes stay a watchlist signal). Values update live from the shared price store, not per-tick REST refetches.

### Heatmap
- **D-10:** Treemap tiles sized by position market value (portfolio weight), colored by unrealized P&L % on a diverging scale: neutral gray at 0%, deepening green for gains / red for losses, fully saturated at ±5% (clamped beyond). Empty state when there are no positions (reuse the existing Phase 1 empty-state copy).
- **D-11:** Tile labels: ticker (bold) and P&L % below; labels auto-hide on tiles too small to fit. Hover shows full detail: market value, weight %, P&L $ and %.
- **D-12:** Heatmap redraws from live prices at most ~once per second (throttled), with animation disabled, so it never steals frames from the 500ms price stream.

### P&L Chart
- **D-13:** Shows all portfolio snapshots since the account started (fresh DB starts at $10,000), with a dashed $10,000 baseline line. A live "now" point (current total value from the price store) is appended/updated between 30s snapshots so the line keeps moving.
- **D-14:** A snapshot is recorded at startup (so a fresh account has a first point), every 30s by a background task, and immediately after each executed trade (PORT-07). The background task must catch/log its own errors and keep running (a dead task silently flatlines the chart).
- **D-15:** Chart uses Lightweight Charts v5 (already installed, Phase 1 MainChart pattern) — line or area series styled consistently with the main chart; strictly ascending timestamps.

### Trade Execution (backend)
- **D-16:** One trade service is the only path for executing trades (Phase 3's AI chat will call the same function). It runs under a process-wide `asyncio.Lock`, fills at `PriceCache.get_price(ticker)` only (never the source), writes `trades`, `positions`, and `users_profile.cash_balance` in a single SQLite transaction off the event loop, then records a snapshot. Avg cost is weighted on buys and unchanged on sells. Buying a ticker not on the watchlist is allowed if it has a price; the market source must keep tracking held tickers (watchlist ∪ positions).

### Phase 1 Carry-Over Fixes (user-approved)
- **D-17 (WR-02):** Price cells must not flash on mount. A cell that renders for the first time (late watchlist load, re-added ticker, new position row) shows its price without a flash; flashes fire only on a subsequent price change.
- **D-18 (WR-01):** Removing a ticker from the watchlist clears its frontend price, flash, day-change and history state — unless it is still held as a position (then its price keeps streaming and its state stays). A re-added ticker starts fresh (pending → first price, no flash, no stale chart line).
- **D-19 (WR-04):** Connection indicator turns red OFFLINE after ~10s of failed reconnecting (yellow RECONNECTING before that), keeps retrying in the background with the existing backoff, and returns to green LIVE automatically on the next successful frame (without a flash storm).
- **D-20 (WR-05):** Backend watchlist add/remove are serialized (one lock, same pattern as the trade service), and if the market-source call fails after the DB insert, the insert is rolled back so a retry does not 409 forever.

### Claude's Discretion
- Exact pixel sizes, spacing, and Buy/Sell accent styling within the Phase 1 UI-SPEC palette and tokens.
- Treemap implementation (Recharts `Treemap` per research, or a small custom squarified layout) as long as D-10..D-12 hold.
- Snapshot history downsampling for long-running accounts (~2,880 points/day) — planner/researcher decide whether to cap or downsample in `/api/portfolio/history`.
- How the periodic portfolio refetch is scheduled (after trades is required; an extra slow refresh interval is optional).
- Remaining Phase 1 review items not selected (WR-03, WR-06, WR-08, IN-*) — fix only if they fall naturally inside files this phase already touches; otherwise leave for later.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Product spec (locked contract)
- `planning/PLAN.md` — §2 UX (trading, heatmap, P&L chart, positions table), §7 schema (positions, trades, portfolio_snapshots, users_profile), §8 API (`/api/portfolio`, `/api/portfolio/trade`, `/api/portfolio/history`), §10 frontend layout, §12 portfolio test cases
- `.planning/PROJECT.md` — core value (smooth streaming), constraints
- `.planning/REQUIREMENTS.md` — PORT-01..08, UI-08, UI-09, VIS-01, VIS-02
- `.planning/ROADMAP.md` — Phase 2 goal and success criteria

### Phase 1 artifacts (what exists now)
- `.planning/phases/01-live-streaming-terminal/01-CONTEXT.md` — locked layout/visual decisions (D-01 grid slots, D-02 empty states, D-05/D-06 typography & formatting, D-25/D-26 streaming store)
- `.planning/phases/01-live-streaming-terminal/01-UI-SPEC.md` — design tokens, spacing, typography, color, data-testid contract
- `.planning/phases/01-live-streaming-terminal/01-REVIEW.md` — WR-01, WR-02, WR-04, WR-05 details (fixed in this phase), other open findings
- `.planning/phases/01-live-streaming-terminal/01-VERIFICATION.md` and `01-HUMAN-UAT.md` — open items (Docker deferred, WR-04)
- `.planning/phases/01-live-streaming-terminal/01-0*-SUMMARY.md` — what each Phase 1 plan actually built

### Research
- `.planning/research/PITFALLS.md` — float money math / dust positions, SQLite on the event loop, BEGIN IMMEDIATE, snapshot task dying silently, Recharts treemap animation/throttling
- `.planning/research/ARCHITECTURE.md` — single `execute_trade` path, `value_portfolio` shared valuation, snapshot task in lifespan
- `.planning/research/FEATURES.md` — heatmap/P&L chart table-stakes behavior
- `.planning/research/STACK.md` — Recharts 3.x Treemap, Lightweight Charts v5

### Codebase
- `backend/CLAUDE.md` — market data API (`PriceCache.get_price`, `normalize_ticker`)
- `.planning/codebase/CONVENTIONS.md` — router factories, ruff, error handling (map predates Phase 1 code; trust the code over the map)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `backend/app/services/portfolio.py`: `value_portfolio(positions, cash, cache)` (pure valuation) and `get_portfolio(db_path, cache)` — extend for full P&L; reuse for snapshots and Phase 3 LLM context.
- `backend/app/db/repository.py`: `PositionRow`, `get_cash_balance`, `list_positions`, `has_open_position`, `tracked_tickers`, watchlist add/remove — add trade/position/snapshot writes here.
- `backend/app/api/portfolio.py`: `create_portfolio_router(db_path, cache)` — add `POST /api/portfolio/trade` and `GET /api/portfolio/history`.
- `backend/app/services/watchlist.py`: `WatchlistService` with `DuplicateTickerError`/`TickerNotFoundError` — D-20 lock + rollback goes here; same lock pattern for the trade service.
- `frontend/lib/portfolio.ts`: `usePortfolioStore`, `loadPortfolio`, `refreshPortfolio`, `liveTotalValue` — call `refreshPortfolio()` after trades; derive positions P&L live from `useTerminalStore` prices.
- `frontend/lib/store.ts`: `useTerminalStore`, `applyFrame`, `getHistory`, `resolveSelection`, `selectAfterRemove`, `HISTORY_CAP` — D-08 selection, D-17/D-18 fixes live here.
- `frontend/components/PortfolioPanels.tsx`: POSITIONS / HEATMAP / P&L panels with loading and empty states — replace bodies with real content.
- `frontend/components/MainChart.tsx` + `frontend/lib/chartData.ts`: Lightweight Charts v5 pattern (client-only mount, `series.update`, ascending timestamps) — reuse for the P&L chart.
- `frontend/lib/stream.ts` + `ConnectionIndicator.tsx`: D-19 (WR-04) fix.

### Established Patterns
- Router factories `create_*_router(deps)` registered in `create_app` before the `/api` JSON 404 catch-alls and the static mount; no middleware (SSE).
- SQLite calls via `asyncio.to_thread` or sync handlers; never block the event loop.
- Lifespan in `backend/app/main.py` (`asynccontextmanager`) — add the 30s snapshot task with a stored reference, try/except per iteration, cancelled on shutdown before `source.stop()`.
- Frontend: Zustand stores with primitive per-ticker selectors; memoized rows; stable `data-testid`s for Phase 4 E2E.

### Integration Points
- `frontend/app/page.tsx` grid: trade bar slot between `area-chart` and `area-portfolio`.
- Header total value already recomputes live from positions + prices (Phase 1 01-08) — must stay consistent with the positions table and heatmap (single valuation formula).
- Buying an unwatched ticker or selling to zero must keep the market source's tracked set = watchlist ∪ positions.

</code_context>

<specifics>
## Specific Ideas

- Fill line copy: `Bought 5 AAPL @ $190.12` / `Sold 2.5 MSFT @ $415.30`.
- Heatmap scale: gray at 0%, saturated at ±5%.
- P&L chart: dashed $10,000 baseline, live "now" point between snapshots.
- Positions stay in a stable order while prices stream.

</specifics>

<deferred>
## Deferred Ideas

- Trade bar prefill from the selected ticker (POL-01) — v2 (unchanged).
- Click-to-sort position columns — considered, not chosen (fixed market-value sort).
- Phase 1 review items not selected for this phase: WR-03 (add while watchlist loading/failed), WR-06 (unbounded main-chart bars), WR-08 (404 on remove), IN-01..IN-09 — fix opportunistically only if inside files this phase touches.

</deferred>

---

*Phase: 02-trading-portfolio*
*Context gathered: 2026-11-24*
