import redis.asyncio as aioredis
from config import get_settings

settings = get_settings()
redis_client: aioredis.Redis = None

def get_redis() -> aioredis.Redis: return redis_client

async def connect():
    global redis_client
    redis_client = aioredis.from_url(settings.redis_url, encoding="utf-8", decode_responses=True)
    await redis_client.ping()
    print("✓ Redis connected")

async def disconnect():
    global redis_client
    if redis_client:
        await redis_client.close()

async def get_redis_client():
    return get_redis()
