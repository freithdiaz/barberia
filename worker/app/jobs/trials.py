import logging
from datetime import datetime, timedelta

from sqlalchemy import text

from app.config import settings
from app.db import AsyncSessionLocal, redis_client
from app.wa_client import wa_client

logger = logging.getLogger("worker.trials")


async def run_trial_checks_once() -> dict:
    """
    Monitorea los 3 meses de prueba gratuita:
    1. Avisa al dueno cuando faltan <= 7 dias (con reporte de citas agendadas).
    2. Aplica suspension suave (status='suspended') tras vencer + TRIAL_GRACE_DAYS dias de gracia.
    """
    now = datetime.now()
    warn_limit = now + timedelta(days=7)
    suspend_cutoff = now - timedelta(days=settings.TRIAL_GRACE_DAYS)

    warned = 0
    suspended = 0

    async with AsyncSessionLocal() as db:
        # 1. Tenants en trial proximos a vencer (<= 7 dias)
        warn_res = await db.execute(
            text(
                """
                SELECT
                    t.id, t.slug, t.name, t.whatsapp_phone, t.trial_ends_at,
                    t.monthly_price_cop, t.wa_status,
                    (SELECT COUNT(*) FROM appointments a WHERE a.tenant_id = t.id) AS total_appts,
                    (SELECT COALESCE(SUM(tx.total_cop), 0) FROM transactions tx WHERE tx.tenant_id = t.id) AS total_gmv
                FROM tenants t
                WHERE t.status = 'trial'
                  AND t.trial_ends_at IS NOT NULL
                  AND t.trial_ends_at > :now
                  AND t.trial_ends_at <= :warn_limit
                """
            ),
            {"now": now, "warn_limit": warn_limit},
        )
        for t in warn_res.mappings().all():
            dedup_key = f"worker:trial_warn7:{t['id']}"
            if not await redis_client.set(dedup_key, "1", nx=True, ex=10 * 24 * 3600):
                continue

            days_left = max(1, (t["trial_ends_at"] - now).days)
            gmv_str = f"${int(t['total_gmv'] or 0):,.0f}".replace(",", ".")
            price_str = f"${int(t['monthly_price_cop'] or 0):,.0f}".replace(",", ".")

            logger.info(
                "[TRIAL AVISO] tenant=%s vence en %sd (citas=%s, gmv=%s)",
                t["slug"],
                days_left,
                t["total_appts"],
                gmv_str,
            )

            if t["wa_status"] == "open" and t["whatsapp_phone"]:
                msg = (
                    f"📊 *Resumen de tu prueba gratuita — {t['name']}*\n\n"
                    f"Te quedan *{days_left} día(s)* de tus 3 meses gratis.\n"
                    f"• Citas gestionadas: *{t['total_appts']}*\n"
                    f"• Volumen registrado: *{gmv_str} COP*\n\n"
                    f"Para continuar sin interrupciones con tu plan mensual (*{price_str} COP/mes*), "
                    "contáctanos para activar tu suscripción."
                )
                try:
                    await wa_client.send_message(t["slug"], t["whatsapp_phone"], msg)
                except Exception as exc:
                    logger.warning("[TRIAL WA WARN ERROR] tenant=%s: %s", t["slug"], exc)
            warned += 1

        # 2. Suspension suave tras dias de gracia
        susp_res = await db.execute(
            text(
                """
                UPDATE tenants
                SET status = 'suspended'
                WHERE status = 'trial'
                  AND trial_ends_at IS NOT NULL
                  AND trial_ends_at < :cutoff
                """
            ),
            {"cutoff": suspend_cutoff},
        )
        suspended = susp_res.rowcount or 0
        if suspended > 0:
            await db.commit()
            logger.warning("[TRIAL SUSPENSION] %s barberia(s) pasaron a status='suspended' por mora.", suspended)

    return {"warned": warned, "suspended": suspended}
