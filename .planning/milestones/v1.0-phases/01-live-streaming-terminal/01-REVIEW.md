---
phase: 01-live-streaming-terminal
reviewed: 2026-11-24T12:00:00Z
depth: standard
files_reviewed: 72
files_reviewed_list:
  - backend/CLAUDE.md
  - backend/README.md
  - backend/app/api/health.py
  - backend/app/api/portfolio.py
  - backend/app/api/watchlist.py
  - backend/app/config.py
  - backend/app/db/connection.py
  - backend/app/db/repository.py
  - backend/app/db/schema.py
  - backend/app/main.py
  - backend/app/market/cache.py
  - backend/app/market/massive_client.py
  - backend/app/market/simulator.py
  - backend/app/services/portfolio.py
  - backend/app/services/watchlist.py
  - backend/pyproject.toml
  - backend/tests/api/conftest.py
  - backend/tests/api/test_app.py
  - backend/tests/api/test_portfolio.py
  - backend/tests/api/test_watchlist_mutations.py
  - backend/tests/api/test_watchlist_read.py
  - backend/tests/db/test_init.py
  - backend/tests/db/test_repository.py
  - backend/tests/db/test_repository_writes.py
  - backend/tests/market/test_cache.py
  - backend/tests/market/test_massive.py
  - backend/tests/market/test_simulator_source.py
  - backend/tests/services/test_portfolio.py
  - backend/tests/services/test_watchlist_service.py
  - backend/tests/test_skeleton_e2e.py
  - frontend/app/globals.css
  - frontend/app/layout.tsx
  - frontend/app/page.tsx
  - frontend/components/AddTickerForm.tsx
  - frontend/components/ChartPanel.tsx
  - frontend/components/ConnectionIndicator.tsx
  - frontend/components/EmptyState.tsx
  - frontend/components/Header.tsx
  - frontend/components/MainChart.tsx
  - frontend/components/Panel.tsx
  - frontend/components/PortfolioPanels.tsx
  - frontend/components/PriceCell.tsx
  - frontend/components/Shimmer.tsx
  - frontend/components/Sparkline.tsx
  - frontend/components/WatchlistPanel.tsx
  - frontend/components/WatchlistRow.tsx
  - frontend/lib/api.ts
  - frontend/lib/chartData.ts
  - frontend/lib/downsample.ts
  - frontend/lib/format.ts
  - frontend/lib/portfolio.ts
  - frontend/lib/store.ts
  - frontend/lib/stream.ts
  - frontend/lib/ticker.ts
  - frontend/package.json
  - frontend/tests/ChartPanel.test.tsx
  - frontend/tests/Header.test.tsx
  - frontend/tests/PortfolioPanels.test.tsx
  - frontend/tests/WatchlistPanel.edit.test.tsx
  - frontend/tests/WatchlistPanel.read.test.tsx
  - frontend/tests/WatchlistRow.test.tsx
  - frontend/tests/chartData.test.ts
  - frontend/tests/downsample.test.tsx
  - frontend/tests/flash.test.ts
  - frontend/tests/format.test.ts
  - frontend/tests/helpers/fakeEventSource.ts
  - frontend/tests/portfolio.test.ts
  - frontend/tests/selection.test.ts
  - frontend/tests/store.test.ts
  - frontend/tests/stream.test.ts
  - frontend/tests/ticker.test.ts
  - Dockerfile
findings:
  critical: 0
  warning: 8
  info: 9
  total: 17
status: issues_found
---

# Phase 1: Code Review Report

**Reviewed:** 2026-11-24T12:00:00Z
**Depth:** standard
**Files Reviewed:** 72
**Status:** issues_found

## Narrative Findings (AI reviewer)

## Summary

I reviewed the backend app shell (lifespan, routers, DB init and repository, watchlist and portfolio services), the market layer files changed in this phase (cache batching, simulator, Massive poller, SSE stream), the full frontend (store, stream singleton, chart, sparkline, flash, watchlist editing, header), and the skeleton Dockerfile. I skimmed the tests to check what they assert.

The backend does not block the event loop. Sync SQLite calls run in `asyncio.to_thread` or in sync `def` handlers, which FastAPI sends to its threadpool. The market source never touches SQLite. SSE shutdown is bounded by `--timeout-graceful-shutdown`. `normalize_ticker` runs on every watchlist input. Lightweight Charts timestamps are clamped so they stay monotonic.

The defects are in state lifecycle at the edges:
- A ticker that is removed and then re-added picks up the old price, flash and history state.
- Rows flash when they mount.
- The initial watchlist load can race with an add.
- OFFLINE never shows when the backend is down.
- Watchlist add/remove calls are not serialized against the market source.
- The selected chart's series grows without bound.
- The Dockerfile pins a uv image tag that nobody has verified.

I found no blockers.

## Warnings

### WR-01: A removed then re-added ticker keeps stale price, flash and history state (spurious flash plus a broken chart line)

**File:** `frontend/lib/store.ts:225-232` (also `applyFrame` at 122-148, `addWatchlistItem` at 216)
**Issue:** `removeWatchlistTicker` only drops the ticker from `watchlist`. Its entries stay in `prices`, `flash`, `dayChange*`, `histVersion` and the module-level `history` map. The backend's `SimulatorDataSource.remove_ticker` deletes the simulator state and the cache entry, so a re-add starts again from `SEED_PRICES` (for example AAPL at 190.00) with a new reference price. On the frontend:
1. `addWatchlistItem` skips seeding because `s.prices[ticker] !== undefined`, so the old price is shown.
2. The first SSE frame compares the new price against the stale `prev` and fires a flash. This breaks D-09 ("no flash on the first price received for a ticker").
3. The new prices are appended to the old history, so the sparkline and main chart draw a line from the previous session's last price to the reseeded price.
4. The row never shows the D-20 "pending" state, because `pending` checks `prices[ticker] === undefined`.

**Fix:** Clear per-ticker data on remove unless the ticker is still streaming for a held position (in Phase 1 there are no positions, so always clear). For example:
```ts
removeWatchlistTicker: (ticker) => {
  const s = get();
  const list = s.watchlist ?? [];
  const { [ticker]: _p, ...prices } = s.prices;
  const { [ticker]: _f, ...flash } = s.flash;
  const { [ticker]: _d, ...dayChange } = s.dayChange;
  const { [ticker]: _dp, ...dayChangePct } = s.dayChangePct;
  history.delete(ticker);
  set({ watchlist: list.filter((t) => t !== ticker), prices, flash, dayChange, dayChangePct,
        selected: selectAfterRemove(list, ticker, s.selected) });
},
```
A more robust approach: in `applyFrame`, treat a ticker that was missing from the previous frame as a first sighting (no flash, and reset its history). This also covers removals that arrive only through SSE.

### WR-02: PriceCell flashes when it mounts if a flash `seq` already exists

**File:** `frontend/components/PriceCell.tsx:18-34`
**Issue:** The effect runs on mount with whatever `seq` is already in the store, so any row that mounts after flashes have accumulated flashes straight away. This happens when:
- the `GET /api/watchlist` response arrives after two or more SSE frames (slow DB, or the Retry path), and then every row flashes together, which is the "flash storm" D-09 is meant to prevent;
- a ticker is re-added (the old `seq` survives, see WR-01).

**Fix:** Record the `seq` seen at mount and animate only when it changes later:
```ts
const seenSeq = useRef(seq);
useEffect(() => {
  if (seq === undefined || !dir || seq === seenSeq.current) return;
  seenSeq.current = seq;
  // ...animate
}, [seq]);
```

### WR-03: An add during the initial watchlist load (or after it fails) replaces the list in the UI

**File:** `frontend/lib/store.ts:182-224`, `frontend/components/WatchlistPanel.tsx:18-33,80`, `frontend/components/AddTickerForm.tsx:26-27`
**Issue:** `AddTickerForm` is rendered while `watchlist === null` (loading or error). The add path breaks in two ways:
- **After a failed load:** `addWatchlistItem` uses `list = []`, so the UI shows only the new ticker. Because `watchlist` is no longer null, the "Couldn't load your watchlist / Retry" state disappears. The user sees a one-ticker watchlist while the server holds eleven.
- **During a slow load:** if the GET was issued before the POST and resolves after it, `setWatchlist` overwrites the list and the new ticker disappears from the UI. It stays on the server, and a second add then returns 409 "already on your watchlist" for a ticker the user cannot see.

**Fix:** Disable the add form until `watchlist !== null`. Alternatively, have `addWatchlistItem` trigger a refetch when `watchlist` is null, and have `setWatchlist` merge in tickers added locally since the fetch started (track a request generation counter). Also treat a 409 as "already present" and refetch so the UI catches up.

### WR-04: The OFFLINE state never shows when the backend is down

**File:** `frontend/lib/stream.ts:34-49`
**Issue:** When the server is unreachable (killed, restarting, connection refused), the browser's EventSource stays in `CONNECTING` and keeps retrying (WHATWG: a network error leads to "reestablish the connection"). `readyState` never becomes `CLOSED`, so the code always takes the `else` branch and the indicator stays yellow "RECONNECTING" forever. Red "OFFLINE" only appears when the server answers with a non-200 status or wrong content type, which is the opposite of "not recovering" in D-22. The existing stream tests only simulate the `CLOSED` path.
**Fix:** Escalate after a bounded number of errors or a time limit while `CONNECTING`:
```ts
let erroredSince: number | null = null;
source.onerror = () => {
  if (source.readyState === 2) { /* existing manual path */ return; }
  erroredSince ??= Date.now();
  useTerminalStore.getState().setStatus(Date.now() - erroredSince > 5000 ? "offline" : "reconnecting");
};
source.onopen = () => { erroredSince = null; /* ... */ };
```

### WR-05: Watchlist add/remove are not serialized, so the DB and the market source can drift apart

**File:** `backend/app/services/watchlist.py:42-62`
**Issue:** Each mutation is a DB write followed by a separate `await` on the source, with more awaits in between. Concurrent requests for the same ticker can interleave. For example, with `remove(X)` and `add(X)`:
1. remove deletes the row;
2. add inserts the row and calls `source.add_ticker(X)`;
3. remove resumes after `has_open_position` and calls `source.remove_ticker(X)`.

X is then on the watchlist but no longer streaming, and stays pending until restart. The reverse ordering leaves a ticker streaming that is not on the watchlist. Phase 3 makes this more likely, because the LLM and the UI will both mutate the watchlist. Separately, if `source.add_ticker` raises after the insert, the row persists, the client gets a 500, and a retry returns 409, so the ticker is never tracked.
**Fix:** Guard both methods with one `asyncio.Lock` held across the DB write and the source call. Compensate on source failure:
```python
self._lock = asyncio.Lock()
async def add(self, raw):
    ticker = normalize_ticker(raw)
    async with self._lock:
        inserted = await asyncio.to_thread(repository.add_watchlist_ticker, self._db_path, ticker)
        if not inserted:
            raise DuplicateTickerError(ticker)
        try:
            await self._source.add_ticker(ticker)
        except Exception:
            await asyncio.to_thread(repository.remove_watchlist_ticker, self._db_path, ticker)
            raise
    return self.item_for(ticker)
```

### WR-06: The main chart series grows without bound and drifts from the capped history

**File:** `frontend/components/MainChart.tsx:105-116`
**Issue:** `series.update()` adds a new bar every second for the selected ticker and nothing ever trims the series. The store caps `history` at `HISTORY_CAP` (D-11, to bound memory), but the chart keeps every bar until the ticker changes. That is roughly 86k bars per day for a terminal left open, so memory and redraw cost keep rising for the panel the core value depends on. Switching tickers and back also drops the older bars (because `setData` reloads the capped history), so the same chart shows different ranges depending on how the user navigated.
**Fix:** Count bars in a ref. When the count exceeds the cap (for example 7200 one-second bars), call `series.setData(bucketBySecond(getHistory(ticker)))` again, preserving the visible logical range if the user has scrolled back. Alternatively, rebuild on a coarse timer.

### WR-07: The Dockerfile pins an unverified uv image tag and has never been built

**File:** `Dockerfile:10`
**Issue:** `ghcr.io/astral-sh/uv:0.13.9` does not match the uv that produced `uv.lock` (local `uv 0.9.10`), and I could not check from this environment that the tag exists. If it does not exist, the build fails at the second stage. Nothing has run `docker build` end to end yet (the focus notes say so). The build also lacks `UV_PYTHON_DOWNLOADS=never`, so if Python discovery changes, uv could download a managed interpreter instead of using the image's 3.12.
**Fix:** Pin a tag you have confirmed exists, ideally matching the lockfile's generator (for example `ghcr.io/astral-sh/uv:0.9.10`). Add `UV_PYTHON_DOWNLOADS=never` to `ENV`. Run `docker build . && docker run -p 8000:8000 ...` once as the phase gate.

### WR-08: A 404 from DELETE is treated as a failure, so a row can become impossible to remove

**File:** `frontend/components/WatchlistRow.tsx:32-40`
**Issue:** If the server no longer has the ticker (removed in another tab, by the WR-03 race, or by a double-click where the second DELETE returns 404), every attempt shows "Couldn't remove X. Try again." and the row stays forever. The desired end state already holds on the server. A double-click also calls `setFailed` on a row that may already be unmounting.
**Fix:** Treat `ApiError` with `status === 404` as success:
```ts
} catch (err) {
  if (err instanceof ApiError && err.status === 404) {
    useTerminalStore.getState().removeWatchlistTicker(ticker);
  } else setFailed(true);
}
```
Also ignore clicks while a remove is in flight.

## Info

### IN-01: The initial connection shows "RECONNECTING"

**File:** `frontend/components/ConnectionIndicator.tsx:13`
**Issue:** `connecting` maps to the RECONNECTING label. D-22 reserves that label for connecting after having been open, or after an error. On first load the user sees "RECONNECTING" before ever connecting.
**Fix:** Add a `connecting` entry (yellow, label "CONNECTING").

### IN-02: The JSON catch-all returns 404 where 405 is correct

**File:** `backend/app/main.py:80-83`
**Issue:** `/api/{path:path}` accepts every method. For example, `POST /api/health` only partially matches the health route, so Starlette falls through to the full match on the catch-all and returns 404 instead of 405. The catch-all also takes trailing-slash paths such as `/api/watchlist/`, so `redirect_slashes` never fires for them.
**Fix:** Acceptable for Phase 1. If you want correct semantics, return 405 from the catch-all when another route matches the path.

### IN-03: `tracked_tickers` opens two connections and makes a redundant query

**File:** `backend/app/db/repository.py:59-69`
**Issue:** The function calls `list_watchlist` (connection 1), then runs a UNION that re-reads the watchlist (connection 2). The two reads are not one snapshot.
**Fix:** Use one connection and two SELECTs (watchlist ordered, positions with `quantity > 0`), then merge.

### IN-04: Duplicated per-item logic in PriceCache, with a truthiness check on the reference price

**File:** `backend/app/market/cache.py:46-57, 84-95`
**Issue:** `update()` and `update_many()` repeat the same PriceUpdate construction. `if reference_price` also turns a legitimate `0.0` into `None`. That cannot happen in practice, but the check is truthiness-based rather than an `is not None` test.
**Fix:** Extract `_build(prev, ticker, price, ref, ts)`, have `update()` delegate to `update_many([...])`, and use `is not None`.

### IN-05: The portfolio rounds `current_price` to 2 dp while the cache keeps 4 dp below $1

**File:** `backend/app/services/portfolio.py:30`
**Issue:** For sub-dollar tickers, `current_price` in `/api/portfolio` disagrees with the SSE price. The frontend's `liveTotalValue` falls back to it.
**Fix:** Use `round_price(price)` from `app.market.models`.

### IN-06: Repository write helpers do not normalize, unlike `has_open_position`

**File:** `backend/app/db/repository.py:32-56` vs `72-81`
**Issue:** `add_watchlist_ticker` and `remove_watchlist_ticker` trust their callers. `has_open_position` normalizes. A future caller in Phase 2 or 3 (the chat or trade path) could insert `"aapl"`, creating a duplicate row that the UNIQUE constraint does not catch.
**Fix:** Call `normalize_ticker` in every repository function that takes a ticker.

### IN-07: The Docker build needs network access for fonts, and the container runs as root

**File:** `frontend/app/layout.tsx:2-15`, `Dockerfile:9-19`
**Issue:** `next/font/google` downloads Inter and JetBrains Mono during `npm run build`, so offline or air-gapped builds fail. The runtime stage runs as root and writes to the volume as root.
**Fix:** Consider `next/font/local` with vendored font files. Add a non-root `USER` in Phase 4 (OPS-01).

### IN-08: The chart's "Collecting price data" overlay uses histVersion as a point count

**File:** `frontend/components/ChartPanel.tsx:45-47, 63`
**Issue:** `histVersion` counts pushes since page load, not the points currently in history. It never resets (see WR-01), so a re-added ticker never shows the overlay.
**Fix:** Derive the count from `getHistory(selected).p.length`, invalidated by histVersion.

### IN-09: `apiJson` header spread breaks with a `Headers` instance

**File:** `frontend/lib/api.ts:16-20`
**Issue:** `...init?.headers` silently drops entries when `headers` is a `Headers` object or an array of tuples. Today's callers only pass plain objects.
**Fix:** Build a `new Headers(init?.headers)` and `set` the defaults if they are missing.

---

_Reviewed: 2026-11-24T12:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
