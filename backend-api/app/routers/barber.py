from datetime import date, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user, get_user_tenant, require_roles
from app.models.models import Appointment, Customer, ScheduleBlock, Service, Tenant, User
from app.schemas.schemas import (
    BarberBusyToggle,
    BarberScheduleUpdate,
    CompleteAppointmentRequest,
    ScheduleBlockCreate,
)
from app.services.booking_service import complete_appointment_with_pos
from app.services.upload_service import save_image_as_webp
from app.services.whatsapp_adapter import wa_provider
from app.services.ws_manager import ws_manager


async def _send_wa_safe(tenant_slug: str, target: str, text: str) -> None:
    try:
        await wa_provider.send_message(tenant_slug, target, text)
    except Exception:
        pass

router = APIRouter(
    prefix="/api/barber",
    tags=["Barber / Operacion Diaria"],
    dependencies=[Depends(require_roles("barber", "owner"))],
)


@router.get("/agenda")
async def get_my_agenda(
    target_date: date | None = Query(default=None),
    all_shop: bool = Query(default=False, description="Solo owners pueden ver la agenda de toda la barberia"),
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    day = target_date or date.today()
    start = datetime.combine(day, datetime.min.time())
    end = datetime.combine(day, datetime.max.time())

    stmt = (
        select(Appointment, Customer, Service, User)
        .join(Customer, Customer.id == Appointment.customer_id)
        .join(Service, Service.id == Appointment.service_id, isouter=True)
        .join(User, User.id == Appointment.barber_id)
        .where(
            Appointment.tenant_id == tenant.id,
            Appointment.scheduled_at >= start,
            Appointment.scheduled_at <= end,
        )
        .order_by(Appointment.scheduled_at.asc())
    )

    if not (all_shop and current_user.role == "owner"):
        stmt = stmt.where(Appointment.barber_id == current_user.id)

    res = await db.execute(stmt)
    items = []
    for appt, cust, srv, barber in res.all():
        items.append(
            {
                "id": appt.id,
                "scheduled_at": appt.scheduled_at.isoformat(),
                "duration_min": appt.duration_min,
                "price_cop": appt.price_cop,
                "source": appt.source,
                "status": appt.status,
                "notes": appt.notes,
                "barber": {"id": barber.id, "name": barber.name},
                "service": {"id": srv.id, "name": srv.name} if srv else None,
                "customer": {
                    "id": cust.id,
                    "name": cust.name,
                    "phone": cust.phone,
                    "loyalty_stamps": cust.loyalty_stamps,
                    "no_show_count": cust.no_show_count,
                    "style_notes": cust.style_notes,
                    "last_cut_photo_url": cust.last_cut_photo_url,
                },
            }
        )
    return {"date": day.isoformat(), "appointments": items}


@router.patch("/busy")
async def toggle_busy_mode(
    payload: BarberBusyToggle,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    current_user.is_busy = payload.is_busy
    if payload.busy_message is not None:
        current_user.busy_message = payload.busy_message
    await db.commit()

    await ws_manager.broadcast(
        tenant.slug,
        "barber.busy_changed",
        {
            "barber_id": current_user.id,
            "barber_name": current_user.name,
            "is_busy": current_user.is_busy,
            "busy_message": current_user.busy_message,
        },
    )
    return {
        "ok": True,
        "barber_id": current_user.id,
        "is_busy": current_user.is_busy,
        "busy_message": current_user.busy_message,
    }


@router.post("/blocks", status_code=201)
async def create_quick_block(
    payload: ScheduleBlockCreate,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    if payload.end_at <= payload.start_at:
        raise HTTPException(status_code=400, detail="La hora de fin debe ser mayor a la hora de inicio")
    block = ScheduleBlock(
        tenant_id=tenant.id,
        barber_id=current_user.id,
        start_at=payload.start_at.replace(tzinfo=None),
        end_at=payload.end_at.replace(tzinfo=None),
        reason=payload.reason,
    )
    db.add(block)
    await db.commit()
    await db.refresh(block)
    return {
        "id": block.id,
        "start_at": block.start_at.isoformat(),
        "end_at": block.end_at.isoformat(),
        "reason": block.reason,
    }


@router.post("/appointments/{appointment_id}/complete")
async def complete_appointment(
    appointment_id: int,
    payload: CompleteAppointmentRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    appt = (
        await db.execute(
            select(Appointment).where(
                Appointment.id == appointment_id,
                Appointment.tenant_id == tenant.id,
            )
        )
    ).scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=404, detail="Cita no encontrada")

    if current_user.role != "owner" and appt.barber_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo puedes cerrar tus propias citas")

    barber = (await db.execute(select(User).where(User.id == appt.barber_id))).scalar_one()
    tx = await complete_appointment_with_pos(db, tenant, appt, barber, payload)

    await ws_manager.broadcast(
        tenant.slug,
        "appointment.completed",
        {"appointment_id": appt.id, "barber_id": barber.id, "total_cop": tx.total_cop},
    )

    # Enviar enlace inmediato por WhatsApp para que el cliente califique el servicio (1 a 5 estrellas)
    if tenant.wa_status == "open":
        cust = (await db.execute(select(Customer).where(Customer.id == appt.customer_id))).scalar_one_or_none()
        if cust:
            rate_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/b/{tenant.slug}?rate={appt.id}"
            wa_target = cust.wa_lid or cust.phone
            msg = (
                f"💈 *¡Gracias por visitarnos en {tenant.name}, {cust.name}!*\n\n"
                f"Tu servicio con *{barber.name}* ha finalizado. "
                f"⭐ ¿Cómo nos fue? Califícanos con estrellas en 5 segundos aquí:\n{rate_url}"
            )
            background_tasks.add_task(_send_wa_safe, tenant.slug, wa_target, msg)

    return {
        "ok": True,
        "transaction_id": tx.id,
        "total_cop": tx.total_cop,
        "barber_commission_cop": tx.barber_commission_cop,
        "shop_amount_cop": tx.shop_amount_cop,
        "payment_method": tx.payment_method,
    }


@router.post("/appointments/{appointment_id}/no-show")
async def mark_no_show(
    appointment_id: int,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    appt = (
        await db.execute(
            select(Appointment).where(
                Appointment.id == appointment_id,
                Appointment.tenant_id == tenant.id,
            )
        )
    ).scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=404, detail="Cita no encontrada")
    if current_user.role != "owner" and appt.barber_id != current_user.id:
        raise HTTPException(status_code=403, detail="No autorizado")

    appt.status = "no_show"
    cust = (await db.execute(select(Customer).where(Customer.id == appt.customer_id))).scalar_one_or_none()
    if cust:
        cust.no_show_count += 1
    await db.commit()

    return {
        "ok": True,
        "appointment_id": appt.id,
        "customer_no_show_count": cust.no_show_count if cust else 0,
    }


@router.post("/upload")
async def upload_cut_photo(
    file: UploadFile = File(...),
    tenant: Tenant = Depends(get_user_tenant),
):
    url = await save_image_as_webp(tenant.slug, file, subfolder="cuts")
    return {"ok": True, "url": url}


@router.get("/schedule")
async def get_my_schedule(
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    """Devuelve el horario semanal del barbero, horario base del local y bloqueos futuros."""
    now = datetime.now()
    blocks = (
        await db.execute(
            select(ScheduleBlock)
            .where(
                ScheduleBlock.tenant_id == tenant.id,
                ScheduleBlock.barber_id == current_user.id,
                ScheduleBlock.end_at >= now,
            )
            .order_by(ScheduleBlock.start_at.asc())
            .limit(30)
        )
    ).scalars().all()

    return {
        "barber_id": current_user.id,
        "weekly_schedule_json": current_user.weekly_schedule_json,
        "shop_open_hour": tenant.open_hour,
        "shop_close_hour": tenant.close_hour,
        "shop_weekly_schedule_json": tenant.weekly_schedule_json,
        "blocks": [
            {
                "id": b.id,
                "start_at": b.start_at.isoformat(),
                "end_at": b.end_at.isoformat(),
                "reason": b.reason,
            }
            for b in blocks
        ],
    }


@router.patch("/schedule")
async def update_my_schedule(
    payload: BarberScheduleUpdate,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    """Permite al barbero editar sus dias laborales, horarios y descansos."""
    current_user.weekly_schedule_json = payload.weekly_schedule_json
    await db.commit()
    await ws_manager.broadcast(
        tenant.slug,
        "barber.schedule_updated",
        {"barber_id": current_user.id, "barber_name": current_user.name},
    )
    return {
        "ok": True,
        "barber_id": current_user.id,
        "weekly_schedule_json": current_user.weekly_schedule_json,
    }


@router.delete("/blocks/{block_id}")
async def delete_quick_block(
    block_id: int,
    current_user: User = Depends(get_current_user),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    block = (
        await db.execute(
            select(ScheduleBlock).where(
                ScheduleBlock.id == block_id,
                ScheduleBlock.tenant_id == tenant.id,
            )
        )
    ).scalar_one_or_none()
    if not block:
        raise HTTPException(status_code=404, detail="Bloqueo no encontrado")
    if current_user.role != "owner" and block.barber_id != current_user.id:
        raise HTTPException(status_code=403, detail="No autorizado")

    await db.delete(block)
    await db.commit()
    return {"ok": True, "deleted_id": block_id}
