"""Shared trade error type (imports nothing from the app to avoid cycles)."""

from __future__ import annotations


class TradeError(Exception):
    def __init__(self, code: str, message: str, **extra: object) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.extra = extra

    def to_detail(self) -> dict:
        return {"code": self.code, "message": self.message, **self.extra}
