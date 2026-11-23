# Testing Patterns

**Analysis Date:** 2026-11-23

Only backend unit tests exist (`backend/tests/market/`). `frontend/` is empty. `test/` holds only Playwright leftovers (`test/playwright-report/index.html`, `test/test-results/.last-run.json` with status "passed"). No E2E specs, no `docker-compose.test.yml`.

## Test Framework

**Runner:**
- pytest >= 8.3 with pytest-asyncio >= 0.24 and pytest-cov >= 5.0 (dev extra in `backend/pyproject.toml`).
- Config: `[tool.pytest.ini_options]` in `backend/pyproject.toml`. `testpaths = ["tests"]`, `asyncio_mode = "auto"`, function-scoped event loops.

**Assertion Library:**
- Plain `assert`, plus `pytest.raises` and `pytest.approx`.

**Run Commands:**
```bash
cd backend
uv sync --extra dev                         # Install dev deps
uv run --extra dev pytest -v                # Run all tests
uv run --extra dev pytest --cov=app         # Coverage
uv run --extra dev ruff check app/ tests/   # Lint
```

## Test File Organization

**Location:** Separate `backend/tests/` tree mirroring `backend/app/` (`tests/market/` for `app/market/`). Each directory has `__init__.py`.

**Naming:** `test_<module>.py`; classes `Test*`; functions `test_*`.

**Structure:**
```
backend/tests/
├── conftest.py            # docstring only, no shared fixtures
└── market/
    ├── test_cache.py            # PriceCache
    ├── test_models.py           # PriceUpdate, round_price
    ├── test_interface.py        # normalize_ticker (parametrized)
    ├── test_factory.py          # env-driven source selection
    ├── test_simulator.py        # GBMSimulator math (seeded)
    ├── test_simulator_source.py # SimulatorDataSource lifecycle (async)
    ├── test_massive.py          # MassiveDataSource, parsing (mocked)
    └── test_stream.py           # SSE generator and router
```

## Test Structure

**Suite Organization:**
```python
@pytest.mark.asyncio
class TestMassiveDataSource:
    """Unit tests for MassiveDataSource with mocked API."""

    async def test_poll_updates_cache(self):
        """Test that polling updates the cache."""
        cache = PriceCache()
        source = MassiveDataSource(api_key="test-key", price_cache=cache, poll_interval=60.0)
        ...
        assert cache.get_price("AAPL") == 190.50
```

**Patterns:**
- Group tests in `Test*` classes, one per unit. Each test has a one-line docstring.
- Create objects inline in each test (`cache = PriceCache()`). There are no shared fixtures.
- Async classes carry `@pytest.mark.asyncio`, even though auto mode is on. Follow this.
- Use `@pytest.mark.parametrize` for input matrices (`test_interface.py`).
- Seed randomness for determinism: `GBMSimulator(["AAPL"], seed=42)`. Use `event_probability=0.0` or `1.0` to force or suppress random events.
- Use tiny intervals (`interval=0.01`) and avoid real sleeps where possible.

## Mocking

**Framework:** `unittest.mock` (`MagicMock`, `patch`, `patch.object`, `patch.dict`).

**Patterns:**
```python
# Patch the network layer on an instance
with patch.object(source, "_fetch_snapshots", return_value=mock_snapshots):
    await source._poll_once()

# Patch the SDK client class where it is imported
with patch("app.market.massive_client.RESTClient"):
    ...

# Isolate environment variables
with patch.dict(os.environ, {"MASSIVE_API_KEY": ""}, clear=True):
    source = create_market_data_source(cache)
```
- Tests set private state directly (`source._tickers = [...]`, `source._client = MagicMock()`) to bypass `start()`.
- Hand-written fakes for framework objects: `FakeRequest` in `test_stream.py` implements `is_disconnected()` and disconnects after N polls.

**What to Mock:**
- The Massive REST client and network fetches.
- Environment variables (always with `clear=True`).
- Starlette `Request`.

**What NOT to Mock:**
- `PriceCache` and the GBM simulator (use real, seeded instances).
- SDK model parsing. Build real `TickerSnapshot.from_dict({...})` objects rather than permissive mocks, so tests exercise real field names.

## Fixtures and Factories

**Test Data:**
```python
def _make_snapshot(ticker: str, price: float, timestamp_ns: int) -> TickerSnapshot:
    return TickerSnapshot.from_dict(
        {"ticker": ticker, "lastTrade": {"p": price, "s": 100, "x": 4, "t": timestamp_ns}}
    )

TS_NS = 1707580800_000_000_000  # 2024-02-10T16:00:00Z in nanoseconds
```
Module-level helpers use a leading underscore (`_make_snapshot`, `_data`).

**Location:** Helpers live at the top of each test module. `backend/tests/conftest.py` is empty apart from a docstring. Put a helper in `conftest.py` only if several modules need it.

## Coverage

**Requirements:** None enforced. Config in `backend/pyproject.toml` (`source = ["app"]`) excludes `pragma: no cover`, `__repr__`, `NotImplementedError`, `if __name__ == ...`, `TYPE_CHECKING`.

**View Coverage:**
```bash
cd backend && uv run --extra dev pytest --cov=app --cov-report=term-missing
```

## Test Types

**Unit Tests:** All current tests, about 1,500 lines across 8 files in `backend/tests/market/`.

**Integration Tests:** None. The planned API routes, portfolio, LLM and DB layers have no tests yet. `planning/PLAN.md` section 12 specifies pytest for those, using `LLM_MOCK=true`.

**E2E Tests:** Not implemented. Plan: Playwright in `test/` with `test/docker-compose.test.yml`.

**Frontend Tests:** None (`frontend/` is empty). Plan: React Testing Library.

## Common Patterns

**Async Testing:**
```python
frames = [
    f
    async for f in generate_price_events(cache, FakeRequest(3), interval=0.01, heartbeat=0.0)
]
assert frames[0] == "retry: 1000\n\n"
```
Collect async-generator output with an async comprehension. Drive disconnect with `FakeRequest`.

**Error Testing:**
```python
with pytest.raises(ValueError):
    normalize_ticker(None)
```
Lifecycle misuse is tested the same way (`RuntimeError` on a second `start()`).

---

*Testing analysis: 2026-11-23*
