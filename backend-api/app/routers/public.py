from datetime import date, datetime, timedelta
import math

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import is_tenant_operational
from app.models.models import (
    AnalyticsEvent,
    Appointment,
    Customer,
    HaircutStyle,
    Promotion,
    Review,
    Service,
    Tenant,
    User,
)
from app.schemas.schemas import (
    PublicBookingRequest,
    PublicCancelRequest,
    PublicReviewCreate,
    VirtualQueueJoinRequest,
)
from app.services.booking_service import (
    create_appointment_safe,
    get_available_slots,
    normalize_phone_co,
    upsert_customer,
)
from app.services.whatsapp_adapter import wa_provider
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["Public PWA & Live WebSocket"])


async def _get_active_tenant_or_404(db: AsyncSession, slug: str) -> Tenant:
    tenant = (await db.execute(select(Tenant).where(Tenant.slug == slug))).scalar_one_or_none()
    if not tenant:
        raise HTTPException(status_code=404, detail="Barberia no encontrada")
    if not is_tenant_operational(tenant):
        raise HTTPException(
            status_code=403,
            detail="Esta barberia se encuentra temporalmente en mantenimiento.",
        )
    return tenant


async def _send_wa_safe(tenant_slug: str, phone: str, text: str) -> None:
    try:
        await wa_provider.send_message(tenant_slug, phone, text)
    except Exception:
        # Si la barberia no ha vinculado WhatsApp aun, la cita web sigue siendo exitosa
        pass


@router.get("/api/public/shops")
async def list_public_shops(
    q: str = Query(default=""),
    db: AsyncSession = Depends(get_db),
):
    """Lista todas las barberias operativas para el buscador desplegable en la landing."""
    res = await db.execute(select(Tenant).order_by(Tenant.name.asc()))
    tenants = [t for t in res.scalars().all() if is_tenant_operational(t)]
    q_clean = q.strip().lower()
    if q_clean:
        tenants = [
            t
            for t in tenants
            if q_clean in (t.name or "").lower()
            or q_clean in (t.slug or "").lower()
            or q_clean in (t.address or "").lower()
        ]
    return {
        "shops": [
            {
                "slug": t.slug,
                "name": t.name,
                "address": t.address,
                "logo_url": t.logo_url,
                "accent_color": t.accent_color,
                "whatsapp_phone": t.whatsapp_phone,
                "wa_status": t.wa_status,
            }
            for t in tenants
        ]
    }


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return round(2 * r * math.asin(math.sqrt(a)), 2)


@router.get("/api/public/nearby")
async def get_nearby_shops(
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
    exclude_slug: str | None = Query(default=None),
    target_date: date | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Devuelve otras barberias cercanas con su disponibilidad real para agendar."""
    day = target_date or date.today()
    today_start = datetime.combine(date.today(), datetime.min.time())

    res = await db.execute(select(Tenant).order_by(Tenant.name.asc()))
    tenants = [
        t
        for t in res.scalars().all()
        if is_tenant_operational(t) and t.slug != (exclude_slug or "")
    ]

    results = []
    for t in tenants:
        barbers = (
            await db.execute(
                select(User).where(
                    User.tenant_id == t.id,
                    User.role.in_(["owner", "barber"]),
                    User.is_active.is_(True),
                )
            )
        ).scalars().all()

        all_slots: set[str] = set()
        for b in barbers:
            b_slots = await get_available_slots(db, t, b.id, day, 30)
            all_slots.update(b_slots)

        sorted_slots = sorted(all_slots)
        next_slot = sorted_slots[0] if sorted_slots else None
        free_barbers = sum(1 for b in barbers if not b.is_busy)

        queue_count = (
            await db.execute(
                select(func.count(Appointment.id)).where(
                    Appointment.tenant_id == t.id,
                    Appointment.status == "in_queue",
                    Appointment.created_at >= today_start,
                )
            )
        ).scalar() or 0

        distance_km = None
        if lat is not None and lng is not None and t.latitude is not None and t.longitude is not None:
            distance_km = _haversine_km(lat, lng, t.latitude, t.longitude)

        results.append(
            {
                "slug": t.slug,
                "name": t.name,
                "address": t.address,
                "logo_url": t.logo_url,
                "accent_color": t.accent_color,
                "google_maps_url": t.google_maps_url,
                "latitude": t.latitude,
                "longitude": t.longitude,
                "distance_km": distance_km,
                "has_availability": bool(next_slot),
                "next_slot": next_slot,
                "available_slots_count": len(sorted_slots),
                "free_barbers_count": free_barbers,
                "total_barbers_count": len(barbers),
                "waiting_count": int(queue_count),
            }
        )

    # Prioriza barberias con turno disponible, luego las mas cercanas por GPS
    results.sort(
        key=lambda item: (
            0 if item["has_availability"] else 1,
            item["distance_km"] if item["distance_km"] is not None else 999999.0,
            item["next_slot"] or "99:99",
        )
    )

    return {"date": day.isoformat(), "shops": results}


async def _get_barber_stats_map(
    db: AsyncSession,
    barber_ids: list[int],
) -> dict[int, dict]:
    """Devuelve {barber_id: {rating_avg, reviews_count, completed_services_count}}."""
    if not barber_ids:
        return {}

    review_rows = (
        await db.execute(
            select(
                Review.barber_id,
                func.avg(Review.rating).label("avg_rating"),
                func.count(Review.id).label("reviews_count"),
            )
            .where(Review.barber_id.in_(barber_ids))
            .group_by(Review.barber_id)
        )
    ).all()

    completed_rows = (
        await db.execute(
            select(
                Appointment.barber_id,
                func.count(Appointment.id).label("completed_count"),
            )
            .where(
                Appointment.barber_id.in_(barber_ids),
                Appointment.status == "completed",
            )
            .group_by(Appointment.barber_id)
        )
    ).all()

    stats: dict[int, dict] = {
        bid: {"rating_avg": 0.0, "reviews_count": 0, "completed_services_count": 0}
        for bid in barber_ids
    }
    for r in review_rows:
        stats[r.barber_id]["rating_avg"] = round(float(r.avg_rating or 0.0), 1)
        stats[r.barber_id]["reviews_count"] = int(r.reviews_count or 0)
    for c in completed_rows:
        stats[c.barber_id]["completed_services_count"] = int(c.completed_count or 0)
    return stats


@router.get("/api/public/ranking/barbers")
async def get_global_barber_ranking(
    limit: int = Query(default=12, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
):
    """Ranking global de barberos por estrellas y numero de servicios completados."""
    tenants_res = await db.execute(select(Tenant))
    op_tenants = {t.id: t for t in tenants_res.scalars().all() if is_tenant_operational(t)}
    if not op_tenants:
        return {"barbers": [], "total_completed_services": 0, "total_reviews": 0}

    barbers = (
        await db.execute(
            select(User).where(
                User.tenant_id.in_(list(op_tenants.keys())),
                User.role.in_(["owner", "barber"]),
                User.is_active.is_(True),
            )
        )
    ).scalars().all()

    stats_map = await _get_barber_stats_map(db, [b.id for b in barbers])

    ranked = []
    total_completed = 0
    total_reviews = 0
    for b in barbers:
        t = op_tenants.get(b.tenant_id)
        if not t:
            continue
        st = stats_map.get(b.id, {"rating_avg": 0.0, "reviews_count": 0, "completed_services_count": 0})
        total_completed += st["completed_services_count"]
        total_reviews += st["reviews_count"]
        ranked.append(
            {
                "barber_id": b.id,
                "name": b.name,
                "avatar_url": b.avatar_url,
                "specialty": b.specialty,
                "shop_slug": t.slug,
                "shop_name": t.name,
                "rating_avg": st["rating_avg"],
                "reviews_count": st["reviews_count"],
                "completed_services_count": st["completed_services_count"],
            }
        )

    ranked.sort(
        key=lambda item: (
            1 if item["reviews_count"] > 0 else 0,
            item["rating_avg"],
            item["reviews_count"],
            item["completed_services_count"],
        ),
        reverse=True,
    )

    return {
        "barbers": ranked[:limit],
        "total_completed_services": total_completed,
        "total_reviews": total_reviews,
    }


@router.get("/api/public/{slug}")
async def get_public_shop(slug: str, db: AsyncSession = Depends(get_db)):
    tenant = await _get_active_tenant_or_404(db, slug)

    # Registrar visita para metricas del Super Admin
    db.add(AnalyticsEvent(tenant_id=tenant.id, event_type="pageview", source="web"))
    await db.commit()

    barbers = (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant.id,
                User.role.in_(["owner", "barber"]),
                User.is_active.is_(True),
            )
        )
    ).scalars().all()
    services = (
        await db.execute(
            select(Service).where(Service.tenant_id == tenant.id, Service.is_active.is_(True))
        )
    ).scalars().all()
    styles = (
        await db.execute(
            select(HaircutStyle)
            .where(HaircutStyle.tenant_id == tenant.id, HaircutStyle.is_active.is_(True))
            .order_by(HaircutStyle.id.asc())
        )
    ).scalars().all()
    promos = (
        await db.execute(
            select(Promotion).where(Promotion.tenant_id == tenant.id, Promotion.is_active.is_(True))
        )
    ).scalars().all()

    today_start = datetime.combine(date.today(), datetime.min.time())
    queue_count = (
        await db.execute(
            select(func.count(Appointment.id)).where(
                Appointment.tenant_id == tenant.id,
                Appointment.status == "in_queue",
                Appointment.created_at >= today_start,
            )
        )
    ).scalar() or 0

    barber_stats = await _get_barber_stats_map(db, [b.id for b in barbers])
    barbers_payload = []
    for b in barbers:
        st = barber_stats.get(b.id, {"rating_avg": 0.0, "reviews_count": 0, "completed_services_count": 0})
        barbers_payload.append(
            {
                "id": b.id,
                "name": b.name,
                "avatar_url": b.avatar_url,
                "specialty": b.specialty,
                "is_busy": b.is_busy,
                "busy_message": b.busy_message,
                "rating_avg": st["rating_avg"],
                "reviews_count": st["reviews_count"],
                "completed_services_count": st["completed_services_count"],
            }
        )

    top_barber = None
    if barbers_payload:
        candidates = [b for b in barbers_payload if b["reviews_count"] > 0 or b["completed_services_count"] > 0]
        if candidates:
            top_barber = max(
                candidates,
                key=lambda item: (
                    1 if item["reviews_count"] > 0 else 0,
                    item["rating_avg"],
                    item["reviews_count"],
                    item["completed_services_count"],
                ),
            )

    return {
        "shop": {
            "slug": tenant.slug,
            "name": tenant.name,
            "logo_url": tenant.logo_url,
            "accent_color": tenant.accent_color,
            "address": tenant.address,
            "latitude": tenant.latitude,
            "longitude": tenant.longitude,
            "whatsapp_phone": tenant.whatsapp_phone,
            "wa_connected_phone": tenant.wa_connected_phone,
            "wa_status": tenant.wa_status,
            "google_maps_url": tenant.google_maps_url,
            "loyalty_target_cuts": tenant.loyalty_target_cuts,
            "open_hour": tenant.open_hour,
            "close_hour": tenant.close_hour,
            "cancel_min_hours": tenant.cancel_min_hours,
        },
        "live_queue": {
            "waiting_count": int(queue_count),
            "estimated_wait_min": int(queue_count) * 20,
        },
        "top_barber": top_barber,
        "barbers": barbers_payload,
        "services": [
            {
                "id": s.id,
                "name": s.name,
                "description": s.description,
                "price_cop": s.price_cop,
                "duration_min": s.duration_min,
                "is_combo": s.is_combo,
                "image_url": s.image_url,
            }
            for s in services
        ],
        "styles": [
            {
                "id": st.id,
                "service_id": st.service_id,
                "name": st.name,
                "description": st.description,
                "image_url": st.image_url,
            }
            for st in styles
        ],
        "promotions": [
            {
                "id": p.id,
                "title": p.title,
                "description": p.description,
                "discount_text": p.discount_text,
            }
            for p in promos
        ],
    }


@router.get("/api/public/{slug}/slots")
async def get_public_slots(
    slug: str,
    barber_id: int = Query(...),
    target_date: date = Query(...),
    service_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    tenant = await _get_active_tenant_or_404(db, slug)
    duration = 30
    if service_id:
        srv = (
            await db.execute(
                select(Service).where(Service.id == service_id, Service.tenant_id == tenant.id)
            )
        ).scalar_one_or_none()
        if srv:
            duration = srv.duration_min

    slots = await get_available_slots(db, tenant, barber_id, target_date, duration)
    return {"date": target_date.isoformat(), "barber_id": barber_id, "slots": slots}


@router.post("/api/public/{slug}/bookings", status_code=201)
async def create_public_booking(
    slug: str,
    payload: PublicBookingRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    tenant = await _get_active_tenant_or_404(db, slug)
    appt, customer, service, barber = await create_appointment_safe(
        db=db,
        tenant=tenant,
        barber_id=payload.barber_id,
        service_id=payload.service_id,
        scheduled_at=payload.scheduled_at,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        source="web",
        set_favorite_barber=payload.set_favorite_barber,
        notes=payload.notes,
    )

    await ws_manager.broadcast(
        tenant.slug,
        "appointment.created",
        {
            "appointment_id": appt.id,
            "barber_id": barber.id,
            "customer_name": customer.name,
            "scheduled_at": appt.scheduled_at.isoformat(),
            "source": "web",
        },
    )

    # Confirmacion automatica por WhatsApp si la barberia tiene sesion conectada
    if tenant.wa_status == "open":
        style_line = f"💇 {appt.notes}\n" if appt.notes else ""
        msg = (
            f"✅ *Cita confirmada en {tenant.name}*\n"
            f"Hola {customer.name}, te esperamos el *{appt.scheduled_at.strftime('%d/%m/%Y %I:%M %p')}*.\n"
            f"✂️ Servicio: {service.name}\n"
            f"{style_line}"
            f"💈 Barbero: {barber.name}\n"
            f"📍 {tenant.address or ''}"
        )
        wa_target = customer.wa_lid or customer.phone
        background_tasks.add_task(_send_wa_safe, tenant.slug, wa_target, msg)

    return {
        "ok": True,
        "appointment_id": appt.id,
        "scheduled_at": appt.scheduled_at.isoformat(),
        "barber_name": barber.name,
        "service_name": service.name,
        "notes": appt.notes,
        "price_cop": appt.price_cop,
        "loyalty_stamps": customer.loyalty_stamps,
        "loyalty_target_cuts": tenant.loyalty_target_cuts,
    }


@router.post("/api/public/{slug}/queue/join", status_code=201)
async def join_virtual_queue(
    slug: str,
    payload: VirtualQueueJoinRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    tenant = await _get_active_tenant_or_404(db, slug)

    # Elegir barbero solicitado o el primero disponible
    barber = None
    if payload.barber_id:
        barber = (
            await db.execute(
                select(User).where(
                    User.id == payload.barber_id,
                    User.tenant_id == tenant.id,
                    User.is_active.is_(True),
                )
            )
        ).scalar_one_or_none()
    if not barber:
        barber = (
            await db.execute(
                select(User)
                .where(
                    User.tenant_id == tenant.id,
                    User.role.in_(["barber", "owner"]),
                    User.is_active.is_(True),
                )
                .order_by(User.is_busy.asc())
                .limit(1)
            )
        ).scalar_one_or_none()
    if not barber:
        raise HTTPException(status_code=400, detail="No hay barberos activos hoy")

    customer = await upsert_customer(db, tenant.id, payload.customer_phone, payload.customer_name)

    today_start = datetime.combine(date.today(), datetime.min.time())
    current_waiting = (
        await db.execute(
            select(func.count(Appointment.id)).where(
                Appointment.tenant_id == tenant.id,
                Appointment.status == "in_queue",
                Appointment.created_at >= today_start,
            )
        )
    ).scalar() or 0

    price_cop = 0
    duration_min = 30
    if payload.service_id:
        srv = (
            await db.execute(
                select(Service).where(Service.id == payload.service_id, Service.tenant_id == tenant.id)
            )
        ).scalar_one_or_none()
        if srv:
            price_cop = srv.price_cop
            duration_min = srv.duration_min

    appt = Appointment(
        tenant_id=tenant.id,
        barber_id=barber.id,
        customer_id=customer.id,
        service_id=payload.service_id,
        scheduled_at=datetime.now(),
        duration_min=duration_min,
        price_cop=price_cop,
        source="walkin_queue",
        status="in_queue",
    )
    db.add(appt)
    await db.commit()
    await db.refresh(appt)

    position = int(current_waiting) + 1
    est_wait = position * 20

    await ws_manager.broadcast(
        tenant.slug,
        "queue.updated",
        {"waiting_count": position, "estimated_wait_min": est_wait},
    )

    if tenant.wa_status == "open":
        msg = (
            f"🎟️ *Turno virtual asignado — {tenant.name}*\n"
            f"Hola {customer.name}, eres el *#{position}* en la fila (espera aprox: {est_wait} min).\n"
            "Te avisaremos por aqui cuando falte poco para tu silla."
        )
        background_tasks.add_task(_send_wa_safe, tenant.slug, customer.phone, msg)

    return {
        "ok": True,
        "appointment_id": appt.id,
        "position": position,
        "estimated_wait_min": est_wait,
        "barber_name": barber.name,
    }


@router.get("/api/public/{slug}/loyalty/{phone}")
async def get_loyalty_card(slug: str, phone: str, db: AsyncSession = Depends(get_db)):
    tenant = await _get_active_tenant_or_404(db, slug)
    norm_phone = normalize_phone_co(phone)
    cust = (
        await db.execute(
            select(Customer).where(Customer.tenant_id == tenant.id, Customer.phone == norm_phone)
        )
    ).scalar_one_or_none()

    if not cust:
        return {
            "found": False,
            "loyalty_stamps": 0,
            "target_cuts": tenant.loyalty_target_cuts,
            "favorite_barber_id": None,
        }
    return {
        "found": True,
        "customer_name": cust.name,
        "loyalty_stamps": cust.loyalty_stamps,
        "target_cuts": tenant.loyalty_target_cuts,
        "favorite_barber_id": cust.favorite_barber_id,
    }


@router.get("/api/public/{slug}/customer/{phone}")
async def lookup_customer_profile(slug: str, phone: str, db: AsyncSession = Depends(get_db)):
    """Reconoce al cliente por numero de WhatsApp para agendar rapido en app o ver sus citas."""
    tenant = await _get_active_tenant_or_404(db, slug)
    norm_phone = normalize_phone_co(phone)
    cust = (
        await db.execute(
            select(Customer).where(Customer.tenant_id == tenant.id, Customer.phone == norm_phone)
        )
    ).scalar_one_or_none()

    if not cust:
        return {
            "found": False,
            "phone": norm_phone,
            "customer_name": None,
            "loyalty_stamps": 0,
            "target_cuts": tenant.loyalty_target_cuts,
            "favorite_barber_id": None,
            "upcoming_appointments": [],
        }

    appts_res = await db.execute(
        select(Appointment, User.name.label("barber_name"), Service.name.label("service_name"))
        .join(User, User.id == Appointment.barber_id)
        .join(Service, Service.id == Appointment.service_id, isouter=True)
        .where(
            Appointment.tenant_id == tenant.id,
            Appointment.customer_id == cust.id,
            Appointment.status.in_(["pending", "confirmed"]),
            Appointment.scheduled_at >= datetime.now(),
        )
        .order_by(Appointment.scheduled_at.asc())
        .limit(5)
    )
    upcoming = [
        {
            "id": a.id,
            "scheduled_at": a.scheduled_at.isoformat(),
            "barber_id": a.barber_id,
            "barber_name": b_name,
            "service_name": s_name or "Servicio",
            "price_cop": a.price_cop,
            "status": a.status,
        }
        for a, b_name, s_name in appts_res.all()
    ]

    # Ultimo servicio completado (ultimos 7 dias) que aun no ha sido calificado
    recent_cutoff = datetime.now() - timedelta(days=7)
    completed_res = await db.execute(
        select(
            Appointment,
            User.name.label("barber_name"),
            User.avatar_url.label("barber_avatar"),
            Service.name.label("service_name"),
            Review.id.label("review_id"),
        )
        .join(User, User.id == Appointment.barber_id)
        .join(Service, Service.id == Appointment.service_id, isouter=True)
        .join(Review, Review.appointment_id == Appointment.id, isouter=True)
        .where(
            Appointment.tenant_id == tenant.id,
            Appointment.customer_id == cust.id,
            Appointment.status == "completed",
            Appointment.scheduled_at >= recent_cutoff,
        )
        .order_by(Appointment.scheduled_at.desc())
        .limit(5)
    )
    pending_review = None
    for a, b_name, b_avatar, s_name, rev_id in completed_res.all():
        if rev_id is None:
            pending_review = {
                "appointment_id": a.id,
                "barber_id": a.barber_id,
                "barber_name": b_name,
                "barber_avatar": b_avatar,
                "service_name": s_name or "Servicio",
                "scheduled_at": a.scheduled_at.isoformat(),
            }
            break

    return {
        "found": True,
        "phone": cust.phone,
        "customer_name": cust.name,
        "loyalty_stamps": cust.loyalty_stamps,
        "target_cuts": tenant.loyalty_target_cuts,
        "favorite_barber_id": cust.favorite_barber_id,
        "upcoming_appointments": upcoming,
        "pending_review": pending_review,
    }


@router.get("/api/public/{slug}/reviews/appointment/{appointment_id}")
async def get_review_target(
    slug: str,
    appointment_id: int,
    db: AsyncSession = Depends(get_db),
):
    """Obtiene los datos de un servicio completado para abrir el modal de calificacion (?rate=id)."""
    tenant = await _get_active_tenant_or_404(db, slug)
    row = (
        await db.execute(
            select(
                Appointment,
                User.name.label("barber_name"),
                User.avatar_url.label("barber_avatar"),
                Service.name.label("service_name"),
                Review.rating.label("existing_rating"),
            )
            .join(User, User.id == Appointment.barber_id)
            .join(Service, Service.id == Appointment.service_id, isouter=True)
            .join(Review, Review.appointment_id == Appointment.id, isouter=True)
            .where(
                Appointment.id == appointment_id,
                Appointment.tenant_id == tenant.id,
            )
        )
    ).first()

    if not row:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")

    appt, b_name, b_avatar, s_name, existing_rating = row
    if appt.status != "completed":
        raise HTTPException(status_code=400, detail="Este servicio aun no ha sido finalizado")

    return {
        "appointment_id": appt.id,
        "barber_id": appt.barber_id,
        "barber_name": b_name,
        "barber_avatar": b_avatar,
        "service_name": s_name or "Servicio",
        "scheduled_at": appt.scheduled_at.isoformat(),
        "already_rated": existing_rating is not None,
        "existing_rating": existing_rating,
    }


@router.post("/api/public/{slug}/reviews", status_code=201)
async def submit_public_review(
    slug: str,
    payload: PublicReviewCreate,
    db: AsyncSession = Depends(get_db),
):
    """Registra la calificacion (1 a 5 estrellas) de un servicio ya terminado."""
    tenant = await _get_active_tenant_or_404(db, slug)
    appt = (
        await db.execute(
            select(Appointment).where(
                Appointment.id == payload.appointment_id,
                Appointment.tenant_id == tenant.id,
            )
        )
    ).scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
    if appt.status != "completed":
        raise HTTPException(status_code=400, detail="Solo se pueden calificar servicios finalizados")

    if payload.customer_phone:
        cust = (await db.execute(select(Customer).where(Customer.id == appt.customer_id))).scalar_one_or_none()
        norm = normalize_phone_co(payload.customer_phone)
        if cust and norm and cust.phone != norm:
            raise HTTPException(status_code=403, detail="El numero no coincide con este servicio")

    existing = (
        await db.execute(select(Review).where(Review.appointment_id == appt.id))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Este servicio ya fue calificado anteriormente")

    review = Review(
        tenant_id=tenant.id,
        appointment_id=appt.id,
        barber_id=appt.barber_id,
        customer_id=appt.customer_id,
        rating=payload.rating,
        comment=(payload.comment or "").strip() or None,
    )
    db.add(review)
    await db.commit()

    stats_map = await _get_barber_stats_map(db, [appt.barber_id])
    st = stats_map.get(appt.barber_id, {"rating_avg": 0.0, "reviews_count": 0, "completed_services_count": 0})
    return {
        "ok": True,
        "review_id": review.id,
        "barber_id": appt.barber_id,
        "rating_avg": st["rating_avg"],
        "reviews_count": st["reviews_count"],
        "completed_services_count": st["completed_services_count"],
    }


@router.post("/api/public/{slug}/bookings/{appointment_id}/cancel")
async def cancel_public_booking(
    slug: str,
    appointment_id: int,
    payload: PublicCancelRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    tenant = await _get_active_tenant_or_404(db, slug)
    norm_phone = normalize_phone_co(payload.customer_phone)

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

    cust = (await db.execute(select(Customer).where(Customer.id == appt.customer_id))).scalar_one_or_none()
    if not cust or cust.phone != norm_phone:
        raise HTTPException(status_code=403, detail="El numero no coincide con esta cita")

    if appt.status not in ("pending", "confirmed"):
        raise HTTPException(status_code=400, detail="Esta cita ya no se puede cancelar")

    min_hours = tenant.cancel_min_hours or 0
    if min_hours > 0 and appt.scheduled_at < datetime.now() + timedelta(hours=min_hours):
        raise HTTPException(
            status_code=400,
            detail=f"Solo puedes cancelar con al menos {min_hours} hora(s) de anticipacion.",
        )

    appt.status = "cancelled"
    await db.commit()

    await ws_manager.broadcast(
        tenant.slug,
        "appointment.cancelled",
        {"appointment_id": appt.id, "barber_id": appt.barber_id},
    )

    if tenant.wa_status == "open":
        msg = (
            f"❌ *Cita cancelada en {tenant.name}*\n"
            f"Tu espacio del *{appt.scheduled_at.strftime('%d/%m/%Y %I:%M %p')}* fue liberado. "
            "Cuando quieras volver a agendar, escribe *1* o entra a nuestra app."
        )
        wa_target = cust.wa_lid or cust.phone
        background_tasks.add_task(_send_wa_safe, tenant.slug, wa_target, msg)

    return {"ok": True, "cancelled_id": appt.id}


@router.get("/api/public/{slug}/tv")
async def get_tv_board(slug: str, db: AsyncSession = Depends(get_db)):
    """Datos en vivo para la Pantalla TV del local (/tv/:slug)."""
    tenant = await _get_active_tenant_or_404(db, slug)

    barbers = (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant.id,
                User.role.in_(["owner", "barber"]),
                User.is_active.is_(True),
            )
        )
    ).scalars().all()

    today_start = datetime.combine(date.today(), datetime.min.time())
    queue_rows = (
        await db.execute(
            select(Appointment, Customer.name.label("cust_name"), User.name.label("barber_name"))
            .join(Customer, Customer.id == Appointment.customer_id)
            .join(User, User.id == Appointment.barber_id)
            .where(
                Appointment.tenant_id == tenant.id,
                Appointment.status == "in_queue",
                Appointment.created_at >= today_start,
            )
            .order_by(Appointment.created_at.asc())
            .limit(12)
        )
    ).all()

    next_appts = (
        await db.execute(
            select(Appointment, Customer.name.label("cust_name"), User.name.label("barber_name"))
            .join(Customer, Customer.id == Appointment.customer_id)
            .join(User, User.id == Appointment.barber_id)
            .where(
                Appointment.tenant_id == tenant.id,
                Appointment.status.in_(["pending", "confirmed"]),
                Appointment.scheduled_at >= datetime.now() - timedelta(minutes=15),
                Appointment.scheduled_at < today_start + timedelta(days=1),
            )
            .order_by(Appointment.scheduled_at.asc())
            .limit(6)
        )
    ).all()

    promos = (
        await db.execute(
            select(Promotion).where(Promotion.tenant_id == tenant.id, Promotion.is_active.is_(True))
        )
    ).scalars().all()

    return {
        "shop": {
            "slug": tenant.slug,
            "name": tenant.name,
            "logo_url": tenant.logo_url,
            "accent_color": tenant.accent_color,
            "address": tenant.address,
        },
        "barbers": [
            {
                "id": b.id,
                "name": b.name,
                "avatar_url": b.avatar_url,
                "specialty": b.specialty,
                "is_busy": b.is_busy,
            }
            for b in barbers
        ],
        "queue": [
            {
                "position": idx + 1,
                "customer_name": c_name.split()[0],
                "barber_name": b_name,
            }
            for idx, (_a, c_name, b_name) in enumerate(queue_rows)
        ],
        "upcoming": [
            {
                "id": a.id,
                "time": a.scheduled_at.strftime("%I:%M %p"),
                "customer_name": c_name.split()[0],
                "barber_name": b_name,
            }
            for a, c_name, b_name in next_appts
        ],
        "promotions": [
            {"id": p.id, "title": p.title, "discount_text": p.discount_text, "description": p.description}
            for p in promos
        ],
    }


@router.websocket("/ws/{slug}")
async def tenant_live_websocket(websocket: WebSocket, slug: str):
    await ws_manager.connect(slug, websocket)
    try:
        while True:
            # Mantiene conexion viva (ping/pong del cliente PWA)
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(slug, websocket)
