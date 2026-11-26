"""Per-centre time. Only a demo centre may run ahead of or behind the real clock; every other centre uses real time.

Security timing (token expiry, account lockout) must keep using the real `Clock`, never this."""

from datetime import datetime, timedelta

from fastapi import Depends
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.db import get_session
from app.models import Centre, User
from app.security.deps import get_current_user


def centre_now(centre: Centre, clock: Clock) -> datetime:
    now = clock.now()
    if centre.is_demo:
        return now + timedelta(minutes=centre.demo_offset_minutes)
    return now


def get_now(user: User = Depends(get_current_user), session: Session = Depends(get_session),
            clock: Clock = Depends(get_clock)) -> datetime:
    """The signed-in user's centre time, for stamping the records a request creates."""
    return centre_now(session.get(Centre, user.centre_id), clock)
