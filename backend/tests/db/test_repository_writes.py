"""Tests for watchlist write helpers."""

import pytest

from app.db import init_db
from app.db.repository import add_watchlist_ticker, list_watchlist, remove_watchlist_ticker


@pytest.fixture
def db_path(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    return path


def test_add_appends_and_dedupes(db_path):
    assert add_watchlist_ticker(db_path, "PYPL") is True
    assert list_watchlist(db_path)[-1] == "PYPL"
    assert add_watchlist_ticker(db_path, "PYPL") is False
    assert list_watchlist(db_path).count("PYPL") == 1


def test_remove(db_path):
    add_watchlist_ticker(db_path, "PYPL")
    assert remove_watchlist_ticker(db_path, "PYPL") is True
    assert "PYPL" not in list_watchlist(db_path)
    assert remove_watchlist_ticker(db_path, "PYPL") is False
