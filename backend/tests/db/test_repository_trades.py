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


def _buy(db_path, qty, price, ticker="F"):
    return repository.apply_trade(
        db_path, ticker=ticker, side="buy", quantity=Decimal(qty), price=Decimal(price)
    )


def _sell(db_path, qty, price, ticker="F"):
    return repository.apply_trade(
        db_path, ticker=ticker, side="sell", quantity=Decimal(qty), price=Decimal(price)
    )


def test_sub_cent_buy_rejected(db_path):
    with pytest.raises(TradeError) as e:
        _buy(db_path, "0.0001", "40.00")
    assert e.value.code == "trade_too_small"
    assert repository.get_cash_balance(db_path) == 10000.0
    assert repository.list_positions(db_path) == []
    assert _trade_count(db_path) == 0


def test_sub_cent_partial_sell_rejected(db_path):
    _buy(db_path, "1", "40.00")
    with pytest.raises(TradeError) as e:
        _sell(db_path, "0.0001", "40.00")
    assert e.value.code == "trade_too_small"
    assert repository.list_positions(db_path)[0].quantity == 1.0
    assert repository.get_cash_balance(db_path) == 9960.0


def test_exactly_one_cent_buy_succeeds(db_path):
    t = _buy(db_path, "0.0001", "100.00")
    assert t["total"] == 0.01
    assert repository.get_cash_balance(db_path) == 9999.99


def test_rounding_against_the_user(db_path):
    t = _buy(db_path, "0.5", "10.01")
    assert t["total"] == 5.01
    assert repository.get_cash_balance(db_path) == 9994.99
    assert repository.list_positions(db_path)[0].avg_cost == pytest.approx(10.02)
    s = _sell(db_path, "0.5", "10.01")
    assert s["total"] == 5.00
    assert repository.get_cash_balance(db_path) == pytest.approx(9999.99)
    assert repository.list_positions(db_path) == []


def test_dust_full_close_allowed_partial_rejected(db_path):
    _buy(db_path, "0.0002", "100.00")
    with pytest.raises(TradeError) as e:
        _sell(db_path, "0.0001", "40.00")
    assert e.value.code == "trade_too_small"
    assert repository.list_positions(db_path)[0].quantity == 0.0002
    n = _trade_count(db_path)
    s = _sell(db_path, "0.0002", "40.00")
    assert s["total"] == 0.0
    assert repository.list_positions(db_path) == []
    assert _trade_count(db_path) == n + 1


def test_cash_and_basis_reconcile(db_path):
    for _ in range(3):
        _buy(db_path, "0.3333", "12.34")
    pos = repository.list_positions(db_path)[0]
    cash = repository.get_cash_balance(db_path)
    assert cash + pos.quantity * pos.avg_cost == pytest.approx(10000.0, abs=0.001)
