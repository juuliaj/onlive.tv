"""Live streaming session lifecycle: start, poll, and ingest-server webhooks.

An uploader/admin starts a session (POST /sessions) and gets back a stream
key to push into MediaMTX via OBS/ffmpeg. MediaMTX calls the /webhooks/*
endpoints on publish/unpublish/recording-segment-complete; those calls are
authenticated by a shared secret (require_live_webhook_secret), not JWT --
see security.py for why. When the broadcast ends, the recorded segment is
remuxed into an ordinary MP4 and added to the catalog as type='live_vod',
reusing the same UPLOAD_DIRECTORY the upload router serves through the CDN
edge -- no new serving infrastructure for the VOD side.
"""

import asyncio
import logging
import os
import secrets
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import psycopg
from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, status
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from db import content_write_db_conninfo, get_content_write_db
from media import extract_first_frame, remux_to_faststart_mp4
from routers.uploads import UPLOAD_DIRECTORY, require_upload_access
from security import get_current_user_claims, require_live_webhook_secret

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/live", tags=["Live"])

RECORDINGS_DIRECTORY = Path("/recordings")
LIVE_RTMP_PORT = os.getenv("LIVE_RTMP_PORT", "1935")
MEDIA_SERVER_INTERNAL_RTMP_URL = "rtmp://media-server:1935"
SNAPSHOT_RETRY_ATTEMPTS = 4
SNAPSHOT_RETRY_DELAY_SECONDS = 2


class CreateLiveSessionRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=5000)
    genre: str = Field(min_length=1, max_length=50)


def _session_to_response(row: dict[str, Any]) -> dict[str, Any]:
    stream_key = row["stream_key"]
    return {
        "sessionId": str(row["session_id"]),
        "title": row["title"],
        "genre": row["genre"],
        "status": row["status"],
        "streamKey": stream_key,
        "rtmpServer": f"rtmp://localhost:{LIVE_RTMP_PORT}/live",
        "hlsUrl": f"/hls/live/{stream_key}/index.m3u8" if row["status"] == "live" else None,
        "thumbnailUrl": row["thumbnail_url"],
        "contentId": str(row["content_id"]) if row["content_id"] else None,
        "startedAt": row["started_at"].isoformat() if row["started_at"] else None,
        "endedAt": row["ended_at"].isoformat() if row["ended_at"] else None,
    }


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def create_session(
    payload: CreateLiveSessionRequest,
    claims: dict[str, Any] = Depends(require_upload_access),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> dict[str, Any]:
    """Creates a pending live session and issues it a stream key."""
    stream_key = secrets.token_urlsafe(18)

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO live_session (
                    owner_id, title, description, genre, stream_key, status
                )
                VALUES (%s, %s, %s, %s, %s, 'pending')
                RETURNING session_id, title, genre, status, stream_key,
                          thumbnail_url, content_id, started_at, ended_at
                """,
                (
                    claims["sub"],
                    payload.title.strip(),
                    payload.description.strip() or None,
                    payload.genre.strip(),
                    stream_key,
                ),
            )
            row = cur.fetchone()
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        logger.exception("Could not create live session")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not start a live session. Please try again.",
        ) from exc

    return _session_to_response(row)


@router.get("/sessions/{session_id}")
def get_session(
    session_id: UUID,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> dict[str, Any]:
    """Returns a session's current status -- used by the frontend to poll."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT session_id, owner_id, title, genre, status, stream_key,
                   thumbnail_url, content_id, started_at, ended_at
            FROM live_session
            WHERE session_id = %s
            """,
            (str(session_id),),
        )
        row = cur.fetchone()

    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Live session not found.")
    if str(row["owner_id"]) != claims["sub"] and claims.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your live session.")

    return _session_to_response(row)


@router.get("/active")
def list_active_sessions(
    _claims: dict[str, Any] = Depends(get_current_user_claims),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> dict[str, Any]:
    """Lists currently-live sessions for the catalog's "Live Now" section.

    Reads the primary, not the replica -- replica lag would make a session
    look "pending" after it has already gone live. Deliberately separate
    from GET /content's existing partitioned catalog query.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT session_id, owner_id, title, genre, status, stream_key,
                   thumbnail_url, content_id, started_at, ended_at
            FROM live_session
            WHERE status = 'live'
            ORDER BY started_at DESC
            """
        )
        rows = cur.fetchall()

    return {"items": [_session_to_response(row) for row in rows]}


def _get_session_by_key(conn: psycopg.Connection, stream_key: str) -> dict[str, Any] | None:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM live_session WHERE stream_key = %s",
            (stream_key,),
        )
        return cur.fetchone()


def _stream_key_from_path(path: str) -> str:
    if not path.startswith("live/"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unexpected stream path.")
    return path.removeprefix("live/")


async def _capture_snapshot_with_retry(session_id: str, stream_key: str) -> None:
    """Grabs one frame from the now-live stream and stores it as the session's thumbnail.

    Runs as a background task so MediaMTX's webhook call returns immediately.
    Reads directly from the RTMP source rather than HLS: MediaMTX's HLS
    server gates the manifest behind a same-connection cookie-check redirect
    (verified -- plain curl/ffmpeg requests without a browser-style cookie
    jar get a 404), which ffmpeg's HTTP client can't satisfy. RTMP has no
    such gate and MediaMTX supports multiple simultaneous readers per path,
    so connecting as a second RTMP reader avoids the whole problem. Retried
    briefly since the stream may not be decodable the instant it becomes
    available.
    """
    thumbnail_path = UPLOAD_DIRECTORY / f"{session_id}.jpg"
    rtmp_url = f"{MEDIA_SERVER_INTERNAL_RTMP_URL}/live/{stream_key}"

    for attempt in range(1, SNAPSHOT_RETRY_ATTEMPTS + 1):
        if await extract_first_frame(rtmp_url, thumbnail_path):
            break
        if attempt < SNAPSHOT_RETRY_ATTEMPTS:
            await asyncio.sleep(SNAPSHOT_RETRY_DELAY_SECONDS)
    else:
        logger.warning("Could not capture a live snapshot for session %s", session_id)
        return

    with psycopg.connect(content_write_db_conninfo(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE live_session SET thumbnail_url = %s WHERE session_id = %s",
                (f"/uploads/{session_id}.jpg", session_id),
            )
        conn.commit()


@router.post("/webhooks/publish", status_code=status.HTTP_204_NO_CONTENT)
async def webhook_publish(
    background_tasks: BackgroundTasks,
    path: str = Form(...),
    _secret: None = Depends(require_live_webhook_secret),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> None:
    """Called by MediaMTX's runOnAvailable hook when a stream starts publishing."""
    stream_key = _stream_key_from_path(path)
    session = _get_session_by_key(conn, stream_key)
    if not session:
        logger.warning("Publish webhook for unknown stream key %s", stream_key)
        return None

    with conn.cursor() as cur:
        cur.execute(
            "UPDATE live_session SET status = 'live', started_at = NOW() WHERE stream_key = %s",
            (stream_key,),
        )
    conn.commit()

    background_tasks.add_task(_capture_snapshot_with_retry, str(session["session_id"]), stream_key)
    return None


@router.post("/webhooks/unpublish", status_code=status.HTTP_204_NO_CONTENT)
def webhook_unpublish(
    path: str = Form(...),
    _secret: None = Depends(require_live_webhook_secret),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> None:
    """Called by MediaMTX's runOnUnavailable hook when a stream stops publishing."""
    stream_key = _stream_key_from_path(path)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE live_session SET status = 'ended', ended_at = NOW()
            WHERE stream_key = %s AND status = 'live'
            """,
            (stream_key,),
        )
    conn.commit()
    return None


@router.post("/webhooks/segment-complete", status_code=status.HTTP_204_NO_CONTENT)
async def webhook_segment_complete(
    path: str = Form(...),
    segmentPath: str = Form(...),
    _secret: None = Depends(require_live_webhook_secret),
    conn: psycopg.Connection = Depends(get_content_write_db),
) -> None:
    """Called by MediaMTX's runOnRecordSegmentComplete hook once a recording file is flushed.

    This, not unpublish, is the correct signal that the recorded file is
    ready to remux -- unpublish only means the client stopped pushing.
    """
    stream_key = _stream_key_from_path(path)
    session = _get_session_by_key(conn, stream_key)
    if not session:
        logger.warning("Segment-complete webhook for unknown stream key %s", stream_key)
        return None

    segment_file = Path(segmentPath)
    if not segment_file.exists():
        logger.warning("Recorded segment %s does not exist", segment_file)
        return None

    content_id = uuid4()
    destination = UPLOAD_DIRECTORY / f"{content_id.hex}.mp4"
    if not await remux_to_faststart_mp4(segment_file, destination):
        logger.warning("Could not remux recording for session %s", session["session_id"])
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE live_session SET status = 'failed' WHERE session_id = %s",
                (session["session_id"],),
            )
        conn.commit()
        return None

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO content (
                    content_id, content_owner_id, title, description, type,
                    genre, status, storage_url, thumbnail_url, format
                )
                VALUES (%s, %s, %s, %s, 'live_vod', %s, 'published', %s, %s, 'MP4')
                RETURNING content_id
                """,
                (
                    str(content_id),
                    session["owner_id"],
                    session["title"],
                    session["description"],
                    session["genre"],
                    f"/uploads/{content_id.hex}.mp4",
                    session["thumbnail_url"],
                ),
            )
            cur.execute(
                "UPDATE live_session SET content_id = %s, status = 'ended' WHERE session_id = %s",
                (str(content_id), session["session_id"]),
            )
        conn.commit()
    except psycopg.Error:
        conn.rollback()
        destination.unlink(missing_ok=True)
        logger.exception("Could not finalize VOD for live session %s", session["session_id"])

    return None
