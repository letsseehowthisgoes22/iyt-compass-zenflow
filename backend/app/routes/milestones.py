"""Milestone routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
from datetime import datetime
import asyncio
from app import database
from app.models import MilestoneResponse, MilestoneUpdate
from app.dependencies import get_current_user, check_trip_access, get_trip_or_404
from app.websocket import broadcast_milestone_updated

router = APIRouter(prefix="/api", tags=["milestones"])

DEFAULT_MILESTONES = [
    ("team_en_route", "Team En Route to Pickup", "Transport team is on the way to pick up the client", 0),
    ("arrived_at_pickup", "Arrived at Pickup Location", "Team has arrived at the pickup location", 1),
    ("departing_with_client", "Departing with Client", "Departing pickup location with the client", 2),
    ("within_50_miles", "Within 50 Miles of Destination", "Team is within 50 miles of the dropoff destination", 3),
    ("arrived_at_dropoff", "Arrived at Dropoff", "Team has arrived at the dropoff destination", 4),
    ("dropoff_complete", "Dropoff Complete", "Client has been successfully dropped off", 5),
]


@router.get("/trips/{trip_id}/milestones", response_model=List[MilestoneResponse])
async def get_milestones(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get all milestones for a trip. Auto-create default milestones if none exist."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        cursor.execute(
            "SELECT * FROM milestones WHERE trip_id = %s ORDER BY sort_order",
            (trip_id,)
        )
        milestones = cursor.fetchall()

        if not milestones:
            for milestone_type, label, description, sort_order in DEFAULT_MILESTONES:
                cursor.execute(
                    """
                    INSERT INTO milestones (trip_id, milestone_type, label, description, sort_order)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (trip_id, milestone_type) DO NOTHING
                    """,
                    (trip_id, milestone_type, label, description, sort_order)
                )
            conn.commit()

            cursor.execute(
                "SELECT * FROM milestones WHERE trip_id = %s ORDER BY sort_order",
                (trip_id,)
            )
            milestones = cursor.fetchall()

        return [MilestoneResponse(**m) for m in milestones]

    finally:
        cursor.close()
        conn.close()


VALID_MILESTONE_TYPES = {t for t, _, _, _ in DEFAULT_MILESTONES}


@router.put("/milestones/{milestone_id}", response_model=MilestoneResponse)
async def update_milestone(
    milestone_id: int,
    milestone_data: MilestoneUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Complete or uncomplete a milestone by ID. Admin and assigned agent only."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM milestones WHERE id = %s", (milestone_id,))
        milestone = cursor.fetchone()

        if not milestone:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Milestone not found"
            )

        trip = get_trip_or_404(cursor, milestone["trip_id"])
        _apply_milestone_update(cursor, conn, milestone, trip, milestone_data, current_user)

        cursor.execute("SELECT * FROM milestones WHERE id = %s", (milestone_id,))
        updated_milestone = cursor.fetchone()

        _broadcast_milestone(updated_milestone)

        return MilestoneResponse(**updated_milestone)

    finally:
        cursor.close()
        conn.close()


@router.put("/trips/{trip_id}/milestones/{milestone_type}", response_model=MilestoneResponse)
async def update_milestone_by_type(
    trip_id: int,
    milestone_type: str,
    milestone_data: MilestoneUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Toggle a milestone by trip and type. Admin and assigned agent only."""
    if milestone_type not in VALID_MILESTONE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid milestone type. Must be one of: {', '.join(sorted(VALID_MILESTONE_TYPES))}"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        cursor.execute(
            "SELECT * FROM milestones WHERE trip_id = %s AND milestone_type = %s",
            (trip_id, milestone_type)
        )
        milestone = cursor.fetchone()

        if not milestone:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Milestone not found for this trip. Fetch milestones first to auto-create them."
            )

        _apply_milestone_update(cursor, conn, milestone, trip, milestone_data, current_user)

        cursor.execute("SELECT * FROM milestones WHERE id = %s", (milestone["id"],))
        updated_milestone = cursor.fetchone()

        _broadcast_milestone(updated_milestone)

        return MilestoneResponse(**updated_milestone)

    finally:
        cursor.close()
        conn.close()


def _apply_milestone_update(cursor, conn, milestone, trip, milestone_data, current_user):
    """Apply a completion/uncompletion update to a milestone. Shared by both PUT endpoints."""
    user_role = current_user["role"]
    user_id = current_user["id"]

    if user_role != "admin" and trip["assigned_agent_id"] != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admin and assigned agent can update milestones"
        )

    if milestone_data.completed:
        cursor.execute(
            """
            UPDATE milestones
            SET completed = TRUE, completed_at = %s, completed_by_id = %s
            WHERE id = %s
            """,
            (datetime.now(), user_id, milestone["id"])
        )

        if milestone["milestone_type"] == "dropoff_complete":
            cursor.execute(
                "UPDATE trips SET status = 'completed' WHERE id = %s",
                (milestone["trip_id"],)
            )
    else:
        cursor.execute(
            """
            UPDATE milestones
            SET completed = FALSE, completed_at = NULL, completed_by_id = NULL
            WHERE id = %s
            """,
            (milestone["id"],)
        )

    conn.commit()


def _broadcast_milestone(updated_milestone):
    """Fire-and-forget WebSocket broadcast for a milestone update."""
    asyncio.ensure_future(broadcast_milestone_updated(updated_milestone["trip_id"], {
        "milestone_id": updated_milestone["id"],
        "milestone_type": updated_milestone["milestone_type"],
        "completed": updated_milestone["completed"],
        "completed_at": updated_milestone["completed_at"].isoformat() if updated_milestone["completed_at"] else None,
        "completed_by_id": updated_milestone["completed_by_id"],
    }))


@router.post("/trips/{trip_id}/milestones/reset")
async def reset_milestones(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Reset all milestones for a trip to uncompleted. Admin only."""
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can reset milestones"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        cursor.execute(
            """
            UPDATE milestones
            SET completed = FALSE, completed_at = NULL, completed_by_id = NULL
            WHERE trip_id = %s
            """,
            (trip_id,)
        )
        conn.commit()

        return {"message": "Milestones reset successfully"}

    finally:
        cursor.close()
        conn.close()
