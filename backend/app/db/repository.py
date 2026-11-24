"""Read helpers for the FinAlly database."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from app.market import normalize_ticker

from .connection import connect
from .schema import DEFAULT_USER_ID


@dataclass(frozen=True)
class PositionRow:
    ticker: str
    quantity: float
    avg_cost: float


def list_watchlist(db_path: Path | str, *, user_id: str = DEFAULT_USER_ID) -> list[str]:
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, rowid",
            (user_id,),
        ).fetchall()
    return [r["ticker"] for r in rows]


def add_watchlist_ticker(
    db_path: Path | str, ticker: str, *, user_id: str = DEFAULT_USER_ID
) -> bool:
    """Insert a normalized ticker; return False if it was already present."""
    with connect(db_path) as conn:
        with conn:
            cursor = conn.execute(
                "INSERT OR IGNORE INTO watchlist (id, user_id, ticker, added_at) "
                "VALUES (?, ?, ?, ?)",
                (str(uuid4()), user_id, ticker, datetime.now(UTC).isoformat()),
            )
        return cursor.rowcount == 1


def remove_watchlist_ticker(
    db_path: Path | str, ticker: str, *, user_id: str = DEFAULT_USER_ID
) -> bool:
    """Delete a normalized ticker; return False if it was not present."""
    with connect(db_path) as conn:
        with conn:
            cursor = conn.execute(
                "DELETE FROM watchlist WHERE user_id = ? AND ticker = ?",
                (user_id, ticker),
            )
        return cursor.rowcount == 1


def tracked_tickers(db_path: Path | str, *, user_id: str = DEFAULT_USER_ID) -> list[str]:
    """Union of watchlist tickers and tickers with an open position."""
    watch = list_watchlist(db_path, user_id=user_id)
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? "
            "UNION SELECT ticker FROM positions WHERE user_id = ? AND quantity > 0",
            (user_id, user_id),
        ).fetchall()
    extra = sorted({r["ticker"] for r in rows} - set(watch))
    return watch + extra


def has_open_position(
    db_path: Path | str, ticker: str, *, user_id: str = DEFAULT_USER_ID
) -> bool:
    symbol = normalize_ticker(ticker)
    with connect(db_path) as conn:
        row = conn.execute(
            "SELECT 1 FROM positions WHERE user_id = ? AND ticker = ? AND quantity > 0",
            (user_id, symbol),
        ).fetchone()
    return row is not None


def get_cash_balance(db_path: Path | str, *, user_id: str = DEFAULT_USER_ID) -> float:
    with connect(db_path) as conn:
        row = conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
        ).fetchone()
    if row is None:
        raise LookupError(f"No profile for user {user_id!r}")
    return float(row["cash_balance"])


def list_positions(
    db_path: Path | str, *, user_id: str = DEFAULT_USER_ID
) -> list[PositionRow]:
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker, quantity, avg_cost FROM positions "
            "WHERE user_id = ? AND quantity > 0 ORDER BY ticker",
            (user_id,),
        ).fetchall()
    return [PositionRow(r["ticker"], float(r["quantity"]), float(r["avg_cost"])) for r in rows]
