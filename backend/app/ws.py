"""Lightweight in-process pub/sub for real-time fan-out to WebSocket clients.

The Firebase compatibility shim on the frontend subscribes to topic streams that
match Firestore collection names. When the backend mutates an entity it calls
``broadcast(topic, payload)`` which fan-outs to every connected client.
"""
import asyncio
import json
from typing import Dict, Set, Any

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self):
        self._clients: Dict[WebSocket, Set[str]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        async with self._lock:
            self._clients[ws] = set()

    async def disconnect(self, ws: WebSocket):
        async with self._lock:
            self._clients.pop(ws, None)

    async def subscribe(self, ws: WebSocket, topic: str):
        async with self._lock:
            if ws in self._clients:
                self._clients[ws].add(topic)

    async def unsubscribe(self, ws: WebSocket, topic: str):
        async with self._lock:
            if ws in self._clients:
                self._clients[ws].discard(topic)

    async def broadcast(self, topic: str, event: str, data: Any):
        payload = json.dumps({"topic": topic, "event": event, "data": data})
        dead: list = []
        async with self._lock:
            targets = [ws for ws, topics in self._clients.items() if topic in topics or "*" in topics]
        for ws in targets:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._clients.pop(ws, None)


manager = ConnectionManager()


def broadcast(topic: str, event: str, data: Any):
    """Fire-and-forget broadcast helper for sync route handlers."""
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            asyncio.create_task(manager.broadcast(topic, event, data))
        else:
            loop.run_until_complete(manager.broadcast(topic, event, data))
    except RuntimeError:
        # No running loop yet (startup) — silently drop
        pass
