from abc import ABC, abstractmethod
from typing import Any

import httpx

from app.core.config import settings


class WhatsAppProvider(ABC):
    """Interfaz desacoplada para soportar Baileys (Parte 1) y Meta Cloud API a futuro."""

    @abstractmethod
    async def start_session(self, tenant_slug: str) -> dict[str, Any]: ...

    @abstractmethod
    async def restart_session(self, tenant_slug: str) -> dict[str, Any]: ...

    @abstractmethod
    async def get_status(self, tenant_slug: str) -> dict[str, Any]: ...

    @abstractmethod
    async def list_sessions(self) -> list[dict[str, Any]]: ...

    @abstractmethod
    async def send_message(
        self,
        tenant_slug: str,
        to: str,
        text: str,
        image_url: str | None = None,
        simulate_typing: bool = True,
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def delete_session(self, tenant_slug: str) -> dict[str, Any]: ...


class BaileysGatewayProvider(WhatsAppProvider):
    """Implementacion por defecto conectada al microservicio wa-gateway (Parte 1)."""

    def __init__(self, base_url: str | None = None, api_key: str | None = None):
        self.base_url = (base_url or settings.WA_GATEWAY_URL).rstrip("/")
        self.headers = {"x-api-key": api_key or settings.INTERNAL_API_KEY}

    async def _request(self, method: str, path: str, json_body: dict | None = None) -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.request(
                method,
                f"{self.base_url}{path}",
                headers=self.headers,
                json=json_body,
            )
            if resp.status_code >= 400:
                detail = resp.text
                try:
                    detail = resp.json().get("error", detail)
                except Exception:
                    pass
                raise RuntimeError(f"wa-gateway error ({resp.status_code}): {detail}")
            return resp.json()

    async def start_session(self, tenant_slug: str) -> dict[str, Any]:
        return await self._request("POST", f"/sessions/{tenant_slug}/start")

    async def restart_session(self, tenant_slug: str) -> dict[str, Any]:
        return await self._request("POST", f"/sessions/{tenant_slug}/restart")

    async def get_status(self, tenant_slug: str) -> dict[str, Any]:
        return await self._request("GET", f"/sessions/{tenant_slug}/status")

    async def list_sessions(self) -> list[dict[str, Any]]:
        data = await self._request("GET", "/sessions")
        return data.get("sessions", [])

    async def send_message(
        self,
        tenant_slug: str,
        to: str,
        text: str,
        image_url: str | None = None,
        simulate_typing: bool = True,
    ) -> dict[str, Any]:
        return await self._request(
            "POST",
            f"/sessions/{tenant_slug}/send",
            json_body={
                "to": to,
                "text": text,
                "imageUrl": image_url,
                "simulateTyping": simulate_typing,
            },
        )

    async def delete_session(self, tenant_slug: str) -> dict[str, Any]:
        return await self._request("DELETE", f"/sessions/{tenant_slug}")


wa_provider: WhatsAppProvider = BaileysGatewayProvider()
