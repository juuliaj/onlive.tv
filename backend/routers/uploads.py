"""Local development video uploads and metadata persistence."""

import logging
from pathlib import Path
from typing import Any
from uuid import uuid4

import psycopg
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from db import get_content_write_db
from media import extract_first_frame
from schemas import UploadResponse
from security import get_current_user_claims

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/content", tags=["Uploads"])

UPLOAD_DIRECTORY = Path(__file__).resolve().parents[1] / "uploads"
UPLOAD_DIRECTORY.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_BYTES = 50 * 1024**3
CHUNK_SIZE = 1024 * 1024
ALLOWED_EXTENSIONS = {".mp4", ".mkv", ".webm"}


def require_upload_access(
    claims: dict[str, Any] = Depends(get_current_user_claims),
) -> dict[str, Any]:
    """Restricts video uploads to creators and administrators."""
    if claims.get("role") not in {"uploader", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Creator or administrator access is required to upload videos.",
        )
    return claims


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=255),
    description: str = Form(default="", max_length=5000),
    genre: str = Form(..., min_length=1, max_length=50),
    claims: dict[str, Any] = Depends(require_upload_access),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> UploadResponse:
    """Stores a local video file and writes its metadata to the content database."""
    clean_title = title.strip()
    clean_genre = genre.strip()
    if not clean_title or not clean_genre:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Title and genre are required.",
        )

    extension = Path(file.filename or "").suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Choose an MP4, MKV, or WebM video file.",
        )
    if file.size is not None and file.size > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Video files must be 50 GB or smaller.",
        )

    content_id = uuid4()
    stored_name = f"{content_id.hex}{extension}"
    destination = UPLOAD_DIRECTORY / stored_name
    thumbnail_name = f"{content_id.hex}.jpg"
    thumbnail_destination = UPLOAD_DIRECTORY / thumbnail_name
    bytes_written = 0

    try:
        with destination.open("xb") as target:
            while chunk := await file.read(CHUNK_SIZE):
                bytes_written += len(chunk)
                if bytes_written > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="Video files must be 50 GB or smaller.",
                    )
                target.write(chunk)

        if bytes_written == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The selected video file is empty.",
            )

        storage_url = f"/uploads/{stored_name}"

        thumbnail_url = (
            f"/uploads/{thumbnail_name}"
            if await extract_first_frame(str(destination), thumbnail_destination)
            else None
        )

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO content (
                    content_id,
                    content_owner_id,
                    title,
                    description,
                    type,
                    genre,
                    status,
                    storage_url,
                    thumbnail_url,
                    format
                )
                VALUES (%s, %s, %s, %s, 'video', %s, 'published', %s, %s, %s)
                RETURNING content_id, title, genre, status, storage_url, thumbnail_url
                """,
                (
                    str(content_id),
                    claims["sub"],
                    clean_title,
                    description.strip() or None,
                    clean_genre,
                    storage_url,
                    thumbnail_url,
                    extension.removeprefix(".").upper(),
                ),
            )
            row = cur.fetchone()
        conn.commit()
    except HTTPException:
        conn.rollback()
        destination.unlink(missing_ok=True)
        thumbnail_destination.unlink(missing_ok=True)
        raise
    except (OSError, psycopg.Error) as exc:
        conn.rollback()
        destination.unlink(missing_ok=True)
        thumbnail_destination.unlink(missing_ok=True)
        logger.exception("Could not save uploaded video or content metadata")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the video. Please try again.",
        ) from exc
    finally:
        await file.close()

    return UploadResponse(
        contentId=str(row["content_id"]),
        title=row["title"],
        genre=row["genre"],
        status=row["status"],
        storageUrl=row["storage_url"],
        thumbnailUrl=row["thumbnail_url"],
        fileSizeBytes=bytes_written,
    )
