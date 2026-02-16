"""Location tracking routes."""

from fastapi import APIRouter, Depends, HTTPException, status
import asyncio
from app import database
from app.models import LocationUpdate, LocationUpdateResponse, BatchLocationUpdate
from app.dependencies import get_current_user
from app.websocket import broadcast_location_update, broadcast_trip_status

router = APIRouter(tags=["location"])


@router.post("/api/trips/{trip_id}/location", response_model=LocationUpdateResponse, status_code=status.HTTP_201_CREATED)
async def post_location(trip_id: int, location_data: LocationUpdate, current_user: dict = Depends(get_current_user)):
    """Post GPS location update for a trip (agent only)"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        # Get trip
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        user_id = current_user["id"]
        user_role = current_user["role"]

        # Verify user is the assigned agent or admin
        if user_role != "admin" and trip["assigned_agent_id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the assigned agent can post location updates"
            )

        # Validate coordinates
        if not (-90 <= location_data.latitude <= 90):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid latitude (must be between -90 and 90)"
            )

        if not (-180 <= location_data.longitude <= 180):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid longitude (must be between -180 and 180)"
            )

        # Insert location update
        query = """
            INSERT INTO location_updates (trip_id, agent_id, latitude, longitude, accuracy, source)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING *
        """
        cursor.execute(query, (
            trip_id,
            user_id,
            location_data.latitude,
            location_data.longitude,
            location_data.accuracy,
            'gps'
        ))

        location = cursor.fetchone()

        # Update trip status to in_progress if it's scheduled
        status_changed = False
        if trip["status"] == "scheduled":
            cursor.execute("""
                UPDATE trips
                SET status = 'in_progress', actual_start = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = %s
            """, (trip_id,))
            status_changed = True

        conn.commit()
    finally:
        cursor.close()
        conn.close()

    # Broadcast location update via WebSocket
    asyncio.ensure_future(broadcast_location_update(trip_id, {
        "latitude": float(location["latitude"]),
        "longitude": float(location["longitude"]),
        "accuracy": float(location["accuracy"]) if location["accuracy"] else None,
        "timestamp": location["timestamp"].isoformat(),
        "source": location["source"],
    }))

    if status_changed:
        asyncio.ensure_future(broadcast_trip_status(trip_id, "in_progress"))

    return LocationUpdateResponse(**location)


@router.get("/api/trips/{trip_id}/location/latest")
async def get_latest_location(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get the most recent location update for a trip"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        # Get trip
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        user_id = current_user["id"]
        user_role = current_user["role"]

        # Verify user has access to this trip
        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id and
                trip["assigned_clinician_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        # Get latest location
        cursor.execute("""
            SELECT *, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - timestamp)) as seconds_ago
            FROM location_updates
            WHERE trip_id = %s
            ORDER BY timestamp DESC
            LIMIT 1
        """, (trip_id,))

        location = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    if not location:
        return {"message": "No location updates yet"}

    return {
        "latitude": float(location["latitude"]),
        "longitude": float(location["longitude"]),
        "accuracy": float(location["accuracy"]) if location["accuracy"] else None,
        "timestamp": location["timestamp"].isoformat(),
        "seconds_ago": int(location["seconds_ago"])
    }


@router.get("/api/trips/{trip_id}/location/history")
async def get_location_history(
    trip_id: int,
    limit: int = 100,
    current_user: dict = Depends(get_current_user)
):
    """Get location history for a trip"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        # Get trip
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        user_id = current_user["id"]
        user_role = current_user["role"]

        # Verify user has access to this trip
        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id and
                trip["assigned_clinician_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        # Get location history
        cursor.execute("""
            SELECT latitude, longitude, accuracy, timestamp
            FROM location_updates
            WHERE trip_id = %s
            ORDER BY timestamp DESC
            LIMIT %s
        """, (trip_id, limit))

        locations = cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

    return {
        "locations": [
            {
                "latitude": float(loc["latitude"]),
                "longitude": float(loc["longitude"]),
                "accuracy": float(loc["accuracy"]) if loc["accuracy"] else None,
                "timestamp": loc["timestamp"].isoformat()
            }
            for loc in locations
        ]
    }


@router.post("/api/trips/{trip_id}/location/batch")
async def post_location_batch(trip_id: int, batch_data: BatchLocationUpdate, current_user: dict = Depends(get_current_user)):
    """Batch upload location updates (for offline buffer flush)"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        user_id = current_user["id"]
        user_role = current_user["role"]

        if user_role != "admin" and trip["assigned_agent_id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the assigned agent can post location updates"
            )

        inserted_count = 0
        latest_location = None

        for loc in batch_data.locations:
            if not (-90 <= loc.latitude <= 90) or not (-180 <= loc.longitude <= 180):
                continue

            cursor.execute("""
                INSERT INTO location_updates (trip_id, agent_id, latitude, longitude, accuracy, timestamp, source)
                VALUES (%s, %s, %s, %s, %s, COALESCE(%s, CURRENT_TIMESTAMP), %s)
                RETURNING *
            """, (
                trip_id, user_id,
                loc.latitude, loc.longitude, loc.accuracy,
                loc.timestamp, 'gps'
            ))
            latest_location = cursor.fetchone()
            inserted_count += 1

        # Update trip status if needed
        status_changed = False
        if inserted_count > 0 and trip["status"] == "scheduled":
            cursor.execute("""
                UPDATE trips
                SET status = 'in_progress', actual_start = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = %s
            """, (trip_id,))
            status_changed = True

        conn.commit()

        # Broadcast latest location via WebSocket
        if latest_location:
            asyncio.ensure_future(broadcast_location_update(trip_id, {
                "latitude": float(latest_location["latitude"]),
                "longitude": float(latest_location["longitude"]),
                "accuracy": float(latest_location["accuracy"]) if latest_location["accuracy"] else None,
                "timestamp": latest_location["timestamp"].isoformat(),
                "source": latest_location["source"],
            }))

        if status_changed:
            asyncio.ensure_future(broadcast_trip_status(trip_id, "in_progress"))

        return {"count": inserted_count}
    finally:
        cursor.close()
        conn.close()
