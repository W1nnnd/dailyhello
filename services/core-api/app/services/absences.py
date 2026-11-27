"""Away periods: registering, listing and removing them. A senior's periods never share a day. While one covers a
day, no check-in is asked for that day (the day snapshot in app.services.checkins reads them) and nothing
escalates."""

from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.domain.checkins import validate_absence
from app.errors import Conflict, NotFound
from app.models import Absence, Escalation, Senior, User
from app.schemas import AbsenceIn, AbsenceOut
from app.sgt import sgt_day


def _out(absence: Absence, today: date) -> AbsenceOut:
    return AbsenceOut(id=absence.id, start_day=absence.start_day, end_day=absence.end_day, reason=absence.reason,
                      in_progress=absence.start_day <= today)


def _audit(session: Session, actor: User, senior: Senior, action: str, absence: Absence, end_day: date,
           now: datetime) -> None:
    record_audit(session, actor_id=actor.id, centre_id=senior.user.centre_id, action=action, entity_type="senior",
                 entity_id=senior.user_id, at=now,
                 detail={"start_day": absence.start_day.isoformat(), "end_day": end_day.isoformat(),
                         "reason": absence.reason})


def add_absence(session: Session, actor: User, senior: Senior, data: AbsenceIn, now: datetime) -> AbsenceOut:
    """A period may not share a day with one already saved that has not ended. One from today waits while today's
    case is open: an away day would hide the alert, so the case is closed first (a late check-in, the family's
    reply, or staff)."""
    today = sgt_day(now)
    validate_absence(data.start_day, data.end_day, today)
    # The per-senior lock the check-in and the tick take: two requests at once cannot both pass these checks, and the
    # tick cannot open today's case between the check and the insert.
    session.scalars(select(Senior.user_id).where(Senior.user_id == senior.user_id).with_for_update()).first()
    if data.start_day == today and session.scalars(select(Escalation.id).where(
            Escalation.senior_id == senior.user_id, Escalation.day == today,
            Escalation.closed_at.is_(None))).first() is not None:
        session.rollback()
        raise Conflict("case_open", "Today's missed check-in is still open. Close it first")
    if session.scalars(select(Absence.id).where(Absence.senior_id == senior.user_id, Absence.end_day >= today,
                                                Absence.start_day <= data.end_day,
                                                Absence.end_day >= data.start_day)).first() is not None:
        session.rollback()
        raise Conflict("overlaps", "These dates overlap an away period that is already saved")
    absence = Absence(senior_id=senior.user_id, start_day=data.start_day, end_day=data.end_day, reason=data.reason,
                      created_by=actor.id)
    session.add(absence)
    session.flush()
    _audit(session, actor, senior, "absence.added", absence, absence.end_day, now)
    session.commit()
    return _out(absence, today)


def list_absences(session: Session, senior: Senior, now: datetime) -> list[AbsenceOut]:
    """The periods that have not ended yet, soonest first."""
    today = sgt_day(now)
    rows = session.scalars(select(Absence).where(Absence.senior_id == senior.user_id, Absence.end_day >= today)
                           .order_by(Absence.start_day, Absence.end_day, Absence.id))
    return [_out(a, today) for a in rows]


def remove_absence(session: Session, actor: User, senior: Senior, absence_id: int, now: datetime) -> None:
    """A period that has not started is deleted. One in progress is ended today: today stays an away day, so pressing
    "back" in the afternoon cannot raise a missed check-in, and check-ins are asked for again from tomorrow."""
    today = sgt_day(now)
    absence = session.get(Absence, absence_id)
    if absence is None or absence.senior_id != senior.user_id or absence.end_day < today:
        raise NotFound("not_found", "Not found")
    if absence.start_day > today:
        _audit(session, actor, senior, "absence.removed", absence, absence.end_day, now)
        session.delete(absence)
    elif absence.end_day > today:
        _audit(session, actor, senior, "absence.ended", absence, absence.end_day, now)
        absence.end_day = today
    session.commit()
