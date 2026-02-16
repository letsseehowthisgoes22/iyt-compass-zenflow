"""Document routes."""

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Request
from fastapi.responses import FileResponse
from typing import List
from pathlib import Path
import os
from app import database
from app.models import DocumentResponse
from app.dependencies import get_current_user, log_document_access

router = APIRouter(tags=["documents"])

UPLOAD_DIR = Path("./uploads")
ALLOWED_EXTENSIONS = {'.pdf', '.jpg', '.jpeg', '.png', '.docx', '.doc'}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB in bytes


@router.get("/api/trips/{trip_id}/documents", response_model=List[DocumentResponse])
async def get_trip_documents(trip_id: int, current_user: dict = Depends(get_current_user)):
    """Get all documents for a trip"""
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

        if user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id and
                trip["assigned_clinician_id"] != user_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        query = """
            SELECT d.*, u.first_name || ' ' || u.last_name as uploader_name
            FROM documents d
            LEFT JOIN users u ON d.uploaded_by_id = u.id
            WHERE d.trip_id = %s
            ORDER BY d.uploaded_at DESC
        """
        cursor.execute(query, (trip_id,))
        documents = cursor.fetchall()

        return [DocumentResponse(**doc) for doc in documents]
    finally:
        cursor.close()
        conn.close()


@router.post("/api/trips/{trip_id}/documents", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    trip_id: int,
    file: UploadFile = File(...),
    request: Request = None,
    current_user: dict = Depends(get_current_user)
):
    """Upload a document to a trip"""
    client_ip = request.client.host if request else "unknown"
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM trips WHERE id = %s", (trip_id,))
        trip = cursor.fetchone()

        if not trip:
            log_document_access(None, current_user["id"], "upload", client_ip, False)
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
                log_document_access(None, user_id, "upload", client_ip, False)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        file_extension = Path(file.filename).suffix.lower()
        if file_extension not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File type not allowed. Allowed types: {', '.join(ALLOWED_EXTENSIONS)}"
            )

        contents = await file.read()
        file_size = len(contents)

        if file_size > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File size exceeds maximum allowed size of {MAX_FILE_SIZE / (1024 * 1024)}MB"
            )

        trip_upload_dir = UPLOAD_DIR / f"trip_{trip_id}"
        trip_upload_dir.mkdir(parents=True, exist_ok=True)

        safe_filename = f"{os.urandom(16).hex()}_{file.filename}"
        file_path = trip_upload_dir / safe_filename

        with open(file_path, "wb") as f:
            f.write(contents)

        file_url = f"/uploads/trip_{trip_id}/{safe_filename}"

        query = """
            INSERT INTO documents (trip_id, uploaded_by_id, filename, file_url, file_type, file_size)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING *
        """
        cursor.execute(query, (
            trip_id,
            user_id,
            file.filename,
            file_url,
            file.content_type,
            file_size
        ))

        new_document = cursor.fetchone()
        conn.commit()

        query_with_uploader = """
            SELECT d.*, u.first_name || ' ' || u.last_name as uploader_name
            FROM documents d
            LEFT JOIN users u ON d.uploaded_by_id = u.id
            WHERE d.id = %s
        """
        cursor.execute(query_with_uploader, (new_document["id"],))
        document_with_uploader = cursor.fetchone()

        log_document_access(new_document["id"], user_id, "upload", client_ip, True)

        return DocumentResponse(**document_with_uploader)
    finally:
        cursor.close()
        conn.close()


@router.get("/api/documents/{document_id}/download")
async def download_document(document_id: int, request: Request = None, current_user: dict = Depends(get_current_user)):
    """Download a document"""
    client_ip = request.client.host if request else "unknown"
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM documents WHERE id = %s", (document_id,))
        document = cursor.fetchone()

        if not document:
            log_document_access(document_id, current_user["id"], "download", client_ip, False)
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found"
            )

        cursor.execute("SELECT * FROM trips WHERE id = %s", (document["trip_id"],))
        trip = cursor.fetchone()

        if not trip:
            log_document_access(document_id, current_user["id"], "download", client_ip, False)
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
                log_document_access(document_id, user_id, "download", client_ip, False)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )
    finally:
        cursor.close()
        conn.close()

    file_path = Path(".") / document["file_url"].lstrip("/")

    if not file_path.exists():
        log_document_access(document_id, user_id, "download", client_ip, False)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found on server"
        )

    log_document_access(document_id, user_id, "download", client_ip, True)

    return FileResponse(
        path=file_path,
        filename=document["filename"],
        media_type="application/octet-stream"
    )


@router.delete("/api/documents/{document_id}")
async def delete_document(document_id: int, request: Request = None, current_user: dict = Depends(get_current_user)):
    """Delete a document"""
    client_ip = request.client.host if request else "unknown"
    conn = database.get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT * FROM documents WHERE id = %s", (document_id,))
        document = cursor.fetchone()

        if not document:
            log_document_access(document_id, current_user["id"], "delete", client_ip, False)
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found"
            )

        cursor.execute("SELECT * FROM trips WHERE id = %s", (document["trip_id"],))
        trip = cursor.fetchone()

        user_id = current_user["id"]
        user_role = current_user["role"]

        if user_role != "admin" and document["uploaded_by_id"] != user_id:
            log_document_access(document_id, user_id, "delete", client_ip, False)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only admins or the uploader can delete documents"
            )

        if trip and user_role != "admin":
            if (trip["assigned_agent_id"] != user_id and
                trip["assigned_parent_id"] != user_id and
                trip["assigned_clinician_id"] != user_id):
                log_document_access(document_id, user_id, "delete", client_ip, False)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied"
                )

        file_path = Path(".") / document["file_url"].lstrip("/")

        if file_path.exists():
            os.remove(file_path)

        cursor.execute("DELETE FROM documents WHERE id = %s", (document_id,))
        conn.commit()

        log_document_access(document_id, user_id, "delete", client_ip, True)

        return {"message": "Document deleted successfully"}
    finally:
        cursor.close()
        conn.close()
