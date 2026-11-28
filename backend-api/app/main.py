from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text

from app.core.config import settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.core.redis_client import redis_client
from app.core.security import hash_password
from app.models import models  # noqa: F401 - registra todos los modelos en Base.metadata
from app.models.models import User
from app.routers import auth, barber, internal_wa, owner, public, super_admin
from app.services.upload_service import UPLOAD_ROOT

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("barberia_api")


async def seed_super_admin() -> None:
    async with AsyncSessionLocal() as db:
        email = settings.SUPER_ADMIN_EMAIL.strip().lower()
        existing = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if not existing:
            admin = User(
                tenant_id=None,
                role="super_admin",
                name=settings.SUPER_ADMIN_NAME,
                email=email,
                password_hash=hash_password(settings.SUPER_ADMIN_PASSWORD),
                commission_rate=0.0,
            )
            db.add(admin)
            await db.commit()
            logger.info("Super Admin inicial creado: %s", email)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Iniciando %s...", settings.APP_NAME)
    UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Auto-migracion segura para columnas nuevas en MariaDB sin borrar datos existentes
        alter_statements = [
            "ALTER TABLE tenants ADD COLUMN IF NOT EXISTS bot_only_when_busy TINYINT(1) NOT NULL DEFAULT 0",
            "ALTER TABLE tenants ADD COLUMN IF NOT EXISTS weekly_schedule_json TEXT NULL",
            "ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cancel_min_hours INT NOT NULL DEFAULT 2",
            "ALTER TABLE tenants ADD COLUMN IF NOT EXISTS latitude DOUBLE NULL",
            "ALTER TABLE tenants ADD COLUMN IF NOT EXISTS longitude DOUBLE NULL",
            "ALTER TABLE customers ADD COLUMN IF NOT EXISTS wa_lid VARCHAR(64) NULL",
            "CREATE INDEX IF NOT EXISTS ix_customers_tenant_wa_lid ON customers (tenant_id, wa_lid)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_schedule_json TEXT NULL",
            "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_10m_sent TINYINT(1) NOT NULL DEFAULT 0",
        ]
        for stmt in alter_statements:
            try:
                await conn.execute(text(stmt))
            except Exception as exc:
                logger.warning("Migracion opcional omitida (%s): %s", stmt, exc)
    await seed_super_admin()
    yield
    await redis_client.aclose()
    await engine.dispose()
    logger.info("Apagando %s...", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    version="2.1.0",
    description="Backend Multi-Tenant SaaS para Barberias de Barrio",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

Path(UPLOAD_ROOT).mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_ROOT)), name="uploads")

app.include_router(auth.router)
app.include_router(super_admin.router)
app.include_router(owner.router)
app.include_router(barber.router)
app.include_router(public.router)
app.include_router(internal_wa.router)


@app.get("/health", tags=["Health"])
async def health():
    db_ok = False
    redis_ok = False
    try:
        async with AsyncSessionLocal() as db:
            await db.execute(text("SELECT 1"))
            db_ok = True
    except Exception:
        db_ok = False

    try:
        redis_ok = bool(await redis_client.ping())
    except Exception:
        redis_ok = False

    return {
        "ok": db_ok and redis_ok,
        "service": "barberia-backend-api",
        "mariadb": "up" if db_ok else "down",
        "redis_db1": "up" if redis_ok else "down",
    }
