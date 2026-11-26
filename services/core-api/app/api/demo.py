import logging
import math
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.centre_clock import centre_now
from app.clock import Clock, get_clock
from app.db import get_session
from app.errors import Forbidden, Invalid
from app.models import Centre, User
from app.schemas import DemoClockIn, DemoClockOut
from app.security.deps import get_current_user, require_staff
from app.services.checkins import run_tick

router = APIRouter(prefix="/api/demo-clock", tags=["demo"])
log = logging.getLogger(__name__)
MAX_SHIFT = timedelta(days=7)


def _out(centre: Centre, clock: Clock) -> DemoClockOut:
    return DemoClockOut(now=centre_now(centre, clock), offset_minutes=centre.demo_offset_minutes,
                        is_demo=centre.is_demo)


def _demo_centre(session: Session, staff: User) -> Centre:
    centre = session.get(Centre, staff.centre_id)
    if not centre.is_demo:
        raise Forbidden("not_demo_centre", "The demo clock is only available in the demo centre.")
    return centre


def _change(session: Session, staff: User, centre: Centre, offset: int, action: str, at: datetime,
            tick_at: datetime) -> None:
    """Move the clock, then run this centre's tick at `tick_at`, so the notices now due appear at once."""
    old = centre.demo_offset_minutes
    centre.demo_offset_minutes = offset
    record_audit(session, actor_id=staff.id, centre_id=centre.id, action=action, entity_type="centre",
                 entity_id=centre.id, at=at, detail={"old_offset_minutes": old, "new_offset_minutes": offset})
    session.commit()
    try:
        run_tick(session, centre, tick_at)
    except Exception:  # the clock change is saved; the scheduled tick catches up within 10 minutes
        session.rollback()
        log.exception("The tick after the demo clock change failed")


@router.get("", response_model=DemoClockOut)
def get_demo_clock(user: User = Depends(get_current_user), session: Session = Depends(get_session),
                   clock: Clock = Depends(get_clock)):
    return _out(session.get(Centre, user.centre_id), clock)


@router.post("", response_model=DemoClockOut)
def set_demo_clock(data: DemoClockIn, staff: User = Depends(require_staff), session: Session = Depends(get_session),
                   clock: Clock = Depends(get_clock)):
    centre = _demo_centre(session, staff)
    real = clock.now()
    if data.set_to.tzinfo is None or abs(data.set_to - real) > MAX_SHIFT:
        raise Invalid("demo_time_out_of_range", "Choose a time with a timezone, within 7 days of now.")
    # The offset is whole minutes; rounded up, the centre's time is never behind the time staff chose (it runs up to
    # a minute ahead). The tick runs at exactly that time, so pressing 10:00 always reaches the 10:00 rules and
    # 11:00 always reaches the 60 minutes after a notice sent at 10:00, whatever the real clock's seconds.
    offset = math.ceil((data.set_to - real) / timedelta(minutes=1))
    # Stamped at the chosen time, the same instant the tick runs at, so the change never reads as after its notices.
    _change(session, staff, centre, offset, "demo_clock.set", data.set_to, data.set_to)
    return _out(centre, clock)


@router.delete("", response_model=DemoClockOut)
def reset_demo_clock(staff: User = Depends(require_staff), session: Session = Depends(get_session),
                     clock: Clock = Depends(get_clock)):
    centre = _demo_centre(session, staff)
    _change(session, staff, centre, 0, "demo_clock.reset", centre_now(centre, clock), clock.now())
    return _out(centre, clock)

