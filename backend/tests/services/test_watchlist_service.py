"""WatchlistService add/remove tests."""

import asyncio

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


class FlakyAddSource(StubSource):
    def __init__(self) -> None:
        super().__init__()
        self.fail_next = True

    async def add_ticker(self, ticker: str) -> None:
        if self.fail_next:
            self.fail_next = False
            raise RuntimeError("source down")
        await super().add_ticker(ticker)


class FailingRemoveSource(StubSource):
    async def remove_ticker(self, ticker: str) -> None:
        raise RuntimeError("source down")


class OrderedSource(StubSource):
    def __init__(self) -> None:
        super().__init__()
        self.calls: list[tuple[str, str]] = []

    async def add_ticker(self, ticker: str) -> None:
        await asyncio.sleep(0.01)
        self.calls.append(("add", ticker))

    async def remove_ticker(self, ticker: str) -> None:
        await asyncio.sleep(0.01)
        self.calls.append(("remove", ticker))


async def test_add_rolls_back_when_source_fails(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    service = WatchlistService(path, PriceCache(), FlakyAddSource())
    with pytest.raises(RuntimeError):
        await service.add("PYPL")
    assert "PYPL" not in list_watchlist(path)
    item = await service.add("PYPL")
    assert item["ticker"] == "PYPL"
    assert "PYPL" in list_watchlist(path)


async def test_remove_restores_when_source_fails(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    service = WatchlistService(path, PriceCache(), FailingRemoveSource())
    with pytest.raises(RuntimeError):
        await service.remove("AAPL")
    assert "AAPL" in list_watchlist(path)


async def test_concurrent_remove_add_is_consistent(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    source = OrderedSource()
    service = WatchlistService(path, PriceCache(), source)
    await asyncio.wait_for(
        asyncio.gather(service.remove("AAPL"), service.add("AAPL")), 2
    )
    assert "AAPL" in list_watchlist(path)
    assert source.calls == [("remove", "AAPL"), ("add", "AAPL")]
