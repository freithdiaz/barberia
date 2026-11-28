import redis.asyncio as aioredis
from app.core.config import settings

# Cliente asincrono apuntando a Redis DB 1 (nunca DB 0)
redis_client = aioredis.from_url(
    settings.REDIS_URL,
    decode_responses=True,
    max_connections=30,
)


async def get_redis() -> aioredis.Redis:
    return redis_client
