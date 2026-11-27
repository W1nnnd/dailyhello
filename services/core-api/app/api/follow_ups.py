from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.models import User
from app.schemas import FollowUpDoneIn, FollowUpOut
from app.security.deps import get_current_user
from app.services import follow_ups as service

router = APIRouter(prefix="/api", tags=["follow-ups"])


@router.post("/follow-ups/{follow_up_id}/done", response_model=FollowUpOut)
def done(follow_up_id: int, data: FollowUpDoneIn, user: User = Depends(get_current_user),
         session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    item = service.get_for_staff(session, follow_up_id, user)
    return service.mark_done(session, item, user, data.note, now)
