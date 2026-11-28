from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.db import get_session
from app.errors import Forbidden, Unauthorized
from app.i18n import text
from app.models import User
from app.security.tokens import decode_access_token


def _bearer_token(request: Request) -> str | None:
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer":
        return None
    return token.strip() or None


def get_current_user(request: Request, session: Session = Depends(get_session),
                     clock: Clock = Depends(get_clock)) -> User:
    """The token carries only the user id; the role is read from the database on every request."""
    token = _bearer_token(request)
    user = None
    if token is not None:
        user = session.get(User, decode_access_token(token, clock.now(), request.app.state.settings))
    if user is None:
        raise Unauthorized("invalid_token", text("error.sign_in"))
    return user


def require_role(*roles: str):
    def dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise Forbidden("forbidden", text("error.forbidden"))
        return user

    return dependency


require_staff = require_role("staff")
