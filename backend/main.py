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

from api import auth, sessions, focus, users, preferences, privacy, dl

app.include_router(auth.router,        prefix="/api/auth",        tags=["Auth"])
app.include_router(sessions.router,    prefix="/api/session",     tags=["Sessions"])
app.include_router(focus.router,       prefix="/api/focus",       tags=["Focus"])
app.include_router(users.router,       prefix="/api/user",        tags=["Users"])
app.include_router(preferences.router, prefix="/api/preferences", tags=["Preferences"])
app.include_router(privacy.router,     prefix="/api/privacy",     tags=["Privacy"])
app.include_router(dl.router,          prefix="/api/dl",          tags=["DL Pipeline"])
app.include_router(session_ws.router,  prefix="/ws",              tags=["WebSocket"])


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "service": "focusmirror-backend"}