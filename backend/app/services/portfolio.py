"""Portfolio valuation (read-only for Phase 1)."""

from __future__ import annotations

from pathlib import Path

from app.db import repository
from app.db.repository import PositionRow
from app.market import PriceCache


def value_portfolio(positions: list[PositionRow], cash: float, cache: PriceCache) -> dict:
    """Value positions against the price cache. Uncached tickers fall back to avg_cost."""
    items: list[dict] = []
    total_market = 0.0
    total_pnl = 0.0
    for pos in positions:
        cached = cache.get_price(pos.ticker)
        price = cached if cached is not None else pos.avg_cost
        market_value = pos.quantity * price
        pnl = pos.quantity * (price - pos.avg_cost)
        pct = (price - pos.avg_cost) / pos.avg_cost * 100 if pos.avg_cost > 0 else 0.0
        total_market += market_value
        total_pnl += pnl
        items.append(
            {
                "ticker": pos.ticker,
                "priced": cached is not None,
                "quantity": pos.quantity,
                "avg_cost": round(pos.avg_cost, 4),
                "current_price": round(price, 4),
                "market_value": round(market_value, 2),
                "unrealized_pnl": round(pnl, 2),
                "unrealized_pnl_percent": round(pct, 2),
            }
        )
    return {
        "cash_balance": round(cash, 2),
        "total_value": round(cash + total_market, 2),
        "total_unrealized_pnl": round(total_pnl, 2),
        "positions": items,
    }


def get_portfolio(db_path: Path, cache: PriceCache) -> dict:
    cash = repository.get_cash_balance(db_path)
    positions = repository.list_positions(db_path)
    return value_portfolio(positions, cash, cache)
