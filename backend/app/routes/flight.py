"""Flight status routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from app import database
from app.models import FlightStatusResponse
from app.dependencies import get_current_user, check_trip_access, get_trip_or_404
from app.flight import fetch_flight_status as fetch_flight_from_api

router = APIRouter(tags=["flight"])


@router.get("/api/trips/{trip_id}/flight", response_model=FlightStatusResponse)
async def get_flight_status(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get flight status for a trip.

    Checks cache first; if expired or missing, fetches live data from AviationStack.
    """
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        flight_number = trip.get("flight_number")
        if not flight_number:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No flight number associated with this trip"
            )

        airline = trip.get("airline")
    finally:
        cursor.close()
        conn.close()

    # Use the flight service (checks cache, falls back to API)
    flight_data = await fetch_flight_from_api(flight_number)

    if not flight_data or flight_data.get("status") == "not_found":
        return FlightStatusResponse(
            flight_number=flight_number,
            airline=airline,
            status="unknown",
        )

    return FlightStatusResponse(
        flight_number=flight_data.get("flight_number", flight_number),
        airline=flight_data.get("airline", airline),
        status=flight_data.get("status"),
        departure_airport=flight_data.get("departure_airport"),
        arrival_airport=flight_data.get("arrival_airport"),
        departure_gate=flight_data.get("departure_gate"),
        arrival_gate=flight_data.get("arrival_gate"),
        departure_time=flight_data.get("departure_time"),
        arrival_time=flight_data.get("arrival_time"),
        altitude=flight_data.get("altitude"),
        speed=flight_data.get("speed"),
        cached_at=flight_data.get("_cached_at"),
    )
