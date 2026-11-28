import asyncio
import json
import logging
import random
from datetime import date, datetime

from sqlalchemy import text

from app.config import settings
from app.db import AsyncSessionLocal, redis_client
from app.wa_client import wa_client

logger = logging.getLogger("worker.broadcasts")

QUEUE_KEY = "worker:queue:broadcasts"


async def _is_tenant_ready_for_wa(tenant_slug: str) -> bool:
    async with AsyncSessionLocal() as db:
        res = await db.execute(
            text(
                """
                SELECT status, trial_ends_at, wa_status
                FROM tenants
                WHERE slug = :slug
                LIMIT 1
                """
            ),
            {"slug": tenant_slug},
        )
        row = res.mappings().first()
        if not row:
            return False
        if row["wa_status"] != "open":
            return False
        if row["status"] == "active":
            return True
        if row["status"] == "trial":
            trial_end = row["trial_ends_at"]
            return trial_end is None or trial_end >= datetime.now()
        return False


async def _check_and_increment_daily_limit(tenant_slug: str) -> bool:
    today_key = f"worker:ratelimit:{tenant_slug}:{date.today().isoformat()}"
    count = await redis_client.incr(today_key)
    if count == 1:
        await redis_client.expire(today_key, 48 * 3600)
    return count <= settings.DAILY_BROADCAST_LIMIT_PER_TENANT


async def run_broadcast_consumer(stop_event: asyncio.Event) -> None:
    """Consume worker:queue:broadcasts con pausas aleatorias de 10-20s anti-bloqueo."""
    logger.info("Consumidor de difusiones iniciado (cola=%s)", QUEUE_KEY)

    while not stop_event.is_set():
        try:
            item = await redis_client.blpop(QUEUE_KEY, timeout=5)
            if not item:
                continue

            _, raw_job = item
            try:
                job = json.loads(raw_job)
            except json.JSONDecodeError:
                logger.warning("Trabajo invalido descartado: %s", raw_job[:120])
                continue

            tenant_slug = job.get("tenant_slug")
            to_phone = job.get("to")
            msg_text = job.get("text")
            image_url = job.get("image_url")

            if not tenant_slug or not to_phone or not msg_text:
                continue

            if not await _is_tenant_ready_for_wa(tenant_slug):
                logger.info(
                    "Omitiendo difusion para tenant=%s (no operativo o WA desconectado)",
                    tenant_slug,
                )
                continue

            if not await _check_and_increment_daily_limit(tenant_slug):
                logger.warning(
                    "Limite diario (%s) alcanzado para tenant=%s. Mensaje pospuesto.",
                    settings.DAILY_BROADCAST_LIMIT_PER_TENANT,
                    tenant_slug,
                )
                # No saturar: descartamos exceso diario para proteger la linea WA
                continue

            try:
                await wa_client.send_message(
                    tenant_slug=tenant_slug,
                    to=to_phone,
                    text=msg_text,
                    image_url=image_url,
                    simulate_typing=True,
                )
                logger.info("[DIFUSION OK] tenant=%s -> %s", tenant_slug, to_phone)
            except Exception as exc:
                logger.error("[DIFUSION ERROR] tenant=%s -> %s: %s", tenant_slug, to_phone, exc)

            # Pausa humana aleatoria entre mensajes (10-20s por defecto)
            delay = random.uniform(
                settings.BROADCAST_MIN_DELAY_SEC,
                max(settings.BROADCAST_MIN_DELAY_SEC, settings.BROADCAST_MAX_DELAY_SEC),
            )
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass

        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.exception("Error inesperado en consumidor de difusiones: %s", exc)
            await asyncio.sleep(5)
