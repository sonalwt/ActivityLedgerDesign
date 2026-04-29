import json
from typing import Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query

from .. import auth as auth_lib
from ..database import SessionLocal
from .. import models
from ..ws import manager

router = APIRouter()


def _validate_token(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    try:
        payload = auth_lib.decode_token(token)
        return payload.get("sub")
    except Exception:
        return None


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, token: Optional[str] = Query(None)):
    uid = _validate_token(token)
    if not uid:
        await ws.close(code=4401)
        return
    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.id == uid).first()
        if not user:
            await ws.close(code=4401)
            return
    finally:
        db.close()
    await manager.connect(ws)
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            action = msg.get("action")
            topic = msg.get("topic")
            if not topic:
                continue
            if action == "subscribe":
                await manager.subscribe(ws, topic)
            elif action == "unsubscribe":
                await manager.unsubscribe(ws, topic)
    except WebSocketDisconnect:
        await manager.disconnect(ws)
    except Exception:
        await manager.disconnect(ws)
