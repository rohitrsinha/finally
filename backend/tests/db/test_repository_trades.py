"""Tests for repository.apply_trade and is_watched."""

from __future__ import annotations

from decimal import Decimal

import pytest

from app.db import connect, init_db, repository
from app.services.trade_errors import TradeError


@pytest.fixture
def db_path(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    return path


def _trade_count(path):
    with connect(path) as conn:
        return conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"]


def test_buy_inserts_everything(db_path):
    t = repository.apply_trade(
        db_path, ticker="AAPL", side="buy", quantity=Decimal("5"), price=Decimal("100")
    )
    assert t["total"] == 500.0
    assert repository.get_cash_balance(db_path) == 9500.0
    pos = repository.list_positions(db_path)[0]
    assert (pos.ticker, pos.quantity, pos.avg_cost) == ("AAPL", 5.0, 100.0)
    assert _trade_count(db_path) == 1


def test_partial_sell_keeps_avg(db_path):
    repository.apply_trade(
        db_path, ticker="AAPL", side="buy", quantity=Decimal("10"), price=Decimal("100")
    )
    repository.apply_trade(
        db_path, ticker="AAPL", side="sell", quantity=Decimal("4"), price=Decimal("120")
    )
    pos = repository.list_positions(db_path)[0]
    assert pos.quantity == 6.0
    assert pos.avg_cost == 100.0
    assert repository.get_cash_balance(db_path) == 9480.0


def test_insufficient_cash_rolls_back(db_path):
    with pytest.raises(TradeError) as e:
        repository.apply_trade(
            db_path, ticker="AAPL", side="buy", quantity=Decimal("1000"), price=Decimal("100")
        )
    assert e.value.code == "insufficient_cash"
    assert _trade_count(db_path) == 0
    assert repository.get_cash_balance(db_path) == 10000.0
    assert repository.list_positions(db_path) == []


def test_is_watched(db_path):
    assert repository.is_watched(db_path, "AAPL") is True
    assert repository.is_watched(db_path, "PYPL") is False
