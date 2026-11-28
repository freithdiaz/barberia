import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import text

from app.db import AsyncSessionLocal
from app.wa_client import wa_client

logger = logging.getLogger("worker.surveys")


async def run_surveys_once() -> int:
    """Envia encuesta post-corte + progreso de sellos + enlace a Google Maps ~1h despues del cobro."""
    now = datetime.now()
    # Usa la marca de tiempo de la transaccion (momento exacto del cierre de la cita)
    completed_from = now - timedelta(hours=4)
    completed_to = now - timedelta(minutes=45)

    async with AsyncSessionLocal() as db:
        res = await db.execute(
            text(
                """
                SELECT
                    a.id AS appointment_id,
                    t.slug AS tenant_slug,
                    t.name AS tenant_name,
                    t.google_maps_url,
                    t.loyalty_target_cuts,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    c.loyalty_stamps,
                    u.name AS barber_name
                FROM appointments a
                JOIN transactions tx ON tx.appointment_id = a.id
                JOIN tenants t ON t.id = a.tenant_id
                JOIN customers c ON c.id = a.customer_id
                JOIN users u ON u.id = a.barber_id
                WHERE a.status = 'completed'
                  AND a.survey_sent = 0
                  AND tx.created_at BETWEEN :c_from AND :c_to
                  AND t.wa_status = 'open'
                  AND (t.status = 'active' OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at >= NOW())))
                LIMIT 25
                """
            ),
            {"c_from": completed_from, "c_to": completed_to},
        )
        rows = res.mappings().all()

        sent_count = 0
        for r in rows:
            stamps = int(r["loyalty_stamps"] or 0)
            target = int(r["loyalty_target_cuts"] or 8)
            remaining = max(0, target - (stamps % target if stamps % target != 0 else target))
            loyalty_line = (
                f"⭐ Ya acumulaste *{stamps} sello(s)*! "
                + (
                    "¡Completaste tu tarjeta de fidelidad!"
                    if stamps > 0 and stamps % target == 0
                    else f"Te faltan *{remaining}* para tu beneficio."
                )
            )

            maps_block = ""
            if r["google_maps_url"]:
                maps_block = (
                    "\n\nSi te gustó cómo quedaste con "
                    f"*{r['barber_name']}*, nos ayudas muchísimo dejándonos 5 estrellas aquí:\n"
                    f"👉 {r['google_maps_url']}"
                )

            msg = (
                f"{{Hola|Qué más}} *{r['customer_name']}*! Gracias por visitarnos en *{r['tenant_name']}* 💈\n"
                f"{loyalty_line}{maps_block}\n\n"
                "Si algo se puede mejorar, respóndenos por este mismo chat. ¡Nos vemos en el próximo retoque!"
            )

            try:
                await wa_client.send_message(r["tenant_slug"], r["customer_phone"], msg)
                await db.execute(
                    text("UPDATE appointments SET survey_sent = 1 WHERE id = :id"),
                    {"id": r["appointment_id"]},
                )
                await db.commit()
                sent_count += 1
                logger.info(
                    "[ENCUESTA OK] tenant=%s appt=%s -> %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    r["customer_phone"],
                )
                await asyncio.sleep(4)
            except Exception as exc:
                logger.error(
                    "[ENCUESTA ERROR] tenant=%s appt=%s: %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    exc,
                )

        return sent_count
