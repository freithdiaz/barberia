from collections import defaultdict
from typing import Any
from fastapi import WebSocket


class TenantWebSocketManager:
    """Gestiona conexiones WebSocket por barberia (fila virtual y estado en silla en vivo)."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, tenant_slug: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[tenant_slug].add(websocket)

    def disconnect(self, tenant_slug: str, websocket: WebSocket) -> None:
        conns = self._connections.get(tenant_slug)
        if conns:
            conns.discard(websocket)
            if not conns:
                self._connections.pop(tenant_slug, None)

    async def broadcast(self, tenant_slug: str, event: str, data: dict[str, Any]) -> None:
        conns = list(self._connections.get(tenant_slug, ()))
        if not conns:
            return
        payload = {"event": event, "tenant": tenant_slug, "data": data}
        stale: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(tenant_slug, ws)


ws_manager = TenantWebSocketManager()
