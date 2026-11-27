"""Staff call-backs: a senior who says at their own check-in that they do not feel well is called that day.

Only staff see these. Nothing here is ever shown to a volunteer, a family member, a donor or the senior."""

from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, NotFound
from app.models import FollowUp, Senior, User

MOOD_NOT_GOOD = "mood_not_good"


def open_for_mood(session: Session, senior: Senior, now: datetime, day: date) -> None:
    """Inside the check-in's transaction, which already holds the senior's lock. At most one per senior and day."""
    created = session.execute(insert(FollowUp).values(centre_id=senior.user.centre_id, senior_id=senior.user_id,
                                                      day=day, reason=MOOD_NOT_GOOD, created_at=now)
                              .on_conflict_do_nothing(constraint="uq_follow_ups_senior_day_reason")
                              .returning(FollowUp.id)).scalar()
    if created is not None:
        record_audit(session, actor_id=senior.user_id, centre_id=senior.user.centre_id, action="follow_up.created",
                     entity_type="follow_up", entity_id=created, at=now, detail={"reason": MOOD_NOT_GOOD})


def todays_follow_ups(session: Session, senior_ids: list[int], day: date) -> dict[int, FollowUp]:
    return {f.senior_id: f for f in session.scalars(select(FollowUp).where(FollowUp.senior_id.in_(senior_ids),
                                                                          FollowUp.day == day))}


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
