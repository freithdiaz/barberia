import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import text

from app.db import AsyncSessionLocal
from app.wa_client import wa_client

logger = logging.getLogger("worker.reminders")


async def run_reminders_once() -> int:
    """Envia recordatorios anti-plantones ~2 horas antes de la cita."""
    now = datetime.now()
    window_start = now + timedelta(minutes=100)  # 1h 40m
    window_end = now + timedelta(minutes=140)    # 2h 20m

    async with AsyncSessionLocal() as db:
        res = await db.execute(
            text(
                """
                SELECT
                    a.id AS appointment_id,
                    a.scheduled_at,
                    t.slug AS tenant_slug,
                    t.name AS tenant_name,
                    t.address AS tenant_address,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    u.name AS barber_name,
                    s.name AS service_name
                FROM appointments a
                JOIN tenants t ON t.id = a.tenant_id
                JOIN customers c ON c.id = a.customer_id
                JOIN users u ON u.id = a.barber_id
                LEFT JOIN services s ON s.id = a.service_id
                WHERE a.status IN ('pending', 'confirmed')
                  AND a.reminder_sent = 0
                  AND a.scheduled_at BETWEEN :w_start AND :w_end
                  AND t.wa_status = 'open'
                  AND (t.status = 'active' OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at >= NOW())))
                LIMIT 30
                """
            ),
            {"w_start": window_start, "w_end": window_end},
        )
        rows = res.mappings().all()

        sent_count = 0
        for r in rows:
            hora_str = r["scheduled_at"].strftime("%I:%M %p")
            srv_str = r["service_name"] or "tu servicio"
            addr_line = f"\n📍 {r['tenant_address']}" if r["tenant_address"] else ""

            msg = (
                f"⏰ *Recordatorio de cita — {r['tenant_name']}*\n\n"
                f"{{Hola|Qué más}} *{r['customer_name']}*! Te recordamos tu cita hoy a las *{hora_str}* "
                f"con *{r['barber_name']}* ({srv_str}).{addr_line}\n\n"
                "Por favor responde *CONFIRMO* para asegurar tu silla, o escribe *menu* si necesitas reagendar."
            )
            try:
                await wa_client.send_message(r["tenant_slug"], r["customer_phone"], msg)
                await db.execute(
                    text("UPDATE appointments SET reminder_sent = 1 WHERE id = :id"),
                    {"id": r["appointment_id"]},
                )
                await db.commit()
                sent_count += 1
                logger.info(
                    "[RECORDATORIO OK] tenant=%s appt=%s -> %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    r["customer_phone"],
                )
                await asyncio.sleep(3)
            except Exception as exc:
                logger.error(
                    "[RECORDATORIO ERROR] tenant=%s appt=%s: %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    exc,
                )

        return sent_count
