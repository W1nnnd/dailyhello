import hmac

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.config import Settings, get_settings
from app.db import get_session
from app.errors import Unauthorized
from app.schemas import TickReportOut
from app.services import checkins as service

router = APIRouter(prefix="/api/internal", tags=["internal"])


@router.post("/tick", response_model=TickReportOut)
def tick(x_service_token: str | None = Header(default=None), settings: Settings = Depends(get_settings),
         session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    """Called by the scheduler every 10 minutes. Fails closed: no configured or no supplied token is a 401."""
    expected = settings.service_token.encode()
    given = (x_service_token or "").encode()
    if not expected or not given or not hmac.compare_digest(given, expected):
        raise Unauthorized("invalid_service_token", "Invalid service token")
    return service.run_tick_all(session, clock.now())
