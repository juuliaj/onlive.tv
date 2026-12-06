import hmac
import os
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 24

LIVE_WEBHOOK_SECRET = os.getenv("LIVE_WEBHOOK_SECRET", "dev-live-webhook-secret-change-in-production")

_ph = PasswordHasher()  # Uses Argon2id with a unique random salt per password
_bearer_scheme = HTTPBearer()


def hash_password(plain_password: str) -> str:
    """
    Hashes a plain-text password using Argon2id with a unique salt.
    Input: plain_password (str)
    Output: Argon2id encoded hash string (str)
    """
    return _ph.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verifies a plaintext password against a stored Argon2id hash.

    Args:
        plain_password: Raw password supplied by the user.
        password_hash: Stored Argon2id hash from db-users.

    Returns:
        bool: True if valid, False on mismatch or unrecognized hash format.
    """
    try:
        return _ph.verify(password_hash, plain_password)
    except Argon2Error:
        return False


def create_access_token(user_id: str, email: str, name: str, role: str) -> str:
    """
    Creates a signed JWT containing the user's claims.
    Input: user_id (str), email (str), name (str), role (str)
    Output: Encoded JWT string (str)
    """
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": user_id,
        "email": email,
        "name": name,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=JWT_EXPIRE_HOURS)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def get_current_user_claims(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
) -> dict[str, Any]:
    """
    FastAPI dependency that validates the Bearer JWT and returns its claims.
    Input: Authorization header via HTTPBearer
    Output: Decoded JWT payload dictionary
    """
    token = credentials.credentials
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired.",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )


def require_admin(
    claims: dict[str, Any] = Depends(get_current_user_claims),
) -> dict[str, Any]:
    """Restricts an endpoint to users with the admin role."""
    if claims.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access is required.",
        )
    return claims


def require_live_webhook_secret(
    x_live_webhook_secret: str = Header(..., alias="X-Live-Webhook-Secret"),
) -> None:
    """Restricts live-ingest webhook endpoints to the media server.

    This is a shared-secret check, not a JWT -- the 24h human-session claims
    shape in get_current_user_claims doesn't fit a machine hook call from
    MediaMTX, and the webhook port is never published to the host, so a
    static secret scoped to the Docker-internal network is the right trust
    boundary here.
    """
    if not hmac.compare_digest(x_live_webhook_secret, LIVE_WEBHOOK_SECRET):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook secret.",
        )