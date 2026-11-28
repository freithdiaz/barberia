from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import hash_password, require_roles
from app.models.models import AnalyticsEvent, Appointment, Service, Tenant, Transaction, User
from app.schemas.schemas import TenantCreateRequest, TenantOut, TenantStatusUpdate
from app.services.whatsapp_adapter import wa_provider

router = APIRouter(
    prefix="/api/saas",
    tags=["Super Admin SaaS"],
    dependencies=[Depends(require_roles("super_admin"))],
)


@router.get("/overview")
async def saas_overview(db: AsyncSession = Depends(get_db)):
    tenants = (await db.execute(select(Tenant))).scalars().all()
    total_tenants = len(tenants)
    active_tenants = sum(1 for t in tenants if t.status == "active")
    trial_tenants = sum(1 for t in tenants if t.status == "trial")
    suspended_tenants = sum(1 for t in tenants if t.status == "suspended")
    mrr_cop = sum(t.monthly_price_cop for t in tenants if t.status == "active")

    total_pageviews = (
        await db.execute(
            select(func.count(AnalyticsEvent.id)).where(AnalyticsEvent.event_type == "pageview")
        )
    ).scalar() or 0
    total_bookings = (await db.execute(select(func.count(Appointment.id)))).scalar() or 0
    wa_bookings = (
        await db.execute(
            select(func.count(Appointment.id)).where(Appointment.source == "whatsapp")
        )
    ).scalar() or 0
    web_bookings = (
        await db.execute(select(func.count(Appointment.id)).where(Appointment.source == "web"))
    ).scalar() or 0
    gmv_cop = (await db.execute(select(func.coalesce(func.sum(Transaction.total_cop), 0)))).scalar() or 0

    return {
        "tenants": {
            "total": total_tenants,
            "active": active_tenants,
            "trial": trial_tenants,
            "suspended": suspended_tenants,
        },
        "mrr_cop": int(mrr_cop),
        "gmv_cop": int(gmv_cop),
        "traffic": {
            "pageviews": int(total_pageviews),
            "total_bookings": int(total_bookings),
            "web_bookings": int(web_bookings),
            "whatsapp_bookings": int(wa_bookings),
        },
    }


@router.get("/tenants", response_model=list[TenantOut])
async def list_tenants(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Tenant).order_by(Tenant.created_at.desc()))
    return [TenantOut.model_validate(t) for t in res.scalars().all()]


@router.post("/tenants", response_model=TenantOut, status_code=201)
async def create_tenant(payload: TenantCreateRequest, db: AsyncSession = Depends(get_db)):
    exists = (
        await db.execute(select(Tenant).where(Tenant.slug == payload.slug))
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Ya existe una barberia con ese slug")

    email_norm = payload.owner_email.strip().lower()
    user_exists = (
        await db.execute(select(User).where(User.email == email_norm))
    ).scalar_one_or_none()
    if user_exists:
        raise HTTPException(status_code=409, detail="Ese correo de dueno ya esta registrado")

    tenant = Tenant(
        slug=payload.slug,
        name=payload.name,
        address=payload.address,
        whatsapp_phone=payload.whatsapp_phone,
        plan=payload.plan,
        monthly_price_cop=payload.monthly_price_cop,
        status="trial",
        trial_ends_at=datetime.now() + timedelta(days=payload.trial_days),
    )
    db.add(tenant)
    await db.flush()

    owner = User(
        tenant_id=tenant.id,
        role="owner",
        name=payload.owner_name,
        email=email_norm,
        password_hash=hash_password(payload.owner_password),
        phone=payload.whatsapp_phone,
        commission_rate=1.0,
    )
    db.add(owner)

    # Catalogo inicial por defecto para que la barberia salga lista en 1 minuto
    default_services = [
        Service(tenant_id=tenant.id, name="Corte Clasico / Fade", price_cop=22000, duration_min=30),
        Service(tenant_id=tenant.id, name="Perfilado de Barba", price_cop=15000, duration_min=20),
        Service(
            tenant_id=tenant.id,
            name="Combo Corte + Barba + Cejas",
            price_cop=35000,
            duration_min=50,
            is_combo=True,
        ),
    ]
    db.add_all(default_services)
    await db.commit()
    await db.refresh(tenant)
    return TenantOut.model_validate(tenant)


@router.patch("/tenants/{tenant_id}", response_model=TenantOut)
async def update_tenant_status(
    tenant_id: int,
    payload: TenantStatusUpdate,
    db: AsyncSession = Depends(get_db),
):
    tenant = (await db.execute(select(Tenant).where(Tenant.id == tenant_id))).scalar_one_or_none()
    if not tenant:
        raise HTTPException(status_code=404, detail="Barberia no encontrada")

    tenant.status = payload.status
    if payload.plan is not None:
        tenant.plan = payload.plan
    if payload.monthly_price_cop is not None:
        tenant.monthly_price_cop = payload.monthly_price_cop
    if payload.trial_ends_at is not None:
        tenant.trial_ends_at = payload.trial_ends_at.replace(tzinfo=None)

    await db.commit()
    await db.refresh(tenant)
    return TenantOut.model_validate(tenant)


@router.get("/wa/sessions")
async def list_wa_sessions():
    try:
        sessions = await wa_provider.list_sessions()
        return {"sessions": sessions}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.post("/wa/sessions/{tenant_slug}/restart")
async def restart_wa_session(tenant_slug: str):
    try:
        return await wa_provider.restart_session(tenant_slug)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))
