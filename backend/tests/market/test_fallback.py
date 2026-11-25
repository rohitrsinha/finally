"""Tests for FallbackMarketDataSource (Massive -> simulator on a rejected key)."""

from unittest.mock import MagicMock, patch

from app.market.cache import PriceCache
from app.market.fallback import FallbackMarketDataSource
from app.market.massive_client import MassiveDataSource
from app.market.simulator import SimulatorDataSource

REJECTED = Exception('{"status":"NOT_AUTHORIZED","message":"You are not entitled to this data."}')


def _make(cache: PriceCache, fetch) -> tuple[FallbackMarketDataSource, MassiveDataSource]:
    massive = MassiveDataSource(api_key="k", price_cache=cache, poll_interval=60.0)
    source = FallbackMarketDataSource(
        massive, lambda: SimulatorDataSource(price_cache=cache, update_interval=0.05, seed=1)
    )
    patcher = patch.object(massive, "_fetch_snapshots", **fetch)
    patcher.start()
    return source, massive


class TestFallback:
    async def test_rejected_key_switches_to_simulator_during_start(self):
        cache = PriceCache()
        source, massive = _make(cache, {"side_effect": REJECTED})
        try:
            await source.start(["AAPL", "MSFT"])
            assert source.data_status() == {
                "source": "simulator",
                "simulated": True,
                "reason": "Massive API key is not entitled to live quotes",
            }
            assert source.name == "SimulatorDataSource"
            assert sorted(source.get_tickers()) == ["AAPL", "MSFT"]
            assert cache.get_price("AAPL") is not None  # simulator seeded prices
            assert massive._task is None  # poller stopped: one writer only
        finally:
            await source.stop()
            patch.stopall()

    async def test_ticker_changes_after_fallback_go_to_simulator(self):
        cache = PriceCache()
        source, _ = _make(cache, {"side_effect": REJECTED})
        try:
            await source.start(["AAPL"])
            await source.add_ticker("pypl")
            assert "PYPL" in source.get_tickers()
            assert cache.get_price("PYPL") is not None
            await source.remove_ticker("AAPL")
            assert "AAPL" not in source.get_tickers()
            assert cache.get_price("AAPL") is None
        finally:
            await source.stop()
            patch.stopall()

    async def test_working_key_stays_on_massive(self):
        cache = PriceCache()
        source, massive = _make(cache, {"return_value": []})
        try:
            await source.start(["AAPL"])
            assert source.data_status() == {"source": "massive", "simulated": False, "reason": None}
            assert source.name == "MassiveDataSource"
        finally:
            await source.stop()
            patch.stopall()

    async def test_transient_failure_does_not_fall_back(self):
        cache = PriceCache()
        source, _ = _make(cache, {"side_effect": Exception("timeout")})
        try:
            await source.start(["AAPL"])
            assert source.data_status()["source"] == "massive"
        finally:
            await source.stop()
            patch.stopall()

    async def test_stop_is_idempotent_after_fallback(self):
        cache = PriceCache()
        source, _ = _make(cache, {"side_effect": REJECTED})
        await source.start(["AAPL"])
        await source.stop()
        await source.stop()
        patch.stopall()
        version = cache.version
        import asyncio

        await asyncio.sleep(0.15)
        assert cache.version == version  # nothing writes after stop


def test_unpriced_tickers_delegates():
    massive = MagicMock(spec=MassiveDataSource)
    massive.unpriced_tickers = {"ZZZ"}
    source = FallbackMarketDataSource(massive, MagicMock())
    assert source.unpriced_tickers == {"ZZZ"}
