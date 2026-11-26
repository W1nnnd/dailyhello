"""Messages and the two escalation notices. Everything here only adds to the session; the caller commits."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.models import Escalation, Message, Senior, SeniorContact, User


def send_message(session: Session, user_id: int, channel: str, body: str, now: datetime) -> Message:
    message = Message(user_id=user_id, channel=channel, body=body, created_at=now)
    session.add(message)
    return message


def _contacts(session: Session, senior_id: int) -> list[int]:
    return list(session.scalars(select(SeniorContact.family_id).where(SeniorContact.senior_id == senior_id)
                                .order_by(SeniorContact.priority)))


def notify_family(session: Session, escalation: Escalation, senior: Senior, now: datetime) -> bool:
    """Send the family notice to the priority-1 contact, once. Returns whether anything was sent."""
    if escalation.family_notified_at is not None:
        return False
    contacts = _contacts(session, senior.user_id)
    if not contacts:
        return False
    body = (f"DailyHello: {senior.user.name} has not checked in today. "
            "Please reply in the app once you have reached them.")
    send_message(session, contacts[0], "sms", body, now)
    send_message(session, contacts[0], "in_app", body, now)
    escalation.family_notified_at = now
    record_audit(session, actor_id=None, centre_id=senior.user.centre_id, action="escalation.family_notified",
                 entity_type="escalation", entity_id=escalation.id, at=now)
    return True


def alert_centre(session: Session, escalation: Escalation, senior: Senior, now: datetime) -> bool:
    """Tell every staff user of the centre, once. Shared by the tick and the family's "not reached" reply."""
    if escalation.centre_alerted_at is not None:
        return False
    name = senior.user.name
    if _contacts(session, senior.user_id):
        body = f"{name} has not checked in today and their family has not confirmed they are safe. Please follow up."
    else:
        body = f"{name} has not checked in today and has no family contact. Please follow up."
    centre_id = senior.user.centre_id
    for staff_id in session.scalars(select(User.id).where(User.centre_id == centre_id, User.role == "staff")
                                   .order_by(User.id)):
        send_message(session, staff_id, "in_app", body, now)
    escalation.centre_alerted_at = now
    record_audit(session, actor_id=None, centre_id=centre_id, action="escalation.centre_alerted",
                 entity_type="escalation", entity_id=escalation.id, at=now)
    return True
