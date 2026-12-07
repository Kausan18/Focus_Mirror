"""
agent/poller.py
---------------
Background event poller. Runs as a FastAPI lifespan background task.

Every POLL_INTERVAL_SECONDS it queries MongoDB for events where
agentProcessed=False and feeds each one to run_agent().

Why a poller and not an inline call in the prediction endpoint?
  The prediction endpoint must return in milliseconds — it cannot wait
  for LLM response times (1–5 seconds). The poller runs independently,
  so the DL pipeline is never blocked by agent latency.

Usage in main.py:
  from agent.poller import start_event_poller

  @asynccontextmanager
  async def lifespan(app: FastAPI):
      await connect_databases()
      poller_task = asyncio.create_task(start_event_poller())
      yield
      poller_task.cancel()
      await disconnect_databases()
"""

import asyncio
import logging
from datetime import datetime, timezone

from database.mongodb import get_database
from agent.graph import run_agent

logger = logging.getLogger(__name__)

POLL_INTERVAL_SECONDS: int = 5   # how often to check for new events
MAX_EVENTS_PER_POLL: int = 10    # process at most N events per cycle (backlog guard)


async def start_event_poller() -> None:
    """
    Infinite loop — runs for the lifetime of the FastAPI process.
    Cancelled cleanly by the lifespan context manager on shutdown.
    """
    logger.info("[poller] Event poller started.")

    while True:
        try:
            await _poll_once()
        except asyncio.CancelledError:
            logger.info("[poller] Event poller cancelled — shutting down.")
            raise
        except Exception as e:
            # Never let the poller crash the whole process — log and continue
            logger.error(f"[poller] Unexpected error in poll cycle: {e}", exc_info=True)

        await asyncio.sleep(POLL_INTERVAL_SECONDS)


async def _poll_once() -> None:
    """
    Single poll cycle:
      1. Query for unprocessed events
      2. Run agent on each one (sequentially — avoids concurrent LLM calls per session)
    """
    db = await get_database()

    cursor = db.events.find(
        {"agentProcessed": False},
        sort=[("timestamp", 1)],   # oldest first — FIFO
        limit=MAX_EVENTS_PER_POLL,
    )

    events = await cursor.to_list(length=MAX_EVENTS_PER_POLL)

    if not events:
        return

    logger.info(f"[poller] Found {len(events)} unprocessed event(s).")

    for event_doc in events:
        try:
            await run_agent(event_doc)
        except Exception as e:
            # One bad event must not block others
            logger.error(
                f"[poller] run_agent failed for event {event_doc.get('_id')}: {e}",
                exc_info=True,
            )
            # Still mark it processed to prevent infinite retry loops
            try:
                await db.events.update_one(
                    {"_id": event_doc["_id"]},
                    {
                        "$set": {
                            "agentProcessed": True,
                            "processedAt": datetime.now(timezone.utc),
                            "processingError": str(e),
                        }
                    },
                )
            except Exception as mark_err:
                logger.error(f"[poller] Could not mark failed event: {mark_err}")