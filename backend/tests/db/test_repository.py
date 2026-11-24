"""Tests for read-only repository helpers."""

import pytest

from app.db import connect, init_db
from app.db.repository import (
    PositionRow,
    get_cash_balance,
    has_open_position,
    list_positions,
    tracked_tickers,
)


@pytest.fixture
def db_path(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    return path


def _add_position(path, ticker, qty, avg=100.0):
    with connect(path) as conn:
        conn.execute(
            "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
            "VALUES (?, 'default', ?, ?, ?, 'now')",
            (f"id-{ticker}", ticker, qty, avg),
        )
        conn.commit()


class TestTrackedTickers:
    def test_union_of_watchlist_and_positions(self, db_path):
        _add_position(db_path, "PYPL", 2)
        _add_position(db_path, "IBM", 0)
        result = tracked_tickers(db_path)
        assert "PYPL" in result
        assert "IBM" not in result
        assert result[:10] == [
            "AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX",
        ]

    def test_no_duplicates(self, db_path):
        _add_position(db_path, "AAPL", 5)
        result = tracked_tickers(db_path)
        assert result.count("AAPL") == 1
        assert len(result) == 10


class TestHasOpenPosition:
    def test_normalizes_and_detects(self, db_path):
        _add_position(db_path, "PYPL", 2)
        assert has_open_position(db_path, " pypl ") is True
        assert has_open_position(db_path, "AAPL") is False

    def test_invalid_ticker_raises(self, db_path):
        with pytest.raises(ValueError):
            has_open_position(db_path, "1AB")


class TestCashAndPositions:
    def test_cash_balance(self, db_path):
        assert get_cash_balance(db_path) == 10000.0

    def test_positions_empty_then_populated(self, db_path):
        assert list_positions(db_path) == []
        _add_position(db_path, "AAPL", 3, 150.0)
        assert list_positions(db_path) == [PositionRow("AAPL", 3.0, 150.0)]
