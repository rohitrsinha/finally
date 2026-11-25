"""Chat router: POST a message, read stored history."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.db import repository
from app.services.chat import ChatService

_MIN_LIMIT = 1
_MAX_LIMIT = 200


class ChatRequest(BaseModel):
    # Loose type so ChatService validation yields a uniform 400 body.
    message: Any = None


def create_chat_router(chat_service: ChatService, db_path: Path) -> APIRouter:
    router = APIRouter(prefix="/api/chat", tags=["chat"])

    @router.post("")
    async def chat(body: ChatRequest) -> dict:
        try:
            return await chat_service.handle(body.message)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "invalid_message",
                    "message": "Message must be 1-2000 characters",
                },
            ) from None

    @router.get("/history")
    def history(limit: int = 50) -> dict:
        n = min(max(limit, _MIN_LIMIT), _MAX_LIMIT)
        return {"messages": repository.list_chat_messages(db_path, n)}

    return router
