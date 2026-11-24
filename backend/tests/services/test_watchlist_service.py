"""WatchlistService add/remove tests."""

import pytest

from app.db import connect, init_db
from app.db.repository import list_watchlist
from app.market import PriceCache, normalize_ticker
from app.services.watchlist import (
    DuplicateTickerError,
    TickerNotFoundError,
    WatchlistService,
)
from tests.api.conftest import StubSource


@pytest.fixture
def parts(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    source = StubSource()
    return path, source, WatchlistService(path, PriceCache(), source)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("AAPL", "AAPL"),
        ("brk.b", "BRK.B"),
        ("BF-B", "BF-B"),
        (" tsla ", "TSLA"),
        ("V", "V"),
        ("A1", "A1"),
    ],
)
def test_normalize_valid(raw, expected):
    assert normalize_ticker(raw) == expected


@pytest.mark.parametrize(
    "raw",
    ["", "   ", "1AB", "A..B", "AAAAAAAAAAA", "A B", "-A", "A-", "BRK.B.C", "$AAPL"],
)
def test_normalize_invalid(raw):
    with pytest.raises(ValueError):
        normalize_ticker(raw)


async def test_add(parts):
    path, source, svc = parts
    item = await svc.add(" pypl ")
    assert "PYPL" in list_watchlist(path)
    assert source.added == ["PYPL"]
    assert item["ticker"] == "PYPL"
    assert item["price"] is None


async def test_add_duplicate(parts):
    _, source, svc = parts
    with pytest.raises(DuplicateTickerError):
        await svc.add("AAPL")
    assert source.added == []


async def test_remove(parts):
    path, source, svc = parts
    await svc.remove("aapl")
    assert "AAPL" not in list_watchlist(path)
    assert source.removed == ["AAPL"]


async def test_remove_missing(parts):
    _, _, svc = parts
    with pytest.raises(TickerNotFoundError):
        await svc.remove("PYPL")


async def test_remove_with_open_position_keeps_source(parts):
    path, source, svc = parts
    with connect(path) as conn:
        conn.execute(
            "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
            "VALUES ('p1', 'default', 'TSLA', 5, 100, 'now')"
        )
        conn.commit()
    await svc.remove("TSLA")
    assert "TSLA" not in list_watchlist(path)
    assert source.removed == []
