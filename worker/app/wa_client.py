import logging
import random
import re
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger("worker.wa_client")

_SPINTAX_RE = re.compile(r"\{([^{}]+)\}")


def render_spintax(text: str) -> str:
    """Resuelve variaciones simples tipo '{Hola|Que mas} Carlos' para mensajes mas naturales."""
    def _pick(match: re.Match) -> str:
        options = [opt.strip() for opt in match.group(1).split("|") if opt.strip()]
        return random.choice(options) if options else match.group(0)

    # Solo aplica spintax cuando contiene '|' para no tocar placeholders normales
    parts = text
    while True:
        replaced = _SPINTAX_RE.sub(
            lambda m: _pick(m) if "|" in m.group(1) else m.group(0),
            parts,
        )
        if replaced == parts:
            break
        parts = replaced
    return parts


class WaGatewayClient:
    def __init__(self) -> None:
        self.base_url = settings.WA_GATEWAY_URL.rstrip("/")
        self.headers = {"x-api-key": settings.INTERNAL_API_KEY}

    async def send_message(
        self,
        tenant_slug: str,
        to: str,
        text: str,
        image_url: str | None = None,
        simulate_typing: bool = True,
    ) -> dict[str, Any]:
        final_text = render_spintax(text)
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{self.base_url}/sessions/{tenant_slug}/send",
                headers=self.headers,
                json={
                    "to": to,
                    "text": final_text,
                    "imageUrl": image_url,
                    "simulateTyping": simulate_typing,
                },
            )
            if resp.status_code >= 400:
                detail = resp.text
                try:
                    detail = resp.json().get("error", detail)
                except Exception:
                    pass
                raise RuntimeError(f"wa-gateway HTTP {resp.status_code}: {detail}")
            return resp.json()


wa_client = WaGatewayClient()
