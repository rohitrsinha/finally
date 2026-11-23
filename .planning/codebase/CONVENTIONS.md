# Coding Conventions

**Analysis Date:** 2026-11-23

Scope: only the Python backend (`backend/app/market/`) exists. `frontend/` is empty; `test/` holds only Playwright report leftovers. Conventions below come from the backend and `backend/CLAUDE.md`.

## Naming Patterns

**Files:**
- snake_case module names, grouped by role: `cache.py`, `models.py`, `interface.py`, `factory.py`, `stream.py`, `simulator.py`, `massive_client.py`, `seed_prices.py` (all in `backend/app/market/`).
- Tests: `test_<module>.py` in `backend/tests/market/`.

**Functions:**
- snake_case. Private helpers have a leading underscore: `_positive_float`, `_make_snapshot`, `_poll_once`, `_fetch_snapshots`.
- Public API functions are verbs: `normalize_ticker`, `parse_snapshot`, `to_unix_seconds`, `round_price`, `create_market_data_source`, `create_stream_router`.
- Factories use the `create_*` prefix.

**Variables:**
- snake_case. Private attributes use a leading underscore (`self._prices`, `self._lock`, `self._version`).
- Module constants are UPPER_SNAKE (`TS_NS` in tests) or underscore-prefixed (`_TICKER_RE`, `_MAX_TICKER_LEN`).
- Unit-bearing fields carry a comment (`# Unix seconds`).

**Types:**
- PascalCase classes: `PriceCache`, `PriceUpdate`, `MarketDataSource`, `MarketDataConfig`, `GBMSimulator`, `SimulatorDataSource`, `MassiveDataSource`, `ParsedQuote`.
- Type alias `Direction = Literal["up", "down", "flat"]`.
- Concrete implementations are suffixed `DataSource`.

## Code Style

**Formatting:**
- ruff, with `line-length = 100` and `target-version = "py312"` (`backend/pyproject.toml`).
- Double quotes, 4-space indent, trailing commas in multi-line calls.
- Every module starts with a docstring. Most have `from __future__ import annotations`.

**Linting:**
- `ruff check app/ tests/` with rules `E, F, I, N, W`. `E501` is ignored.
- Run from `backend/`: `uv run --extra dev ruff check app/ tests/`.

**Typing:**
- Full annotations on public functions, including `-> None` on `__init__`.
- Use PEP 604 unions (`float | None`) and builtin generics (`dict[str, PriceUpdate]`).
- Value objects are `@dataclass(frozen=True, slots=True)` (`PriceUpdate`, `ParsedQuote`).

## Import Organization

**Order (ruff isort):**
1. `from __future__ import annotations`
2. Standard library (`asyncio`, `logging`, `time`, `dataclasses`, `typing`)
3. Third-party (`massive`, `numpy`, `fastapi`)
4. First-party. Inside the package use relative imports (`from .cache import PriceCache`). Tests use absolute imports (`from app.market.cache import PriceCache`).

**Path Aliases:** None.

## Error Handling

**Patterns:**
- Validate input at the boundary and raise `ValueError` with a `%r` repr of the bad value. `normalize_ticker` also rejects non-strings, so LLM `null` tickers fail cleanly. Call it in API routes before touching the DB.
- Misuse of lifecycle raises `RuntimeError` (`start()` called twice).
- Invalid env config does not raise. It logs `logger.warning("Ignoring invalid %s=%r; using %s", ...)` and falls back to the default (`backend/app/market/factory.py`). Values are clamped to floors (`MASSIVE_POLL_INTERVAL` >= 2s, `SIMULATOR_INTERVAL` >= 0.05s, event probability 0-1).
- Parsers return `None` for bad data instead of raising (`parse_snapshot`, `_positive_float`). Callers skip the bad item.
- Background loops catch `Exception`, log with `logger.exception(...)`, and keep running (`simulator.py`). They re-raise or swallow `asyncio.CancelledError` only during shutdown.
- External API failures back off exponentially (cap 120s) in `massive_client.py`.

## Logging

**Framework:** stdlib `logging`.

**Patterns:**
- One logger per module: `logger = logging.getLogger(__name__)`.
- Use lazy %-formatting (`logger.info("Massive: added ticker %s", ticker)`), never f-strings.
- Levels: `info` for lifecycle, `warning` for recoverable problems, `error`/`exception` for failures, `debug` for per-poll detail.

## Comments

**When to Comment:**
- Explain why, not what: units, API quirks, and edge cases (for example the nanosecond/millisecond mixing in `to_unix_seconds`, and the penny-stock rounding in `round_price`).
- Inline trailing comments document invariants (`# Monotonically increasing; bumped on every change`).

**Docstrings:**
- Every public class and function has a short docstring. Use a one-line summary, then optional detail. Google-ish layout with indented field lists (see `PriceUpdate`).
- `__init__.py` docstring lists the public API, and `__all__` is declared there.

## Function Design

**Size:** Small, single-purpose. The largest module is `massive_client.py` (275 lines).

**Parameters:** Optional args default to `None` and are documented (`timestamp`, `reference_price`). Config comes in via a `MarketDataConfig` dataclass (`MarketDataConfig.from_env()`).

**Return Values:** Mutating methods return the created object (`PriceCache.update` returns `PriceUpdate`). Lookups return `X | None`.

## Module Design

**Exports:** Import from the package root: `from app.market import PriceCache, PriceUpdate, ...` (`backend/app/market/__init__.py`). Add new public symbols to `__all__` and to `backend/CLAUDE.md`.

**Barrel Files:** `backend/app/market/__init__.py` is the only one.

**Architecture patterns:**
- Abstract base class (`MarketDataSource`) plus a factory that selects the implementation from env vars.
- Writers push to a shared thread-safe `PriceCache` (guarded by `threading.Lock`). Readers (SSE, portfolio) only read from the cache.
- Prices are rounded through `round_price` (cents at $1+, 4 decimals below).
- Async lifecycle: `await start(tickers)`, `add_ticker`, `remove_ticker`, `stop`.
- Timestamps are Unix seconds as float.

---

*Convention analysis: 2026-11-23*
