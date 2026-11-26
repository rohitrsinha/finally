# Phase 2: Trading & Portfolio - Research

**Researched:** 2026-11-24
**Domain:** Trade execution (FastAPI + stdlib sqlite3 + Decimal), snapshot background task, Next 16 static-export dashboard widgets (positions table, treemap, Lightweight Charts P&L), Phase 1 carry-over fixes
**Confidence:** HIGH (all findings come from reading the actual Phase 1 code plus installed typings; the Recharts-vs-custom call is a recommendation)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Trade bar sits in the slot reserved in Phase 1 (Phase 1 D-01): a thin full-width strip between the main chart and the portfolio row. One line: ticker input, quantity input, Buy button, Sell button. Market orders only, instant fill, no confirmation dialog (PLAN.md).
- **D-02:** Quantity precision: up to 4 decimal places (min 0.0001 shares). The backend quantizes quantities to 4 dp and compares with an epsilon so selling a full position removes the row exactly (no dust positions). Non-positive, non-finite, more than 4 dp, or absurdly large quantities are rejected (PORT-03).
- **D-03:** Fill confirmation = both (a) a short inline success line under the trade bar, e.g. `Bought 5 AAPL @ $190.12` / `Sold 2.5 MSFT @ $415.30`, green, fading after ~3s, and (b) a brief highlight on the affected position row in the positions table. Errors (insufficient cash, insufficient shares, no current price, invalid quantity, invalid ticker) appear inline in red in the same line and change nothing (PORT-04, UI-08).
- **D-04:** After a successful trade: keep the ticker value, clear the quantity field (prevents accidental double-submit). After an error: keep both fields so the user can correct them.
- **D-05:** Buy and Sell buttons follow the existing palette: submit-style buttons use purple `#753991` (PLAN.md); Buy/Sell may carry a subtle green/red accent (border or text) to distinguish them — exact styling is Claude's discretion within the UI-SPEC palette.
- **D-06:** Columns: ticker, quantity, avg cost, current price, market value (qty x price), unrealized P&L ($), % change — PLAN.md's six plus Market Value.
- **D-07:** Sort by market value, descending. Order is stable: it re-sorts only when the portfolio is refetched (after a trade / periodic refresh), NOT on every price tick, so rows never jump around while prices stream.
- **D-08:** Clicking a position row selects that ticker in the main chart (same selection state and blue accent as the watchlist). Works for held tickers that are not on the watchlist (their prices still stream — WATCH-04).
- **D-09:** P&L $ and % cells recolor green/red/neutral by sign as prices update — no flash animation (flashes stay a watchlist signal). Values update live from the shared price store, not per-tick REST refetches.
- **D-10:** Treemap tiles sized by position market value (portfolio weight), colored by unrealized P&L % on a diverging scale: neutral gray at 0%, deepening green for gains / red for losses, fully saturated at +/-5% (clamped beyond). Empty state when there are no positions (reuse the existing Phase 1 empty-state copy).
- **D-11:** Tile labels: ticker (bold) and P&L % below; labels auto-hide on tiles too small to fit. Hover shows full detail: market value, weight %, P&L $ and %.
- **D-12:** Heatmap redraws from live prices at most ~once per second (throttled), with animation disabled, so it never steals frames from the 500ms price stream.
- **D-13:** Shows all portfolio snapshots since the account started (fresh DB starts at $10,000), with a dashed $10,000 baseline line. A live "now" point (current total value from the price store) is appended/updated between 30s snapshots so the line keeps moving.
- **D-14:** A snapshot is recorded at startup (so a fresh account has a first point), every 30s by a background task, and immediately after each executed trade (PORT-07). The background task must catch/log its own errors and keep running (a dead task silently flatlines the chart).
- **D-15:** Chart uses Lightweight Charts v5 (already installed, Phase 1 MainChart pattern) — line or area series styled consistently with the main chart; strictly ascending timestamps.
- **D-16:** One trade service is the only path for executing trades (Phase 3's AI chat will call the same function). It runs under a process-wide `asyncio.Lock`, fills at `PriceCache.get_price(ticker)` only (never the source), writes `trades`, `positions`, and `users_profile.cash_balance` in a single SQLite transaction off the event loop, then records a snapshot. Avg cost is weighted on buys and unchanged on sells. Buying a ticker not on the watchlist is allowed if it has a price; the market source must keep tracking held tickers (watchlist ∪ positions).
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

### Deferred Ideas (OUT OF SCOPE)
- Trade bar prefill from the selected ticker (POL-01) — v2 (unchanged).
- Click-to-sort position columns — considered, not chosen (fixed market-value sort).
- Phase 1 review items not selected for this phase: WR-03 (add while watchlist loading/failed), WR-06 (unbounded main-chart bars), WR-08 (404 on remove), IN-01..IN-09 — fix opportunistically only if inside files this phase touches.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PORT-01 | Buy at cached price; cash down, weighted avg cost | Trade service design (Decimal, BEGIN IMMEDIATE, weighted avg formula) |
| PORT-02 | Sell; cash up, avg cost unchanged, row removed when fully sold | Full-close via 4dp-quantized Decimal equality; DELETE row |
| PORT-03 | Fractional qty; reject non-positive/non-finite/absurd | `parse_quantity` rules (4dp, max 1,000,000, bool/NaN/inf rejected) |
| PORT-04 | Clear errors: insufficient cash/shares/no price | `TradeError(code, message)` + HTTP mapping table |
| PORT-05 | Append to `trades` log | Inserted in same transaction |
| PORT-06 | `GET /api/portfolio` full valuation | Existing shape already complete; additive-only guidance |
| PORT-07 | Snapshots every 30s + after each trade | `SnapshotService` + lifespan task + trade hook |
| PORT-08 | `GET /api/portfolio/history` | Response shape + bucket downsampling |
| UI-08 | Trade bar | TradeBar component, grid slot change, error mapping |
| UI-09 | Positions table live | `valuePositions` shared formula, per-row primitive selectors, stable sort |
| VIS-01 | Heatmap treemap | Custom squarified layout (no new dependency), 1s throttle, clamped scale |
| VIS-02 | P&L chart with $10k baseline | LWC v5 AreaSeries + dashed price line + live-tail series |
</phase_requirements>

## Summary

The Phase 1 codebase already contains almost everything the backend needs: `value_portfolio` returns the full PORT-06 shape (market value, unrealized P&L $ and %), `repository` has the connection helper and tracked-ticker queries, the lifespan has a clear insertion point, and `WatchlistService` is the pattern to extend. What is missing is (1) write-side repository functions with a real `BEGIN IMMEDIATE` transaction (the existing `connect()` uses Python's legacy implicit transactions, so the trade function must set `conn.isolation_level = None` and issue `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` itself), (2) a `TradeService` and `SnapshotService` sharing ONE `asyncio.Lock` with `WatchlistService`, and (3) a snapshot loop in the lifespan. The biggest correctness traps are: `asyncio.Lock` is not re-entrant (public methods take the lock, internal `_locked` helpers do not), snapshots taken with unpriced positions fall back to `avg_cost` and make a false dip/spike, and ISO timestamps with `microsecond == 0` omit the fractional part.

On the frontend the decisive recommendation is: **do not add Recharts**. A squarified treemap is ~40 lines of pure, unit-testable code, renders as absolutely positioned divs, has zero animation by construction, and avoids a new npm dependency (Recharts 3.11.1 also pulls a large transitive tree and needs `react-is` as a peer; the slopcheck gate could not be run here, so it would need human legitimacy approval). All live-derived values (positions rows, treemap, "now" point, header total) must flow through one pure function `valuePositions(positions, prices)` so the three views and the header cannot disagree. The P&L chart uses Lightweight Charts v5 `AreaSeries` for snapshots, a second 2-point "live tail" series for the now-point (avoids `pop`/same-time collisions), and `series.createPriceLine` for the dashed $10,000 baseline.

The four carry-over fixes are small and local: WR-02 (a `seenSeq` ref in `PriceCell`), WR-01 (`removeWatchlistTicker(ticker, held)` plus a `pruneTicker` that also deletes the module-level `history` entry), WR-04 (a 10s offline timer started on the first error, cleared on `onopen`, never downgraded by later error events), WR-05 (shared lock + compensating delete on source failure).

**Primary recommendation:** Build backend first as three units (`repository` write functions with unit tests, `TradeService`/`SnapshotService` with the shared lock, router + lifespan wiring), then frontend around one shared `valuePositions` function; implement the treemap as a custom squarify with no new dependency.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Trade validation + execution (cash, shares, avg cost, atomicity) | API / Backend | Database | Single trusted path; Phase 3 reuses it |
| Fill price | API / Backend (PriceCache) | — | Never the client price, never the source |
| Market-source tracked-set sync (watchlist ∪ positions) | API / Backend | — | Backend owns `source.add/remove_ticker` |
| Snapshots (30s + post-trade) | API / Backend (lifespan task) | Database | Must run without a browser open |
| History serving + downsampling | API / Backend | Database | Keeps payload bounded |
| Live P&L per position, treemap weights/colors | Browser | — | Derived from streamed prices (D-09); no per-tick REST |
| Stable row order, fill highlight | Browser | — | Pure UI state (D-07, D-03) |
| Live "now" point on P&L chart | Browser | — | Current total value from price store |
| Connection OFFLINE escalation | Browser | — | EventSource client behavior (WR-04) |

## Standard Stack

### Core (all already installed — no new packages)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python stdlib `sqlite3`, `decimal`, `asyncio` | 3.13 (venv) / >=3.12 | Trade tx, money math, lock | Project decision (STACK.md); no ORM |
| FastAPI | >=0.115 (pinned in pyproject) | Routers | Existing |
| lightweight-charts | 5.3.0 | P&L chart | Existing; `AreaSeries`, `createPriceLine`, `series.pop` confirmed in installed typings [VERIFIED: node_modules typings] |
| zustand | 5.1.0 | Stores | Existing |
| vitest + @testing-library | 5.1.1 / 16.3.3 | Frontend tests | Existing (`frontend/tests/*.test.ts(x)`, jsdom) |
| pytest + pytest-asyncio (auto mode) | >=8.3 / >=0.24 | Backend tests | Existing (`asyncio_mode = "auto"`) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Custom squarified treemap (recommended) | Recharts 3.11.1 `Treemap` | Recharts npm 3.11.1 exists, peers React 19 OK, but needs `react-is` peer, large transitive tree, animation must be disabled per-prop, tooltip/click wiring is custom anyway. Package not slop-verified here (slopcheck install was blocked) -> `[ASSUMED]`, would need `checkpoint:human-verify` before install. |
| Custom squarified treemap | `d3-hierarchy` 3.1.3 | Also a new package; saves ~35 lines only. |
| Hand-rolled BEGIN IMMEDIATE | aiosqlite | STACK.md already decided stdlib sqlite3 + `asyncio.to_thread`. |

**Installation:** none. Phase 2 adds no backend or frontend dependencies.

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| (none new) | — | — | — | — | not run (no installs) | No packages recommended |
| recharts 3.11.1 (considered, NOT recommended) | npm | `npm view` confirms exists, modified 2026-11-23 | — | — | not run (slopcheck install denied by sandbox) | `[ASSUMED]` — only if planner overrides; must gate behind `checkpoint:human-verify` |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
Browser                                   FastAPI process (single worker)
-------                                   -------------------------------
TradeBar --POST /api/portfolio/trade-->   portfolio router
                                            -> TradeService.execute(ticker, side, qty)
                                                 async with shared_lock:        <== SAME lock object as WatchlistService + SnapshotService
                                                   price = PriceCache.get_price(ticker)   (None -> TradeError no_price)
                                                   await to_thread(repository.apply_trade)  ==> BEGIN IMMEDIATE
                                                        read cash+position, validate, write trades/positions/cash, COMMIT
                                                   sync tracked set: buy -> source.add_ticker if untracked
                                                                     sell-to-zero & not watched -> source.remove_ticker
                                                   await to_thread(write_snapshot)  (unlocked internal variant)
                                            <- {trade, portfolio}  (portfolio via value_portfolio)
  setState(portfolio) + lastFill ----------+
                                           lifespan: init_db -> source.start -> create_task(snapshot_loop)
SSE /api/stream/prices <---- PriceCache <--- source (simulator / massive)      snapshot_loop: every 30s, try/except, takes shared_lock
                                           GET /api/portfolio, GET /api/portfolio/history -> sync handlers (threadpool)

Frontend derived values (no REST per tick):
 useTerminalStore.prices ----\
 usePortfolioStore.portfolio --+--> valuePositions() --> header total | positions rows | treemap (1s throttle) | P&L "now" tail
```

### Recommended Project Structure
```
backend/app/
├── db/repository.py          # + apply_trade, insert_snapshot, list_snapshots, is_watched
├── services/trades.py        # TradeService, TradeError, parse_quantity (NEW)
├── services/snapshots.py     # SnapshotService (record, run loop) (NEW)
├── services/portfolio.py     # value_portfolio (+ unpriced list)
├── services/watchlist.py     # + shared lock + rollback (WR-05)
├── api/portfolio.py          # + POST /trade, GET /history
└── main.py                   # shared lock, services, snapshot task in lifespan
frontend/
├── lib/valuation.ts          # valuePositions, liveTotalValue (shared formula)  NEW
├── lib/treemap.ts            # squarify, pnlColor                               NEW
├── lib/pnlData.ts            # history -> ascending deduped ChartPoint[]        NEW
├── lib/portfolio.ts          # + executeTrade, lastFill, stale-response guard, fetchHistory
├── components/TradeBar.tsx, PositionsTable.tsx, Heatmap.tsx, PnlChart.tsx  NEW
└── components/PortfolioPanels.tsx  # bodies replaced
```

### Pattern 1: Trade transaction (explicit BEGIN IMMEDIATE)
`connect()` yields a connection in Python's default (legacy) transaction mode, where `with conn:` commits but does not take the write lock up front. For the trade, set `conn.isolation_level = None` (autocommit mode) and manage the transaction yourself so reads and writes are in one write-locked transaction. [CITED: docs.python.org/3/library/sqlite3.html#transaction-control]
```python
# backend/app/db/repository.py  (sketch)
def apply_trade(db_path, *, ticker: str, side: str, quantity: Decimal, price: Decimal,
                user_id: str = DEFAULT_USER_ID) -> dict:
    now = datetime.now(UTC).isoformat(timespec="microseconds")
    with connect(db_path) as conn:
        conn.isolation_level = None            # we own BEGIN/COMMIT
        conn.execute("BEGIN IMMEDIATE")        # write lock taken before the reads
        try:
            cash = Decimal(repr(conn.execute("SELECT cash_balance FROM users_profile WHERE id=?",
                                             (user_id,)).fetchone()["cash_balance"]))
            row = conn.execute("SELECT id, quantity, avg_cost FROM positions "
                               "WHERE user_id=? AND ticker=?", (user_id, ticker)).fetchone()
            held = Q4(Decimal(repr(row["quantity"]))) if row else Decimal(0)   # re-quantize legacy floats
            avg = Decimal(repr(row["avg_cost"])) if row else Decimal(0)
            total = (quantity * price).quantize(CENT, ROUND_HALF_UP)
            if side == "buy":
                if total > cash: raise TradeError("insufficient_cash", ...)
                new_qty = held + quantity
                new_avg = (held * avg + quantity * price) / new_qty      # weighted, unrounded math
                new_cash = cash - total
            else:
                if quantity > held: raise TradeError("insufficient_shares", ...)
                new_qty, new_avg, new_cash = held - quantity, avg, cash + total   # avg unchanged
            # upsert / delete position
            if new_qty == 0:
                conn.execute("DELETE FROM positions WHERE user_id=? AND ticker=?", (user_id, ticker))
            elif row:
                conn.execute("UPDATE positions SET quantity=?, avg_cost=?, updated_at=? WHERE id=?",
                             (float(new_qty), float(new_avg.quantize(Decimal("0.000001"))), now, row["id"]))
            else:
                conn.execute("INSERT INTO positions (id,user_id,ticker,quantity,avg_cost,updated_at) "
                             "VALUES (?,?,?,?,?,?)", (str(uuid4()), user_id, ticker, float(new_qty), float(new_avg...), now))
            conn.execute("UPDATE users_profile SET cash_balance=? WHERE id=?", (float(new_cash), user_id))
            conn.execute("INSERT INTO trades (...) VALUES (...)", (...))
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    return {...trade dict...}
```
Notes: define `Q4 = lambda d: d.quantize(Decimal("0.0001"))`, `CENT = Decimal("0.01")`. Position fully closed means `new_qty == 0` exactly because both operands are 4-dp Decimals — "epsilon" is realized by re-quantizing the stored float (`Q4(Decimal(repr(x)))`), which absorbs any float noise below 5e-5. `float(Decimal)` of a 4-dp value round-trips through `repr` to the same 4-dp decimal, so storage in the REAL column loses nothing. `busy_timeout`/`timeout=5` already set by `connect()`; `BEGIN IMMEDIATE` waits up to 5s if another writer holds the lock. [VERIFIED: backend/app/db/connection.py read]

### Pattern 2: One shared lock, locked/unlocked method pairs (no deadlock)
`asyncio.Lock` is not re-entrant: acquiring it twice from one task deadlocks forever. Create ONE lock in `create_app` and inject it into `WatchlistService`, `TradeService`, `SnapshotService`. Rule: every public coroutine acquires the lock once; any code called while holding it uses a `_locked`/`_unlocked` variant that never acquires.
```python
# main.py
lock = asyncio.Lock()
watchlist_service = WatchlistService(db_path, cache, source, lock)
snapshots = SnapshotService(db_path, cache, lock, interval=snapshot_interval)   # interval kwarg for tests
trades = TradeService(db_path, cache, source, snapshots, lock)

# services/snapshots.py
async def record(self) -> None:                 # public: loop + startup
    async with self._lock:
        await self._record_locked()
async def _record_locked(self) -> bool:         # called by TradeService while it holds the lock
    ...
# services/trades.py
async def execute(self, ticker, side, quantity) -> dict:
    t = normalize_ticker(ticker)   # ValueError -> TradeError("invalid_ticker")
    ...
    async with self._lock:
        price = self._cache.get_price(t)
        ...
        trade = await asyncio.to_thread(repository.apply_trade, ...)
        await self._sync_tracking(t, side)       # source calls; failures logged, trade stays committed
        try: await self._snapshots._record_locked()
        except Exception: logger.exception("post-trade snapshot failed")
    return {"trade": trade, "portfolio": await asyncio.to_thread(get_portfolio, db_path, cache)}
```
Deadlock rule for planner/verifier: grep that no method holding the lock `await`s a public lock-taking method (`WatchlistService.add/remove`, `SnapshotService.record`, `TradeService.execute`). `asyncio.Lock()` can be constructed outside a running loop in Python >=3.10; the same lock reused under TestClient is fine. [CITED: docs.python.org/3/library/asyncio-sync.html]

Tracked-set sync (D-16): after commit, `buy`: `if t not in source.get_tickers(): await source.add_ticker(t)` (a ticker with a price is almost always already tracked; the guard avoids triggering a Massive early poll). `sell` to zero: `if not repository.is_watched(db, t): await source.remove_ticker(t)` (new tiny repository helper — watchlist membership). Wrap in try/except and log: a source hiccup must not turn a committed trade into a 500. Startup self-heals because `tracked_tickers()` is the union.

### Pattern 3: Snapshot task in lifespan
```python
# main.py lifespan
await asyncio.to_thread(init_db, config.db_path)
tickers = await asyncio.to_thread(repository.tracked_tickers, config.db_path)
await source.start(tickers)
snap_task = asyncio.create_task(snapshots.run(), name="portfolio-snapshots")   # keep the reference
try:
    yield
finally:
    snap_task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await snap_task
    await source.stop()                       # snapshot task cancelled BEFORE source.stop()

# SnapshotService.run
async def run(self):
    while True:
        try:
            await self.record()                # first iteration = startup snapshot (D-14)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("snapshot failed; will retry")
        await asyncio.sleep(self._interval)
```
`_record_locked`: `get_portfolio` in `to_thread`, then `insert_snapshot(total_value)`. **Skip the snapshot when any position is unpriced** (`value_portfolio` falls back to `avg_cost` for uncached tickers; right after a restart with open positions the cache may be empty, producing a false point). Add `"unpriced": [tickers]` internally (return as a tuple or a separate helper — do not break the API shape). Fresh DB (no positions) always records $10,000. Write `recorded_at = datetime.now(UTC).isoformat(timespec="microseconds")` — plain `isoformat()` drops the fraction when microsecond==0, and ordering by string then relies on `+` < `.`; use `timespec` and `ORDER BY recorded_at, rowid`.

### Pattern 4: History endpoint
`GET /api/portfolio/history[?max_points=N]` ->
```json
{"baseline": 10000.0,
 "snapshots": [{"time": 1764000000.512, "total_value": 10000.0}, ...]}
```
`time` = epoch seconds (float) so the browser needn't parse ISO. Read all rows ascending; if `len > max_points` (default 2000, clamp 100..10000) bucket by `ceil(span / max_points)` seconds keeping the LAST row per bucket and always keeping the first and the last. Do not stride-sample blindly (can drop the post-trade step). 20k rows (a week) read in ms; plain sync `def` handler. Optional retention pruning is deferred. `baseline` = `DEFAULT_CASH` constant (single source for D-13's $10,000).

### Pattern 5: Shared valuation formula (frontend)
```ts
// lib/valuation.ts
export function valuePositions(positions: Position[], prices: Record<string, number>) {
  let positionsValue = 0;
  const rows = positions.map((p) => {
    const price = prices[p.ticker] ?? p.current_price;          // SAME fallback as liveTotalValue today
    const marketValue = p.quantity * price;
    const pnl = p.quantity * (price - p.avg_cost);
    const pct = p.avg_cost > 0 ? ((price - p.avg_cost) / p.avg_cost) * 100 : 0;
    positionsValue += marketValue;
    return { ticker: p.ticker, quantity: p.quantity, avgCost: p.avg_cost, price, marketValue, pnl, pct };
  });
  return { rows, positionsValue };
}
export const liveTotalValue = (p, prices) => p.cash_balance + valuePositions(p.positions, prices).positionsValue;
```
Keep `liveTotalValue`'s existing signature/export (the Header and `tests/portfolio.test.ts` import it from `@/lib/portfolio`; re-export there). Heatmap, P&L now-point, header total all call this.

Per-row subscription: each `PositionRow` selects ONLY `s.prices[ticker]` (primitive) so a tick re-renders only rows whose price changed; the table's order is `useMemo(() => [...positions].sort(byMarketValueDesc), [portfolio])` using the API's `market_value` — re-sorts only when the portfolio object changes (D-07). Heatmap and the P&L chart read prices via `useTerminalStore.getState()` inside a 1s `setInterval`, not via a subscription (D-12).

### Pattern 6: Custom squarified treemap
```ts
// lib/treemap.ts  (pure; unit-test: areas sum to W*H, no overlap, proportional, empty -> [])
export interface Rect { key: string; x: number; y: number; w: number; h: number }
export function squarify(items: { key: string; value: number }[], W: number, H: number): Rect[] {
  const data = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (!data.length || W <= 0 || H <= 0) return [];
  const total = data.reduce((s, i) => s + i.value, 0);
  const areas = data.map((i) => (i.value / total) * W * H);
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (s * s), (s * s) / (side * side * Math.min(...row)));
  };
  const out: Rect[] = [];
  let x = 0, y = 0, w = W, h = H, i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {                       // column on the left, full height
      const cw = s / h; let cy = y;
      row.forEach((a, k) => { const ch = a / cw; out.push({ key: data[i + k].key, x, y: cy, w: cw, h: ch }); cy += ch; });
      x += cw; w -= cw;
    } else {                            // row on top, full width
      const rh = s / w; let cx = x;
      row.forEach((a, k) => { const cwid = a / rh; out.push({ key: data[i + k].key, x: cx, y, w: cwid, h: rh }); cx += cwid; });
      y += rh; h -= rh;
    }
    i = j;
  }
  return out;
}
// Color: clamp pct to [-5, 5]; t = |pct|/5; lerp NEUTRAL #30363d -> up #238636 / down #da3633 in RGB.
```
Render as `position:absolute` divs (percent or px from a `ResizeObserver` on the container; Panel body is `overflow-auto` so give the container `h-full w-full relative overflow-hidden`). Set `transition: none` (or only `background-color 200ms`) — no layout animation. Labels: hide the P&L line if `h < 34 || w < 48`; hide ticker too if `h < 18 || w < 28`. Tiles `cursor-pointer` + click -> `select(ticker)` (nice-to-have consistent with D-08). Hover detail: a small absolutely positioned card (market value, weight %, P&L $/%), clamped inside the container; set via `onMouseEnter/Leave` on tiles (state changes only on hover, not per tick). Guard zero total/zero weights (filtered above) — PITFALLS #17.

### Pattern 7: P&L chart (Lightweight Charts v5.3.0)
- Mount exactly like `MainChart` (client-only `useEffect`, `chart.remove()` cleanup, same layout/grid/crosshair options, `timeVisible: true`, `secondsVisible: false`, local-time formatter).
- Series A: `AreaSeries` (blue, same styling) fed by `bucketSnapshots(history)` — integer seconds, strictly ascending, last-wins on equal seconds (a trade snapshot and the 30s snapshot can land in the same second; `setData` throws on duplicate/descending times). Reuse the `bucketBySecond` idea from `lib/chartData.ts` (it takes `{t:number[],p:number[]}`; either adapt the input or call it directly with `t = snapshots.map(s=>s.time)`).
- Baseline: `seriesA.createPriceLine({ price: baseline, color: "#8b95a7", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "START" })`. Price lines do not necessarily widen autoscale, so also pass `autoscaleInfoProvider` on the series that expands `priceRange` to include `baseline` (documented option on series; `[ASSUMED]` exact callback shape — verify against typings at implementation; fallback: seed a hidden second line series with two points at the baseline value).
- "Now" point (D-13): Series B = `LineSeries`, thin dashed, same color, `lastValueVisible:false`, `priceLineVisible:false`, fed `setData([lastSnap, {time: max(nowSec, lastSnap.time + 1), value: liveTotal}])` from a 1s interval (reading `getState()` prices + portfolio). Never goes backwards because `nowSec` is clamped above `lastSnap.time`. With zero snapshots, skip B. (`series.pop(1)` exists in v5 as an alternative but needs same-time collision handling; the 2-point tail is simpler.)
- Data refresh: fetch `/api/portfolio/history` on mount, after every fill (`lastFill.seq` change), and on a 30s interval (matches snapshot cadence); on refetch call `setData` on A (do NOT call `fitContent` after the first load, to preserve user zoom) and keep B updating.
- Empty state: if `snapshots.length === 0` show the existing `pnl-empty` copy; on a fresh DB the startup snapshot guarantees >=1 point.
- Tests cannot see canvas: expose `data-testid="pnl-chart"` with `data-points={count}` and `data-last-value`.

### Anti-Patterns to Avoid
- **Calling a public lock-taking method while holding the lock** (deadlock; `asyncio.Lock` is not re-entrant).
- **Float cash math** (`cash - qty*price` in float): accumulates dust, breaks full-close. Use Decimal inside `apply_trade`, convert to float only for storage/JSON.
- **Reading cash/position outside the write transaction** and then writing: classic lost-update; read inside `BEGIN IMMEDIATE`.
- **Trusting the client quantity as JSON float with `Decimal(float)`**: `Decimal(0.1)` is 0.1000000000000000055...; always `Decimal(repr(x))`.
- **Subscribing the whole `prices` map in table/heatmap components** — re-renders everything at 2 Hz (PITFALLS #1).
- **Re-sorting positions on every tick** (violates D-07).
- **Snapshots with unpriced positions** (false dip).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Money/qty arithmetic | float math + epsilon tweaks | `decimal.Decimal` with quantize | Exact 4dp/cent math, exact full-close |
| Request parsing of quantity | regexes on strings | `parse_quantity()` (one function) using `math.isfinite`, `Decimal(repr())`, `== quantize` | One place for PORT-03, reused by Phase 3 LLM trades |
| DB transaction | manual lock files / retry loops | SQLite `BEGIN IMMEDIATE` + existing `busy_timeout` | Built in |
| Candlestick/area charting | canvas drawing | Lightweight Charts v5 (installed) | Already used |
| Row flash animation | CSS class toggling | Web Animations API pattern already in `PriceCell` | Avoids React re-renders |
| Treemap | n/a (squarify is the small justified exception, 40 lines, tested) | — | Avoids a new dependency |
| ISO date parsing in browser | custom parsers | send epoch seconds from the API | Simpler |

**Key insight:** every "deceptively simple" piece here (money rounding, transaction boundaries, lock re-entrancy, ascending chart times) has a one-function canonical solution; centralize each so Phase 3 reuses them.

## Runtime State Inventory

Not a rename/refactor phase — omitted. (Schema tables `positions`, `trades`, `portfolio_snapshots`, `users_profile` already exist from Phase 1 `SCHEMA_SQL`; no migration needed. Existing dev DBs contain no positions/snapshots.)

## Common Pitfalls

### Pitfall 1: Lock re-entrancy deadlock
**What goes wrong:** `TradeService.execute` holds the lock and calls `SnapshotService.record()` which also acquires it -> request hangs forever.
**How to avoid:** `_record_locked` internal variant; add a test that executes a trade with a short `asyncio.wait_for(..., 2)` so a deadlock fails fast.

### Pitfall 2: Legacy sqlite3 transaction mode
**What goes wrong:** With default `isolation_level`, Python opens a transaction implicitly before DML only; `SELECT`s run outside it, and `with conn:` does not issue `BEGIN IMMEDIATE`.
**How to avoid:** `conn.isolation_level = None` then explicit `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` (Pattern 1). Test: raise `TradeError` mid-transaction and assert nothing persisted.

### Pitfall 3: Dust from float quantity round-trips
**How to avoid:** Re-quantize stored floats to 4dp on load; compare Decimals; DELETE row when `new_qty == 0`. Test the classic: buy 0.1, buy 0.2, sell 0.3 -> position gone and `list_positions` empty.

### Pitfall 4: Unpriced snapshots / startup ordering
Snapshot immediately after restart with open positions before the first source tick. Skip when any position unpriced; the next 30s tick records. (Simulator seeds the cache on start; Massive does an immediate first poll in `start()`, but failures leave it empty.)

### Pitfall 5: Stale refetch overwrites newer portfolio
A periodic/slow `GET /api/portfolio` that was in flight when a trade response arrives can overwrite the post-trade state. Add a monotonic `requestId` in `fetchOnce`; ignore responses older than the latest applied (including the trade response, which should bump the counter). Also keep the trade response's embedded `portfolio` as the source of truth after a fill so no immediate refetch is needed.

### Pitfall 6: Fill highlight vs. no-flash-on-mount (D-03 vs D-17)
A NEW position row mounts after the fill and must highlight on mount; price cells must not. Use a separate store field `lastFill: {ticker, seq, at}` written in the same `setState` as the new portfolio; the row animates when `lastFill.ticker === ticker && Date.now() - lastFill.at < 1500 && seq !== seenSeq.current`. Keep it separate from `PriceCell`'s flash logic.

### Pitfall 7: Selection of held-but-unwatched tickers (D-08)
`resolveSelection(watchlist, selected)` (run in `setWatchlist`) and `selectAfterRemove` assume selection is always on the watchlist, and `ChartPanel` treats `watchlist.length===0` as empty. Extend both to accept a `held` set: `resolveSelection(watchlist, selected, held)` keeps `selected` if in watchlist OR held. Position-row click calls `select(ticker)` directly (history for that ticker exists because prices stream for held tickers). When a position closes and the ticker is unwatched, `pruneTicker` clears its state; if it was selected, fall back to `watchlist[0] ?? null`.

### Pitfall 8: Trade-bar grid slot
`page.tsx`/`globals.css` currently define areas `header/watch/chart/portfolio/chat` with rows `48px minmax(280px,58fr) 42fr` (desktop) and `48px auto 320px auto` (mobile). Add a `trade` area: desktop `"watch chart chat" / "watch trade chat" / "watch portfolio chat"` with rows `48px minmax(280px,58fr) auto 42fr` (strip height ~ 56px incl. fill line; reserve space for the one-line message so it does not shift layout — set `min-h` and render the message in a fixed-height slot); mobile add `"trade"` after `"chart"`. Add `.area-trade` rule.

### Pitfall 9: Positions table is cramped
The portfolio row is a single center column split into three equal panels (`grid-template-columns: repeat(3, minmax(0,1fr))`); on 1440px that is ~370px per panel for 7 columns. Recommend `grid-template-columns: minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr)` (positions wider) at >=1024px, 11-12px numerals (`num` class), and hide nothing (D-06 locks 7 columns). The positions panel body already scrolls (`overflow-auto`).

### Pitfall 10: Stale server `avg_cost` rounding
`value_portfolio` rounds `avg_cost` and `current_price` to 2dp; sub-$1 tickers (4dp prices) would display/derive wrong P&L. Recommended: change those two fields to `round(x, 4)` (additive precision change; check `backend/tests/api/test_portfolio.py` expectations before changing). Frontend formats with `fmtPrice` (2dp) anyway.

### Pitfall 11: Frontend `prices` retains closed, unwatched tickers
After selling to zero an unwatched ticker the backend removes it from the cache, but the browser keeps its price/history. Call `pruneUntracked(watchlist, heldTickers)` after every portfolio update (trade response/refetch) so the store matches the backend tracked set (D-18 spirit).

### Pitfall 12: WR-04 timer must not be downgraded
Native EventSource fires `error` every retry; each handler calling `setStatus("reconnecting")` would flip a red OFFLINE back to yellow. Guard: if status is already `offline`, don't overwrite on error; only `onopen`/`markOpen` clears it.

## Code Examples

### API contract: `POST /api/portfolio/trade`
Request: `{"ticker": "AAPL", "side": "buy"|"sell", "quantity": 5}` — model fields `ticker: str`, `side: str`, `quantity: float` (loose types so business validation yields uniform error bodies; missing/mistyped fields still yield FastAPI 422 — frontend treats unknown shapes with a generic message).

Success 200:
```json
{"trade": {"id": "...", "ticker": "AAPL", "side": "buy", "quantity": 5.0, "price": 190.12, "total": 950.6, "executed_at": "2026-11-24T12:00:00.123456+00:00"},
 "portfolio": { /* identical to GET /api/portfolio */ }}
```
Errors: `{"detail": {"code": "<code>", "message": "<human text>"}}`

| HTTP | code | When |
|------|------|------|
| 400 | `invalid_ticker` | `normalize_ticker` ValueError |
| 400 | `invalid_side` | not `buy`/`sell` |
| 400 | `invalid_quantity` | non-numeric/bool/NaN/inf, <=0, >4dp, > 1,000,000 |
| 409 | `no_price` | `cache.get_price(t) is None` |
| 409 | `insufficient_cash` | cost > cash |
| 409 | `insufficient_shares` | qty > held (incl. no position) |

Frontend reads `err.detail.detail.message` (note `ApiError.detail` holds the parsed JSON body, so the message is at `detail.detail.message`); fall back to "Trade failed. Try again." for 422/network/5xx. Use the same `TradeError` in Phase 3 (the LLM flow converts it to chat text).

`parse_quantity(raw) -> Decimal`:
```python
def parse_quantity(raw: object) -> Decimal:
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        raise TradeError("invalid_quantity", "Quantity must be a number")
    try:
        q = Decimal(repr(raw)) if isinstance(raw, float) else Decimal(str(raw).strip())
    except InvalidOperation:
        raise TradeError("invalid_quantity", "Quantity must be a number") from None
    if not q.is_finite() or q <= 0:
        raise TradeError("invalid_quantity", "Quantity must be greater than zero")
    if q > MAX_QTY:
        raise TradeError("invalid_quantity", "Quantity is too large")
    if q != q.quantize(Decimal("0.0001")):
        raise TradeError("invalid_quantity", "Quantity supports up to 4 decimal places")
    return q.quantize(Decimal("0.0001"))
```
(`MAX_QTY = Decimal("1000000")`; check `> MAX_QTY` before `quantize` to avoid `InvalidOperation` on huge exponents.)

`GET /api/portfolio` — keep the existing keys (`cash_balance, total_value, total_unrealized_pnl, positions[{ticker, quantity, avg_cost, current_price, market_value, unrealized_pnl, unrealized_pnl_percent}]`); the Phase 1 header and `frontend/lib/portfolio.ts` types depend on it. Allowed additions only (optional): `positions[].weight_percent`. No change needed to satisfy PORT-06.

### Watchlist lock + rollback (WR-05)
```python
async def add(self, raw):
    ticker = normalize_ticker(raw)
    async with self._lock:
        inserted = await asyncio.to_thread(repository.add_watchlist_ticker, self._db_path, ticker)
        if not inserted:
            raise DuplicateTickerError(ticker)
        try:
            await self._source.add_ticker(ticker)
        except Exception:
            await asyncio.to_thread(repository.remove_watchlist_ticker, self._db_path, ticker)   # compensate
            raise
    return self.item_for(ticker)
```
`remove` similarly holds the lock across delete + `has_open_position` + `source.remove_ticker`; on source failure re-insert the row (use `add_watchlist_ticker`, ordering is by `added_at`, acceptable). The constructor gains a `lock` parameter (default `asyncio.Lock()` so existing tests constructing `WatchlistService(db, cache, source)` keep working). Unhandled source exceptions then surface as 500 (existing behavior) with DB state restored.

### WR-02 PriceCell
```tsx
const seenSeq = useRef(seq);               // seq at mount, may be undefined or a number
useEffect(() => {
  if (seq === undefined || !dir || seq === seenSeq.current) return;
  seenSeq.current = seq;
  /* existing el.animate(...) */
}, [seq]);
```
Location: `frontend/components/PriceCell.tsx` effect at lines ~18-34. Add a test to `tests/flash.test.ts`/`WatchlistRow.test.tsx`: preload `flash[T] = {dir:"up", seq:3}`, mount, assert `Element.prototype.animate` not called; then ingest a changed price and assert called once. (Also fixes the new-position-row case if a positions cell ever reuses `PriceCell`; positions rows use plain text for price, no flash.)

### WR-01 store
```ts
removeWatchlistTicker: (ticker, held = false) => {
  const s = get(); const list = s.watchlist ?? [];
  const patch: Partial<TerminalState> = {
    watchlist: list.filter((t) => t !== ticker),
    selected: held && s.selected === ticker ? s.selected : selectAfterRemove(list, ticker, s.selected),
  };
  if (!held) Object.assign(patch, clearTicker(s, ticker));   // prices, flash, dayChange, dayChangePct, histVersion without key; history.delete(ticker)
  set(patch);
}
```
Caller `WatchlistRow.onRemove` passes `held = usePortfolioStore.getState().portfolio?.positions.some(p => p.ticker === ticker) ?? false`. `history.delete(ticker)` is the module-level `Map` in `store.ts` (currently never cleared except tests). Also add `pruneUntracked(heldTickers: string[])` (Pitfall 11) using the same `clearTicker`. `addWatchlistItem` then seeds the price because `prices[ticker]` is undefined after the clear, and `PriceCell` flash-on-mount is already fixed by WR-02.

### WR-04 stream.ts
```ts
const OFFLINE_AFTER_MS = 10_000;
let offlineTimer: ReturnType<typeof setTimeout> | null = null;

function noteFailure(): void {
  const st = useTerminalStore.getState();
  if (!offlineTimer && st.status !== "offline") {
    offlineTimer = setTimeout(() => { useTerminalStore.getState().setStatus("offline"); }, OFFLINE_AFTER_MS);
  }
  if (st.status !== "offline") st.setStatus("reconnecting");
}
function clearFailure() { if (offlineTimer) { clearTimeout(offlineTimer); offlineTimer = null; } }
// onopen: clearFailure(); (existing everOpened/backoff/markOpen)
// onerror: both branches call noteFailure(); the CLOSED branch no longer sets "offline" immediately,
//          it still closes, nulls `es`, and schedules the manual retry with the existing backoff.
// resetStreamForTests: clearFailure()
```
Do NOT reset the timer on repeated errors (that would postpone offline forever). The existing `open()` calls `setStatus("reconnecting"|"connecting")` at start: when the status is `offline`, guard so manual-retry `open()` doesn't flip red to yellow (`if (current !== "offline")`). Recovery: `onopen -> markOpen()` sets `live` + `baselineNext: true`, which the existing `applyFrame` uses to suppress flashes on the first frame (no flash storm). Tests with `vi.useFakeTimers()` and `FakeEventSource` (`tests/helpers/fakeEventSource.ts`): emit `error` with `readyState` 0 -> yellow; advance 10s -> red; emitOpen -> live.

### TradeBar behaviour
- Local form state: `ticker`, `quantity` strings, `busy`, `message: {kind:"ok"|"err", text} | null`. Normalize ticker with `normalizeTicker`; validate quantity with `/^\d+(\.\d{1,4})?$/` and `> 0` before POST (advisory; server is the authority). Buttons call `submit("buy"|"sell")`; `busy` disables both (no double submit).
- On success: `usePortfolioStore.setState({ portfolio: res.portfolio, error:false, lastFill: {ticker, seq: prev+1, at: Date.now()} })` (one `setState`), clear quantity (D-04), set green text `Bought 5 AAPL @ $190.12` (`fmtUsd(price)`; quantity formatted without trailing zeros), clear after 3s via a timer cleaned up on unmount/next submit; call `pruneUntracked`. On error keep both fields, red message (`role="alert"`).
- `data-testid`: `trade-bar`, `trade-ticker-input`, `trade-qty-input`, `trade-buy`, `trade-sell`, `trade-message` (+ `data-kind`). Positions: `positions-row-{T}`, `positions-cell-{T}-pnl` etc.; heatmap `heatmap-tile-{T}`; `pnl-chart`.
- Styling: Buy `border-up text-up`, Sell `border-down text-down` hover filled `bg-submit`; or both `bg-submit` with a 2px colored left border. Inputs reuse AddTickerForm classes.

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| Implicit sqlite3 transactions | `isolation_level=None` + explicit `BEGIN IMMEDIATE` (3.12 also has `autocommit` attr) | Deterministic write lock |
| Recharts `Treemap` per STACK.md | Custom squarified divs | No dependency, no animation to disable |

**Deprecated/outdated:** `.planning/codebase/` map predates Phase 1 code — trust the code (CONTEXT.md says the same).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `autoscaleInfoProvider` accepts a `(original) => AutoscaleInfo | null` callback and price lines do not extend autoscale | Pattern 7 | Baseline might sit off-screen; fall back to hidden 2-point series at the baseline |
| A2 | Recharts 3.11.1 needs `react-is` peer and a large transitive tree; not slop-verified | Alternatives | Only matters if planner overrides the custom-treemap recommendation |
| A3 | Position cap/limits: `MAX_QTY = 1,000,000` shares, history default 2000 points | Pattern 4 / parse_quantity | Product choice; user may prefer different bounds |
| A4 | HTTP 409 for state conflicts (cash/shares/no price) and 400 for input errors | API contract | Frontend/Phase 3 map by `code`, not status; low risk |
| A5 | Skipping snapshots when any position is unpriced is acceptable (a missing point vs a false one) | Pattern 3 | A gap in the chart during a Massive outage |

## Open Questions (RESOLVED)

1. **Should post-trade snapshots also skip when a *different* position is unpriced?** (RESOLVED) Yes — same rule everywhere: skip and log; the next 30s tick fills in. The just-traded ticker is always priced.
2. **Where does the shared lock live?** (RESOLVED) Created in `create_app`, injected into `WatchlistService`, `TradeService`, `SnapshotService`; `WatchlistService` gets a defaulted `lock` argument so Phase 1 tests keep passing.
3. **Recharts vs custom treemap?** (RESOLVED) Custom squarify; no new package, so no human legitimacy gate.
4. **Downsampling?** (RESOLVED) Server-side last-per-bucket cap, default 2000 points, `max_points` query param; no retention pruning this phase.
5. **Periodic portfolio refetch?** (RESOLVED) Not required: trade responses carry the portfolio; add a 30s `refreshPortfolio()` interval only inside the P&L chart's refresh timer if cheap (the history fetch already runs every 30s) — optional.
6. **Selected-ticker handling for held-but-unwatched** (RESOLVED) Pitfall 7 (`held` param on `resolveSelection`/`selectAfterRemove`).
7. **Heatmap tile click selects ticker?** (RESOLVED) Yes — clicking a heatmap tile selects that ticker in the main chart, same as a positions row (implemented in plan 02-03).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python | backend | yes | 3.13.3 | — |
| Node | frontend build/tests | yes (>=22.12 per engines; `node -v` not re-run) | — | — |
| uv, npm | install/test | assumed present (Phase 1 used) | — | — |
| slopcheck | package audit | no (install blocked by sandbox) | — | No new packages, so not needed |

No missing blocking dependencies.

## Validation Architecture

> `workflow.nyquist_validation` is `false` in `.planning/config.json`; the section is included because the orchestrator requested it. Keep it light.

### Test Framework
| Property | Value |
|----------|-------|
| Backend | pytest >=8.3 + pytest-asyncio (auto), `backend/tests/{db,api,market}`; FastAPI `TestClient` fixtures in `backend/tests/api/conftest.py` (`make_app`, `StubSource`) |
| Frontend | vitest 5.1.1 + jsdom + Testing Library, `frontend/tests/*.test.ts(x)` |
| Quick run | `cd backend && uv run pytest -x -q` / `cd frontend && npx vitest run` |
| Full suite | same + `uv run ruff check .` |

### Phase Requirements -> Test Map
| Req | Behavior | Type | Command / Target |
|-----|----------|------|------------------|
| PORT-01 | buy decreases cash, weighted avg (10@100 + 10@110 -> 105) | unit (repository/service) | `pytest tests/services/test_trades.py` (NEW dir) |
| PORT-02 | sell leaves avg_cost, full-close deletes row; buy 0.1+0.2 sell 0.3 -> no row | unit | same |
| PORT-03 | NaN/inf/0/neg/5dp/1e9/bool/str rejected | unit | `parse_quantity` parametrized |
| PORT-04 | insufficient cash/shares/no price -> 409 + code, DB unchanged | API | `tests/api/test_trade.py` |
| PORT-05 | trades row appended | unit | repository test |
| PORT-06 | portfolio shape after trades | API | extend `tests/api/test_portfolio.py` |
| PORT-07 | snapshot after trade; loop records; loop survives raised error; startup snapshot; skip when unpriced | async unit | `tests/services/test_snapshots.py` using `interval=0.01` |
| PORT-08 | history shape ascending, downsample keeps first/last | API | `tests/api/test_history.py` |
| D-16 | concurrent trades serialized (gather 20 buys, cash exact); no deadlock (wait_for 2s); tracked set add/remove via `StubSource.added/removed` | async | trades tests |
| D-20 | source.add_ticker raises -> row rolled back, retry succeeds; concurrent add/remove same ticker consistent | async | `tests/api/test_watchlist_mutations.py` |
| UI-08 | success line, error line, field retention rules | vitest (mock `apiJson`) | `tests/TradeBar.test.tsx` |
| UI-09 | rows live-update, stable order across ticks, re-sort on refetch, row click selects | vitest | `tests/PositionsTable.test.tsx` |
| VIS-01 | `squarify` area/overlap/proportion; color clamp at +/-5%; empty state; 1s throttle (fake timers) | vitest | `tests/treemap.test.ts`, `Heatmap.test.tsx` |
| VIS-02 | `bucketSnapshots` ascending/dedupe; now-tail time never <= last; empty state | vitest | `tests/pnlData.test.ts` |
| D-17..D-19 | PriceCell no-flash-on-mount; remove clears state unless held; offline after 10s then recovery | vitest | `flash.test.ts`, `store.test.ts`, `stream.test.ts` |

### Sampling Rate
- Per task commit: the affected test file(s). Per wave: full backend + frontend suites. Phase gate: both green + `ruff check`.

### Wave 0 Gaps
- `backend/tests/services/` (new package with `__init__.py`), a `TradeService` fixture with `StubSource` and a primed `PriceCache` (`cache.update("AAPL", 100.0)`).
- Frontend helper to mock `apiJson` for trade responses (pattern exists in `tests/portfolio.test.ts`).

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2/V3 Auth/Session | no (single-user, no auth by design) | — |
| V4 Access Control | no | — |
| V5 Input Validation | yes | `normalize_ticker`, `parse_quantity`, Pydantic model; parameterized SQL only |
| V6 Cryptography | no | — |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL injection via ticker/side | Tampering | `?` placeholders (existing pattern), normalize ticker first |
| Quantity abuse (huge/NaN/negative to mint cash) | Tampering | `parse_quantity` bounds; Decimal; reject `side` not in {buy, sell} |
| Fill at client-supplied price | Tampering | Price only from `PriceCache.get_price` (request has no price field) |
| Double-spend race | Tampering | Shared `asyncio.Lock` + `BEGIN IMMEDIATE` |
| XSS in tooltips/messages | Information disclosure | Render text via React (no `dangerouslySetInnerHTML`); server error messages are our own strings |

## Sources

### Primary (HIGH confidence)
- Repository code read this session: `backend/app/{main.py,config.py,db/*,services/*,api/*,market/simulator.py}`, `frontend/{lib,components,app,tests}`, `backend/tests/api/conftest.py`, `pyproject.toml`, `.planning/config.json`, `.planning/phases/01-.../01-REVIEW.md` (WR-01/02/04/05), `.planning/research/{PITFALLS,STACK,FEATURES,ARCHITECTURE}.md`.
- `frontend/node_modules/lightweight-charts/dist/typings.d.ts` (v5.3.0): `createPriceLine`, `pop(count)`, `BaselineSeries` present.
- `npm view recharts` (3.11.1, peers incl. `react-is`).

### Secondary (MEDIUM)
- Python docs on sqlite3 transaction control and asyncio.Lock semantics (training knowledge, stable, not re-fetched this session) -> treated `[CITED]` but unverified live.

### Tertiary (LOW)
- `autoscaleInfoProvider` exact callback behavior (A1).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new dependencies; everything verified against repo.
- Architecture: HIGH — derived from actual code integration points.
- Pitfalls: HIGH for backend/lock/transaction/WR fixes; MEDIUM for LWC autoscale baseline details.

**Research date:** 2026-11-24
**Valid until:** 2026-12-24 (stable stack)
