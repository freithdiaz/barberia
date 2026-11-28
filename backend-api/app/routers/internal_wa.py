import logging
from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, status
from sqlalchemy import select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.redis_client import redis_client
from app.core.security import is_tenant_operational
from app.models.models import Tenant
from app.schemas.schemas import WaWebhookPayload
from app.services.bot_engine import handle_incoming_message

logger = logging.getLogger("internal_wa")
router = APIRouter(prefix="/internal", tags=["Internal WhatsApp Webhook"])


async def _process_incoming_bot_message(payload: WaWebhookPayload) -> None:
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(Tenant).where(Tenant.slug == payload.tenantId))
        tenant = res.scalar_one_or_none()
        if not tenant:
            logger.warning("Webhook recibido para tenant desconocido: %s", payload.tenantId)
            return

        if not is_tenant_operational(tenant):
            logger.info("Tenant %s suspendido o trial vencido; ignorando bot.", tenant.slug)
            return

        try:
            await handle_incoming_message(
                db=db,
                tenant=tenant,
                from_phone=payload.from_ or "",
                push_name=payload.pushName or "",
                text=payload.text or "",
                reply_jid=payload.replyJid,
            )
        except Exception as exc:
            logger.exception("Error procesando mensaje bot tenant=%s: %s", tenant.slug, exc)


async def _sync_session_event(payload: WaWebhookPayload) -> None:
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(Tenant).where(Tenant.slug == payload.tenantId))
        tenant = res.scalar_one_or_none()
        if not tenant:
            return

        if payload.event == "session.open":
            tenant.wa_status = "open"
            tenant.wa_connected_phone = payload.phone
        elif payload.event == "qr.updated":
            tenant.wa_status = "qr_ready"
        elif payload.event == "session.closed":
            tenant.wa_status = "reconnecting"
        elif payload.event == "session.logged_out":
            tenant.wa_status = "logged_out"
            tenant.wa_connected_phone = None
        elif payload.event == "session.error":
            tenant.wa_status = "error"

        await db.commit()


@router.post("/wa-webhook")
async def wa_webhook(
    payload: WaWebhookPayload,
    background_tasks: BackgroundTasks,
    x_api_key: str | None = Header(default=None),
):
    if x_api_key != settings.INTERNAL_API_KEY:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid x-api-key")

    if payload.event == "message.received":
        # Idempotencia en Redis DB 1 para evitar respuestas duplicadas
        if payload.messageId:
            dedup_key = f"wa:dedup:{payload.messageId}"
            inserted = await redis_client.set(dedup_key, "1", nx=True, ex=86400)
            if not inserted:
                return {"ok": True, "deduplicated": True}

        background_tasks.add_task(_process_incoming_bot_message, payload)
        return {"ok": True, "queued": True}

    if payload.event in {"qr.updated", "session.open", "session.closed", "session.logged_out", "session.error"}:
        background_tasks.add_task(_sync_session_event, payload)
        return {"ok": True, "synced": True}

    return {"ok": True, "ignored": payload.event}
