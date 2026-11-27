from datetime import date, datetime

from fastapi import APIRouter, Depends, Path, Query, Request
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.hawker_client import HawkerClient
from app.models import User
from app.schemas import DIRECTORY_ID_PATTERN, MealIn, MealKind, MealOptionsOut, MealOrderOut, StaffMealOut
from app.security.deps import require_role, require_staff
from app.services import meals as service
from app.sgt import sgt_day

router = APIRouter(prefix="/api", tags=["meals"])
require_senior = require_role("senior")


def get_hawker(request: Request) -> HawkerClient:
    return request.app.state.hawker_client


@router.get("/me/meal-options", response_model=MealOptionsOut)
def meal_options(meal: MealKind, senior: User = Depends(require_senior), session: Session = Depends(get_session),
                 hawker: HawkerClient = Depends(get_hawker), now: datetime = Depends(get_now)):
    return service.options(session, hawker, senior, meal, now)


@router.get("/me/meal-options/{centre_id}/stalls")
def meal_stalls(centre_id: str = Path(pattern=DIRECTORY_ID_PATTERN), senior: User = Depends(require_senior),
                session: Session = Depends(get_session), hawker: HawkerClient = Depends(get_hawker),
                now: datetime = Depends(get_now)):
    return service.stalls(session, hawker, senior, centre_id, now)


@router.post("/me/meals", status_code=201, response_model=MealOrderOut)
def order_meal(data: MealIn, senior: User = Depends(require_senior), session: Session = Depends(get_session),
               hawker: HawkerClient = Depends(get_hawker), now: datetime = Depends(get_now)):
    return service.order_out(service.place_order(session, hawker, senior, data.dish_id, data.meal, now))


@router.post("/meals/{order_id}/cancel", response_model=MealOrderOut)
def cancel_meal(order_id: int, senior: User = Depends(require_senior), session: Session = Depends(get_session),
                now: datetime = Depends(get_now)):
    return service.order_out(service.cancel_order(session, senior, order_id, now))


@router.get("/meals", response_model=list[StaffMealOut])
def list_meals(day: date | None = Query(default=None), staff: User = Depends(require_staff),
               session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    return service.staff_orders(session, staff, day or sgt_day(now))
