# Phase 1: Live Streaming Terminal - Pattern Map

**Mapped:** 2026-11-24
**Files analyzed:** 47 (new/modified)
**Analogs found:** 9 in-repo analogs (all backend) / 47. All frontend files and all non-market backend files rely on RESEARCH.md patterns or on the market-layer conventions below.

The only existing code is `backend/app/market/` and `backend/tests/market/`. `frontend/` is empty, so frontend files have no in-repo analog. Use the RESEARCH.md pattern named in each entry.

## File Classification

### Backend modified (existing code)

| File | Role | Data Flow | Closest Analog | Match Quality |
|------|------|-----------|----------------|---------------|
| `backend/app/market/cache.py` (add `update_many`) | service/store | batch | itself (`update`, lines 23-52) | exact (self) |
| `backend/app/market/simulator.py` (`start`, `add_ticker`, `_run_loop`) | service | event-driven loop | itself (lines 247-251, 291-301) | exact (self) |
| `backend/app/market/massive_client.py` (`_poll_once`) | service | batch/polling | itself (lines 244-268) | exact (self) |
| `backend/tests/market/test_cache.py` (add batching tests) | test | batch | itself (`TestPriceCache`) | exact (self) |
| `backend/pyproject.toml` (add `httpx` to dev extra) | config | n/a | itself | exact (self) |

### Backend new

| File | Role | Data Flow | Closest Analog | Match Quality |
|------|------|-----------|----------------|---------------|
| `backend/app/main.py` (`create_app`, lifespan, catch-all, static) | config/app shell | request-response + lifecycle | `market/factory.py` (factory, explicit deps) + `market/stream.py` (router mount) | role-match |
| `backend/app/config.py` (`AppConfig`) | config | env read | `market/factory.py` `MarketDataConfig` (lines 17-50) | exact |
| `backend/app/db/{schema,connection,repository}.py` | model/utility | CRUD | none (stdlib sqlite3); conventions from market layer | no analog |
| `backend/app/services/watchlist.py` | service | CRUD + source sync | `market/interface.py` `normalize_ticker`/`MarketDataSource` usage | partial |
| `backend/app/services/portfolio.py` (pure `value_portfolio`) | service | transform | `market/models.py` pure dataclass style | partial |
| `backend/app/api/health.py` | route | request-response | `market/stream.py` `create_stream_router` (lines 18-53) | exact (factory shape) |
| `backend/app/api/watchlist.py` | route | CRUD | `market/stream.py` `create_stream_router` | role-match |
| `backend/app/api/portfolio.py` | route | request-response | `market/stream.py` `create_stream_router` | role-match |
| `backend/app/{api,db,services}/__init__.py`, `backend/tests/{api,db,services}/__init__.py` | config | n/a | `backend/tests/market/__init__.py` | exact |
| `backend/tests/db/test_*.py`, `tests/api/test_*.py`, `tests/services/test_*.py` | test | CRUD/request-response | `tests/market/test_cache.py`, `tests/market/test_stream.py` | role-match |
| `Dockerfile`, `.dockerignore`, `.gitignore` edits | config | build | none | no analog (RESEARCH "Skeleton Dockerfile") |

### Frontend new (no in-repo analog; `frontend/` is empty)

| File | Role | Data Flow | RESEARCH.md Pattern |
|------|------|-----------|---------------------|
| `frontend/next.config.ts`, `postcss.config.mjs`, `app/globals.css`, `app/layout.tsx` | config | build | Pattern 8 |
| `frontend/app/page.tsx` | component | event-driven | Pattern 6 (`ensureStream()` in effect) |
| `frontend/lib/store.ts` | store | streaming | Pattern 5 (pure `applyFrame` reducer) |
| `frontend/lib/stream.ts` | utility | streaming | Pattern 6 |
| `frontend/lib/api.ts` | utility | request-response | none; plain `fetch` to `/api/*` same origin |
| `frontend/lib/format.ts` | utility | transform | Code Examples "Number formatting" |
| `frontend/lib/ticker.ts` | utility | transform | Code Examples "Client ticker validation" (mirrors `normalize_ticker`) |
| `frontend/lib/downsample.ts` | utility | transform | Don't Hand-Roll (Sparkline) |
| `frontend/components/{Header,WatchlistPanel,WatchlistRow,PriceCell,Sparkline,MainChart,PortfolioPanels}.tsx` | component | streaming | Patterns 5, 7; 01-UI-SPEC.md |
| `frontend/tests/*.test.{ts,tsx}`, `vitest.config.mts`, `vitest.setup.ts` | test | n/a | Code Examples "Vitest config"; Pitfalls 5, 7 |

## Pattern Assignments

### `backend/app/market/cache.py` : add `update_many` (FND-02)

**Analog:** `PriceCache.update` in the same file.

Rewrite `update()` as a no-op change; add a new method beside it. Do not touch `update()` (155 tests depend on `+1` per call).

**Core pattern to mirror** (cache.py lines 37-52):
```python
with self._lock:
    prev = self._prices.get(ticker)
    previous_price = prev.price if prev else price
    if reference_price is None:
        reference_price = prev.reference_price if prev else price

    update = PriceUpdate(
        ticker=ticker,
        price=round_price(price),
        previous_price=round_price(previous_price),
        timestamp=timestamp if timestamp is not None else time.time(),
        reference_price=round_price(reference_price) if reference_price else None,
    )
    self._prices[ticker] = update
    self._version += 1
    return update
```
`update_many` takes the lock once, loops this body per item (items as `(ticker, price, reference_price|None)`), then does `self._version += 1` once, only if items is non-empty. Return `list[PriceUpdate]`. Same docstring style (first line summary, bullets for semantics). Python line length 100, ruff `E,F,I,N,W`.

**Call-site changes**
- Simulator seeding, `simulator.py` lines 247-251: replace the per-ticker `self._cache.update(...)` loop with one `update_many`.
- `simulator.py` `_run_loop` lines 296-298:
```python
prices = self._sim.step()
for ticker, price in prices.items():
    self._cache.update(ticker=ticker, price=price)
```
  becomes one `update_many([(t, p, None) for t, p in prices.items()], timestamp=time.time())`. Keep the surrounding `try/except Exception: logger.exception("Simulator step failed")` and `await asyncio.sleep(self._interval)`.
- `simulator.py` `add_ticker` lines 274-276 (single ticker) may stay `update()`.
- `massive_client.py` `_poll_once` lines 247-263: collect `(quote.ticker, quote.price, quote.reference_price)` in the loop, keep `seen.add(...)`, and after the loop do one `update_many`. Per-quote `timestamp=quote.timestamp` is passed today, so `update_many` needs an optional per-item timestamp (use a small dataclass or 4-tuples). Keep the `continue` guards (`parse_snapshot is None`, `not in tracked`).

### `backend/tests/market/test_cache.py` : batching tests (write first, red)

**Analog:** same file, `TestPriceCache` style (lines 6-60): class with docstring, one-line method docstrings, inline `PriceCache()`, `v0 = cache.version` then assert deltas.
```python
def test_version_increments(self):
    cache = PriceCache()
    v0 = cache.version
    cache.update("AAPL", 190.00)
    assert cache.version == v0 + 1
```
Add `TestPriceCacheUpdateMany` with: N tickers -> `version == v0 + 1`; empty -> no bump; all tickers visible in one `get_all()`; `reference_price` preserved when omitted; concurrent `update_many` + `get_all` never sees a half batch (threads). Simulator step test: see `tests/market/test_simulator_source.py` (tiny intervals, seeded). Keep `asyncio_mode = "auto"` in mind (no decorator needed for async tests, though `test_stream.py` uses `@pytest.mark.asyncio`).

### `backend/app/config.py` (config, env read)

**Analog:** `market/factory.py` lines 17-50.
```python
def _float_env(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        logger.warning("Ignoring invalid %s=%r; using %s", name, raw, default)
        return default

@dataclass(frozen=True)
class MarketDataConfig:
    massive_api_key: str = ""
    ...
    @classmethod
    def from_env(cls) -> MarketDataConfig:
```
Copy: frozen dataclass, `from __future__ import annotations`, `from_env()` classmethod, tolerant env parsing with warning, module `logger = logging.getLogger(__name__)`. Fields: `db_path: Path`, `static_dir: Path`; env `DB_PATH`, `STATIC_DIR`; defaults `<repo>/db/finally.db` and `<repo>/frontend/out` (never `__file__`-only in the container, see RESEARCH Pattern 3).

### `backend/app/main.py` (app shell)

**Analogs:** `market/factory.py` `create_market_data_source` (lines 53-83: explicit deps, optional config defaulting to `from_env()`, returns unstarted source, caller starts it) and `market/stream.py` (router factory).

Follow RESEARCH Pattern 2 exactly (create `PriceCache` inside `create_app`, not in lifespan; lifespan = `to_thread(init_db)` -> tracked tickers -> `await source.start(tickers)` -> yield -> `finally: await source.stop()`; routers in order stream, health, watchlist, portfolio; then `/api` + `/api/{path:path}` JSON-404; then guarded `StaticFiles` mount last). Public market imports:
```python
from app.market import (
    PriceCache, MarketDataSource, create_market_data_source, create_stream_router, normalize_ticker,
)
```
Never read prices from the source; always read `PriceCache`. No module-level routers or singletons. Run with `--factory --timeout-graceful-shutdown 3`.

### `backend/app/api/health.py`, `watchlist.py`, `portfolio.py` (routes)

**Analog:** `market/stream.py` lines 3-53.

**Imports and factory shape** (lines 3-28):
```python
from __future__ import annotations
import logging
from fastapi import APIRouter, Request
...
logger = logging.getLogger(__name__)

def create_stream_router(price_cache: PriceCache, interval: float = 0.5, heartbeat: float = 15.0) -> APIRouter:
    """... Builds a new router on every call (no module-level state) ..."""
    router = APIRouter(prefix="/api/stream", tags=["streaming"])

    @router.get("/prices")
    async def stream_prices(request: Request) -> StreamingResponse:
        ...
    return router
```
Copy: `create_<name>_router(deps...) -> APIRouter`, `APIRouter(prefix="/api/...", tags=[...])`, handlers defined inside the factory closure capturing deps, `return router`. Handlers doing sqlite use plain `def` (threadpool) per RESEARCH. Map `ValueError` from `normalize_ticker` to HTTP 400 (`HTTPException(status_code=400, detail=str(e))`); 409 on duplicate; 404 on missing delete. Health may take `source` and report `source.name` (`MarketDataSource.name` property exists, interface.py lines 82-85).

### `backend/app/services/watchlist.py` (service)

**Analog:** `market/interface.py` lines 14-30 for normalize-first discipline and the `MarketDataSource` contract (lines 36-85).
```python
def normalize_ticker(raw: object) -> str:
    ...
    if len(ticker) > _MAX_TICKER_LEN or not _TICKER_RE.match(ticker):
        raise ValueError(f"Invalid ticker symbol: {raw!r}")
```
Order of operations: `normalize_ticker` -> DB write -> `await source.add_ticker(t)`. Remove: DB delete -> `source.remove_ticker(t)` only if no open position (WATCH-04). The service has no FastAPI imports. `source.add_ticker/remove_ticker` are `async`; both normalize internally and are no-ops when repeated. Note `SimulatorDataSource.remove_ticker` also calls `cache.remove(ticker)`.

### Backend tests (`tests/api`, `tests/db`, `tests/services`)

**Analog:** `tests/market/test_stream.py` and `test_cache.py`: module docstring `"""Tests for X."""`, `Test*` classes, inline objects, tiny intervals, seeded RNG. Pitfall 8: use `with TestClient(app) as c:`, `tmp_path` DB, `MarketDataConfig(simulator_interval=0.05, simulator_seed=1)`. Fake-request pattern for async generator tests (test_stream.py lines 12-27):
```python
class FakeRequest:
    client = None
    def __init__(self, polls_before_disconnect: int):
        self._remaining = polls_before_disconnect
    async def is_disconnected(self) -> bool:
        self._remaining -= 1
        return self._remaining < 0
```
Pending-ticker test: stub `MarketDataSource` subclass whose `add_ticker` never writes the cache. Each new test dir needs `__init__.py` (mirrors `tests/market/__init__.py`).

## Shared Patterns

### Factory with explicit dependencies, no module state
**Source:** `backend/app/market/stream.py` lines 18-53; `backend/app/market/factory.py` lines 53-83
**Apply to:** every router and the app (`create_app`, `create_health_router`, `create_watchlist_router`, `create_portfolio_router`).

### Ticker normalization before any DB or source call
**Source:** `backend/app/market/interface.py` lines 14-30 (`normalize_ticker`, raises `ValueError`; non-string input also raises)
**Apply to:** watchlist service/API, DB repository helpers (`has_open_position`), tests (parity table shared with `frontend/lib/ticker.ts`).

### Read prices only from `PriceCache`
**Source:** `backend/app/market/cache.py` lines 54-67 (`get`, `get_all`, `get_price`)
**Apply to:** watchlist GET (`price: null` when `cache.get(t)` is None), portfolio valuation. `PriceUpdate.to_dict()` supplies `price`, `previous_price`, `timestamp`, `direction`, `reference_price`, `day_change`, `day_change_percent`.

### Error and logging style
**Source:** `simulator.py` lines 299-300 (`except Exception: logger.exception("... failed")`), `massive_client.py` lines 232-242 (log and continue), `factory.py` line 24 (warning on bad config)
**Apply to:** background work and env parsing; no bare `except`, no swallowed `CancelledError` (see `stream.py` lines 90-93).

### Style and tooling
**Source:** `backend/pyproject.toml` (ruff line-length 100, select `E,F,I,N,W`, `asyncio_mode = "auto"`), `from __future__ import annotations` at the top of every module, module docstrings.
**Apply to:** all new Python. Commands: `uv run --extra dev pytest -v`, `uv run --extra dev ruff check app/ tests/`.

### SSE contract the frontend consumes
**Source:** `backend/app/market/stream.py` lines 72-88
```python
yield "retry: 1000\n\n"
...
yield f"id: {version}\nevent: prices\ndata: {payload}\n\n"
...
yield ": ping\n\n"
```
**Apply to:** `frontend/lib/stream.ts` (must use `addEventListener("prices", ...)`; frame is a full snapshot `{TICKER: PriceUpdate.to_dict()}` including unwatched tickers) and `frontend/lib/store.ts`. A frame's `id:` may be older than its payload; benign.

## No Analog Found

| File | Role | Data Flow | Reason / Use Instead |
|------|------|-----------|----------------------|
| `backend/app/db/*` (schema, connection, repository) | model | CRUD | No DB code exists. Use RESEARCH Pattern 3 (WAL, `CREATE TABLE IF NOT EXISTS`, seed only when `users_profile` row is newly inserted, `closing()` wrapper) |
| `backend/app/main.py` static mount / JSON-404 catch-all | config | request-response | Use RESEARCH Pattern 2 (measured behavior) |
| `Dockerfile`, `.dockerignore`, `.gitignore` additions, FND-01 `git rm --cached` | config | build | RESEARCH "Skeleton Dockerfile" and "Runtime State Inventory" |
| All `frontend/**` files | various | various | `frontend/` is empty; see Frontend table for the RESEARCH.md pattern per file and `01-UI-SPEC.md` for tokens and `data-testid` contract |
| `backend/tests` for uvicorn SIGTERM shutdown | test | subprocess | RESEARCH Pitfall 1 |

## Metadata

**Analog search scope:** `backend/app/`, `backend/tests/`, `backend/pyproject.toml`, `backend/CLAUDE.md`
**Files scanned:** about 20 (read fully: `cache.py`, `stream.py`, `factory.py`, `interface.py`, `__init__.py`; targeted: `simulator.py` 225-301, `massive_client.py` 221-275, `test_cache.py` 1-100, `test_stream.py` 1-60)
**Pattern extraction date:** 2026-11-24
