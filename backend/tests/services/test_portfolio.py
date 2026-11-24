"""Pure portfolio valuation tests."""

from __future__ import annotations

from app.db.repository import PositionRow
from app.market import PriceCache
from app.services.portfolio import value_portfolio


def test_empty_portfolio():
    out = value_portfolio([], 10000.0, PriceCache())
    assert out == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "total_unrealized_pnl": 0.0,
        "positions": [],
    }


def test_valued_position():
    cache = PriceCache()
    cache.update("AAPL", 190.0)
    out = value_portfolio([PositionRow("AAPL", 10, 150.0)], 5000.0, cache)
    p = out["positions"][0]
    assert p["current_price"] == 190.0
    assert p["market_value"] == 1900.0
    assert p["unrealized_pnl"] == 400.0
    assert p["unrealized_pnl_percent"] == 26.67
    assert out["total_value"] == 6900.0
    assert out["total_unrealized_pnl"] == 400.0


def test_uncached_ticker_falls_back_to_avg_cost():
    out = value_portfolio([PositionRow("ZZZZ", 2, 50.0)], 0.0, PriceCache())
    p = out["positions"][0]
    assert p["current_price"] == 50.0
    assert p["unrealized_pnl"] == 0.0


def test_zero_avg_cost_does_not_divide():
    cache = PriceCache()
    cache.update("AAPL", 10.0)
    out = value_portfolio([PositionRow("AAPL", 1, 0.0)], 0.0, cache)
    assert out["positions"][0]["unrealized_pnl_percent"] == 0.0


def test_fractional_quantity_unrounded():
    cache = PriceCache()
    cache.update("AAPL", 100.0)
    out = value_portfolio([PositionRow("AAPL", 0.123456, 100.0)], 0.0, cache)
    assert out["positions"][0]["quantity"] == 0.123456
    assert out["positions"][0]["market_value"] == 12.35


def test_priced_flag_true_for_cached_false_for_fallback():
    cache = PriceCache()
    cache.update("AAPL", 190.0)
    out = value_portfolio(
        [PositionRow("AAPL", 1, 150.0), PositionRow("ZZZZ", 2, 50.0)], 0.0, cache
    )
    by = {p["ticker"]: p for p in out["positions"]}
    assert by["AAPL"]["priced"] is True
    assert by["ZZZZ"]["priced"] is False
    assert by["ZZZZ"]["current_price"] == 50.0


def test_prices_keep_four_decimal_places():
    cache = PriceCache()
    cache.update("PENNY", 0.5678)
    out = value_portfolio([PositionRow("PENNY", 10, 0.12345)], 0.0, cache)
    p = out["positions"][0]
    assert p["avg_cost"] == 0.1235
    assert p["current_price"] == 0.5678
