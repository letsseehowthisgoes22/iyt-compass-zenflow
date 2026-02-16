from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from typing import Optional
import asyncio
import os
from pathlib import Path
from app.database import init_db, open_pool, close_pool
from app.websocket import sio, broadcast_location_update, broadcast_tracking_mode_changed
from app.flight import update_all_flights
from app import database
import socketio
import logging

# Import all route modules
from app.routes import auth, trips, users, documents, location, messages, devices, flight, milestones, expenses, parent_forms

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage application startup and shutdown."""
    global _flight_scheduler_task
    open_pool()
    init_db()
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    _flight_scheduler_task = asyncio.create_task(_flight_tracking_loop())
    yield
    if _flight_scheduler_task:
        _flight_scheduler_task.cancel()
        try:
            await _flight_scheduler_task
        except asyncio.CancelledError:
            pass
    close_pool()


app = FastAPI(lifespan=lifespan)

# CORS configuration — restrict origins in production via CORS_ORIGINS env var
_cors_origins_raw = os.getenv("CORS_ORIGINS", "")
CORS_ORIGINS = (
    [o.strip() for o in _cors_origins_raw.split(",") if o.strip()]
    if _cors_origins_raw
    else ["http://localhost:8081", "http://localhost:19006", "http://localhost:3000"]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Wrap FastAPI app with Socket.io ASGI middleware
socket_app = socketio.ASGIApp(sio, other_asgi_app=app)

UPLOAD_DIR = Path("./uploads")

flight_logger = logging.getLogger("flight_scheduler")

# Flight tracking update interval: 5 minutes
FLIGHT_UPDATE_INTERVAL_SECONDS = 300

_flight_scheduler_task: Optional[asyncio.Task] = None


async def _flight_tracking_loop():
    """Periodically update flight tracking for all in-progress trips with flights."""
    while True:
        try:
            await asyncio.sleep(FLIGHT_UPDATE_INTERVAL_SECONDS)
            changes = await update_all_flights()
            for change in changes:
                trip_id = change["trip_id"]
                mode = change["mode"]
                flight_logger.info("Trip %d tracking mode changed to %s", trip_id, mode)
                await broadcast_tracking_mode_changed(trip_id, mode)
                if mode == "flight":
                    # Broadcast latest flight position as a location update
                    conn = database.get_db_connection()
                    cursor = conn.cursor()
                    try:
                        cursor.execute(
                            """
                            SELECT latitude, longitude, accuracy, timestamp, source
                            FROM location_updates
                            WHERE trip_id = %s
                            ORDER BY timestamp DESC
                            LIMIT 1
                            """,
                            (trip_id,),
                        )
                        loc = cursor.fetchone()
                        if loc:
                            await broadcast_location_update(trip_id, {
                                "latitude": float(loc["latitude"]),
                                "longitude": float(loc["longitude"]),
                                "accuracy": float(loc["accuracy"]) if loc["accuracy"] else None,
                                "timestamp": loc["timestamp"].isoformat(),
                                "source": loc["source"],
                            })
                    finally:
                        cursor.close()
                        conn.close()
        except asyncio.CancelledError:
            break
        except Exception as e:
            flight_logger.error("Flight tracking loop error: %s", e)
            await asyncio.sleep(30)



@app.get("/healthz")
async def healthz():
    return {"status": "ok"}


# Mount all routers
app.include_router(auth.router)
app.include_router(trips.router)
app.include_router(users.router)
app.include_router(documents.router)
app.include_router(location.router)
app.include_router(messages.router)
app.include_router(devices.router)
app.include_router(flight.router)
app.include_router(milestones.router)
app.include_router(expenses.router)
app.include_router(parent_forms.router)
