import json
import re
from datetime import date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.models import (
    AnalyticsEvent,
    Appointment,
    Customer,
    Product,
    ScheduleBlock,
    Service,
    Tenant,
    Transaction,
    User,
)
from app.schemas.schemas import CompleteAppointmentRequest


def normalize_phone_co(phone: str) -> str:
    clean = re.sub(r"\D", "", phone or "")
    if len(clean) == 10 and clean.startswith("3"):
        return f"57{clean}"
    return clean


async def upsert_customer(
    db: AsyncSession,
    tenant_id: int,
    phone: str,
    name: str,
    favorite_barber_id: int | None = None,
) -> Customer:
    norm_phone = normalize_phone_co(phone)
    res = await db.execute(
        select(Customer).where(Customer.tenant_id == tenant_id, Customer.phone == norm_phone)
    )
    customer = res.scalar_one_or_none()
    if customer:
        if name and len(name.strip()) >= 2:
            customer.name = name.strip()
        if favorite_barber_id is not None:
            customer.favorite_barber_id = favorite_barber_id
        return customer

    customer = Customer(
        tenant_id=tenant_id,
        phone=norm_phone,
        name=(name or "Cliente").strip(),
        favorite_barber_id=favorite_barber_id,
    )
    db.add(customer)
    await db.flush()
    return customer


def _parse_hhmm(value, default_hour: int) -> tuple[int, int]:
    """Convierte '08:30' o entero 8 en (hora, minuto) validados."""
    if value is None or value == "":
        return (default_hour, 0)
    if isinstance(value, (int, float)):
        h = max(0, min(23, int(value)))
        return (h, 0)
    raw = str(value).strip()
    if ":" in raw:
        parts = raw.split(":", 1)
        try:
            h = max(0, min(23, int(parts[0])))
            m = max(0, min(59, int(parts[1])))
            return (h, m)
        except ValueError:
            return (default_hour, 0)
    try:
        h = max(0, min(23, int(raw)))
        return (h, 0)
    except ValueError:
        return (default_hour, 0)


def _resolve_barber_day_window(
    tenant: Tenant,
    barber: User | None,
    target_date: date,
) -> tuple[datetime, datetime, tuple[datetime, datetime] | None] | None:
    """Combina el horario de la barberia con el horario propio del barbero para target_date."""
    shop_open_h, shop_open_m = tenant.open_hour, 0
    shop_close_h, shop_close_m = tenant.close_hour, 0
    weekday_key = str(target_date.weekday())

    if tenant.weekly_schedule_json:
        try:
            sched = json.loads(tenant.weekly_schedule_json)
            day_cfg = sched.get(weekday_key)
            if isinstance(day_cfg, dict):
                if day_cfg.get("closed"):
                    return None
                shop_open_h, shop_open_m = _parse_hhmm(day_cfg.get("open"), shop_open_h)
                shop_close_h, shop_close_m = _parse_hhmm(day_cfg.get("close"), shop_close_h)
        except Exception:
            pass

    day_start = datetime(target_date.year, target_date.month, target_date.day, shop_open_h, shop_open_m)
    day_end = datetime(target_date.year, target_date.month, target_date.day, shop_close_h, shop_close_m)
    if day_end <= day_start:
        return None

    break_range: tuple[datetime, datetime] | None = None

    if barber and barber.weekly_schedule_json:
        try:
            b_sched = json.loads(barber.weekly_schedule_json)
            b_cfg = b_sched.get(weekday_key)
            if isinstance(b_cfg, dict):
                if b_cfg.get("working") is False or b_cfg.get("closed") is True:
                    return None
                b_open_h, b_open_m = _parse_hhmm(b_cfg.get("open"), shop_open_h)
                b_close_h, b_close_m = _parse_hhmm(b_cfg.get("close"), shop_close_h)
                b_start = datetime(target_date.year, target_date.month, target_date.day, b_open_h, b_open_m)
                b_end = datetime(target_date.year, target_date.month, target_date.day, b_close_h, b_close_m)

                # Interseccion con el horario de apertura de la barberia
                day_start = max(day_start, b_start)
                day_end = min(day_end, b_end)
                if day_end <= day_start:
                    return None

                if b_cfg.get("break_start") and b_cfg.get("break_end"):
                    br_sh, br_sm = _parse_hhmm(b_cfg.get("break_start"), 12)
                    br_eh, br_em = _parse_hhmm(b_cfg.get("break_end"), 13)
                    br_start = datetime(target_date.year, target_date.month, target_date.day, br_sh, br_sm)
                    br_end = datetime(target_date.year, target_date.month, target_date.day, br_eh, br_em)
                    if br_end > br_start:
                        break_range = (br_start, br_end)
        except Exception:
            pass

    return day_start, day_end, break_range


async def get_available_slots(
    db: AsyncSession,
    tenant: Tenant,
    barber_id: int,
    target_date: date,
    duration_min: int = 30,
) -> list[str]:
    """Calcula franjas libres HH:MM respetando horario de la barberia, del barbero, descanso, citas y bloqueos."""
    barber = (
        await db.execute(
            select(User).where(
                User.id == barber_id,
                User.tenant_id == tenant.id,
                User.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if not barber:
        return []

    window = _resolve_barber_day_window(tenant, barber, target_date)
    if not window:
        return []
    day_start, day_end, break_range = window

    # Citas existentes que ocupan agenda
    appt_res = await db.execute(
        select(Appointment).where(
            Appointment.tenant_id == tenant.id,
            Appointment.barber_id == barber_id,
            Appointment.scheduled_at >= day_start,
            Appointment.scheduled_at < day_end,
            Appointment.status.in_(["pending", "confirmed", "in_chair"]),
        )
    )
    appts = appt_res.scalars().all()

    # Bloqueos rapidos (almuerzo / diligencia / festivo)
    block_res = await db.execute(
        select(ScheduleBlock).where(
            ScheduleBlock.tenant_id == tenant.id,
            ScheduleBlock.barber_id == barber_id,
            ScheduleBlock.end_at > day_start,
            ScheduleBlock.start_at < day_end,
        )
    )
    blocks = block_res.scalars().all()

    busy_ranges: list[tuple[datetime, datetime]] = []
    if break_range:
        busy_ranges.append(break_range)
    for a in appts:
        busy_ranges.append((a.scheduled_at, a.scheduled_at + timedelta(minutes=a.duration_min)))
    for b in blocks:
        busy_ranges.append((b.start_at, b.end_at))

    interval = max(15, tenant.slot_interval_min or 30)
    now_local = datetime.now()
    slots: list[str] = []
    cursor = day_start

    while cursor + timedelta(minutes=duration_min) <= day_end:
        slot_end = cursor + timedelta(minutes=duration_min)
        # Si es hoy, omitir horas que ya pasaron (margen de 15 min)
        if target_date == now_local.date() and cursor < now_local + timedelta(minutes=15):
            cursor += timedelta(minutes=interval)
            continue

        overlaps = any(cursor < end and slot_end > start for start, end in busy_ranges)
        if not overlaps:
            slots.append(cursor.strftime("%H:%M"))
        cursor += timedelta(minutes=interval)

    return slots


async def create_appointment_safe(
    db: AsyncSession,
    tenant: Tenant,
    barber_id: int,
    service_id: int,
    scheduled_at: datetime,
    customer_name: str,
    customer_phone: str,
    source: str = "web",
    set_favorite_barber: bool = False,
    notes: str | None = None,
) -> tuple[Appointment, Customer, Service, User]:
    # Validar barbero pertenece al tenant
    b_res = await db.execute(
        select(User).where(
            User.id == barber_id,
            User.tenant_id == tenant.id,
            User.role.in_(["barber", "owner"]),
            User.is_active.is_(True),
        )
    )
    barber = b_res.scalar_one_or_none()
    if not barber:
        raise HTTPException(status_code=404, detail="Barbero no encontrado en esta barberia")

    # Validar servicio
    s_res = await db.execute(
        select(Service).where(
            Service.id == service_id,
            Service.tenant_id == tenant.id,
            Service.is_active.is_(True),
        )
    )
    service = s_res.scalar_one_or_none()
    if not service:
        raise HTTPException(status_code=404, detail="Servicio no disponible")

    sched_naive = scheduled_at.replace(tzinfo=None)
    end_naive = sched_naive + timedelta(minutes=service.duration_min)

    # Validar horario laboral del barbero y de la barberia
    window = _resolve_barber_day_window(tenant, barber, sched_naive.date())
    if not window:
        raise HTTPException(
            status_code=409,
            detail="El barbero no tiene atención programada ese día. Elige otra fecha o barbero.",
        )
    day_start, day_end, break_range = window
    if sched_naive < day_start or end_naive > day_end:
        raise HTTPException(
            status_code=409,
            detail="Ese horario está fuera de la jornada laboral del barbero.",
        )
    if break_range and sched_naive < break_range[1] and end_naive > break_range[0]:
        raise HTTPException(
            status_code=409,
            detail="Ese horario coincide con el descanso/almuerzo del barbero.",
        )

    # Verificar choque con otra cita
    conflict_res = await db.execute(
        select(Appointment).where(
            Appointment.tenant_id == tenant.id,
            Appointment.barber_id == barber.id,
            Appointment.status.in_(["pending", "confirmed", "in_chair"]),
            Appointment.scheduled_at >= sched_naive - timedelta(hours=3),
            Appointment.scheduled_at <= end_naive,
        )
    )
    for existing in conflict_res.scalars().all():
        ex_end = existing.scheduled_at + timedelta(minutes=existing.duration_min)
        if sched_naive < ex_end and end_naive > existing.scheduled_at:
            raise HTTPException(
                status_code=409,
                detail="Ese horario ya esta ocupado para este barbero. Elige otra franja.",
            )

    # Verificar choque con bloqueo rapido
    blk_res = await db.execute(
        select(ScheduleBlock).where(
            and_(
                ScheduleBlock.tenant_id == tenant.id,
                ScheduleBlock.barber_id == barber.id,
                ScheduleBlock.start_at < end_naive,
                ScheduleBlock.end_at > sched_naive,
            )
        )
    )
    if blk_res.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="El barbero tiene bloqueada esa franja horaria.")

    customer = await upsert_customer(
        db,
        tenant_id=tenant.id,
        phone=customer_phone,
        name=customer_name,
        favorite_barber_id=barber.id if set_favorite_barber else None,
    )

    appt = Appointment(
        tenant_id=tenant.id,
        barber_id=barber.id,
        customer_id=customer.id,
        service_id=service.id,
        scheduled_at=sched_naive,
        duration_min=service.duration_min,
        price_cop=service.price_cop,
        source=source,
        status="confirmed",
        notes=notes,
    )
    db.add(appt)
    db.add(
        AnalyticsEvent(
            tenant_id=tenant.id,
            event_type="booking.created",
            source=source,
            meta_json=json.dumps({"barber_id": barber.id, "price_cop": service.price_cop}),
        )
    )
    await db.commit()
    await db.refresh(appt)
    return appt, customer, service, barber


async def complete_appointment_with_pos(
    db: AsyncSession,
    tenant: Tenant,
    appt: Appointment,
    barber: User,
    payload: CompleteAppointmentRequest,
) -> Transaction:
    """Cierra cita, suma Mini POS, actualiza sellos/ficha tecnica y congela comision."""
    if appt.status == "completed":
        raise HTTPException(status_code=400, detail="La cita ya fue completada previamente")

    products_total = 0
    sold_items: list[dict] = []

    for item in payload.products:
        p_res = await db.execute(
            select(Product).where(Product.id == item.product_id, Product.tenant_id == tenant.id)
        )
        prod = p_res.scalar_one_or_none()
        if not prod:
            raise HTTPException(status_code=404, detail=f"Producto {item.product_id} no encontrado")
        line_total = prod.price_cop * item.quantity
        products_total += line_total
        prod.stock = max(0, prod.stock - item.quantity)
        sold_items.append(
            {
                "product_id": prod.id,
                "name": prod.name,
                "qty": item.quantity,
                "subtotal_cop": line_total,
            }
        )

    service_amount = appt.price_cop
    tip = payload.tip_cop
    total = service_amount + products_total + tip

    # Comision sobre el servicio + 100% de la propina para el barbero
    barber_commission = int(round(service_amount * barber.commission_rate)) + tip
    shop_amount = total - barber_commission

    appt.status = "completed"

    # Actualizar cliente (sellos de fidelizacion + ficha tecnica "El mismo de siempre")
    c_res = await db.execute(select(Customer).where(Customer.id == appt.customer_id))
    customer = c_res.scalar_one_or_none()
    if customer:
        customer.loyalty_stamps += 1
        customer.last_visit_at = datetime.now()
        if payload.style_notes:
            customer.style_notes = payload.style_notes
        if payload.last_cut_photo_url:
            customer.last_cut_photo_url = payload.last_cut_photo_url

    tx = Transaction(
        tenant_id=tenant.id,
        appointment_id=appt.id,
        barber_id=barber.id,
        service_amount_cop=service_amount,
        products_amount_cop=products_total,
        tip_cop=tip,
        total_cop=total,
        barber_commission_cop=barber_commission,
        shop_amount_cop=shop_amount,
        payment_method=payload.payment_method,
        items_json=json.dumps(sold_items) if sold_items else None,
    )
    db.add(tx)
    await db.commit()
    await db.refresh(tx)
    return tx
