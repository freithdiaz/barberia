import re
import unicodedata
from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field, model_validator


def _slugify_text(value: str) -> str:
    normalized = (
        unicodedata.normalize("NFKD", value or "")
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", normalized.strip().lower())
    slug = re.sub(r"-{2,}", "-", slug).strip("-")
    return slug[:64]


# --- Auth ---
class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    id: int
    tenant_id: int | None
    role: str
    name: str
    email: str
    phone: str | None = None
    avatar_url: str | None = None
    specialty: str | None = None
    commission_rate: float
    is_busy: bool
    busy_message: str | None = None
    is_active: bool
    weekly_schedule_json: str | None = None

    model_config = {"from_attributes": True}


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Super Admin / Tenants ---
class TenantCreateRequest(BaseModel):
    slug: str = Field(..., pattern=r"^[a-z0-9_-]{2,64}$")
    name: str = Field(..., min_length=2, max_length=120)
    address: str | None = None
    whatsapp_phone: str | None = None
    plan: str = Field(default="barrio", pattern=r"^(silla|barrio|estudio)$")
    monthly_price_cop: int = 85000
    trial_days: int = 90
    owner_name: str
    owner_email: str
    owner_password: str = Field(..., min_length=6)

    @model_validator(mode="before")
    @classmethod
    def normalize_slug(cls, data: Any) -> Any:
        if isinstance(data, dict):
            raw = data.get("slug") or data.get("name") or ""
            data["slug"] = _slugify_text(str(raw))
        return data


class TenantStatusUpdate(BaseModel):
    status: str = Field(..., pattern=r"^(trial|active|suspended)$")
    plan: str | None = Field(default=None, pattern=r"^(silla|barrio|estudio)$")
    monthly_price_cop: int | None = None
    trial_ends_at: datetime | None = None


class TenantBrandingUpdate(BaseModel):
    name: str | None = None
    logo_url: str | None = None
    accent_color: str | None = None
    address: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    whatsapp_phone: str | None = None
    google_maps_url: str | None = None
    loyalty_target_cuts: int | None = None
    open_hour: int | None = Field(default=None, ge=5, le=14)
    close_hour: int | None = Field(default=None, ge=15, le=23)
    bot_only_when_busy: bool | None = None
    weekly_schedule_json: str | None = None
    cancel_min_hours: int | None = Field(default=None, ge=0, le=48)


class TenantOut(BaseModel):
    id: int
    slug: str
    name: str
    logo_url: str | None = None
    accent_color: str
    address: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    whatsapp_phone: str | None = None
    google_maps_url: str | None = None
    plan: str
    monthly_price_cop: int
    status: str
    trial_ends_at: datetime | None = None
    wa_status: str
    wa_connected_phone: str | None = None
    loyalty_target_cuts: int
    open_hour: int
    close_hour: int
    bot_only_when_busy: bool = False
    weekly_schedule_json: str | None = None
    cancel_min_hours: int = 2

    model_config = {"from_attributes": True}


# --- Equipo de Barberos ---
class BarberCreateRequest(BaseModel):
    name: str
    email: str
    password: str = Field(..., min_length=6)
    phone: str | None = None
    specialty: str | None = None
    commission_rate: float = Field(default=0.50, ge=0.0, le=1.0)


class BarberUpdate(BaseModel):
    name: str | None = None
    phone: str | None = None
    avatar_url: str | None = None
    specialty: str | None = None
    commission_rate: float | None = Field(default=None, ge=0.0, le=1.0)
    is_active: bool | None = None
    weekly_schedule_json: str | None = None


class BarberScheduleUpdate(BaseModel):
    weekly_schedule_json: str | None = None


class BarberBusyToggle(BaseModel):
    is_busy: bool
    busy_message: str | None = None


# --- Catalogo: Servicios, Productos, Promos ---
class ServiceCreate(BaseModel):
    name: str
    description: str | None = None
    price_cop: int = Field(..., ge=0)
    duration_min: int = Field(default=30, ge=10, le=240)
    is_combo: bool = False
    image_url: str | None = None


class ServiceUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    price_cop: int | None = Field(default=None, ge=0)
    duration_min: int | None = Field(default=None, ge=10, le=240)
    is_combo: bool | None = None
    image_url: str | None = None
    is_active: bool | None = None


class ServiceOut(BaseModel):
    id: int
    name: str
    description: str | None = None
    price_cop: int
    duration_min: int
    is_combo: bool
    image_url: str | None = None
    is_active: bool

    model_config = {"from_attributes": True}


class HaircutStyleCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: str | None = None
    service_id: int | None = None
    image_url: str | None = None


class HaircutStyleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = None
    service_id: int | None = None
    image_url: str | None = None
    is_active: bool | None = None


class HaircutStyleOut(BaseModel):
    id: int
    service_id: int | None = None
    name: str
    description: str | None = None
    image_url: str | None = None
    is_active: bool

    model_config = {"from_attributes": True}


class ProductCreate(BaseModel):
    name: str
    price_cop: int = Field(..., ge=0)
    stock: int = Field(default=0, ge=0)


class ProductUpdate(BaseModel):
    name: str | None = None
    price_cop: int | None = Field(default=None, ge=0)
    stock: int | None = Field(default=None, ge=0)
    is_active: bool | None = None


class ProductOut(BaseModel):
    id: int
    name: str
    price_cop: int
    stock: int
    is_active: bool

    model_config = {"from_attributes": True}


class PromotionCreate(BaseModel):
    title: str
    description: str | None = None
    discount_text: str | None = None
    valid_until: datetime | None = None


class PromotionUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    discount_text: str | None = None
    valid_until: datetime | None = None
    is_active: bool | None = None


class PromotionOut(BaseModel):
    id: int
    title: str
    description: str | None = None
    discount_text: str | None = None
    valid_until: datetime | None = None
    is_active: bool

    model_config = {"from_attributes": True}


# --- Citas, Fila Virtual y Caja ---
class PublicBookingRequest(BaseModel):
    barber_id: int
    service_id: int
    scheduled_at: datetime
    customer_name: str = Field(..., min_length=2, max_length=120)
    customer_phone: str = Field(..., min_length=7, max_length=32)
    set_favorite_barber: bool = False
    notes: str | None = None


class VirtualQueueJoinRequest(BaseModel):
    barber_id: int | None = None
    service_id: int | None = None
    customer_name: str = Field(..., min_length=2, max_length=120)
    customer_phone: str = Field(..., min_length=7, max_length=32)


class ProductSaleItem(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1)


class CompleteAppointmentRequest(BaseModel):
    payment_method: str = Field(default="efectivo", pattern=r"^(efectivo|nequi|daviplata|tarjeta|transferencia)$")
    tip_cop: int = Field(default=0, ge=0)
    products: list[ProductSaleItem] = Field(default_factory=list)
    style_notes: str | None = None
    last_cut_photo_url: str | None = None


class ScheduleBlockCreate(BaseModel):
    start_at: datetime
    end_at: datetime
    reason: str = "Almuerzo / Diligencia"


class BroadcastRequest(BaseModel):
    message: str = Field(..., min_length=5, max_length=1000)
    image_url: str | None = None


class ExpenseCreate(BaseModel):
    description: str = Field(..., min_length=2, max_length=200)
    category: str = Field(default="insumos", max_length=64)
    amount_cop: int = Field(..., ge=1)


class ExpenseOut(BaseModel):
    id: int
    description: str
    category: str
    amount_cop: int
    created_at: datetime

    model_config = {"from_attributes": True}


class PublicCancelRequest(BaseModel):
    customer_phone: str = Field(..., min_length=7, max_length=32)


class PublicReviewCreate(BaseModel):
    appointment_id: int
    rating: int = Field(..., ge=1, le=5)
    comment: str | None = Field(default=None, max_length=300)
    customer_phone: str | None = None


class ReengageRequest(BaseModel):
    inactive_days: int = Field(default=20, ge=1, le=365)
    message: str = Field(..., min_length=5, max_length=1000)


# --- Webhook interno desde Parte 1 (wa-gateway) ---
class WaWebhookPayload(BaseModel):
    event: str
    tenantId: str
    messageId: str | None = None
    from_: str | None = Field(default=None, alias="from")
    replyJid: str | None = None
    pushName: str | None = None
    text: str | None = None
    timestamp: int | None = None
    qrDataUrl: str | None = None
    phone: str | None = None
    statusCode: int | None = None
    emittedAt: str | None = None

    model_config = {"populate_by_name": True}
