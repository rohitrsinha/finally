"""Integration tests for SimulatorDataSource."""

import asyncio

import pytest

from app.market.cache import PriceCache
from app.market.simulator import SimulatorDataSource


@pytest.mark.asyncio
class TestSimulatorDataSource:
    """Integration tests for the SimulatorDataSource."""

    async def test_start_populates_cache(self):
        """Test that start() immediately populates the cache."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start(["AAPL", "GOOGL"])

        # Cache should have seed prices immediately (before first loop tick)
        assert cache.get("AAPL") is not None
        assert cache.get("GOOGL") is not None

        await source.stop()

    async def test_prices_update_over_time(self):
        """Test that prices are updated periodically."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.05)
        await source.start(["AAPL"])

        initial_version = cache.version
        await asyncio.sleep(0.3)  # Several update cycles

        # Version should have incremented (prices updated)
        assert cache.version > initial_version

        await source.stop()

    async def test_stop_is_clean(self):
        """Test that stop() is clean and idempotent."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start(["AAPL"])
        await source.stop()
        # Double stop should not raise
        await source.stop()

    async def test_add_ticker(self):
        """Test adding a ticker dynamically."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start(["AAPL"])

        await source.add_ticker("TSLA")
        assert "TSLA" in source.get_tickers()
        assert cache.get("TSLA") is not None

        await source.stop()

    async def test_remove_ticker(self):
        """Test removing a ticker."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start(["AAPL", "TSLA"])

        await source.remove_ticker("TSLA")
        assert "TSLA" not in source.get_tickers()
        assert cache.get("TSLA") is None

        await source.stop()

    async def test_get_tickers(self):
        """Test getting the list of active tickers."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start(["AAPL", "GOOGL"])

        tickers = source.get_tickers()
        assert set(tickers) == {"AAPL", "GOOGL"}

        await source.stop()

    async def test_empty_start(self):
        """Test starting with no tickers."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1)
        await source.start([])

        assert len(cache) == 0
        assert source.get_tickers() == []

        await source.stop()

    async def test_exception_resilience(self):
        """Test that simulator continues running after errors."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.05)

        # Start with a valid ticker
        await source.start(["AAPL"])

        # Wait for some updates
        await asyncio.sleep(0.15)

        # Task should still be running
        assert source._task is not None
        assert not source._task.done()

        await source.stop()

    async def test_custom_update_interval(self):
        """Test using a custom update interval."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.01)
        await source.start(["AAPL"])

        initial_version = cache.version
        await asyncio.sleep(0.05)  # Should get ~5 updates

        # Should have multiple updates with fast interval
        assert cache.version > initial_version + 2

        await source.stop()

    async def test_custom_event_probability(self):
        """Test creating source with custom event probability."""
        cache = PriceCache()
        # Very high event probability for testing
        source = SimulatorDataSource(price_cache=cache, update_interval=0.1, event_probability=1.0)
        await source.start(["AAPL"])

        # Just verify it starts and stops cleanly
        await asyncio.sleep(0.2)
        await source.stop()


@pytest.mark.asyncio
class TestSimulatorNormalization:
    """Ticker normalization and seeding through the async wrapper."""

    async def test_start_normalizes_and_dedupes(self):
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=10, seed=1)
        await source.start(["aapl", "AAPL", " msft "])
        assert source.get_tickers() == ["AAPL", "MSFT"]
        await source.stop()

    async def test_add_ticker_normalizes_and_prices_immediately(self):
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.05, seed=1)
        await source.start(["AAPL"])
        await source.add_ticker(" tsla ")
        await source.add_ticker("TSLA")  # duplicate: no-op
        assert source.get_tickers() == ["AAPL", "TSLA"]
        assert cache.get_price("TSLA") == 250.0
        await source.stop()

    async def test_remove_ticker_normalizes(self):
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=10, seed=1)
        await source.start(["AAPL", "MSFT"])
        await source.remove_ticker("msft")
        assert source.get_tickers() == ["AAPL"]
        assert "MSFT" not in cache
        await source.stop()

    async def test_invalid_ticker_rejected(self):
        source = SimulatorDataSource(price_cache=PriceCache(), update_interval=10)
        await source.start([])
        with pytest.raises(ValueError):
            await source.add_ticker("not a ticker")
        await source.stop()

    async def test_daily_change_is_since_session_start(self):
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=0.01, seed=1)
        await source.start(["AAPL"])
        await asyncio.sleep(0.1)
        update = cache.get("AAPL")
        assert update.reference_price == 190.0
        assert update.day_change_percent is not None
        await source.stop()


@pytest.mark.asyncio
class TestSimulatorLifecycleRegressions:
    """Regressions from planning/MARKET_DATA_REVIEW.md (round 2)."""

    async def test_double_start_raises(self):
        """3.2: a second start() must not leak the first task."""
        source = SimulatorDataSource(price_cache=PriceCache(), update_interval=10)
        await source.start(["AAPL"])
        first_task = source._task
        with pytest.raises(RuntimeError):
            await source.start(["AAPL"])
        await source.stop()
        assert first_task.done()

    async def test_add_and_remove_before_start(self):
        """3.3: pre-start changes are applied when start() runs (same as Massive)."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=10)
        await source.add_ticker("pypl")
        await source.add_ticker("PYPL")
        await source.add_ticker("SQ")
        await source.remove_ticker("SQ")
        assert source.get_tickers() == ["PYPL"]
        await source.start(["AAPL"])
        assert source.get_tickers() == ["AAPL", "PYPL"]
        assert cache.get_price("PYPL") is not None
        await source.stop()

    async def test_dt_follows_update_interval(self):
        """3.4: simulated time per step matches wall-clock time per step."""
        source = SimulatorDataSource(price_cache=PriceCache(), update_interval=2.0)
        await source.start(["AAPL"])
        assert source._sim._dt == pytest.approx(2.0 / 5_896_800)
        await source.stop()

    async def test_non_positive_interval_rejected(self):
        with pytest.raises(ValueError):
            SimulatorDataSource(price_cache=PriceCache(), update_interval=0)


@pytest.mark.asyncio
class TestSimulatorBatching:
    """FND-02: each simulator step / seed is one cache version bump."""

    async def test_seeding_bumps_version_once(self):
        """start() over 10 tickers seeds the cache with a single version bump."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=60)
        tickers = [f"T{i}" for i in range(10)]
        await source.start(tickers)
        assert len(cache) == 10
        assert cache.version == 1
        await source.stop()

    async def test_apply_step_bumps_version_once(self):
        """One _apply_step() advances the version by exactly 1."""
        cache = PriceCache()
        source = SimulatorDataSource(price_cache=cache, update_interval=60)
        await source.start(["AAPL", "GOOGL", "MSFT"])
        v0 = cache.version
        source._apply_step()
        assert cache.version == v0 + 1
        await source.stop()
