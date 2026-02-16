"""Flight tracking integration using AviationStack API.

Provides:
- fetch_flight_status(flight_number) — fetches live flight data from AviationStack
- update_flight_tracking(trip_id) — checks if GPS is stale, switches to flight tracking
- update_all_flights() — periodic task to update all in-progress trips with flights
- Cache layer using the flight_cache table (5-min TTL)
"""

import os
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

from app import database

logger = logging.getLogger(__name__)

AVIATIONSTACK_API_KEY = os.getenv("AVIATIONSTACK_API_KEY", "")
AVIATIONSTACK_BASE_URL = "http://api.aviationstack.com/v1"

# Cache TTL: 5 minutes
CACHE_TTL_SECONDS = 300

# GPS is considered stale after 5 minutes of no updates
GPS_STALE_THRESHOLD_SECONDS = 300


def _get_cached_flight(flight_number: str) -> Optional[dict]:
    """Return cached flight data if available and not expired."""
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            SELECT cached_data, cached_at, expires_at
            FROM flight_cache
            WHERE flight_number = %s
              AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
            ORDER BY cached_at DESC
            LIMIT 1
            """,
            (flight_number,),
        )
        row = cursor.fetchone()
        if not row or not row.get("cached_data"):
            return None

        data = row["cached_data"] if isinstance(row["cached_data"], dict) else json.loads(row["cached_data"])
        data["_cached_at"] = row["cached_at"]
        return data
    finally:
        cursor.close()
        conn.close()


def _save_flight_cache(flight_number: str, airline: Optional[str], data: dict) -> None:
    """Upsert flight data into the cache."""
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=CACHE_TTL_SECONDS)
        cursor.execute(
            """
            INSERT INTO flight_cache (flight_number, airline, cached_data, cached_at, expires_at)
            VALUES (%s, %s, %s, CURRENT_TIMESTAMP, %s)
            """,
            (flight_number, airline, json.dumps(data), expires_at),
        )
        conn.commit()
    finally:
        cursor.close()
        conn.close()


async def fetch_flight_status(flight_number: str) -> Optional[dict]:
    """Fetch live flight status from AviationStack API.

    Returns a normalized dict with flight info, or None on failure.
    First checks cache; fetches from API only if cache is expired/missing.
    """
    # Check cache first
    cached = _get_cached_flight(flight_number)
    if cached:
        cached.pop("_cached_at", None)
        return cached

    if not AVIATIONSTACK_API_KEY:
        logger.warning("AVIATIONSTACK_API_KEY not set — cannot fetch flight data")
        return None

    # Strip airline prefix to get just the flight number for the API
    # AviationStack expects the IATA flight number (e.g., "AA123")
    clean_number = flight_number.strip().upper()

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{AVIATIONSTACK_BASE_URL}/flights",
                params={
                    "access_key": AVIATIONSTACK_API_KEY,
                    "flight_iata": clean_number,
                },
            )

            if response.status_code != 200:
                logger.error(
                    "AviationStack API returned %d: %s",
                    response.status_code,
                    response.text[:500],
                )
                return None

            result = response.json()

            if "error" in result:
                logger.error("AviationStack API error: %s", result["error"])
                return None

            flights = result.get("data", [])
            if not flights:
                logger.info("No flight data found for %s", clean_number)
                # Cache the miss too to avoid hammering the API
                empty_data = {
                    "flight_number": clean_number,
                    "status": "not_found",
                }
                _save_flight_cache(clean_number, None, empty_data)
                return empty_data

            flight = flights[0]

            # Normalize the response
            departure = flight.get("departure", {})
            arrival = flight.get("arrival", {})
            live = flight.get("live", {})

            normalized = {
                "flight_number": clean_number,
                "airline": flight.get("airline", {}).get("name"),
                "status": flight.get("flight_status"),
                "departure_airport": departure.get("airport"),
                "arrival_airport": arrival.get("airport"),
                "departure_gate": departure.get("gate"),
                "arrival_gate": arrival.get("gate"),
                "departure_time": departure.get("estimated") or departure.get("scheduled"),
                "arrival_time": arrival.get("estimated") or arrival.get("scheduled"),
                "altitude": live.get("altitude") if live else None,
                "speed": live.get("speed_horizontal") if live else None,
                "latitude": live.get("latitude") if live else None,
                "longitude": live.get("longitude") if live else None,
                "is_ground": live.get("is_ground") if live else None,
            }

            _save_flight_cache(clean_number, normalized.get("airline"), normalized)
            return normalized

    except httpx.TimeoutException:
        logger.error("AviationStack API timeout for flight %s", clean_number)
        return None
    except Exception as e:
        logger.error("Failed to fetch flight status for %s: %s", clean_number, e)
        return None


def _is_gps_stale(trip_id: int) -> bool:
    """Check if the most recent GPS update for a trip is older than the stale threshold."""
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - timestamp)) as seconds_ago
            FROM location_updates
            WHERE trip_id = %s AND source = 'gps'
            ORDER BY timestamp DESC
            LIMIT 1
            """,
            (trip_id,),
        )
        row = cursor.fetchone()
        if not row:
            # No GPS data at all — consider stale
            return True
        return row["seconds_ago"] > GPS_STALE_THRESHOLD_SECONDS
    finally:
        cursor.close()
        conn.close()


def _has_recent_gps(trip_id: int) -> bool:
    """Check if GPS data has resumed (fresh GPS within threshold)."""
    return not _is_gps_stale(trip_id)


async def update_flight_tracking(trip_id: int) -> Optional[str]:
    """Check a trip's tracking mode and update accordingly.

    Returns the new tracking mode: 'gps', 'flight', or None if no change.

    Logic:
    - If GPS is stale (>5 min) and trip has a flight_number:
      fetch flight status, insert position as location_update with source='flight',
      return 'flight'
    - If GPS has resumed after being in flight mode:
      return 'gps'
    - Otherwise: return None (no change)
    """
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT id, flight_number, airline, status FROM trips WHERE id = %s",
            (trip_id,),
        )
        trip = cursor.fetchone()
        if not trip:
            return None

        if trip["status"] != "in_progress":
            return None

        flight_number = trip.get("flight_number")
        if not flight_number:
            return None

        # Check current tracking source
        cursor.execute(
            """
            SELECT source FROM location_updates
            WHERE trip_id = %s
            ORDER BY timestamp DESC
            LIMIT 1
            """,
            (trip_id,),
        )
        latest_source_row = cursor.fetchone()
        current_source = latest_source_row["source"] if latest_source_row else "gps"
    finally:
        cursor.close()
        conn.close()

    gps_stale = _is_gps_stale(trip_id)

    # Case 1: GPS is stale → try flight tracking
    if gps_stale:
        flight_data = await fetch_flight_status(flight_number)
        if not flight_data:
            return None

        flight_status = flight_data.get("status")
        lat = flight_data.get("latitude")
        lng = flight_data.get("longitude")

        # Only insert flight position if the flight is active and has coordinates
        if flight_status in ("active", "en-route", "scheduled") and lat is not None and lng is not None:
            conn = database.get_db_connection()
            cursor = conn.cursor()
            try:
                cursor.execute(
                    """
                    INSERT INTO location_updates (trip_id, latitude, longitude, accuracy, source)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (trip_id, lat, lng, None, "flight"),
                )
                conn.commit()
            finally:
                cursor.close()
                conn.close()

            if current_source != "flight":
                return "flight"
            return None

        # Flight has landed — check if it's on the ground
        if flight_status == "landed" and current_source == "flight":
            return "gps"  # Signal to switch back

        return None

    # Case 2: GPS has resumed while we were in flight mode
    if current_source == "flight" and not gps_stale:
        return "gps"

    return None


async def update_all_flights() -> list[dict]:
    """Update flight tracking for all in-progress trips that have a flight number.

    Called periodically by the scheduler.
    Returns a list of {trip_id, mode} for trips that changed tracking mode.
    """
    conn = database.get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            SELECT id FROM trips
            WHERE status = 'in_progress' AND flight_number IS NOT NULL AND flight_number != ''
            """
        )
        trips = cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

    changes = []
    for trip_row in trips:
        trip_id = trip_row["id"]
        try:
            new_mode = await update_flight_tracking(trip_id)
            if new_mode:
                changes.append({"trip_id": trip_id, "mode": new_mode})
        except Exception as e:
            logger.error("Failed to update flight tracking for trip %d: %s", trip_id, e)

    return changes
