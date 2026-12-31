from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_session
from app.i18n import render, text
from app.models import Message, User
from app.schemas import MessageOut, OutboxOut
from app.security.deps import get_current_user, require_staff

router = APIRouter(prefix="/api", tags=["messages"])


@router.get("/me/messages", response_model=list[MessageOut])
def my_messages(user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    messages = session.scalars(select(Message).where(Message.user_id == user.id)
                               .order_by(Message.created_at.desc(), Message.id.desc()))
    inbox = [MessageOut.model_validate(m) for m in messages]
    if user.role == "volunteer":
        # Older notices embedded a free-form address. Replace the whole notice in its original language,
        # even if the address or the volunteer's language has since changed. Never mutate stored rows on GET.
        for item in inbox:
            if item.body.startswith(("New visit:", "New meal:", "New goods:")):  # i18n-ok: legacy prefixes
                item.body = render(text("notice.legacy_assignment"), "en")
            elif item.body.startswith(("新探访任务：", "新送餐任务：", "新派送任务：")):
                item.body = render(text("notice.legacy_assignment"), "zh")
    return inbox


@router.get("/outbox", response_model=list[OutboxOut])
def outbox(staff: User = Depends(require_staff), session: Session = Depends(get_session)):
    """The text messages the system has "sent" (there is no real SMS provider), for this centre."""
    rows = session.execute(
        select(Message.id, User.name, Message.body, Message.created_at)
        .join(User, User.id == Message.user_id)
        .where(Message.channel == "sms", User.centre_id == staff.centre_id)
        .order_by(Message.created_at.desc(), Message.id.desc())).all()
    return [OutboxOut(id=r[0], recipient_name=r[1], body=r[2], created_at=r[3]) for r in rows]
