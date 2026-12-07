import asyncio
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database.mongodb import connect, disconnect as disconnect_mongo
from database.redis import connect as connect_redis, disconnect as disconnect_redis
from agent.poller import start_event_poller
from websocket import session_ws

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup ──────────────────────────────────────────────────────────────
    await connect()
    await connect_redis()

    poller_task = asyncio.create_task(start_event_poller())

    yield  # FastAPI serves requests here

    # ── Shutdown ─────────────────────────────────────────────────────────────
    poller_task.cancel()
    try:
        await poller_task
    except asyncio.CancelledError:
        pass

    await disconnect_mongo()
    await disconnect_redis()


app = FastAPI(
    title="FocusMirror API",
    description="Real-time cognitive load and attention monitoring system",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:80"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from api.auth        import router as auth_router
from api.sessions    import router as sessions_router
from api.dl          import router as dl_router
from api.focus       import router as focus_router
from api.users       import router as users_router
from api.preferences import router as preferences_router
from api.privacy     import router as privacy_router
from websocket.session_ws import router as ws_router

app.include_router(auth_router)

@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "service": "focusmirror-backend"}

app.include_router(sessions_router)
app.include_router(dl_router, prefix="/api/dl", tags=["DL"])
app.include_router(focus_router)
app.include_router(users_router)
app.include_router(preferences_router)
app.include_router(privacy_router)
app.include_router(ws_router, prefix="/ws")
