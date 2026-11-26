"""Object-level access checks. Anything a user may not see is reported as not found, so ids leak nothing."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import NotFound
from app.models import Senior, SeniorContact, User


def get_senior_for_staff(session: Session, senior_id: int, user: User) -> Senior:
    """The senior, if `user` is staff of the senior's centre; otherwise 404."""
    senior = session.get(Senior, senior_id)
    if user.role != "staff" or senior is None or senior.user.centre_id != user.centre_id:
        raise NotFound("not_found", "Not found")
    return senior


def family_senior_ids(session: Session, user: User) -> set[int]:
    """Ids of the seniors this family member is a contact for."""
    return set(session.scalars(select(SeniorContact.senior_id).where(SeniorContact.family_id == user.id)))
