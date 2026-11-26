from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.db import get_session
from app.models import Senior, User
from app.schemas import (CheckinIn, CheckinOut, CloseEscalationIn, EscalationOut, FamilyEscalationOut, FamilyReplyIn,
                         FamilySeniorOut)
from app.security.access import get_senior_for_staff
from app.security.deps import require_role, require_staff
from app.services import checkins as service
from app.sgt import sgt_day

router = APIRouter(prefix="/api", tags=["checkins"])


def _record(response: Response, session: Session, senior: Senior, source: str, data: CheckinIn, actor: User,
            clock: Clock):
    existed = service.existing_checkin(session, senior.user_id, sgt_day(clock.now())) is not None
    checkin = service.check_in(session, senior, source=source, mood=data.mood, actor=actor, now=clock.now())
    response.status_code = 200 if existed else 201
    return checkin


@router.post("/me/checkin", response_model=CheckinOut)
def checkin_self(data: CheckinIn, response: Response, user: User = Depends(require_role("senior")),
                 session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    return _record(response, session, session.get(Senior, user.id), "self", data, user, clock)


@router.post("/seniors/{senior_id}/checkins", response_model=CheckinOut)
def checkin_for_senior(senior_id: int, data: CheckinIn, response: Response, staff: User = Depends(require_staff),
                       session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    senior = get_senior_for_staff(session, senior_id, staff)
    return _record(response, session, senior, "staff", data, staff, clock)


@router.post("/escalations/{escalation_id}/family-reply", response_model=FamilyEscalationOut)
def reply(escalation_id: int, data: FamilyReplyIn, family: User = Depends(require_role("family")),
          session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    escalation = service.get_escalation_for_family(session, escalation_id, family)
    return service.family_reply(session, escalation, family, data.reply, clock.now())


@router.post("/escalations/{escalation_id}/close", response_model=EscalationOut)
def close(escalation_id: int, data: CloseEscalationIn, staff: User = Depends(require_staff),
          session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    escalation = service.get_escalation_for_staff(session, escalation_id, staff)
    return service.close_escalation(session, escalation, staff, data.outcome, data.note, clock.now())


@router.get("/family/seniors", response_model=list[FamilySeniorOut])
def family_seniors(family: User = Depends(require_role("family")), session: Session = Depends(get_session),
                   clock: Clock = Depends(get_clock)):
    return service.family_view(session, family, clock.now())
