"""Expense routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
from decimal import Decimal
from app import database
from app.models import ExpenseCreate, ExpenseUpdate, ExpenseResponse, ExpenseSummaryResponse
from app.dependencies import get_current_user, check_trip_access, get_trip_or_404

router = APIRouter(prefix="/api", tags=["expenses"])


@router.get("/trips/{trip_id}/expenses", response_model=List[ExpenseResponse])
async def get_expenses(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get all expenses for a trip."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        cursor.execute(
            """
            SELECT id, trip_id, created_by_id, vendor, amount, date::text as date,
                   category, image_url, latitude, longitude, location_name, notes,
                   created_at, updated_at
            FROM expenses
            WHERE trip_id = %s
            ORDER BY date DESC, created_at DESC
            """,
            (trip_id,)
        )
        expenses = cursor.fetchall()

        return [ExpenseResponse(**e) for e in expenses]

    finally:
        cursor.close()
        conn.close()


@router.post("/trips/{trip_id}/expenses", response_model=ExpenseResponse, status_code=status.HTTP_201_CREATED)
async def create_expense(
    trip_id: int,
    expense_data: ExpenseCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create a new expense. Admin and assigned agent only."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin" and trip["assigned_agent_id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only admin and assigned agent can create expenses"
            )

        cursor.execute(
            """
            INSERT INTO expenses (
                trip_id, created_by_id, vendor, amount, date, category,
                image_url, latitude, longitude, location_name, notes
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id, trip_id, created_by_id, vendor, amount, date::text as date,
                      category, image_url, latitude, longitude, location_name, notes,
                      created_at, updated_at
            """,
            (
                trip_id,
                user_id,
                expense_data.vendor,
                expense_data.amount,
                expense_data.date,
                expense_data.category,
                expense_data.image_url,
                expense_data.latitude,
                expense_data.longitude,
                expense_data.location_name,
                expense_data.notes
            )
        )

        new_expense = cursor.fetchone()
        conn.commit()

        return ExpenseResponse(**new_expense)

    finally:
        cursor.close()
        conn.close()


@router.put("/expenses/{expense_id}", response_model=ExpenseResponse)
async def update_expense(
    expense_id: int,
    expense_data: ExpenseUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update an expense. Admin and creator only."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM expenses WHERE id = %s", (expense_id,))
        expense = cursor.fetchone()

        if not expense:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Expense not found"
            )

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin" and expense["created_by_id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only admin and the creator can update this expense"
            )

        update_fields = []
        update_values = []

        if expense_data.vendor is not None:
            update_fields.append("vendor = %s")
            update_values.append(expense_data.vendor)
        if expense_data.amount is not None:
            update_fields.append("amount = %s")
            update_values.append(expense_data.amount)
        if expense_data.date is not None:
            update_fields.append("date = %s")
            update_values.append(expense_data.date)
        if expense_data.category is not None:
            update_fields.append("category = %s")
            update_values.append(expense_data.category)
        if expense_data.image_url is not None:
            update_fields.append("image_url = %s")
            update_values.append(expense_data.image_url)
        if expense_data.latitude is not None:
            update_fields.append("latitude = %s")
            update_values.append(expense_data.latitude)
        if expense_data.longitude is not None:
            update_fields.append("longitude = %s")
            update_values.append(expense_data.longitude)
        if expense_data.location_name is not None:
            update_fields.append("location_name = %s")
            update_values.append(expense_data.location_name)
        if expense_data.notes is not None:
            update_fields.append("notes = %s")
            update_values.append(expense_data.notes)

        if update_fields:
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            query = f"UPDATE expenses SET {', '.join(update_fields)} WHERE id = %s"
            update_values.append(expense_id)
            cursor.execute(query, tuple(update_values))
            conn.commit()

        cursor.execute(
            """
            SELECT id, trip_id, created_by_id, vendor, amount, date::text as date,
                   category, image_url, latitude, longitude, location_name, notes,
                   created_at, updated_at
            FROM expenses
            WHERE id = %s
            """,
            (expense_id,)
        )
        updated_expense = cursor.fetchone()

        return ExpenseResponse(**updated_expense)

    finally:
        cursor.close()
        conn.close()


@router.delete("/expenses/{expense_id}")
async def delete_expense(expense_id: int, current_user: dict = Depends(get_current_user)):
    """Delete an expense. Admin and creator only."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM expenses WHERE id = %s", (expense_id,))
        expense = cursor.fetchone()

        if not expense:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Expense not found"
            )

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin" and expense["created_by_id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only admin and the creator can delete this expense"
            )

        cursor.execute("DELETE FROM expenses WHERE id = %s", (expense_id,))
        conn.commit()

        return {"message": "Expense deleted successfully"}

    finally:
        cursor.close()
        conn.close()


@router.get("/trips/{trip_id}/expenses/summary", response_model=ExpenseSummaryResponse)
async def get_expense_summary(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get expense summary by category for a trip."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)
        check_trip_access(trip, current_user)

        cursor.execute(
            """
            SELECT
                COALESCE(SUM(amount), 0) as total,
                COALESCE(SUM(CASE WHEN category = 'fuel' THEN amount ELSE 0 END), 0) as fuel,
                COALESCE(SUM(CASE WHEN category = 'food' THEN amount ELSE 0 END), 0) as food,
                COALESCE(SUM(CASE WHEN category = 'lodging' THEN amount ELSE 0 END), 0) as lodging,
                COALESCE(SUM(CASE WHEN category = 'supplies' THEN amount ELSE 0 END), 0) as supplies,
                COALESCE(SUM(CASE WHEN category = 'other' THEN amount ELSE 0 END), 0) as other,
                COUNT(*) as count
            FROM expenses
            WHERE trip_id = %s
            """,
            (trip_id,)
        )
        summary = cursor.fetchone()

        return ExpenseSummaryResponse(**summary)

    finally:
        cursor.close()
        conn.close()
