from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    DATABASE_URL: str = (
        "mysql+aiomysql://barberia_user:barberia_pass_2026@mariadb:3306/barberia_saas?charset=utf8mb4"
    )
    # DB 1 reservada para backend/worker. NUNCA usar DB 0 (exclusiva de wa-gateway).
    REDIS_URL: str = "redis://redis:6379/1"

    WA_GATEWAY_URL: str = "http://wa-gateway:3001"
    INTERNAL_API_KEY: str = "barberia_super_secreta_2026"
    PUBLIC_BASE_URL: str = "http://localhost:5173"

    # Pacing anti-bloqueo para difusiones y reactivaciones
    BROADCAST_MIN_DELAY_SEC: int = 10
    BROADCAST_MAX_DELAY_SEC: int = 20
    DAILY_BROADCAST_LIMIT_PER_TENANT: int = 120

    # Intervalos (segundos)
    REMINDER_INTERVAL_SEC: int = 60        # 1 min (precision para recordatorio de 10 min)
    SURVEY_INTERVAL_SEC: int = 900         # 15 min
    REACTIVATION_INTERVAL_SEC: int = 3600  # 1 hora (solo envia entre 9am y 7pm)
    TRIAL_CHECK_INTERVAL_SEC: int = 21600  # 6 horas

    # Reglas de negocio
    REACTIVATION_DAYS: int = 18
    TRIAL_GRACE_DAYS: int = 5


settings = Settings()
