from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.models import User
from app.schemas import SeniorTodayOut, TodayOut
from app.security.deps import require_role, require_staff
from app.services import today as service

router = APIRouter(prefix="/api", tags=["today"])


@router.get("/today", response_model=TodayOut)
def today(staff: User = Depends(require_staff), session: Session = Depends(get_session),
          now: datetime = Depends(get_now)):
    return service.today_board(session, staff, now)


@router.get("/me/today", response_model=SeniorTodayOut)
def my_today(senior: User = Depends(require_role("senior")), session: Session = Depends(get_session),
             now: datetime = Depends(get_now)):
    return service.senior_today(session, senior, now)
