from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_session
from app.models import Message, User
from app.schemas import MessageOut, OutboxOut
from app.security.deps import get_current_user, require_staff

router = APIRouter(prefix="/api", tags=["messages"])


@router.get("/me/messages", response_model=list[MessageOut])
def my_messages(user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    return session.scalars(select(Message).where(Message.user_id == user.id)
                           .order_by(Message.created_at.desc(), Message.id.desc())).all()


@router.get("/outbox", response_model=list[OutboxOut])
def outbox(staff: User = Depends(require_staff), session: Session = Depends(get_session)):
    """The text messages the system has "sent" (there is no real SMS provider), for this centre."""
    rows = session.execute(
        select(Message.id, User.name, Message.body, Message.created_at)
        .join(User, User.id == Message.user_id)
        .where(Message.channel == "sms", User.centre_id == staff.centre_id)
        .order_by(Message.created_at.desc(), Message.id.desc())).all()
    return [OutboxOut(id=r[0], recipient_name=r[1], body=r[2], created_at=r[3]) for r in rows]
