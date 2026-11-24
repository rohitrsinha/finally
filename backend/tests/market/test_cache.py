"""Tests for PriceCache."""

from app.market.cache import PriceCache


class TestPriceCache:
    """Unit tests for the PriceCache."""

    def test_update_and_get(self):
        """Test updating and getting a price."""
        cache = PriceCache()
        update = cache.update("AAPL", 190.50)
        assert update.ticker == "AAPL"
        assert update.price == 190.50
        assert cache.get("AAPL") == update

    def test_first_update_is_flat(self):
        """Test that the first update has flat direction."""
        cache = PriceCache()
        update = cache.update("AAPL", 190.50)
        assert update.direction == "flat"
        assert update.previous_price == 190.50

    def test_direction_up(self):
        """Test price update with upward direction."""
        cache = PriceCache()
        cache.update("AAPL", 190.00)
        update = cache.update("AAPL", 191.00)
        assert update.direction == "up"
        assert update.change == 1.00

    def test_direction_down(self):
        """Test price update with downward direction."""
        cache = PriceCache()
        cache.update("AAPL", 190.00)
        update = cache.update("AAPL", 189.00)
        assert update.direction == "down"
        assert update.change == -1.00

    def test_remove(self):
        """Test removing a ticker from cache."""
        cache = PriceCache()
        cache.update("AAPL", 190.00)
        cache.remove("AAPL")
        assert cache.get("AAPL") is None

    def test_remove_nonexistent(self):
        """Test removing a ticker that doesn't exist."""
        cache = PriceCache()
        cache.remove("AAPL")  # Should not raise

    def test_get_all(self):
        """Test getting all prices."""
        cache = PriceCache()
        cache.update("AAPL", 190.00)
        cache.update("GOOGL", 175.00)
        all_prices = cache.get_all()
        assert set(all_prices.keys()) == {"AAPL", "GOOGL"}

    def test_version_increments(self):
        """Test that version counter increments."""
        cache = PriceCache()
        v0 = cache.version
        cache.update("AAPL", 190.00)
        assert cache.version == v0 + 1
        cache.update("AAPL", 191.00)
        assert cache.version == v0 + 2

    def test_get_price_convenience(self):
        """Test the convenience get_price method."""
        cache = PriceCache()
        cache.update("AAPL", 190.50)
        assert cache.get_price("AAPL") == 190.50
        assert cache.get_price("NOPE") is None

    def test_len(self):
        """Test __len__ method."""
        cache = PriceCache()
        assert len(cache) == 0
        cache.update("AAPL", 190.00)
        assert len(cache) == 1
        cache.update("GOOGL", 175.00)
        assert len(cache) == 2

    def test_contains(self):
        """Test __contains__ method."""
        cache = PriceCache()
        cache.update("AAPL", 190.00)
        assert "AAPL" in cache
        assert "GOOGL" not in cache

    def test_custom_timestamp(self):
        """Test updating with a custom timestamp."""
        cache = PriceCache()
        custom_ts = 1234567890.0
        update = cache.update("AAPL", 190.50, timestamp=custom_ts)
        assert update.timestamp == custom_ts

    def test_price_rounding(self):
        """Test that prices are rounded to 2 decimal places."""
        cache = PriceCache()
        update = cache.update("AAPL", 190.12345)
        assert update.price == 190.12


class TestReferencePrice:
    """reference_price handling, timestamps and versioning."""

    def test_reference_price_defaults_to_first_seen(self):
        cache = PriceCache()
        cache.update("AAPL", 190.0)
        update = cache.update("AAPL", 191.9)
        assert update.reference_price == 190.0
        assert update.day_change_percent == 1.0

    def test_explicit_reference_price_is_sticky(self):
        cache = PriceCache()
        cache.update("AAPL", 191.0, reference_price=189.2)
        assert cache.update("AAPL", 192.0).reference_price == 189.2

    def test_explicit_reference_price_can_change(self):
        cache = PriceCache()
        cache.update("AAPL", 191.0, reference_price=189.2)
        assert cache.update("AAPL", 192.0, reference_price=191.5).reference_price == 191.5

    def test_zero_timestamp_is_respected(self):
        assert PriceCache().update("X", 1.0, timestamp=0.0).timestamp == 0.0

    def test_remove_bumps_version(self):
        cache = PriceCache()
        cache.update("AAPL", 1.0)
        version = cache.version
        cache.remove("AAPL")
        assert cache.version == version + 1

    def test_remove_unknown_does_not_bump_version(self):
        cache = PriceCache()
        version = cache.version
        cache.remove("NOPE")
        assert cache.version == version

    def test_concurrent_writers(self):
        from threading import Thread

        cache = PriceCache()

        def writer(ticker: str) -> None:
            for i in range(1000):
                cache.update(ticker, 100.0 + i)

        threads = [Thread(target=writer, args=(f"T{n}",)) for n in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert cache.version == 8000
        assert len(cache) == 8


class TestSubDollarRounding:
    """3.7: low-priced tickers keep 4 decimals instead of collapsing to 0."""

    def test_penny_price_keeps_precision(self):
        cache = PriceCache()
        update = cache.update("PENNY", 0.004217)
        assert update.price == 0.0042
        assert update.reference_price == 0.0042
        assert update.day_change_percent == 0.0

    def test_dollar_and_above_round_to_cents(self):
        cache = PriceCache()
        assert cache.update("X", 1.23456).price == 1.23


class TestPriceCacheUpdateMany:
    """Unit tests for the batched PriceCache.update_many."""

    def test_single_version_bump(self):
        """Three items bump the version exactly once and return updates in order."""
        cache = PriceCache()
        v0 = cache.version
        result = cache.update_many([("AAPL", 190.0), ("GOOGL", 175.0), ("MSFT", 420.0)])
        assert cache.version == v0 + 1
        assert [u.ticker for u in result] == ["AAPL", "GOOGL", "MSFT"]

    def test_empty_batch_no_bump(self):
        """An empty batch leaves the version unchanged."""
        cache = PriceCache()
        v0 = cache.version
        assert cache.update_many([]) == []
        assert cache.version == v0

    def test_get_all_sees_whole_batch(self):
        """One get_all() after a batch contains all tickers with batch prices."""
        cache = PriceCache()
        items = [(f"T{i}", 10.0 + i) for i in range(10)]
        cache.update_many(items)
        snap = cache.get_all()
        assert {t: u.price for t, u in snap.items()} == dict(items)

    def test_reference_price_preserved(self):
        """Omitted reference_price keeps the previously cached one."""
        cache = PriceCache()
        cache.update("AAPL", 190.0, reference_price=185.0)
        cache.update_many([("AAPL", 191.0)])
        assert cache.get("AAPL").reference_price == 185.0

    def test_first_sight_is_flat(self):
        """First sight via update_many has previous_price == price."""
        cache = PriceCache()
        (u,) = cache.update_many([("AAPL", 190.0)])
        assert u.previous_price == 190.0
        assert u.direction == "flat"

    def test_timestamps(self):
        """Per-item timestamp wins, then batch timestamp, else time.time()."""
        cache = PriceCache()
        a, b = cache.update_many([("A", 1.0, None, 5.0), ("B", 2.0)], timestamp=9.0)
        assert a.timestamp == 5.0
        assert b.timestamp == 9.0
        (c,) = cache.update_many([("C", 3.0)])
        assert c.timestamp > 1_000_000

    def test_no_half_applied_batch_visible(self):
        """A concurrent reader never observes a partially applied batch."""
        import threading

        cache = PriceCache()
        tickers = [f"T{i}" for i in range(10)]
        done = threading.Event()
        bad: list[dict] = []

        def writer():
            try:
                for n in range(500):
                    cache.update_many([(t, float(n + 1)) for t in tickers])
            finally:
                done.set()

        def reader():
            while not done.is_set():
                snap = cache.get_all()
                if len({u.price for u in snap.values()}) > 1:
                    bad.append(snap)

        tw, tr = threading.Thread(target=writer), threading.Thread(target=reader)
        tr.start()
        tw.start()
        tw.join()
        tr.join()
        assert not bad
