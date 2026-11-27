"""Staff call-backs, called that day: a senior who says at their own check-in that they do not feel well, and a senior
a volunteer could not see, or found unwell, when no case is open for them.

Only staff see these. Nothing here is ever shown to a volunteer, a family member, a donor or the senior."""

from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, NotFound
from app.models import FollowUp, Senior, User
from app.schemas import ConcernOut

MOOD_NOT_GOOD = "mood_not_good"
VOLUNTEER_CONCERN = "volunteer_concern"


def _open(session: Session, senior: Senior, actor_id: int, reason: str, now: datetime, day: date,
          detail: str | None = None, raised_by: int | None = None) -> None:
    """Inside the caller's transaction, which already holds the senior's lock. At most one per senior, day and reason."""
    created = session.execute(insert(FollowUp).values(centre_id=senior.user.centre_id, senior_id=senior.user_id,
                                                      day=day, reason=reason, created_at=now, detail=detail,
                                                      raised_by=raised_by)
                              .on_conflict_do_nothing(constraint="uq_follow_ups_senior_day_reason")
                              .returning(FollowUp.id)).scalar()
    if created is not None:
        record_audit(session, actor_id=actor_id, centre_id=senior.user.centre_id, action="follow_up.created",
                     entity_type="follow_up", entity_id=created, at=now, detail={"reason": reason})


def open_for_mood(session: Session, senior: Senior, now: datetime, day: date) -> None:
    _open(session, senior, senior.user_id, MOOD_NOT_GOOD, now, day)


def open_for_volunteer(session: Session, senior: Senior, volunteer: User, words: str, now: datetime,
                       day: date) -> None:
    _open(session, senior, volunteer.id, VOLUNTEER_CONCERN, now, day, detail=words, raised_by=volunteer.id)


def open_concerns(session: Session, senior_ids: list[int], day: date) -> dict[int, ConcernOut]:
    """Today's open volunteer_concern per senior, with who wrote the words and when."""
    rows = session.execute(select(FollowUp, User.name).outerjoin(User, User.id == FollowUp.raised_by)
                           .where(FollowUp.senior_id.in_(senior_ids), FollowUp.day == day,
                                  FollowUp.reason == VOLUNTEER_CONCERN, FollowUp.done_at.is_(None)))
    return {f.senior_id: ConcernOut(id=f.id, words=f.detail, volunteer_name=name, at=f.created_at) for f, name in rows}


def todays_follow_ups(session: Session, senior_ids: list[int], day: date) -> dict[int, FollowUp]:
    """The one call-back the board's row shows per senior: an open one first, the mood item before a concern (a mood
    call-back can always be made; a concern may be waiting on a case), else the latest done one. When the first is
    marked called, the next open one shows."""
    def rank(f: FollowUp) -> tuple:
        if f.done_at is None:
            return (0, 0 if f.reason == MOOD_NOT_GOOD else 1, f.created_at, f.id)
        return (1, -f.done_at.timestamp(), 0, f.id)

    shown: dict[int, FollowUp] = {}
    for f in session.scalars(select(FollowUp).where(FollowUp.senior_id.in_(senior_ids), FollowUp.day == day)):
        if f.senior_id not in shown or rank(f) < rank(shown[f.senior_id]):
            shown[f.senior_id] = f
    return shown


def get_for_staff(session: Session, follow_up_id: int, user: User) -> FollowUp:
    """Staff of the item's centre only. Anyone else, and another centre's item, is 404."""
    item = session.get(FollowUp, follow_up_id)
    if user.role != "staff" or item is None or item.centre_id != user.centre_id:
        raise NotFound("not_found", "Not found")
    return item


def mark_done(session: Session, item: FollowUp, staff: User, note: str | None, now: datetime) -> FollowUp:
    session.refresh(item, with_for_update=True)
    if item.done_at is not None:
        raise Conflict("already_done", "This call-back is already marked done")
    item.done_at = now
    item.done_by = staff.id
    item.note = note
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="follow_up.done",
                 entity_type="follow_up", entity_id=item.id, at=now, detail={"reason": item.reason})
    session.commit()
    return item
