"""Tests for lazy database initialization and seeding."""

import sqlite3

import pytest

from app.db import connect, init_db
from app.db.repository import list_watchlist

EXPECTED_TABLES = {
    "users_profile",
    "watchlist",
    "positions",
    "trades",
    "portfolio_snapshots",
    "chat_messages",
}
EXPECTED_WATCHLIST = ["AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"]


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "nested" / "finally.db"


class TestInitDb:
    def test_creates_file_and_tables(self, db_path):
        init_db(db_path)
        assert db_path.exists()
        with connect(db_path) as conn:
            names = {
                r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
            }
        assert EXPECTED_TABLES <= names

    def test_seeds_profile(self, db_path):
        init_db(db_path)
        with connect(db_path) as conn:
            rows = conn.execute("SELECT id, cash_balance FROM users_profile").fetchall()
        assert len(rows) == 1
        assert rows[0]["id"] == "default"
        assert rows[0]["cash_balance"] == 10000.0

    def test_seeds_watchlist_in_order(self, db_path):
        init_db(db_path)
        assert list_watchlist(db_path) == EXPECTED_WATCHLIST

    def test_idempotent(self, db_path):
        init_db(db_path)
        init_db(db_path)
        with connect(db_path) as conn:
            assert conn.execute("SELECT COUNT(*) FROM watchlist").fetchone()[0] == 10
            assert conn.execute("SELECT COUNT(*) FROM users_profile").fetchone()[0] == 1

    def test_removed_ticker_stays_removed(self, db_path):
        init_db(db_path)
        with connect(db_path) as conn:
            conn.execute("DELETE FROM watchlist WHERE ticker='TSLA'")
            conn.commit()
        init_db(db_path)
        assert "TSLA" not in list_watchlist(db_path)

    def test_empty_watchlist_stays_empty(self, db_path):
        init_db(db_path)
        with connect(db_path) as conn:
            conn.execute("DELETE FROM watchlist")
            conn.commit()
        init_db(db_path)
        assert list_watchlist(db_path) == []

    def test_wal_mode(self, db_path):
        init_db(db_path)
        with connect(db_path) as conn:
            assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "wal"

    def test_duplicate_watchlist_rejected(self, db_path):
        init_db(db_path)
        with connect(db_path) as conn:
            with pytest.raises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO watchlist (id, user_id, ticker, added_at) "
                    "VALUES ('x', 'default', 'AAPL', 'now')"
                )
