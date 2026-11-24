"""SQLite connection helper and lazy initialization."""

from __future__ import annotations

import logging
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

from .schema import DEFAULT_CASH, DEFAULT_USER_ID, DEFAULT_WATCHLIST, SCHEMA_SQL

logger = logging.getLogger(__name__)


@contextmanager
def connect(db_path: Path | str) -> Iterator[sqlite3.Connection]:
    """Open a connection with Row factory; always closes on exit."""
    conn = sqlite3.connect(str(db_path), timeout=5, check_same_thread=False)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=5000")
        yield conn
    finally:
        conn.close()


def init_db(db_path: Path | str) -> None:
    """Create the schema and seed defaults. Safe to call repeatedly.

    Seeding is keyed on the profile row being newly inserted, so a ticker the
    user removed is never resurrected.
    """
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    seeded = False
    with connect(db_path) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(SCHEMA_SQL)
        base = datetime.now(UTC)
        with conn:
            cursor = conn.execute(
                "INSERT OR IGNORE INTO users_profile (id, cash_balance, created_at) "
                "VALUES (?, ?, ?)",
                (DEFAULT_USER_ID, DEFAULT_CASH, base.isoformat()),
            )
            if cursor.rowcount == 1:
                seeded = True
                conn.executemany(
                    "INSERT INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
                    [
                        (
                            str(uuid4()),
                            DEFAULT_USER_ID,
                            ticker,
                            (base + timedelta(microseconds=i)).isoformat(),
                        )
                        for i, ticker in enumerate(DEFAULT_WATCHLIST)
                    ],
                )
    logger.info("Initialized database at %s (seeded=%s)", db_path, seeded)
