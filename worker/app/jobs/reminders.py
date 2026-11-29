import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import text

from app.db import AsyncSessionLocal
from app.wa_client import wa_client

logger = logging.getLogger("worker.reminders")

_schema_checked = False


async def _ensure_reminder_columns(db) -> None:
    global _schema_checked
    if _schema_checked:
        return
    try:
        await db.execute(
            text(
                "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_10m_sent TINYINT(1) NOT NULL DEFAULT 0"
            )
        )
        await db.commit()
        _schema_checked = True
    except Exception as exc:
        logger.warning("No se pudo verificar columna reminder_10m_sent: %s", exc)


async def run_reminders_once() -> int:
    """
    Envia dos recordatorios automaticos por WhatsApp:
    1) ~3 horas antes (solo para citas agendadas con >=4h de anticipacion o el dia anterior)
       para que el cliente pueda confirmar o reagendar a tiempo.
    2) ~10 minutos antes de la cita para recordar la llegada.
    """
    now = datetime.now()
    total_sent = 0

    async with AsyncSessionLocal() as db:
        await _ensure_reminder_columns(db)

        # --- 1. RECORDATORIO 3 HORAS ANTES (confirmar o reagendar) ---
        w3_start = now + timedelta(minutes=165)  # 2h 45m
        w3_end = now + timedelta(minutes=195)    # 3h 15m

        res_3h = await db.execute(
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
                    c.wa_lid AS customer_wa_lid,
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
                  AND a.created_at <= DATE_SUB(a.scheduled_at, INTERVAL 4 HOUR)
                  AND t.wa_status = 'open'
                  AND (t.status = 'active' OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at >= NOW())))
                LIMIT 30
                """
            ),
            {"w_start": w3_start, "w_end": w3_end},
        )
        rows_3h = res_3h.mappings().all()

        for r in rows_3h:
            hora_str = r["scheduled_at"].strftime("%I:%M %p")
            srv_str = r["service_name"] or "tu servicio"
            addr_line = f"\n📍 {r['tenant_address']}" if r["tenant_address"] else ""

            msg = (
                f"⏰ *Recordatorio de cita (en 3 horas) — {r['tenant_name']}*\n\n"
                f"{{Hola|Qué más}} *{r['customer_name']}*! Te recordamos tu cita hoy a las *{hora_str}* "
                f"con *{r['barber_name']}* ({srv_str}).{addr_line}\n\n"
                "Responde *CONFIRMO* para asegurar tu silla, o escribe *5* si necesitas cancelar o reagendar a tiempo."
            )
            try:
                target = r["customer_wa_lid"] or r["customer_phone"]
                await wa_client.send_message(r["tenant_slug"], target, msg)
                await db.execute(
                    text("UPDATE appointments SET reminder_sent = 1 WHERE id = :id"),
                    {"id": r["appointment_id"]},
                )
                await db.commit()
                total_sent += 1
                logger.info(
                    "[RECORDATORIO 3H OK] tenant=%s appt=%s -> %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    r["customer_phone"],
                )
                await asyncio.sleep(3)
            except Exception as exc:
                logger.error(
                    "[RECORDATORIO 3H ERROR] tenant=%s appt=%s: %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    exc,
                )

        # --- 2. RECORDATORIO 10 MINUTOS ANTES (aviso de llegada) ---
        w10_start = now + timedelta(minutes=5)
        w10_end = now + timedelta(minutes=13)

        res_10m = await db.execute(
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
                    c.wa_lid AS customer_wa_lid,
                    u.name AS barber_name,
                    s.name AS service_name
                FROM appointments a
                JOIN tenants t ON t.id = a.tenant_id
                JOIN customers c ON c.id = a.customer_id
                JOIN users u ON u.id = a.barber_id
                LEFT JOIN services s ON s.id = a.service_id
                WHERE a.status IN ('pending', 'confirmed')
                  AND a.reminder_10m_sent = 0
                  AND a.scheduled_at BETWEEN :w_start AND :w_end
                  AND a.created_at <= DATE_SUB(NOW(), INTERVAL 2 MINUTE)
                  AND t.wa_status = 'open'
                  AND (t.status = 'active' OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at >= NOW())))
                LIMIT 30
                """
            ),
            {"w_start": w10_start, "w_end": w10_end},
        )
        rows_10m = res_10m.mappings().all()

        for r in rows_10m:
            hora_str = r["scheduled_at"].strftime("%I:%M %p")
            srv_str = r["service_name"] or "tu servicio"
            addr_line = f"\n📍 {r['tenant_address']}" if r["tenant_address"] else ""

            msg = (
                f"💈 *¡Tu cita es en 10 minutos! — {r['tenant_name']}*\n\n"
                f"{{Hola|Qué más}} *{r['customer_name']}*! Te esperamos a las *{hora_str}* "
                f"con *{r['barber_name']}* ({srv_str}).{addr_line}\n\n"
                "¡Ya casi te toca silla!"
            )
            try:
                target = r["customer_wa_lid"] or r["customer_phone"]
                await wa_client.send_message(r["tenant_slug"], target, msg)
                await db.execute(
                    text("UPDATE appointments SET reminder_10m_sent = 1 WHERE id = :id"),
                    {"id": r["appointment_id"]},
                )
                await db.commit()
                total_sent += 1
                logger.info(
                    "[RECORDATORIO 10M OK] tenant=%s appt=%s -> %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    r["customer_phone"],
                )
                await asyncio.sleep(2)
            except Exception as exc:
                logger.error(
                    "[RECORDATORIO 10M ERROR] tenant=%s appt=%s: %s",
                    r["tenant_slug"],
                    r["appointment_id"],
                    exc,
                )

        return total_sent
