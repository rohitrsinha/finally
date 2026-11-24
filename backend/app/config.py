"""Application configuration read from environment variables."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

# Local-dev default only; Docker sets DB_PATH and STATIC_DIR explicitly.
_REPO_ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class AppConfig:
    """Paths used by the app."""

    db_path: Path
    static_dir: Path

    @classmethod
    def from_env(cls) -> AppConfig:
        db = os.environ.get("DB_PATH", "").strip()
        static = os.environ.get("STATIC_DIR", "").strip()
        return cls(
            db_path=Path(db) if db else _REPO_ROOT / "db" / "finally.db",
            static_dir=Path(static) if static else _REPO_ROOT / "frontend" / "out",
        )
