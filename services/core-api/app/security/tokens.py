from datetime import datetime, timedelta

import jwt

from app.config import Settings
from app.errors import Unauthorized
from app.i18n import text

ALGORITHM = "HS256"


def create_access_token(user_id: int, now: datetime, settings: Settings) -> str:
    expires = now + timedelta(hours=settings.token_ttl_hours)
    payload = {"sub": str(user_id), "iat": int(now.timestamp()), "exp": int(expires.timestamp())}
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str, now: datetime, settings: Settings) -> int:
    # PyJWT would check expiry against the real system time; expiry is checked here against the Clock instead.
    try:
        payload = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[ALGORITHM],
            options={"verify_exp": False, "verify_iat": False, "verify_nbf": False, "require": ["exp", "sub"]},
        )
        if now.timestamp() >= payload["exp"]:
            raise Unauthorized("invalid_token", text("error.session_expired"))
        return int(payload["sub"])
    except (jwt.PyJWTError, ValueError) as exc:
        raise Unauthorized("invalid_token", text("error.sign_in_again")) from exc
