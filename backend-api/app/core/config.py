from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_ENV: str = "development"
    APP_NAME: str = "Barberia SaaS API"
    PUBLIC_BASE_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = "*"

    DATABASE_URL: str = (
        "mysql+aiomysql://barberia_user:barberia_pass_2026@mariadb:3306/barberia_saas?charset=utf8mb4"
    )
    # DB 1 reservada para backend/worker. NUNCA usar DB 0 (reservada a wa-gateway).
    REDIS_URL: str = "redis://redis:6379/1"

    JWT_SECRET: str = "cambia_este_secreto_jwt_por_uno_largo_y_aleatorio_2026"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 1440

    SUPER_ADMIN_EMAIL: str = "admin@barberiasaas.co"
    SUPER_ADMIN_PASSWORD: str = "AdminBarberia2026!"
    SUPER_ADMIN_NAME: str = "Super Admin SaaS"

    WA_GATEWAY_URL: str = "http://wa-gateway:3001"
    INTERNAL_API_KEY: str = "barberia_super_secreta_2026"

    @property
    def cors_origins_list(self) -> list[str]:
        if self.CORS_ORIGINS.strip() == "*":
            return ["*"]
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()
