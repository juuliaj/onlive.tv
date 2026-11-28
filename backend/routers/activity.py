"""Watchlist and playback progress endpoints backed by db-activity and db-content."""

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from db import get_activity_db, get_content_read_db
from security import get_current_user_claims

router = APIRouter(prefix="/activity", tags=["Activity & Watchlist"])

DEFAULT_WATCHLIST_NAME = "My Watchlist"


class WatchlistItemRequest(BaseModel):
    content_id: UUID


class ProgressRequest(BaseModel):
    content_id: UUID
    progress_seconds: int = Field(..., ge=0)


def _format_seconds(total_seconds: int) -> str:
    """Converts integer seconds into MM:SS or HH:MM:SS."""
    hours, remainder = divmod(max(0, total_seconds), 3600)
    minutes, seconds = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"
    return f"{minutes:02d}:{seconds:02d}"


def _get_or_create_default_watchlist(conn: psycopg.Connection, user_id: str) -> dict[str, Any]:
    """Gets the user's first watchlist or creates a default one."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT watchlist_id, user_id, name, created_at
            FROM watchlist
            WHERE user_id = %s
            ORDER BY created_at ASC
            LIMIT 1
            """,
            (user_id,),
        )
        row = cur.fetchone()
        if row:
            return row

        cur.execute(
            """
            INSERT INTO watchlist (user_id, name)
            VALUES (%s, %s)
            RETURNING watchlist_id, user_id, name, created_at
            """,
            (user_id, DEFAULT_WATCHLIST_NAME),
        )
        created = cur.fetchone()
    conn.commit()
    return created


def _fetch_content_metadata(
    content_conn: psycopg.Connection,
    content_ids: list[UUID],
) -> dict[str, dict[str, Any]]:
    """Fetches content metadata from db-content for a list of UUIDs."""
    if not content_ids:
        return {}

    unique_ids = list({str(cid) for cid in content_ids})
    with content_conn.cursor() as cur:
        cur.execute(
            """
            SELECT content_id, title, type, status, format, resolution
            FROM content
            WHERE content_id = ANY(%s::uuid[])
            """,
            (unique_ids,),
        )
        rows = cur.fetchall()

    return {str(r["content_id"]): r for r in rows}


@router.get("/watchlist")
def get_my_watchlist(
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
    content_conn: psycopg.Connection = Depends(get_content_read_db),
) -> dict[str, Any]:
    """Returns the user's default watchlist and its items enriched with content info."""
    user_id = claims["sub"]
    watchlist = _get_or_create_default_watchlist(activity_conn, user_id)

    with activity_conn.cursor() as cur:
        cur.execute(
            """
            SELECT content_id, added_at
            FROM watchlist_item
            WHERE watchlist_id = %s
            ORDER BY added_at DESC
            """,
            (watchlist["watchlist_id"],),
        )
        item_rows = cur.fetchall()

    content_ids = [r["content_id"] for r in item_rows]
    metadata_map = _fetch_content_metadata(content_conn, content_ids)

    items = []
    for row in item_rows:
        cid_str = str(row["content_id"])
        meta = metadata_map.get(cid_str, {})
        items.append(
            {
                "contentId": cid_str,
                "title": meta.get("title", "Unknown title"),
                "type": meta.get("type"),
                "resolution": meta.get("resolution"),
                "format": meta.get("format"),
                "addedAt": row["added_at"].isoformat() if row["added_at"] else None,
            }
        )

    return {
        "watchlistId": str(watchlist["watchlist_id"]),
        "name": watchlist["name"],
        "items": items,
    }


@router.post("/watchlist/items", status_code=status.HTTP_201_CREATED)
def add_watchlist_item(
    payload: WatchlistItemRequest,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
    content_conn: psycopg.Connection = Depends(get_content_read_db),
) -> dict[str, Any]:
    """Adds a content item to the user's default watchlist."""
    user_id = claims["sub"]

    with content_conn.cursor() as cur:
        cur.execute(
            "SELECT content_id FROM content WHERE content_id = %s",
            (str(payload.content_id),),
        )
        if not cur.fetchone():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Content item not found.",
            )

    watchlist = _get_or_create_default_watchlist(activity_conn, user_id)

    try:
        with activity_conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO watchlist_item (watchlist_id, content_id)
                VALUES (%s, %s)
                ON CONFLICT (watchlist_id, content_id) DO NOTHING
                RETURNING watchlist_id, content_id, added_at
                """,
                (watchlist["watchlist_id"], str(payload.content_id)),
            )
            inserted = cur.fetchone()
        activity_conn.commit()
    except psycopg.Error:
        activity_conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to add item to watchlist.",
        )

    return {
        "watchlistId": str(watchlist["watchlist_id"]),
        "contentId": str(payload.content_id),
        "added": inserted is not None,
    }


@router.delete("/watchlist/items/{content_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_watchlist_item(
    content_id: UUID,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
) -> None:
    """Removes a content item from the user's default watchlist."""
    user_id = claims["sub"]
    watchlist = _get_or_create_default_watchlist(activity_conn, user_id)

    with activity_conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM watchlist_item
            WHERE watchlist_id = %s AND content_id = %s
            """,
            (watchlist["watchlist_id"], str(content_id)),
        )
    activity_conn.commit()
    return None


@router.post("/progress", status_code=status.HTTP_201_CREATED)
def save_watch_progress(
    payload: ProgressRequest,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
) -> dict[str, Any]:
    """Records a playback progress snapshot in partitioned watch_history."""
    user_id = claims["sub"]
    now = datetime.now(timezone.utc)

    try:
        with activity_conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO watch_history (user_id, content_id, progress, last_watched_at)
                VALUES (%s, %s, %s, %s)
                RETURNING history_id, content_id, progress, last_watched_at
                """,
                (user_id, str(payload.content_id), payload.progress_seconds, now),
            )
            row = cur.fetchone()
        activity_conn.commit()
    except psycopg.Error:
        activity_conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save watch progress.",
        )

    return {
        "historyId": str(row["history_id"]),
        "contentId": str(row["content_id"]),
        "progressSeconds": row["progress"],
        "progressFormatted": _format_seconds(row["progress"]),
        "lastWatchedAt": row["last_watched_at"].isoformat(),
    }


@router.get("/continue-watching")
def get_continue_watching(
    limit: int = 10,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
    content_conn: psycopg.Connection = Depends(get_content_read_db),
) -> dict[str, Any]:
    """Returns latest playback progress per content item for the current user."""
    user_id = claims["sub"]
    safe_limit = max(1, min(limit, 50))

    with activity_conn.cursor() as cur:
        cur.execute(
            """
            SELECT DISTINCT ON (content_id)
                content_id,
                progress,
                last_watched_at
            FROM watch_history
            WHERE user_id = %s
            ORDER BY content_id, last_watched_at DESC
            """,
            (user_id,),
        )
        rows = cur.fetchall()

    # Sort most recently watched first and cap to limit
    rows.sort(key=lambda r: r["last_watched_at"], reverse=True)
    rows = rows[:safe_limit]

    metadata_map = _fetch_content_metadata(content_conn, [r["content_id"] for r in rows])

    items = []
    for r in rows:
        cid_str = str(r["content_id"])
        meta = metadata_map.get(cid_str, {})
        secs = int(r["progress"])
        items.append(
            {
                "contentId": cid_str,
                "title": meta.get("title", "Unknown title"),
                "type": meta.get("type"),
                "resolution": meta.get("resolution"),
                "progressSeconds": secs,
                "progressFormatted": _format_seconds(secs),
                "lastWatchedAt": r["last_watched_at"].isoformat(),
            }
        )

    return {"items": items}




@router.get("/likes")
def get_my_likes(
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
    content_conn: psycopg.Connection = Depends(get_content_read_db),
) -> dict[str, Any]:
    """Returns all content items liked by the authenticated user."""
    user_id = claims["sub"]

    with activity_conn.cursor() as cur:
        cur.execute(
            """
            SELECT like_id, content_id, created_at
            FROM content_like
            WHERE user_id = %s
            ORDER BY created_at DESC
            """,
            (user_id,),
        )
        rows = cur.fetchall()

    metadata_map = _fetch_content_metadata(content_conn, [r["content_id"] for r in rows])

    items = []
    for row in rows:
        cid_str = str(row["content_id"])
        meta = metadata_map.get(cid_str, {})
        items.append(
            {
                "likeId": str(row["like_id"]),
                "contentId": cid_str,
                "title": meta.get("title", "Unknown title"),
                "type": meta.get("type"),
                "resolution": meta.get("resolution"),
                "likedAt": row["created_at"].isoformat() if row["created_at"] else None,
            }
        )

    return {"items": items}


@router.get("/likes/{content_id}")
def get_content_like_status(
    content_id: UUID,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
) -> dict[str, Any]:
    """Returns whether the current user liked the content and its total like count."""
    user_id = claims["sub"]
    cid_str = str(content_id)

    with activity_conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*)::int AS total_likes,
                COALESCE(BOOL_OR(user_id = %s::uuid), FALSE) AS liked
            FROM content_like
            WHERE content_id = %s
            """,
            (user_id, cid_str),
        )
        row = cur.fetchone()

    return {
        "contentId": cid_str,
        "liked": bool(row["liked"]) if row else False,
        "totalLikes": int(row["total_likes"]) if row else 0,
    }


@router.post("/likes/{content_id}", status_code=status.HTTP_201_CREATED)
def like_content(
    content_id: UUID,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
    content_conn: psycopg.Connection = Depends(get_content_read_db),
) -> dict[str, Any]:
    """Adds a like for the authenticated user on a content item."""
    user_id = claims["sub"]
    cid_str = str(content_id)

    with content_conn.cursor() as cur:
        cur.execute(
            "SELECT content_id FROM content WHERE content_id = %s",
            (cid_str,),
        )
        if not cur.fetchone():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Content item not found.",
            )

    try:
        with activity_conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO content_like (user_id, content_id)
                VALUES (%s, %s)
                ON CONFLICT (user_id, content_id) DO NOTHING
                """,
                (user_id, cid_str),
            )
            cur.execute(
                "SELECT COUNT(*)::int AS total_likes FROM content_like WHERE content_id = %s",
                (cid_str,),
            )
            count_row = cur.fetchone()
        activity_conn.commit()
    except psycopg.Error:
        activity_conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to like content.",
        )

    return {
        "contentId": cid_str,
        "liked": True,
        "totalLikes": int(count_row["total_likes"]) if count_row else 1,
    }


@router.delete("/likes/{content_id}")
def unlike_content(
    content_id: UUID,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    activity_conn: psycopg.Connection = Depends(get_activity_db),
) -> dict[str, Any]:
    """Removes the authenticated user's like from a content item."""
    user_id = claims["sub"]
    cid_str = str(content_id)

    try:
        with activity_conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM content_like
                WHERE user_id = %s AND content_id = %s
                """,
                (user_id, cid_str),
            )
            cur.execute(
                "SELECT COUNT(*)::int AS total_likes FROM content_like WHERE content_id = %s",
                (cid_str,),
            )
            count_row = cur.fetchone()
        activity_conn.commit()
    except psycopg.Error:
        activity_conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to remove like.",
        )

    return {
        "contentId": cid_str,
        "liked": False,
        "totalLikes": int(count_row["total_likes"]) if count_row else 0,
    }