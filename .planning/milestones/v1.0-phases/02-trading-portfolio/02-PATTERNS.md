# Phase 2: Trading & Portfolio - Pattern Map

**Mapped:** 2026-11-24
**Files analyzed:** 27 (new + modified)
**Analogs found:** 27 / 27 (3 are partial; see "No Analog Found")

All line numbers refer to the actual Phase 1 code (not the stale `.planning/codebase/` map).

## File Classification

### Backend

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `backend/app/db/repository.py` (MOD: `apply_trade`, `insert_snapshot`, `list_snapshots`, `is_watched`) | repository | CRUD / transaction | same file (`add_watchlist_ticker`, `list_positions`) + `db/connection.py` | exact (write tx is new) |
| `backend/app/services/trades.py` (NEW: `TradeService`, `TradeError`, `parse_quantity`) | service | request-response + tx | `backend/app/services/watchlist.py` | role-match |
| `backend/app/services/snapshots.py` (NEW: `SnapshotService`, `run` loop) | service | batch / background task | `services/watchlist.py` (ctor/lock) + `main.py` lifespan | partial |
| `backend/app/services/portfolio.py` (MOD: unpriced list, precision) | service | transform | same file | exact |
| `backend/app/services/watchlist.py` (MOD: shared lock + rollback, WR-05) | service | CRUD | same file | exact |
| `backend/app/api/portfolio.py` (MOD: `POST /trade`, `GET /history`) | route | request-response | `backend/app/api/watchlist.py` | exact |
| `backend/app/main.py` (MOD: lock, services, snapshot task in lifespan) | config/wiring | event-driven | same file | exact |
| `backend/tests/services/test_trades.py` (NEW) | test | async unit | `tests/services/test_watchlist_service.py` | exact |
| `backend/tests/services/test_snapshots.py` (NEW) | test | async unit | `tests/services/test_watchlist_service.py` | role-match |
| `backend/tests/db/test_repository_trades.py` (NEW) | test | unit | `tests/db/test_repository_writes.py` | exact |
| `backend/tests/api/test_trade.py`, `test_history.py` (NEW) | test | API | `tests/api/test_portfolio.py` + `tests/api/conftest.py` | exact |
| `backend/tests/api/test_watchlist_mutations.py` (MOD: D-20) | test | API/async | same file | exact |

### Frontend

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `frontend/lib/valuation.ts` (NEW: `valuePositions`) | utility | transform | `liveTotalValue` in `lib/portfolio.ts:56-67` | exact |
| `frontend/lib/treemap.ts` (NEW: `squarify`, `pnlColor`) | utility | transform | `lib/chartData.ts` (pure, unit-tested) | role-match |
| `frontend/lib/pnlData.ts` (NEW: snapshots -> ascending points) | utility | transform | `lib/chartData.ts:6-19` (`bucketBySecond`) | exact |
| `frontend/lib/portfolio.ts` (MOD: `executeTrade`, `lastFill`, stale guard, `fetchHistory`) | store | request-response | same file | exact |
| `frontend/lib/api.ts` (MOD: `executeTrade`/`fetchHistory` wrappers) | utility | request-response | same file `addTicker` (39-45) | exact |
| `frontend/lib/store.ts` (MOD: WR-01 `removeWatchlistTicker(held)`, `pruneUntracked`, `resolveSelection(held)`) | store | event-driven | same file | exact |
| `frontend/lib/stream.ts` (MOD: WR-04 offline timer) | service | event-driven | same file | exact |
| `frontend/components/TradeBar.tsx` (NEW) | component | request-response | `components/AddTickerForm.tsx` | exact |
| `frontend/components/PositionsTable.tsx` (NEW) | component | streaming (derived) | `components/WatchlistRow.tsx` + `PortfolioPanels.tsx:46-66` | role-match |
| `frontend/components/Heatmap.tsx` (NEW) | component | streaming (throttled) | `components/MainChart.tsx` (mount/cleanup) + `PortfolioPanels.tsx` | partial |
| `frontend/components/PnlChart.tsx` (NEW) | component | streaming + REST | `components/MainChart.tsx` | exact |
| `frontend/components/PortfolioPanels.tsx` (MOD: replace bodies) | component | request-response | same file | exact |
| `frontend/components/PriceCell.tsx` (MOD: WR-02 `seenSeq`) | component | event-driven | same file | exact |
| `frontend/components/WatchlistRow.tsx` (MOD: pass `held` on remove) | component | request-response | same file (32-40) | exact |
| `frontend/components/ConnectionIndicator.tsx` | component | - | unchanged (already maps `offline`) | n/a |
| `frontend/app/page.tsx`, `frontend/app/globals.css` (MOD: `trade` grid area) | config/layout | - | same files | exact |
| `frontend/tests/{TradeBar,PositionsTable,Heatmap,treemap,pnlData}.test.ts(x)` (NEW); `flash/store/stream/portfolio` tests (MOD) | test | - | `tests/portfolio.test.ts`, `PortfolioPanels.test.tsx`, `stream.test.ts`, `chartData.test.ts` | exact |

---

## Pattern Assignments (Backend)

### `backend/app/db/repository.py` — `apply_trade`, `insert_snapshot`, `list_snapshots`, `is_watched` (repository, CRUD/tx)

**Analog:** same file + `backend/app/db/connection.py`

**Imports / conventions** (`repository.py` 1-13): `from __future__ import annotations`, `connect` from `.connection`, `DEFAULT_USER_ID` from `.schema`, `uuid4`, `datetime.now(UTC)`. Add `from decimal import Decimal, ROUND_HALF_UP`. `DEFAULT_CASH` lives in `.schema` (line 6) — the history endpoint's `baseline` must reuse it.

**Connection pattern** (`connection.py` 18-28): `connect()` is a contextmanager yielding a `sqlite3.Row` connection with `busy_timeout=5000`. It is in legacy implicit-transaction mode, so `apply_trade` must set `conn.isolation_level = None` and manage `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` itself (RESEARCH Pattern 1).

**Write helper style to copy** (`repository.py` 32-43):
```python
def add_watchlist_ticker(db_path, ticker, *, user_id: str = DEFAULT_USER_ID) -> bool:
    with connect(db_path) as conn:
        with conn:
            cursor = conn.execute(
                "INSERT OR IGNORE INTO watchlist (id, user_id, ticker, added_at) "
                "VALUES (?, ?, ?, ?)",
                (str(uuid4()), user_id, ticker, datetime.now(UTC).isoformat()),
            )
        return cursor.rowcount == 1
```
Conventions: keyword-only `user_id`, `?` placeholders only, uuid4 string ids. New code differs by using `datetime.now(UTC).isoformat(timespec="microseconds")` for timestamps (RESEARCH Pattern 3) and `ORDER BY recorded_at, rowid` (mirrors `ORDER BY added_at, rowid` at line 26).

**Read pattern for `list_snapshots`** (`repository.py` 94-103): `with connect(...) as conn: rows = conn.execute(...).fetchall(); return [... for r in rows]`.

**`is_watched`** — copy `has_open_position` (72-81) shape: `SELECT 1 FROM watchlist WHERE user_id=? AND ticker=?`, `normalize_ticker` first.

**Note:** `list_positions` (94-103) filters `quantity > 0`; full close must `DELETE` the row (PORT-02), so `tracked_tickers` (59-69) stays correct automatically.

---

### `backend/app/services/trades.py` (service, request-response + tx)

**Analog:** `backend/app/services/watchlist.py`

**Imports pattern** (`watchlist.py` 3-9):
```python
from __future__ import annotations

import asyncio
from pathlib import Path

from app.db import repository
from app.market import MarketDataSource, PriceCache, normalize_ticker
```

**Domain exception pattern** (`watchlist.py` 12-21) — small exception classes carrying data; `TradeError(code, message)` follows the same shape:
```python
class DuplicateTickerError(Exception):
    def __init__(self, ticker: str) -> None:
        super().__init__(ticker)
        self.ticker = ticker
```

**Service class + off-loop DB pattern** (`watchlist.py` 36-62):
```python
class WatchlistService:
    def __init__(self, db_path: Path, cache: PriceCache, source: MarketDataSource) -> None:
        self._db_path = db_path
        self._cache = cache
        self._source = source

    async def add(self, raw: object) -> dict:
        ticker = normalize_ticker(raw)
        inserted = await asyncio.to_thread(
            repository.add_watchlist_ticker, self._db_path, ticker
        )
        ...
        await self._source.add_ticker(ticker)
```
`TradeService.execute` copies: normalize first (ValueError -> `TradeError("invalid_ticker")`), `asyncio.to_thread(repository.apply_trade, ...)` under the shared lock, then source tracking sync after commit, then snapshot via `_record_locked`.

**Held-ticker rule to preserve** (`watchlist.py` 59-62): "WATCH-04: a held ticker keeps streaming" — `has_open_position` gate before `source.remove_ticker`. Trade service mirrors it for sell-to-zero using `repository.is_watched`.

**Fill price source:** `PriceCache.get_price(ticker)` as used in `services/portfolio.py:18`; never the source.

---

### `backend/app/services/snapshots.py` (service, background batch)

**Analog:** `backend/app/services/portfolio.py` (valuation reuse) + `services/watchlist.py` (ctor-injected deps).

**Valuation reuse** (`portfolio.py` 44-47):
```python
def get_portfolio(db_path: Path, cache: PriceCache) -> dict:
    cash = repository.get_cash_balance(db_path)
    positions = repository.list_positions(db_path)
    return value_portfolio(positions, cash, cache)
```
Call via `await asyncio.to_thread(get_portfolio, db_path, cache)`. To detect "unpriced" (skip snapshot), `value_portfolio` falls back at lines 18-19 (`price = cached if cached is not None else pos.avg_cost`) — add an `unpriced` helper without changing the returned API keys (lines 36-41).

**Loop pattern:** RESEARCH Pattern 3 (`run()` with `try/except CancelledError: raise / except Exception: logger.exception`). Logger convention: `logger = logging.getLogger(__name__)` (`main.py` 37, `connection.py` 15).

---

### `backend/app/services/watchlist.py` (MOD — D-20 / WR-05)

Add a `lock: asyncio.Lock | None = None` ctor arg defaulting to `asyncio.Lock()` so existing test construction `WatchlistService(path, PriceCache(), source)` (`tests/services/test_watchlist_service.py:21`) keeps working. Wrap `add` (42-50) and `remove` (52-62) bodies in `async with self._lock:`; in `add`, wrap `await self._source.add_ticker(ticker)` (line 49) in try/except that calls `repository.remove_watchlist_ticker` via `to_thread` then re-raises. Do NOT call a public lock-taking method from inside the lock (non re-entrant).

---

### `backend/app/api/portfolio.py` (route, request-response)

**Analog:** `backend/app/api/watchlist.py`

**Router factory + request model + error mapping** (`watchlist.py` 15-35):
```python
class AddTickerRequest(BaseModel):
    ticker: str


def create_watchlist_router(service: WatchlistService) -> APIRouter:
    router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

    @router.post("", status_code=201)
    async def add_ticker(body: AddTickerRequest) -> dict:
        try:
            return await service.add(body.ticker)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        except DuplicateTickerError as e:
            raise HTTPException(
                status_code=409, detail=f"{e.ticker} is already on your watchlist"
            ) from e
```
New trade route: `TradeRequest(ticker: str, side: str, quantity: float)`, `async def` handler (calls async service), map `TradeError.code` to 400/409 and raise `HTTPException(status_code=..., detail={"code": e.code, "message": e.message})` (RESEARCH contract; frontend reads `detail.detail.message`).

**Existing file to extend** (`api/portfolio.py` 13-20): factory currently `create_portfolio_router(db_path, cache)` with a sync `def read_portfolio`. New signature must also take `trade_service` (and snapshot reader); keep GET handlers as plain sync `def` (threadpool) like `get_watchlist` (watchlist.py 22-24). Update the single call site `main.py:75`.

---

### `backend/app/main.py` (wiring, event-driven)

**Analog:** same file.

**Service construction** (`main.py` 51-54) — add one `lock = asyncio.Lock()` here and inject into all three services.

**Lifespan to extend** (`main.py` 56-64):
```python
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    await asyncio.to_thread(init_db, config.db_path)
    tickers = await asyncio.to_thread(repository.tracked_tickers, config.db_path)
    await source.start(tickers)
    try:
        yield
    finally:
        await source.stop()
```
Insert `snap_task = asyncio.create_task(snapshots.run(), name="portfolio-snapshots")` after `source.start`, and in `finally` cancel + `contextlib.suppress(asyncio.CancelledError)` await BEFORE `source.stop()`.

**State + router registration** (`main.py` 66-75): add `app.state.trade_service` etc.; routers must stay before the `/api` 404 catch-alls (77-83) and static mount (85-88). `create_app` already accepts `config`, `source`, `market_config`; add an optional `snapshot_interval` kwarg for tests (RESEARCH).

---

### Backend tests

**`tests/services/test_trades.py` / `test_snapshots.py`** — Analog `tests/services/test_watchlist_service.py`:
```python
@pytest.fixture
def parts(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    source = StubSource()
    return path, source, WatchlistService(path, PriceCache(), source)
```
(lines 16-21; imports `from tests.api.conftest import StubSource`, line 13). Async tests are plain `async def test_...` (pytest-asyncio auto mode, e.g. line 48). Prime the cache with `cache.update("AAPL", 100.0)`. Direct SQL seeding style (lines 79-84): `with connect(path) as conn: conn.execute("INSERT INTO positions ...")`.

**`tests/db/test_repository_trades.py`** — Analog `tests/db/test_repository_writes.py` (fixture `db_path` lines 9-13, simple assertions).

**`tests/api/test_trade.py` / `test_history.py`** — Analog `tests/api/test_portfolio.py` + `tests/api/conftest.py`: `client` fixture (conftest 61-64) uses `TestClient(make_app())` where `make_app` (45-58) builds `AppConfig(db_path=tmp_path/"db"/"finally.db", static_dir=...)` and `MarketDataConfig(simulator_interval=0.05, simulator_seed=1)`. Seeding a position pre-lifespan: `test_portfolio.py` 22-34 (`init_db(db)`, raw `sqlite3.connect`, then `with TestClient(make_app()) as c`). For deterministic prices use `StubSource` (conftest 14-42; never writes the cache) and prime `app.state.price_cache`.

---

## Pattern Assignments (Frontend)

### `frontend/lib/valuation.ts` (utility, transform)

**Analog:** `liveTotalValue` in `frontend/lib/portfolio.ts` 56-67:
```ts
export function liveTotalValue(p, prices: Record<string, number>): number {
  let total = p.cash_balance;
  for (const pos of p.positions) {
    total += pos.quantity * (prices[pos.ticker] ?? pos.current_price);
  }
  return total;
}
```
Keep the SAME fallback (`prices[t] ?? current_price`). Keep `liveTotalValue` exported from `@/lib/portfolio` (imported by `Header.tsx:7` and `tests/portfolio.test.ts:6`) — re-export it from there.

---

### `frontend/lib/treemap.ts` and `frontend/lib/pnlData.ts` (utility, transform)

**Analog:** `frontend/lib/chartData.ts` (pure functions, no React; tested in `tests/chartData.test.ts`).

`pnlData.ts` should reuse `bucketBySecond` directly (`chartData.ts` 3-19):
```ts
export type ChartPoint = { time: UTCTimestamp; value: number };
export function bucketBySecond(hist: { t: number[]; p: number[] }): ChartPoint[] {
  const out: ChartPoint[] = [];
  let lastSec = -Infinity;
  for (let i = 0; i < hist.t.length; i++) {
    const sec = Math.max(Math.floor(hist.t[i]), lastSec);
    if (sec === lastSec && out.length > 0) {
      out[out.length - 1].value = hist.p[i];
    } else {
      out.push({ time: sec as UTCTimestamp, value: hist.p[i] });
    }
    lastSec = sec;
  }
  return out;
}
```
Call with `t = snapshots.map(s => s.time)`, `p = snapshots.map(s => s.total_value)`. The "now" tail time must use `nextBarTime(lastTime, ts)` (22-24) so it never goes backwards. `squarify` / `pnlColor` code is given in RESEARCH Pattern 6 (no repo analog for the algorithm).

---

### `frontend/lib/portfolio.ts` (MOD: store, request-response)

**Analog:** same file.

**Store + fetch pattern** (lines 26-54):
```ts
export const usePortfolioStore = create<PortfolioState>(() => ({ portfolio: null, error: false }));
let inflight: Promise<void> | null = null;
async function fetchOnce(): Promise<void> {
  try {
    const portfolio = await apiJson<Portfolio>("/api/portfolio");
    usePortfolioStore.setState({ portfolio, error: false });
  } catch {
    usePortfolioStore.setState({ error: true });
  }
}
```
Add: `lastFill: {ticker, seq, at} | null` to `PortfolioState`; a monotonic `requestId` bumped in `fetchOnce` and by the trade response (Pitfall 5); `resetPortfolioForTests` (69-72) must also reset `lastFill` and the counter. Trade response applies `{portfolio, error:false, lastFill}` in ONE `setState`.

`frontend/lib/api.ts` — add wrappers modeled on `addTicker` (39-45): `apiJson<T>(path, { method: "POST", headers: {...}, body: JSON.stringify(...) })`. Errors: `ApiError.detail` is the parsed JSON body (api.ts 3-11, 22-30), so trade messages are at `err.detail.detail.message`.

---

### `frontend/lib/store.ts` (MOD — WR-01, D-08)

**Analog:** same file.

- `history` is a module-level `Map` (line 64) never pruned except tests (`resetStoreForTests` 235-238 does `history.clear()`); add `history.delete(ticker)` in the new `clearTicker` path.
- `resolveSelection(watchlist, selected)` (75-82) and `selectAfterRemove(list, removed, selected)` (85-96): extend with a `held` set (Pitfall 7). Note `resolveSelection` returns `null` for empty watchlist (76) — must keep a held selection.
- Current `removeWatchlistTicker` (225-232) only edits `watchlist`/`selected`; extend per RESEARCH "WR-01 store": `removeWatchlistTicker(ticker, held=false)` and a new `pruneUntracked(heldTickers)`.
- Selectors-by-primitive convention: `useTerminalStore((s) => s.prices[ticker])` (PriceCell 11-14).

---

### `frontend/lib/stream.ts` (MOD — WR-04)

**Analog:** same file. Current `onerror` (34-49):
```ts
source.onerror = () => {
  if (source.readyState === 2) {
    source.close(); es = null;
    useTerminalStore.getState().setStatus("offline");   // <- immediate; replace with noteFailure()
    const wait = backoff; backoff = Math.min(backoff * 2, MAX_BACKOFF);
    timer = setTimeout(() => { timer = null; open(url, factory, true); }, wait);
  } else {
    useTerminalStore.getState().setStatus("reconnecting");
  }
};
```
and `open()` line 14 sets `"reconnecting"|"connecting"` unconditionally (guard when status is `offline`). `onopen` (18-22) gets `clearFailure()`. `resetStreamForTests` (60-67) must also clear the offline timer. Tests: copy `tests/stream.test.ts` setup (lines 1-20: `vi.useFakeTimers()`, `FakeEventSource.reset()`, `resetStreamForTests()`, `resetStoreForTests()`), `last().emitError(0)` -> reconnecting, `vi.advanceTimersByTime(10_000)` -> offline, `last().emitOpen()` -> live.

---

### `frontend/components/PriceCell.tsx` (MOD — WR-02)

**Analog:** same file, effect at 18-34:
```tsx
useEffect(() => {
  if (seq === undefined || !dir) return;
  const el = ref.current;
  ...
}, [seq]);
```
Add `const seenSeq = useRef(seq)` and early-return when `seq === seenSeq.current`, update it otherwise (RESEARCH WR-02 snippet). Keep the `el.animate` Web Animations pattern (28-31) — tests assert `Element.prototype.animate` call count.

---

### `frontend/components/TradeBar.tsx` (component, request-response)

**Analog:** `frontend/components/AddTickerForm.tsx` (form, busy flag, inline error, normalize, ApiError mapping).

**Core pattern** (AddTickerForm 10-42):
```tsx
const [value, setValue] = useState("");
const [error, setError] = useState<string | null>(null);
const [busy, setBusy] = useState(false);
const submit = async (e: FormEvent) => {
  e.preventDefault();
  if (busy) return;
  const ticker = normalizeTicker(value);
  if (!ticker) { setError(INVALID); return; }
  setBusy(true);
  try {
    const item = await addTicker(ticker);
    useTerminalStore.getState().addWatchlistItem(item);
    setValue(""); setError(null);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 400 || err.status === 422)) { ... }
    else { setError(`Couldn't add ...`); }
  } finally { setBusy(false); inputRef.current?.focus(); }
};
```
**Input / button / alert classes to reuse** (61, 68, 76-82):
- input: `num h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-page px-2 text-[13px] uppercase text-fg outline-none placeholder:normal-case placeholder:text-muted focus:border-primary`
- submit button: `rounded-[4px] bg-submit text-white hover:bg-[#8a47a8] disabled:opacity-50`
- error: `<p data-testid="..." role="alert" className="pt-1 text-[13px] text-down">`

Differences: ticker kept after success, qty cleared (D-04); success line green (`text-up`) auto-clearing after 3s via a timer cleaned on unmount; reserve fixed height for the message so layout does not shift (Pitfall 8). data-testids per RESEARCH: `trade-bar`, `trade-ticker-input`, `trade-qty-input`, `trade-buy`, `trade-sell`, `trade-message`. Use `fmtUsd` from `lib/format.ts:28` for the price in the fill line.

---

### `frontend/components/PositionsTable.tsx` (component, derived streaming)

**Analog:** `components/WatchlistRow.tsx` (memoized row, primitive selectors, select-on-click, keyboard) + header row markup in `PortfolioPanels.tsx` 47-54.

**Row pattern** (WatchlistRow 16-24, 44-60):
```tsx
function WatchlistRowImpl({ ticker }: { ticker: string }) {
  const selected = useTerminalStore((s) => s.selected === ticker);
  const select = useTerminalStore((s) => s.select);
  ...
  const onKeyDown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(ticker); } };
  return (
    <div role="button" tabIndex={0} aria-pressed={selected}
      data-testid={`watchlist-row-${ticker}`} data-selected={selected ? "true" : "false"}
      onClick={() => select(ticker)} onKeyDown={onKeyDown} ...
```
Positions row: `memo`, select ONLY `s.prices[ticker]` (primitive) so a tick re-renders only rows whose price changed; order via `useMemo` keyed on the `portfolio` object (D-07); P&L cell color via `signOf` (`lib/format.ts:46-50`) mapped to `text-up|text-down|text-muted` as in `WatchlistRow` `SIGN_CLASS` (10-14); formatting via `fmtPrice`, `fmtPct`, `fmtSignedPrice`. No flash on these cells (D-09). Row highlight on fill uses `lastFill` + `seenSeq` (Pitfall 6) with `el.animate` like `PriceCell`. Header columns currently 6 (`PortfolioPanels.tsx:9`, `grid-cols-6` at line 48) -> 7 (add MARKET VALUE). Reuse the header strip classes at line 48.

---

### `frontend/components/Heatmap.tsx` (component, throttled streaming)

**Analog:** `PortfolioPanels.tsx` (empty-state copy at 70-74: heading "Nothing to map yet", body "Positions appear here, sized by weight and colored by P&L.", `testId="heatmap-empty"`) and `MainChart.tsx` lifecycle conventions.

Reading prices without subscription (D-12): inside a 1s `setInterval`, call `useTerminalStore.getState().prices` and `usePortfolioStore.getState().portfolio`, run `valuePositions` -> `squarify`, `setState` the rects; clear interval on unmount. Tiles are absolutely positioned divs with `transition: none`. Sizing: container `relative h-full w-full overflow-hidden` + `ResizeObserver`. Tiles get `data-testid={`heatmap-tile-${ticker}`}`. Algorithm: RESEARCH Pattern 6.

---

### `frontend/components/PnlChart.tsx` (component, REST + live tail)

**Analog:** `frontend/components/MainChart.tsx` (closest, near copy).

**Imports** (MainChart 3-16):
```tsx
import { AreaSeries, ColorType, CrosshairMode, LineStyle, createChart,
  type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";
import { bucketBySecond, nextBarTime } from "@/lib/chartData";
```
**Mount/cleanup (StrictMode-safe)** (35-90): `createChart(el, { autoSize: true, layout: { background: { type: ColorType.Solid, color: "#1a1a2e" }, textColor: "#8b95a7", fontSize: 11, fontFamily: font }, grid: {...#2d334880}, rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.08 } }, timeScale: { timeVisible: true, ... tickMarkFormatter }, localization: { timeFormatter }, crosshair: {...} })`, then `chart.addSeries(AreaSeries, { lineColor: "#209dd7", lineWidth: 2, topColor: "rgba(32,157,215,0.28)", bottomColor: "rgba(32,157,215,0)", ... })`; cleanup `chart.remove()` and null the refs. Font lookup: `getComputedStyle(document.documentElement).getPropertyValue("--font-jetbrains").trim() || "monospace"` (38-41). Clock formatter `fmtClock` (21-24) — for the P&L chart use `secondsVisible: false` (RESEARCH).
**Data load pattern** (93-102): `series.setData(bucketBySecond(...))`, `fitContent()` only on first load. Wrapper div: `<div ref={containerRef} data-testid="main-chart" data-ticker=... className="h-full w-full" />` -> use `data-testid="pnl-chart"`, `data-points`, `data-last-value`.
Dashed baseline: `LineStyle` is already imported in MainChart (line 7, used 64-66); `createPriceLine` is in the installed typings (RESEARCH). Verify the `autoscaleInfoProvider` callback shape against `node_modules/lightweight-charts/dist/typings.d.ts` at implementation time (assumption A1).
Client-only mounting: `PortfolioPanels` is already `"use client"`; check how `ChartPanel.tsx` mounts `MainChart` (reads `tests/ChartPanel.test.tsx`) if a dynamic import is needed. jsdom tests cannot render canvas — mock `lightweight-charts` as in the existing `ChartPanel.test.tsx`.

---

### `frontend/components/PortfolioPanels.tsx` (MOD)

**Analog:** same file. Keep `Loading`/`Failed`/`pick(status, ready)` (13-34) and the `loadPortfolio()` effect (37-39); replace the `EmptyState`-only bodies at 56-63, 68-75, 78-85 so that empty positions still render the same `EmptyState` copy (D-10) and non-empty render `PositionsTable` / `Heatmap` / `PnlChart`. `tests/PortfolioPanels.test.tsx` asserts `panel-loading` count 3 (line 21), the three panel testids, and "No positions yet" / "Nothing to map yet" / "No history yet" copy; the error case expects 3x "Couldn't load portfolio" — preserve these. Note the P&L panel needs history, not portfolio, to decide empty vs chart (fresh DB has >= 1 startup snapshot).

---

### `frontend/app/page.tsx` and `frontend/app/globals.css` (layout)

**Analog:** same files. `page.tsx` 22-27 has `area-chart` then `area-portfolio`; insert `<div className="area-trade"><TradeBar /></div>` between them.
`globals.css` 83-139: mobile `grid-template-areas: "header" "watch" "chart" "portfolio"` rows `48px auto 320px auto` (lines 88-93); desktop (min-width 1024px, 120-129) `"header header header" "watch chart chat" "watch portfolio chat"` rows `48px minmax(280px, 58fr) 42fr`. Add `"trade"` row (mobile after chart; desktop `"watch trade chat"` with row `auto`) and a `.terminal-grid > .area-trade { grid-area: trade; min-height: 0; }` rule modeled on lines 101-104. Portfolio columns at 134: change to `minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr)` (Pitfall 9).

---

### `frontend/components/WatchlistRow.tsx` (MOD, WR-01 caller)

Analog lines 32-40 (`onRemove`):
```tsx
await removeTicker(ticker);
useTerminalStore.getState().removeWatchlistTicker(ticker);
```
Change to pass `held = usePortfolioStore.getState().portfolio?.positions.some(p => p.ticker === ticker) ?? false`.

---

### Frontend tests

- Store/component tests mocking REST: copy `tests/portfolio.test.ts` 3-17 (`vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }))`, `vi.mocked(apiJson)`, `beforeEach(() => { resetPortfolioForTests(); mocked.mockReset(); })`) and `tests/PortfolioPanels.test.tsx` 1-15 (RTL `render`, `waitFor`, the `fresh` fixture).
- Pure-function tests: `tests/chartData.test.ts` for `treemap.test.ts` / `pnlData.test.ts`.
- Stream tests: `tests/stream.test.ts` + `tests/helpers/fakeEventSource.ts`.
- Flash tests: `tests/flash.test.ts` / `WatchlistRow.test.tsx` (preload `flash[T] = {dir:"up", seq:3}`, spy on `Element.prototype.animate`).
- Update `tests/store.test.ts` / `tests/selection.test.ts` for `held`.

---

## Shared Patterns

### Router factory, registered before the 404 catch-alls
**Source:** `backend/app/main.py` 72-83; `api/watchlist.py` 19-20
**Apply to:** `api/portfolio.py` extension. Pattern: `create_*_router(deps)` returns `APIRouter(prefix="/api/...", tags=[...])`; no middleware (SSE).

### Domain-error -> HTTPException mapping in the router
**Source:** `backend/app/api/watchlist.py` 26-47
**Apply to:** trade route. Catch domain errors, `raise HTTPException(status_code=..., detail=...) from e`. Trade variant uses a structured `detail={"code","message"}` (frontend reads `err.detail.detail.message`).

### Never block the event loop with SQLite
**Source:** `services/watchlist.py` 44-46, 54-56, 60; `main.py` 58-59 (`await asyncio.to_thread(...)`); sync `def` handlers for reads (`api/portfolio.py` 17, `api/watchlist.py` 23)
**Apply to:** `TradeService`, `SnapshotService`, lifespan.

### One shared `asyncio.Lock`, non re-entrant
**Source:** new in `main.py` (see RESEARCH Pattern 2). Public coroutines take the lock once; internal `_locked` variants never do. Apply to `WatchlistService.add/remove`, `TradeService.execute`, `SnapshotService.record`.

### Logging
**Source:** `main.py` 37 / `connection.py` 15: `logger = logging.getLogger(__name__)`; `logger.exception(...)` in background loops.

### Ticker normalization
**Source:** `from app.market import normalize_ticker` (`watchlist.py:9`; raises `ValueError`). Apply in trade service and `is_watched`. Frontend counterpart: `lib/ticker.ts` `normalizeTicker` (used in `AddTickerForm.tsx:6,19`).

### Zustand primitive selectors + `getState()` for non-reactive reads
**Source:** `PriceCell.tsx` 11-14, `MainChart.tsx` 97 (`getHistory`), `Header.tsx:7`. Apply to PositionsTable rows (per-ticker price selector) and to Heatmap / PnlChart timers (`getState()` in `setInterval`, no whole-`prices` subscription).

### Formatting
**Source:** `frontend/lib/format.ts` — `fmtPrice`, `fmtUsd`, `fmtPct`, `fmtSignedPrice`, `signOf`, `EM_DASH` (non-finite -> em dash). Use for every numeric cell; sign colors `text-up` / `text-down` / `text-muted` (see `WatchlistRow.tsx` 10-14).

### Design tokens / classes
**Source:** `AddTickerForm.tsx` 45-82, `Panel.tsx` 14-26, `EmptyState.tsx`. Tailwind tokens: `border-line`, `bg-panel`, `bg-page`, `bg-submit`, `text-fg`, `text-muted`, `text-up`, `text-down`, `text-warn`, `border-primary`, `num` (tabular numerals).

### Stable data-testids
**Source:** existing: `positions-panel`, `heatmap-panel`, `pnl-panel`, `positions-empty`, `heatmap-empty`, `pnl-empty`, `panel-loading`, `main-chart`, `connection-indicator`, `price-{T}`, `watchlist-row-{T}`. Add per RESEARCH: `trade-*`, `positions-row-{T}`, `heatmap-tile-{T}`, `pnl-chart`.

---

## No Analog Found

| File / Concern | Role | Data Flow | Reason |
|---|---|---|---|
| `repository.apply_trade` explicit `BEGIN IMMEDIATE` transaction | repository | multi-statement tx | Existing writes use single-statement `with conn:` implicit transactions; follow RESEARCH Pattern 1 (set `conn.isolation_level = None`) |
| `SnapshotService.run` loop + lifespan task | service | background batch | No background task exists in Phase 1 (`main.py` lifespan only starts/stops the source); follow RESEARCH Pattern 3 |
| `lib/treemap.ts` squarify, `Heatmap.tsx` | utility/component | transform | No treemap/layout code exists; follow RESEARCH Pattern 6 |
| `parse_quantity` / Decimal money math | utility | transform | No Decimal usage anywhere in the backend yet; follow RESEARCH code example |

## Metadata

**Analog search scope:** `backend/app/{main.py,api,db,services}`, `backend/tests/{api,db,services}`, `frontend/{lib,components,app,tests}`
**Files read:** ~25 (all analogs read in full or in targeted ranges)
**Pattern extraction date:** 2026-11-24
