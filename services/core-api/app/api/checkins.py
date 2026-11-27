from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.models import Senior, User
from app.schemas import (CheckinDayOut, CheckinIn, CheckinOut, CloseEscalationIn, EscalationOut, FamilyEscalationOut,
                         FamilyReplyIn, FamilySeniorOut)
from app.security.access import get_senior_for_staff
from app.security.deps import require_role, require_staff
from app.services import checkins as service
from app.sgt import sgt_day

router = APIRouter(prefix="/api", tags=["checkins"])


def _record(response: Response, session: Session, senior: Senior, source: str, data: CheckinIn, actor: User,
            now: datetime):
    existed = service.existing_checkin(session, senior.user_id, sgt_day(now)) is not None
    checkin = service.check_in(session, senior, source=source, mood=data.mood, actor=actor, now=now)
    response.status_code = 200 if existed else 201
    return checkin


@router.post("/me/checkin", response_model=CheckinOut)
def checkin_self(data: CheckinIn, response: Response, user: User = Depends(require_role("senior")),
                 session: Session = Depends(get_session),
                 now: datetime = Depends(get_now)):
    return _record(response, session, session.get(Senior, user.id), "self", data, user, now)


@router.post("/seniors/{senior_id}/checkins", response_model=CheckinOut)
def checkin_for_senior(senior_id: int, data: CheckinIn, response: Response, staff: User = Depends(require_staff),
                       session: Session = Depends(get_session),
                       now: datetime = Depends(get_now)):
    senior = get_senior_for_staff(session, senior_id, staff)
    return _record(response, session, senior, "staff", data, staff, now)


@router.get("/seniors/{senior_id}/checkins", response_model=list[CheckinDayOut])
def checkin_history(senior_id: int, days: int = Query(14, ge=1, le=31), staff: User = Depends(require_staff),
                    session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    """The staff record's "Check-ins" card: staff of the senior's centre only (others 403, another centre 404).
    It is not audited by itself: opening the record, which the page does first, already is."""
    return service.checkin_history(session, get_senior_for_staff(session, senior_id, staff), days, now)


@router.post("/escalations/{escalation_id}/family-reply", response_model=FamilyEscalationOut)
def reply(escalation_id: int, data: FamilyReplyIn, family: User = Depends(require_role("family")),
          session: Session = Depends(get_session),
          now: datetime = Depends(get_now)):
    escalation = service.get_escalation_for_family(session, escalation_id, family)
    return service.family_reply(session, escalation, family, data.reply, now)


@router.post("/escalations/{escalation_id}/close", response_model=EscalationOut)
def close(escalation_id: int, data: CloseEscalationIn, staff: User = Depends(require_staff),
          session: Session = Depends(get_session),
          now: datetime = Depends(get_now)):
    escalation = service.get_escalation_for_staff(session, escalation_id, staff)
    return service.close_escalation(session, escalation, staff, data.outcome, data.note, now)


@router.get("/family/seniors", response_model=list[FamilySeniorOut])
def family_seniors(family: User = Depends(require_role("family")), session: Session = Depends(get_session),
                   now: datetime = Depends(get_now)):
    return service.family_view(session, family, now)
