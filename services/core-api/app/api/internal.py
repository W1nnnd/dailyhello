import hmac

from fastapi import APIRouter, Depends, Header
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.config import Settings, get_settings
from app.db import get_session
from app.errors import NotFound, Unauthorized
from app.i18n import text
from app.schemas import TickReportOut
from app.seed.reset_demo import reset_demo
from app.services import checkins as service

router = APIRouter(prefix="/api/internal", tags=["internal"])


def _check_service_token(settings: Settings, x_service_token: str | None) -> None:
    """Fails closed: no configured or no supplied token is a 401. Constant-time compare."""
    expected = settings.service_token.encode()
    given = (x_service_token or "").encode()
    if not expected or not given or not hmac.compare_digest(given, expected):
        raise Unauthorized("invalid_service_token", text("error.invalid_service_token"))


@router.post("/tick", response_model=TickReportOut)
def tick(x_service_token: str | None = Header(default=None), settings: Settings = Depends(get_settings),
         session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    """Called by the scheduler every 10 minutes."""
    _check_service_token(settings, x_service_token)
    return service.run_tick_all(session, clock)


@router.post("/reset-demo")
def reset_demo_data(x_service_token: str | None = Header(default=None), settings: Settings = Depends(get_settings),
                    clock: Clock = Depends(get_clock)):
    """Rebuild the demo centre, as `python -m app.seed.reset_demo` does. Called by the nightly workflow.

    Not there at all (404) unless DEMO_MODE is on. Runs as the owner role, because the runtime role may not delete
    audit entries; only the demo centre is touched."""
    if not settings.demo_mode:
        raise NotFound("not_found", text("error.not_found"))
    _check_service_token(settings, x_service_token)
    engine = create_engine(settings.database_owner_url)
    try:
        with Session(engine) as session:
            reset_demo(session, clock.now())
    finally:
        engine.dispose()
    return {"status": "reset"}
