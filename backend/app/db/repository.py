"""Read and write helpers for the FinAlly database."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import ROUND_DOWN, ROUND_UP, Decimal
from pathlib import Path
from uuid import uuid4

from app.market import normalize_ticker
from app.services.trade_errors import TradeError

from .connection import connect
from .schema import DEFAULT_USER_ID

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PositionRow:
    ticker: str
    quantity: float
    avg_cost: float


@dataclass(frozen=True)
class SnapshotRow:
    time: float
    total_value: float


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


def is_watched(db_path: Path | str, ticker: str, *, user_id: str = DEFAULT_USER_ID) -> bool:
    with connect(db_path) as conn:
        row = conn.execute(
            "SELECT 1 FROM watchlist WHERE user_id = ? AND ticker = ?", (user_id, ticker)
        ).fetchone()
    return row is not None


_Q4 = Decimal("0.0001")
_CENT = Decimal("0.01")
# Smallest accepted trade value. Anything below would round to zero cash movement while still
# moving shares (CR-01), so it is rejected before any write.
MIN_TRADE_VALUE = Decimal("0.01")
_AVG = Decimal("0.000001")


def apply_trade(
    db_path: Path | str,
    *,
    ticker: str,
    side: str,
    quantity: Decimal,
    price: Decimal,
    user_id: str = DEFAULT_USER_ID,
) -> dict:
    """Atomically apply a trade (position, cash, trades row) in one write transaction."""
    now = datetime.now(UTC).isoformat(timespec="microseconds")
    trade_id = str(uuid4())
    with connect(db_path) as conn:
        conn.isolation_level = None  # we own BEGIN/COMMIT
        conn.execute("BEGIN IMMEDIATE")
        try:
            cash = Decimal(
                repr(
                    conn.execute(
                        "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
                    ).fetchone()["cash_balance"]
                )
            )
            row = conn.execute(
                "SELECT id, quantity, avg_cost FROM positions WHERE user_id = ? AND ticker = ?",
                (user_id, ticker),
            ).fetchone()
            held = Decimal(repr(row["quantity"])).quantize(_Q4) if row else Decimal(0)
            avg = Decimal(repr(row["avg_cost"])) if row else Decimal(0)
            raw = quantity * price
            # Full close of a dust position is exempt so no sub-cent shares are stranded (D-02);
            # it cannot create money because sells round down and the shares leave the account.
            if raw < MIN_TRADE_VALUE and not (side == "sell" and quantity == held):
                raise TradeError(
                    "trade_too_small", "Trade value must be at least $0.01", min_value=0.01
                )
            # Round against the user so a trade can never create money.
            total = raw.quantize(_CENT, ROUND_UP if side == "buy" else ROUND_DOWN)
            if side == "buy":
                if total > cash:
                    raise TradeError(
                        "insufficient_cash",
                        f"Not enough cash to buy {quantity.normalize():f} {ticker}",
                        available_cash=float(cash),
                    )
                new_qty = held + quantity
                new_avg = (held * avg + total) / new_qty
                new_cash = cash - total
            else:
                if quantity > held:
                    raise TradeError(
                        "insufficient_shares",
                        f"Not enough shares of {ticker} to sell",
                        held_quantity=float(held),
                    )
                new_qty, new_avg, new_cash = held - quantity, avg, cash + total
            avg_f = float(new_avg.quantize(_AVG))
            if new_qty == 0:
                conn.execute(
                    "DELETE FROM positions WHERE user_id = ? AND ticker = ?", (user_id, ticker)
                )
            elif row:
                conn.execute(
                    "UPDATE positions SET quantity = ?, avg_cost = ?, updated_at = ? WHERE id = ?",
                    (float(new_qty), avg_f, now, row["id"]),
                )
            else:
                conn.execute(
                    "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (str(uuid4()), user_id, ticker, float(new_qty), avg_f, now),
                )
            conn.execute(
                "UPDATE users_profile SET cash_balance = ? WHERE id = ?",
                (float(new_cash), user_id),
            )
            conn.execute(
                "INSERT INTO trades (id, user_id, ticker, side, quantity, price, executed_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (trade_id, user_id, ticker, side, float(quantity), float(price), now),
            )
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    return {
        "id": trade_id,
        "ticker": ticker,
        "side": side,
        "quantity": float(quantity),
        "price": float(price),
        "total": float(total),
        "executed_at": now,
    }


def insert_snapshot(
    db_path: Path | str,
    total_value: float,
    *,
    user_id: str = DEFAULT_USER_ID,
    recorded_at: str | None = None,
) -> None:
    stamp = recorded_at or datetime.now(UTC).isoformat(timespec="microseconds")
    with connect(db_path) as conn:
        with conn:
            conn.execute(
                "INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at) "
                "VALUES (?, ?, ?, ?)",
                (str(uuid4()), user_id, float(total_value), stamp),
            )


def list_snapshots(
    db_path: Path | str, *, user_id: str = DEFAULT_USER_ID
) -> list[SnapshotRow]:
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT total_value, recorded_at FROM portfolio_snapshots "
            "WHERE user_id = ? ORDER BY recorded_at, rowid",
            (user_id,),
        ).fetchall()
    return [
        SnapshotRow(datetime.fromisoformat(r["recorded_at"]).timestamp(), float(r["total_value"]))
        for r in rows
    ]


def insert_chat_message(
    db_path: Path | str,
    role: str,
    content: str,
    actions: list[dict] | None = None,
    *,
    created_at: str | None = None,
    user_id: str = DEFAULT_USER_ID,
) -> dict:
    """Persist a chat message; empty or missing actions are stored as NULL."""
    if role not in ("user", "assistant"):
        raise ValueError(f"Invalid chat role: {role!r}")
    stamp = created_at or datetime.now(UTC).isoformat(timespec="microseconds")
    message_id = str(uuid4())
    acts = list(actions) if actions else []
    with connect(db_path) as conn:
        with conn:
            conn.execute(
                "INSERT INTO chat_messages (id, user_id, role, content, actions, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (message_id, user_id, role, content, json.dumps(acts) if acts else None, stamp),
            )
    return {
        "id": message_id,
        "role": role,
        "content": content,
        "actions": acts,
        "created_at": stamp,
    }


def _load_actions(raw: str | None, message_id: str) -> list[dict]:
    if raw is None:
        return []
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        logger.warning("Chat message %s has invalid actions JSON; ignoring", message_id)
        return []
    if not isinstance(value, list):
        logger.warning("Chat message %s actions is not a list; ignoring", message_id)
        return []
    return value


def list_chat_messages(
    db_path: Path | str, limit: int = 50, *, user_id: str = DEFAULT_USER_ID
) -> list[dict]:
    """Return the newest ``limit`` messages, oldest first."""
    if limit <= 0:
        return []
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT id, role, content, actions, created_at FROM chat_messages "
            "WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
            (user_id, limit),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "role": r["role"],
            "content": r["content"],
            "actions": _load_actions(r["actions"], r["id"]),
            "created_at": r["created_at"],
        }
        for r in reversed(rows)
    ]
