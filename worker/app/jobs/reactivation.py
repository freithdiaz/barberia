import json
import logging
from datetime import datetime, timedelta

from sqlalchemy import text

from app.config import settings
from app.db import AsyncSessionLocal, redis_client
from app.jobs.broadcasts import QUEUE_KEY

logger = logging.getLogger("worker.reactivation")


async def run_reactivation_once() -> int:
    """Detecta clientes con >= 18 dias sin visita y sin cita futura; los encola en broadcasts."""
    now = datetime.now()
    # Solo dispara reactivaciones en horario comercial (9:00 AM a 7:00 PM hora Colombia)
    if not (9 <= now.hour < 19):
        return 0

    cutoff = now - timedelta(days=settings.REACTIVATION_DAYS)

    async with AsyncSessionLocal() as db:
        res = await db.execute(
            text(
                """
                SELECT
                    c.id AS customer_id,
                    c.tenant_id,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    t.slug AS tenant_slug,
                    t.name AS tenant_name,
                    u.name AS favorite_barber_name
                FROM customers c
                JOIN tenants t ON t.id = c.tenant_id
                LEFT JOIN users u ON u.id = c.favorite_barber_id
                WHERE c.last_visit_at IS NOT NULL
                  AND c.last_visit_at <= :cutoff
                  AND t.wa_status = 'open'
                  AND (t.status = 'active' OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at >= NOW())))
                  AND NOT EXISTS (
                      SELECT 1 FROM appointments a
                      WHERE a.customer_id = c.id
                        AND a.status IN ('pending', 'confirmed', 'in_queue')
                        AND a.scheduled_at >= NOW()
                  )
                LIMIT 40
                """
            ),
            {"cutoff": cutoff},
        )
        rows = res.mappings().all()

    queued = 0
    for r in rows:
        # Evita reenviar al mismo cliente durante 25 dias
        dedup_key = f"worker:reactivated:{r['tenant_id']}:{r['customer_id']}"
        acquired = await redis_client.set(dedup_key, "1", nx=True, ex=25 * 24 * 3600)
        if not acquired:
            continue

        barber_mention = (
            f" con *{r['favorite_barber_name']}*" if r["favorite_barber_name"] else ""
        )
        pwa_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/b/{r['tenant_slug']}"

        msg = (
            f"{{Hola|Qué más}} *{r['customer_name']}*! 💈 Ya pasaron casi 3 semanas desde tu último corte "
            f"en *{r['tenant_name']}*.\n\n"
            f"¿Te apartamos espacio{barber_mention} para esta semana? "
            f"Responde *1* aquí mismo o elige tu hora en:\n{pwa_url}"
        )

        job = {
            "tenant_slug": r["tenant_slug"],
            "to": r["customer_phone"],
            "customer_name": r["customer_name"],
            "text": msg,
            "image_url": None,
        }
        await redis_client.rpush(QUEUE_KEY, json.dumps(job))
        queued += 1

    if queued:
        logger.info("[REACTIVACION] Encolados %s clientes para retoque (>= %s dias)", queued, settings.REACTIVATION_DAYS)
    return queued
