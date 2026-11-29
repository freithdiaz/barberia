import io
import json
from collections import Counter
from datetime import date, datetime, timedelta

import qrcode
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.redis_client import redis_client
from app.core.security import get_user_tenant, hash_password, require_roles
from app.models.models import (
    Appointment,
    Customer,
    Expense,
    HaircutStyle,
    Product,
    Promotion,
    Service,
    Tenant,
    Transaction,
    User,
)
from app.schemas.schemas import (
    BarberCreateRequest,
    BarberUpdate,
    BroadcastRequest,
    ExpenseCreate,
    ExpenseOut,
    HaircutStyleCreate,
    HaircutStyleOut,
    HaircutStyleUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    PromotionCreate,
    PromotionOut,
    PromotionUpdate,
    ReengageRequest,
    ServiceCreate,
    ServiceOut,
    ServiceUpdate,
    TenantBrandingUpdate,
    TenantOut,
    UserOut,
)
from app.services.upload_service import save_image_as_webp
from app.services.whatsapp_adapter import wa_provider

router = APIRouter(
    prefix="/api/owner",
    tags=["Owner / Dueño Barberia"],
    dependencies=[Depends(require_roles("owner"))],
)


@router.get("/shop", response_model=TenantOut)
async def get_my_shop(tenant: Tenant = Depends(get_user_tenant)):
    return TenantOut.model_validate(tenant)


@router.patch("/shop/branding", response_model=TenantOut)
async def update_branding(
    payload: TenantBrandingUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(tenant, field, value)
    await db.commit()
    await db.refresh(tenant)
    return TenantOut.model_validate(tenant)


# --- Equipo de Barberos ---
@router.get("/barbers", response_model=list[UserOut])
async def list_barbers(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(User).where(User.tenant_id == tenant.id, User.role.in_(["owner", "barber"]))
    )
    return [UserOut.model_validate(u) for u in res.scalars().all()]


@router.post("/barbers", response_model=UserOut, status_code=201)
async def create_barber(
    payload: BarberCreateRequest,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    email_norm = payload.email.strip().lower()
    if (await db.execute(select(User).where(User.email == email_norm))).scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Ese correo ya esta en uso")

    barber = User(
        tenant_id=tenant.id,
        role="barber",
        name=payload.name,
        email=email_norm,
        password_hash=hash_password(payload.password),
        phone=payload.phone,
        specialty=payload.specialty,
        commission_rate=payload.commission_rate,
    )
    db.add(barber)
    await db.commit()
    await db.refresh(barber)
    return UserOut.model_validate(barber)


@router.patch("/barbers/{barber_id}", response_model=UserOut)
async def update_barber(
    barber_id: int,
    payload: BarberUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    barber = (
        await db.execute(
            select(User).where(
                User.id == barber_id,
                User.tenant_id == tenant.id,
                User.role.in_(["owner", "barber"]),
            )
        )
    ).scalar_one_or_none()
    if not barber:
        raise HTTPException(status_code=404, detail="Barbero no encontrado")

    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "is_active" and barber.role == "owner" and not value:
            raise HTTPException(status_code=400, detail="No puedes desactivar la cuenta del dueno")
        setattr(barber, field, value)
    await db.commit()
    await db.refresh(barber)
    return UserOut.model_validate(barber)


@router.delete("/barbers/{barber_id}")
async def delete_barber(
    barber_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    barber = (
        await db.execute(
            select(User).where(User.id == barber_id, User.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not barber:
        raise HTTPException(status_code=404, detail="Barbero no encontrado")
    if barber.role == "owner":
        raise HTTPException(status_code=400, detail="No se puede eliminar la cuenta del dueno")

    # Si tiene historial de citas o transacciones, lo desactivamos para no perder reportes
    has_appts = (
        await db.execute(
            select(func.count(Appointment.id)).where(Appointment.barber_id == barber.id)
        )
    ).scalar() or 0
    has_tx = (
        await db.execute(
            select(func.count(Transaction.id)).where(Transaction.barber_id == barber.id)
        )
    ).scalar() or 0

    if has_appts > 0 or has_tx > 0:
        barber.is_active = False
        await db.commit()
        return {"ok": True, "deactivated": True, "detail": "Barbero desactivado para conservar historial"}

    await db.delete(barber)
    await db.commit()
    return {"ok": True, "deleted": True}


# --- Catalogo de Servicios ---
@router.get("/services", response_model=list[ServiceOut])
async def list_services(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Service).where(Service.tenant_id == tenant.id))
    return [ServiceOut.model_validate(s) for s in res.scalars().all()]


@router.post("/services", response_model=ServiceOut, status_code=201)
async def create_service(
    payload: ServiceCreate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    srv = Service(tenant_id=tenant.id, **payload.model_dump())
    db.add(srv)
    await db.commit()
    await db.refresh(srv)
    return ServiceOut.model_validate(srv)


@router.patch("/services/{service_id}", response_model=ServiceOut)
async def update_service(
    service_id: int,
    payload: ServiceUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    srv = (
        await db.execute(
            select(Service).where(Service.id == service_id, Service.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not srv:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(srv, field, value)
    await db.commit()
    await db.refresh(srv)
    return ServiceOut.model_validate(srv)


@router.delete("/services/{service_id}")
async def delete_service(
    service_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    srv = (
        await db.execute(
            select(Service).where(Service.id == service_id, Service.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not srv:
        raise HTTPException(status_code=404, detail="Servicio no encontrado")
    await db.delete(srv)
    await db.commit()
    return {"ok": True, "deleted_id": service_id}


# --- Catalogo de Cortes / Estilos (Sub-menu por servicio) ---
@router.get("/styles", response_model=list[HaircutStyleOut])
async def list_styles(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(HaircutStyle)
        .where(HaircutStyle.tenant_id == tenant.id)
        .order_by(HaircutStyle.id.desc())
    )
    return [HaircutStyleOut.model_validate(s) for s in res.scalars().all()]


@router.post("/styles", response_model=HaircutStyleOut, status_code=201)
async def create_style(
    payload: HaircutStyleCreate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    if payload.service_id is not None:
        srv = (
            await db.execute(
                select(Service).where(Service.id == payload.service_id, Service.tenant_id == tenant.id)
            )
        ).scalar_one_or_none()
        if not srv:
            raise HTTPException(status_code=404, detail="Servicio asociado no encontrado")

    style = HaircutStyle(tenant_id=tenant.id, **payload.model_dump())
    db.add(style)
    await db.commit()
    await db.refresh(style)
    return HaircutStyleOut.model_validate(style)


@router.patch("/styles/{style_id}", response_model=HaircutStyleOut)
async def update_style(
    style_id: int,
    payload: HaircutStyleUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    style = (
        await db.execute(
            select(HaircutStyle).where(HaircutStyle.id == style_id, HaircutStyle.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not style:
        raise HTTPException(status_code=404, detail="Estilo de corte no encontrado")

    data = payload.model_dump(exclude_unset=True)
    if "service_id" in data and data["service_id"] is not None:
        srv = (
            await db.execute(
                select(Service).where(Service.id == data["service_id"], Service.tenant_id == tenant.id)
            )
        ).scalar_one_or_none()
        if not srv:
            raise HTTPException(status_code=404, detail="Servicio asociado no encontrado")

    for field, value in data.items():
        setattr(style, field, value)
    await db.commit()
    await db.refresh(style)
    return HaircutStyleOut.model_validate(style)


@router.delete("/styles/{style_id}")
async def delete_style(
    style_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    style = (
        await db.execute(
            select(HaircutStyle).where(HaircutStyle.id == style_id, HaircutStyle.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not style:
        raise HTTPException(status_code=404, detail="Estilo de corte no encontrado")
    await db.delete(style)
    await db.commit()
    return {"ok": True, "deleted_id": style_id}


# --- Productos (Mini POS) ---
@router.get("/products", response_model=list[ProductOut])
async def list_products(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Product).where(Product.tenant_id == tenant.id))
    return [ProductOut.model_validate(p) for p in res.scalars().all()]


@router.post("/products", response_model=ProductOut, status_code=201)
async def create_product(
    payload: ProductCreate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    prod = Product(tenant_id=tenant.id, **payload.model_dump())
    db.add(prod)
    await db.commit()
    await db.refresh(prod)
    return ProductOut.model_validate(prod)


@router.patch("/products/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: int,
    payload: ProductUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    prod = (
        await db.execute(
            select(Product).where(Product.id == product_id, Product.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(prod, field, value)
    await db.commit()
    await db.refresh(prod)
    return ProductOut.model_validate(prod)


@router.delete("/products/{product_id}")
async def delete_product(
    product_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    prod = (
        await db.execute(
            select(Product).where(Product.id == product_id, Product.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    await db.delete(prod)
    await db.commit()
    return {"ok": True, "deleted_id": product_id}


# --- Promociones ---
@router.get("/promotions", response_model=list[PromotionOut])
async def list_promotions(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Promotion).where(Promotion.tenant_id == tenant.id))
    return [PromotionOut.model_validate(p) for p in res.scalars().all()]


@router.post("/promotions", response_model=PromotionOut, status_code=201)
async def create_promotion(
    payload: PromotionCreate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    promo = Promotion(tenant_id=tenant.id, **payload.model_dump())
    db.add(promo)
    await db.commit()
    await db.refresh(promo)
    return PromotionOut.model_validate(promo)


@router.patch("/promotions/{promo_id}", response_model=PromotionOut)
async def update_promotion(
    promo_id: int,
    payload: PromotionUpdate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    promo = (
        await db.execute(
            select(Promotion).where(Promotion.id == promo_id, Promotion.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not promo:
        raise HTTPException(status_code=404, detail="Promocion no encontrada")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(promo, field, value)
    await db.commit()
    await db.refresh(promo)
    return PromotionOut.model_validate(promo)


@router.delete("/promotions/{promo_id}")
async def delete_promotion(
    promo_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    promo = (
        await db.execute(
            select(Promotion).where(Promotion.id == promo_id, Promotion.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not promo:
        raise HTTPException(status_code=404, detail="Promocion no encontrada")
    await db.delete(promo)
    await db.commit()
    return {"ok": True, "deleted_id": promo_id}


# --- Difusion Masiva (encola en Redis DB 1 para Parte 3 Worker anti-bloqueo) ---
@router.post("/broadcast/enqueue")
async def enqueue_broadcast(
    payload: BroadcastRequest,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    cust_res = await db.execute(select(Customer).where(Customer.tenant_id == tenant.id))
    customers = cust_res.scalars().all()
    if not customers:
        return {"ok": True, "queued_recipients": 0, "detail": "Aun no tienes clientes registrados."}

    for c in customers:
        job = {
            "tenant_slug": tenant.slug,
            "to": c.phone,
            "customer_name": c.name,
            "text": payload.message.replace("{nombre}", c.name),
            "image_url": payload.image_url,
        }
        await redis_client.rpush("worker:queue:broadcasts", json.dumps(job))

    return {
        "ok": True,
        "queued_recipients": len(customers),
        "queue": "worker:queue:broadcasts",
        "note": "Los mensajes saldran con pausas anti-bloqueo cuando el Worker (Parte 3) este activo.",
    }


# --- Reporte de Comisiones y Mapa de Horas Muertas ---
@router.get("/reports/commissions")
async def commissions_report(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(
            User.id,
            User.name,
            User.commission_rate,
            func.count(Transaction.id).label("services_count"),
            func.coalesce(func.sum(Transaction.total_cop), 0).label("gross_cop"),
            func.coalesce(func.sum(Transaction.barber_commission_cop), 0).label("barber_payout_cop"),
            func.coalesce(func.sum(Transaction.shop_amount_cop), 0).label("shop_net_cop"),
        )
        .join(Transaction, Transaction.barber_id == User.id, isouter=True)
        .where(User.tenant_id == tenant.id, User.role.in_(["owner", "barber"]))
        .group_by(User.id)
    )
    rows = [
        {
            "barber_id": r.id,
            "barber_name": r.name,
            "commission_rate": r.commission_rate,
            "services_count": int(r.services_count or 0),
            "gross_cop": int(r.gross_cop or 0),
            "barber_payout_cop": int(r.barber_payout_cop or 0),
            "shop_net_cop": int(r.shop_net_cop or 0),
        }
        for r in res.all()
    ]
    return {"tenant": tenant.slug, "commissions": rows}


@router.get("/reports/dead-hours")
async def dead_hours_heatmap(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Appointment.scheduled_at).where(
            Appointment.tenant_id == tenant.id,
            Appointment.status.in_(["confirmed", "completed"]),
        )
    )
    counter: Counter[tuple[int, int]] = Counter()
    for (sched,) in res.all():
        counter[(sched.weekday(), sched.hour)] += 1

    days = ["Lun", "Mar", "Mie", "Jue", "Vie", "Sab", "Dom"]
    heatmap = []
    for day_idx, day_name in enumerate(days):
        hours = {
            f"{h:02d}:00": counter.get((day_idx, h), 0)
            for h in range(tenant.open_hour, tenant.close_hour)
        }
        heatmap.append({"day": day_name, "hours": hours})
    return {"tenant": tenant.slug, "heatmap": heatmap}


# --- Generador de QR PNG listo para imprimir ---
@router.get("/qr-poster")
async def generate_qr_png(tenant: Tenant = Depends(get_user_tenant)):
    url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/b/{tenant.slug}"
    img = qrcode.make(url)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="image/png",
        headers={"Content-Disposition": f'inline; filename="qr-{tenant.slug}.png"'},
    )


# --- Conexion WhatsApp de la Barberia (via Parte 1 wa-gateway) ---
@router.post("/whatsapp/connect")
async def connect_whatsapp(tenant: Tenant = Depends(get_user_tenant)):
    try:
        return await wa_provider.start_session(tenant.slug)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.get("/whatsapp/status")
async def whatsapp_status(tenant: Tenant = Depends(get_user_tenant)):
    try:
        return await wa_provider.get_status(tenant.slug)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.delete("/whatsapp/disconnect")
async def disconnect_whatsapp(
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    try:
        data = await wa_provider.delete_session(tenant.slug)
        tenant.wa_status = "disconnected"
        tenant.wa_connected_phone = None
        await db.commit()
        return data
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


# --- Subida real de imagenes (WebP) ---
@router.post("/upload")
async def upload_owner_image(
    file: UploadFile = File(...),
    folder: str = Query(default="media"),
    tenant: Tenant = Depends(get_user_tenant),
):
    url = await save_image_as_webp(tenant.slug, file, subfolder=folder)
    return {"ok": True, "url": url}


# --- Cierre de Caja Diario y Gastos ---
@router.get("/cash-close")
async def get_daily_cash_close(
    target_date: date | None = Query(default=None),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    day = target_date or date.today()
    start = datetime.combine(day, datetime.min.time())
    end = datetime.combine(day, datetime.max.time())

    tx_rows = (
        await db.execute(
            select(Transaction).where(
                Transaction.tenant_id == tenant.id,
                Transaction.created_at >= start,
                Transaction.created_at <= end,
            )
        )
    ).scalars().all()

    exp_rows = (
        await db.execute(
            select(Expense)
            .where(
                Expense.tenant_id == tenant.id,
                Expense.created_at >= start,
                Expense.created_at <= end,
            )
            .order_by(Expense.created_at.desc())
        )
    ).scalars().all()

    by_method: dict[str, int] = {
        "efectivo": 0,
        "nequi": 0,
        "daviplata": 0,
        "tarjeta": 0,
        "transferencia": 0,
    }
    gross_cop = 0
    barber_payout_cop = 0
    shop_net_cop = 0
    tips_cop = 0

    for tx in tx_rows:
        gross_cop += tx.total_cop
        barber_payout_cop += tx.barber_commission_cop
        shop_net_cop += tx.shop_amount_cop
        tips_cop += tx.tip_cop
        by_method[tx.payment_method] = by_method.get(tx.payment_method, 0) + tx.total_cop

    total_expenses_cop = sum(e.amount_cop for e in exp_rows)
    net_cash_cop = shop_net_cop - total_expenses_cop

    return {
        "date": day.isoformat(),
        "transactions_count": len(tx_rows),
        "gross_cop": gross_cop,
        "barber_payout_cop": barber_payout_cop,
        "shop_net_cop": shop_net_cop,
        "tips_cop": tips_cop,
        "by_method": by_method,
        "total_expenses_cop": total_expenses_cop,
        "net_after_expenses_cop": net_cash_cop,
        "expenses": [ExpenseOut.model_validate(e) for e in exp_rows],
    }


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
async def create_expense(
    payload: ExpenseCreate,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    exp = Expense(tenant_id=tenant.id, **payload.model_dump())
    db.add(exp)
    await db.commit()
    await db.refresh(exp)
    return ExpenseOut.model_validate(exp)


@router.delete("/expenses/{expense_id}")
async def delete_expense(
    expense_id: int,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    exp = (
        await db.execute(
            select(Expense).where(Expense.id == expense_id, Expense.tenant_id == tenant.id)
        )
    ).scalar_one_or_none()
    if not exp:
        raise HTTPException(status_code=404, detail="Gasto no encontrado")
    await db.delete(exp)
    await db.commit()
    return {"ok": True, "deleted_id": expense_id}


@router.post("/cash-close/send-wa")
async def send_cash_close_whatsapp(
    target_date: date | None = Query(default=None),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    summary = await get_daily_cash_close(target_date=target_date, tenant=tenant, db=db)
    target_phone = tenant.whatsapp_phone or tenant.wa_connected_phone
    if not target_phone:
        raise HTTPException(status_code=400, detail="Configura el numero WhatsApp del dueno en Branding primero")

    def cop(v: int) -> str:
        return f"${v:,.0f}".replace(",", ".")

    bm = summary["by_method"]
    msg = (
        f"📊 *Cierre de Caja — {tenant.name}*\n"
        f"📅 Fecha: *{summary['date']}*\n"
        f"✂️ Servicios cobrados: *{summary['transactions_count']}*\n\n"
        f"💵 Efectivo: {cop(bm.get('efectivo', 0))}\n"
        f"📱 Nequi: {cop(bm.get('nequi', 0))}\n"
        f"📱 Daviplata: {cop(bm.get('daviplata', 0))}\n"
        f"💳 Tarjeta/Transf: {cop(bm.get('tarjeta', 0) + bm.get('transferencia', 0))}\n\n"
        f"💰 Total Bruto: *{cop(summary['gross_cop'])}*\n"
        f"💈 Comisiones Barberos: {cop(summary['barber_payout_cop'])}\n"
        f"🧾 Gastos del dia: {cop(summary['total_expenses_cop'])}\n"
        f"✅ *Neto Real Casa: {cop(summary['net_after_expenses_cop'])}*"
    )
    try:
        await wa_provider.send_message(tenant.slug, target_phone, msg, simulate_typing=False)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"No se pudo enviar por WhatsApp: {exc}")
    return {"ok": True, "sent_to": target_phone}


# --- CRM de Clientes ---
@router.get("/customers")
async def list_crm_customers(
    inactive_days: int = Query(default=0, ge=0),
    q: str = Query(default=""),
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    custs = (
        await db.execute(
            select(Customer)
            .where(Customer.tenant_id == tenant.id)
            .order_by(Customer.last_visit_at.desc(), Customer.created_at.desc())
        )
    ).scalars().all()

    barbers = {
        b.id: b.name
        for b in (
            await db.execute(select(User).where(User.tenant_id == tenant.id))
        ).scalars().all()
    }

    # Gasto acumulado por cliente (via appointments -> transactions)
    spend_rows = (
        await db.execute(
            select(
                Appointment.customer_id,
                func.count(Transaction.id).label("tx_count"),
                func.coalesce(func.sum(Transaction.total_cop), 0).label("spent_cop"),
            )
            .join(Transaction, Transaction.appointment_id == Appointment.id)
            .where(Appointment.tenant_id == tenant.id)
            .group_by(Appointment.customer_id)
        )
    ).all()
    spend_map = {r.customer_id: (int(r.tx_count), int(r.spent_cop)) for r in spend_rows}

    now = datetime.now()
    q_clean = q.strip().lower()
    items = []
    for c in custs:
        if q_clean and q_clean not in (c.name or "").lower() and q_clean not in (c.phone or ""):
            continue
        ref_dt = c.last_visit_at or c.created_at
        days_since = max(0, (now - ref_dt).days) if ref_dt else 0
        if inactive_days > 0 and days_since < inactive_days:
            continue
        tx_count, spent_cop = spend_map.get(c.id, (0, 0))
        items.append(
            {
                "id": c.id,
                "name": c.name,
                "phone": c.phone,
                "loyalty_stamps": c.loyalty_stamps,
                "no_show_count": c.no_show_count,
                "favorite_barber_name": barbers.get(c.favorite_barber_id),
                "style_notes": c.style_notes,
                "last_cut_photo_url": c.last_cut_photo_url,
                "last_visit_at": c.last_visit_at.isoformat() if c.last_visit_at else None,
                "days_since_visit": days_since,
                "completed_cuts": tx_count,
                "total_spent_cop": spent_cop,
            }
        )
    return {"total": len(items), "customers": items}


@router.post("/customers/reengage")
async def reengage_inactive_customers(
    payload: ReengageRequest,
    tenant: Tenant = Depends(get_user_tenant),
    db: AsyncSession = Depends(get_db),
):
    cutoff = datetime.now() - timedelta(days=payload.inactive_days)
    custs = (
        await db.execute(
            select(Customer).where(Customer.tenant_id == tenant.id)
        )
    ).scalars().all()

    targets = [
        c for c in custs if (c.last_visit_at or c.created_at) and (c.last_visit_at or c.created_at) <= cutoff
    ]
    for c in targets:
        job = {
            "tenant_slug": tenant.slug,
            "to": c.phone,
            "customer_name": c.name,
            "text": payload.message.replace("{nombre}", c.name),
            "image_url": None,
        }
        await redis_client.rpush("worker:queue:broadcasts", json.dumps(job))

    return {"ok": True, "queued_recipients": len(targets), "inactive_days": payload.inactive_days}
