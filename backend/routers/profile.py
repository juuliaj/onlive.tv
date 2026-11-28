"""User profile endpoints backed by PostgreSQL db-users."""

from typing import Any

import psycopg
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from db import get_users_db
from security import create_access_token, get_current_user_claims

router = APIRouter(prefix="/users", tags=["Profile"])


class ProfileResponse(BaseModel):
    userId: str
    name: str
    email: str
    role: str


class ProfileUpdateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class ProfileUpdateResponse(ProfileResponse):
    accessToken: str


@router.get("/me", response_model=ProfileResponse)
def get_my_profile(
    claims: dict[str, Any] = Depends(get_current_user_claims),
    conn: psycopg.Connection = Depends(get_users_db),
) -> ProfileResponse:
    """Returns the authenticated user's profile from db-users."""
    user_id = claims.get("sub")
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT user_id, name, email, role
            FROM users
            WHERE user_id = %s
            """,
            (user_id,),
        )
        row = cur.fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    return ProfileResponse(
        userId=str(row["user_id"]),
        name=row["name"],
        email=row["email"],
        role=row["role"],
    )


@router.patch("/me", response_model=ProfileUpdateResponse)
def update_my_profile(
    payload: ProfileUpdateRequest,
    claims: dict[str, Any] = Depends(get_current_user_claims),
    conn: psycopg.Connection = Depends(get_users_db),
) -> ProfileUpdateResponse:
    """Updates the authenticated user's display name in db-users."""
    user_id = claims.get("sub")
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Name cannot be empty.",
        )

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET name = %s
                WHERE user_id = %s
                RETURNING user_id, name, email, role
                """,
                (clean_name, user_id),
            )
            row = cur.fetchone()
        conn.commit()
    except psycopg.Error:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update profile.",
        )

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    profile = ProfileResponse(
        userId=str(row["user_id"]),
        name=row["name"],
        email=row["email"],
        role=row["role"],
    )
    return ProfileUpdateResponse(
        **profile.model_dump(),
        accessToken=create_access_token(
            user_id=profile.userId,
            email=profile.email,
            name=profile.name,
            role=profile.role,
        ),
    )