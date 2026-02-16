"""Trip CRUD routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
import asyncio
from app import database
from app.models import TripCreate, TripUpdate, TripResponse
from app.dependencies import get_current_user
from app.websocket import broadcast_trip_status

router = APIRouter(prefix="/api/trips", tags=["trips"])


@router.post("", response_model=TripResponse, status_code=status.HTTP_201_CREATED)
async def create_trip(trip_data: TripCreate, current_user: dict = Depends(get_current_user)):
    """Create a new trip (admin only)"""
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can create trips"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        query = """
            INSERT INTO trips (
                client_name, pickup_location, dropoff_location,
                pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
                scheduled_start, scheduled_end, transport_mode, flight_number, airline,
                assigned_agent_id, assigned_parent_id, assigned_clinician_id,
                clinician_name, clinician_phone, clinician_email, additional_info,
                created_by_id, status
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
        """

        cursor.execute(query, (
            trip_data.client_name,
            trip_data.pickup_location,
            trip_data.dropoff_location,
            trip_data.pickup_lat,
            trip_data.pickup_lng,
            trip_data.dropoff_lat,
            trip_data.dropoff_lng,
            trip_data.scheduled_start,
            trip_data.scheduled_end,
            trip_data.transport_mode,
            trip_data.flight_number,
            trip_data.airline,
            trip_data.assigned_agent_id,
            trip_data.assigned_parent_id,
            trip_data.assigned_clinician_id,
            trip_data.clinician_name,
            trip_data.clinician_phone,
            trip_data.clinician_email,
            trip_data.additional_info,
            current_user["id"],
            "scheduled"
        ))

        new_trip = cursor.fetchone()
        conn.commit()

        query_with_names = """
            SELECT t.*,
                   ua.first_name || ' ' || ua.last_name as agent_name,
                   up.first_name || ' ' || up.last_name as parent_name,
                   uc.first_name || ' ' || uc.last_name as assigned_clinician_name
            FROM trips t
            LEFT JOIN users ua ON t.assigned_agent_id = ua.id
            LEFT JOIN users up ON t.assigned_parent_id = up.id
            LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
            WHERE t.id = %s
        """
        cursor.execute(query_with_names, (new_trip["id"],))
        trip_with_names = cursor.fetchone()

        return TripResponse(**trip_with_names)
    finally:
        cursor.close()
        conn.close()


@router.get("", response_model=List[TripResponse])
async def get_trips(current_user: dict = Depends(get_current_user)):
    """Get all trips filtered by user role"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        user_id = current_user["id"]
        user_role = current_user["role"]

        if user_role == "admin":
            query = """
                SELECT t.*,
                       ua.first_name || ' ' || ua.last_name as agent_name,
                       up.first_name || ' ' || up.last_name as parent_name,
                       uc.first_name || ' ' || uc.last_name as assigned_clinician_name
                FROM trips t
                LEFT JOIN users ua ON t.assigned_agent_id = ua.id
                LEFT JOIN users up ON t.assigned_parent_id = up.id
                LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
                ORDER BY t.scheduled_start DESC
            """
            cursor.execute(query)
        elif user_role == "agent":
            query = """
                SELECT t.*,
                       ua.first_name || ' ' || ua.last_name as agent_name,
                       up.first_name || ' ' || up.last_name as parent_name,
                       uc.first_name || ' ' || uc.last_name as assigned_clinician_name
                FROM trips t
                LEFT JOIN users ua ON t.assigned_agent_id = ua.id
                LEFT JOIN users up ON t.assigned_parent_id = up.id
                LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
                WHERE t.assigned_agent_id = %s
                ORDER BY t.scheduled_start DESC
            """
            cursor.execute(query, (user_id,))
        elif user_role == "parent":
            query = """
                SELECT t.*,
                       ua.first_name || ' ' || ua.last_name as agent_name,
                       up.first_name || ' ' || up.last_name as parent_name,
                       uc.first_name || ' ' || uc.last_name as assigned_clinician_name
                FROM trips t
                LEFT JOIN users ua ON t.assigned_agent_id = ua.id
                LEFT JOIN users up ON t.assigned_parent_id = up.id
                LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
                WHERE t.assigned_parent_id = %s
                ORDER BY t.scheduled_start DESC
            """
            cursor.execute(query, (user_id,))
        elif user_role == "clinician":
            query = """
                SELECT t.*,
                       ua.first_name || ' ' || ua.last_name as agent_name,
                       up.first_name || ' ' || up.last_name as parent_name,
                       uc.first_name || ' ' || uc.last_name as assigned_clinician_name
                FROM trips t
                LEFT JOIN users ua ON t.assigned_agent_id = ua.id
                LEFT JOIN users up ON t.assigned_parent_id = up.id
                LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
                WHERE t.assigned_clinician_id = %s
                ORDER BY t.scheduled_start DESC
            """
            cursor.execute(query, (user_id,))
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid user role"
            )

        trips = cursor.fetchall()
        return [TripResponse(**trip) for trip in trips]
    finally:
        cursor.close()
        conn.close()


@router.get("/{trip_id}", response_model=TripResponse)
async def get_trip(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get single trip details with access control"""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        query = """
            SELECT t.*,
                   ua.first_name || ' ' || ua.last_name as agent_name,
                   up.first_name || ' ' || up.last_name as parent_name,
                   uc.first_name || ' ' || uc.last_name as assigned_clinician_name
            FROM trips t
            LEFT JOIN users ua ON t.assigned_agent_id = ua.id
            LEFT JOIN users up ON t.assigned_parent_id = up.id
            LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
            WHERE t.id = %s
        """
        cursor.execute(query, (trip_id,))
        trip = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found"
        )

    user_id = current_user["id"]
    user_role = current_user["role"]

    if user_role != "admin":
        if (trip["assigned_agent_id"] != user_id and
            trip["assigned_parent_id"] != user_id and
            trip["assigned_clinician_id"] != user_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied"
            )

    return TripResponse(**trip)


@router.put("/{trip_id}", response_model=TripResponse)
async def update_trip(trip_id: int, trip_data: TripUpdate, current_user: dict = Depends(get_current_user)):
    """Update an existing trip (admin and agent roles)"""
    if current_user["role"] not in ["admin", "agent"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins and agents can update trips"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        existing_trip = cursor.fetchone()

        if not existing_trip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        update_fields = []
        update_values = []

        if trip_data.client_name is not None:
            update_fields.append("client_name = %s")
            update_values.append(trip_data.client_name)
        if trip_data.pickup_location is not None:
            update_fields.append("pickup_location = %s")
            update_values.append(trip_data.pickup_location)
        if trip_data.dropoff_location is not None:
            update_fields.append("dropoff_location = %s")
            update_values.append(trip_data.dropoff_location)
        if trip_data.pickup_lat is not None:
            update_fields.append("pickup_lat = %s")
            update_values.append(trip_data.pickup_lat)
        if trip_data.pickup_lng is not None:
            update_fields.append("pickup_lng = %s")
            update_values.append(trip_data.pickup_lng)
        if trip_data.dropoff_lat is not None:
            update_fields.append("dropoff_lat = %s")
            update_values.append(trip_data.dropoff_lat)
        if trip_data.dropoff_lng is not None:
            update_fields.append("dropoff_lng = %s")
            update_values.append(trip_data.dropoff_lng)
        if trip_data.scheduled_start is not None:
            update_fields.append("scheduled_start = %s")
            update_values.append(trip_data.scheduled_start)
        if trip_data.scheduled_end is not None:
            update_fields.append("scheduled_end = %s")
            update_values.append(trip_data.scheduled_end)
        if trip_data.transport_mode is not None:
            update_fields.append("transport_mode = %s")
            update_values.append(trip_data.transport_mode)
        if trip_data.flight_number is not None:
            update_fields.append("flight_number = %s")
            update_values.append(trip_data.flight_number)
        if trip_data.airline is not None:
            update_fields.append("airline = %s")
            update_values.append(trip_data.airline)
        if trip_data.assigned_agent_id is not None:
            update_fields.append("assigned_agent_id = %s")
            update_values.append(trip_data.assigned_agent_id)
        if trip_data.assigned_parent_id is not None:
            update_fields.append("assigned_parent_id = %s")
            update_values.append(trip_data.assigned_parent_id)
        if trip_data.assigned_clinician_id is not None:
            update_fields.append("assigned_clinician_id = %s")
            update_values.append(trip_data.assigned_clinician_id)
        if trip_data.clinician_name is not None:
            update_fields.append("clinician_name = %s")
            update_values.append(trip_data.clinician_name)
        if trip_data.clinician_phone is not None:
            update_fields.append("clinician_phone = %s")
            update_values.append(trip_data.clinician_phone)
        if trip_data.clinician_email is not None:
            update_fields.append("clinician_email = %s")
            update_values.append(trip_data.clinician_email)
        if trip_data.additional_info is not None:
            update_fields.append("additional_info = %s")
            update_values.append(trip_data.additional_info)
        if trip_data.status is not None:
            update_fields.append("status = %s")
            update_values.append(trip_data.status)

        update_fields.append("updated_at = CURRENT_TIMESTAMP")

        new_status = trip_data.status

        if len(update_fields) > 1:
            query = f"UPDATE trips SET {', '.join(update_fields)} WHERE id = %s"
            update_values.append(trip_id)
            cursor.execute(query, tuple(update_values))
            conn.commit()

        query_with_names = """
            SELECT t.*,
                   ua.first_name || ' ' || ua.last_name as agent_name,
                   up.first_name || ' ' || up.last_name as parent_name,
                   uc.first_name || ' ' || uc.last_name as assigned_clinician_name
            FROM trips t
            LEFT JOIN users ua ON t.assigned_agent_id = ua.id
            LEFT JOIN users up ON t.assigned_parent_id = up.id
            LEFT JOIN users uc ON t.assigned_clinician_id = uc.id
            WHERE t.id = %s
        """
        cursor.execute(query_with_names, (trip_id,))
        updated_trip = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    # Broadcast trip status change via WebSocket if status was updated
    if new_status is not None and new_status != existing_trip.get("status"):
        asyncio.ensure_future(broadcast_trip_status(trip_id, new_status))

    return TripResponse(**updated_trip)


@router.delete("/{trip_id}")
async def delete_trip(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Delete a trip (admin only)"""
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can delete trips"
        )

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

        cursor.execute("DELETE FROM trips WHERE id = %s", (trip_id,))
        conn.commit()

        return {"message": "Trip deleted successfully"}
    finally:
        cursor.close()
        conn.close()
