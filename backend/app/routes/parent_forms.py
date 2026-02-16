"""Parent form routes."""

from fastapi import APIRouter, Depends, HTTPException, status
import json
from datetime import datetime, timezone
from app import database
from app.models import ParentFormUpdate, ParentFormResponse, ParentFormEmailRequest
from app.dependencies import get_current_user, get_trip_or_404

router = APIRouter(prefix="/api", tags=["parent_forms"])


@router.get("/trips/{trip_id}/parent-form", response_model=ParentFormResponse)
async def get_parent_form(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get the parent form for a trip. Auto-create if none exists."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id and
                trip["assigned_clinician_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        cursor.execute("SELECT * FROM parent_forms WHERE trip_id = %s", (trip_id,))
        form = cursor.fetchone()

        if not form:
            cursor.execute(
                """
                INSERT INTO parent_forms (trip_id, status)
                VALUES (%s, 'pending')
                RETURNING *
                """,
                (trip_id,)
            )
            form = cursor.fetchone()
            conn.commit()

        response_data = dict(form)
        if response_data.get("additional_emails"):
            try:
                response_data["additional_emails"] = json.loads(response_data["additional_emails"])
            except (json.JSONDecodeError, TypeError):
                response_data["additional_emails"] = None

        if response_data.get("emails_sent_to"):
            try:
                response_data["emails_sent_to"] = json.loads(response_data["emails_sent_to"])
            except (json.JSONDecodeError, TypeError):
                response_data["emails_sent_to"] = None

        return ParentFormResponse(**response_data)

    finally:
        cursor.close()
        conn.close()


@router.put("/trips/{trip_id}/parent-form", response_model=ParentFormResponse)
async def update_parent_form(
    trip_id: int,
    form_data: ParentFormUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update parent form. Admin, assigned parent, and assigned agent only."""
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only admin, assigned agent, and assigned parent can update the parent form"
                )

        cursor.execute("SELECT * FROM parent_forms WHERE trip_id = %s", (trip_id,))
        existing_form = cursor.fetchone()

        if not existing_form:
            cursor.execute(
                """
                INSERT INTO parent_forms (trip_id, status)
                VALUES (%s, 'pending')
                RETURNING *
                """,
                (trip_id,)
            )
            existing_form = cursor.fetchone()
            conn.commit()

        update_fields = []
        update_values = []

        if form_data.status is not None:
            update_fields.append("status = %s")
            update_values.append(form_data.status)
            if form_data.status == "completed":
                update_fields.append("completed_at = %s")
                update_values.append(datetime.now(timezone.utc))

        if form_data.legal_guardian_name is not None:
            update_fields.append("legal_guardian_name = %s")
            update_values.append(form_data.legal_guardian_name)
        if form_data.youth_name is not None:
            update_fields.append("youth_name = %s")
            update_values.append(form_data.youth_name)
        if form_data.youth_dob is not None:
            update_fields.append("youth_dob = %s")
            update_values.append(form_data.youth_dob)
        if form_data.signed_date is not None:
            update_fields.append("signed_date = %s")
            update_values.append(form_data.signed_date)
        if form_data.relationship_to_youth is not None:
            update_fields.append("relationship_to_youth = %s")
            update_values.append(form_data.relationship_to_youth)
        if form_data.address is not None:
            update_fields.append("address = %s")
            update_values.append(form_data.address)
        if form_data.phone_numbers is not None:
            update_fields.append("phone_numbers = %s")
            update_values.append(form_data.phone_numbers)
        if form_data.medical_history is not None:
            update_fields.append("medical_history = %s")
            update_values.append(form_data.medical_history)
        if form_data.insurance_provider is not None:
            update_fields.append("insurance_provider = %s")
            update_values.append(form_data.insurance_provider)
        if form_data.policy_number is not None:
            update_fields.append("policy_number = %s")
            update_values.append(form_data.policy_number)
        if form_data.insurance_phone is not None:
            update_fields.append("insurance_phone = %s")
            update_values.append(form_data.insurance_phone)
        if form_data.additional_info is not None:
            update_fields.append("additional_info = %s")
            update_values.append(form_data.additional_info)
        if form_data.personal_interests is not None:
            update_fields.append("personal_interests = %s")
            update_values.append(form_data.personal_interests)
        if form_data.behavioral_history is not None:
            update_fields.append("behavioral_history = %s")
            update_values.append(form_data.behavioral_history)
        if form_data.client_name is not None:
            update_fields.append("client_name = %s")
            update_values.append(form_data.client_name)
        if form_data.facility_name is not None:
            update_fields.append("facility_name = %s")
            update_values.append(form_data.facility_name)
        if form_data.facility_location is not None:
            update_fields.append("facility_location = %s")
            update_values.append(form_data.facility_location)
        if form_data.contract_signed_date is not None:
            update_fields.append("contract_signed_date = %s")
            update_values.append(form_data.contract_signed_date)
        if form_data.client_printed_name is not None:
            update_fields.append("client_printed_name = %s")
            update_values.append(form_data.client_printed_name)
        if form_data.authorization_signature is not None:
            update_fields.append("authorization_signature = %s")
            update_values.append(form_data.authorization_signature)
            update_fields.append("authorization_signed_at = %s")
            update_values.append(datetime.now(timezone.utc))
        if form_data.contract_signature is not None:
            update_fields.append("contract_signature = %s")
            update_values.append(form_data.contract_signature)
            update_fields.append("contract_signed_at = %s")
            update_values.append(datetime.now(timezone.utc))

        if form_data.send_to_guardian is not None:
            update_fields.append("send_to_guardian = %s")
            update_values.append(form_data.send_to_guardian)

        if form_data.guardian_email is not None:
            update_fields.append("guardian_email = %s")
            update_values.append(form_data.guardian_email)
        if form_data.additional_emails is not None:
            update_fields.append("additional_emails = %s")
            update_values.append(json.dumps(form_data.additional_emails))

        if update_fields:
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            query = f"UPDATE parent_forms SET {', '.join(update_fields)} WHERE trip_id = %s"
            update_values.append(trip_id)
            cursor.execute(query, tuple(update_values))
            conn.commit()

        cursor.execute("SELECT * FROM parent_forms WHERE trip_id = %s", (trip_id,))
        updated_form = cursor.fetchone()

        response_data = dict(updated_form)
        if response_data.get("additional_emails"):
            try:
                response_data["additional_emails"] = json.loads(response_data["additional_emails"])
            except (json.JSONDecodeError, TypeError):
                response_data["additional_emails"] = None

        if response_data.get("emails_sent_to"):
            try:
                response_data["emails_sent_to"] = json.loads(response_data["emails_sent_to"])
            except (json.JSONDecodeError, TypeError):
                response_data["emails_sent_to"] = None

        return ParentFormResponse(**response_data)

    finally:
        cursor.close()
        conn.close()


@router.post("/trips/{trip_id}/parent-form/email")
async def email_parent_form(
    trip_id: int,
    email_data: ParentFormEmailRequest,
    current_user: dict = Depends(get_current_user)
):
    """Trigger email delivery of the parent form PDF.

    Currently records email intent and updates the form metadata.
    Server-side PDF generation and actual email sending will be added
    in a future iteration.
    """
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        user_role = current_user["role"]
        user_id = current_user["id"]

        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only admin, assigned agent, and assigned parent can email the parent form"
                )

        cursor.execute("SELECT * FROM parent_forms WHERE trip_id = %s", (trip_id,))
        form = cursor.fetchone()

        if not form:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Parent form not found. Create or fetch the form first."
            )

        # Build recipient list from request or form data
        recipients = []
        if email_data.recipients:
            recipients = email_data.recipients
        else:
            if form.get("guardian_email"):
                recipients.append(form["guardian_email"])
            if form.get("additional_emails"):
                try:
                    extra = json.loads(form["additional_emails"])
                    if isinstance(extra, list):
                        recipients.extend(extra)
                except (json.JSONDecodeError, TypeError):
                    pass

        if not recipients:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No email recipients specified. Provide recipients in the request or set guardian_email on the form."
            )

        # Record the email intent (actual sending is a future enhancement)
        now = datetime.now(timezone.utc)
        cursor.execute(
            """
            UPDATE parent_forms
            SET emails_sent_to = %s, emails_sent_at = %s, updated_at = CURRENT_TIMESTAMP
            WHERE trip_id = %s
            """,
            (json.dumps(recipients), now, trip_id)
        )
        conn.commit()

        return {
            "message": "Email request recorded successfully",
            "recipients": recipients,
            "sent_at": now.isoformat(),
        }

    finally:
        cursor.close()
        conn.close()


@router.delete("/trips/{trip_id}/parent-form")
async def delete_parent_form(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Delete the parent form. Admin only."""
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can delete parent forms"
        )

    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        trip = get_trip_or_404(cursor, trip_id)

        cursor.execute("SELECT * FROM parent_forms WHERE trip_id = %s", (trip_id,))
        form = cursor.fetchone()

        if not form:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Parent form not found"
            )

        cursor.execute("DELETE FROM parent_forms WHERE trip_id = %s", (trip_id,))
        conn.commit()

        return {"message": "Parent form deleted successfully"}

    finally:
        cursor.close()
        conn.close()
