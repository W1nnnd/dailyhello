"""Ordering and cancelling meals. The rules are in app.domain.meals; the directory is reached through the client."""

from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.domain import meals as rules
from app.errors import Conflict, Invalid, NotFound
from app.hawker_client import HawkerClient
from app.i18n import Lang, render, text
from app.models import MealOrder, Senior, Task, User
from app.schemas import MealOptionsOut, MealOrderOut, StaffMealOut
from app.services.notify import send_message
from app.sgt import sgt_day

NEARBY_CENTRES = 3


def meal_label(order: MealOrder, lang: Lang) -> str:
    """The one line a volunteer reads: what to collect and where from."""
    # In Chinese the stall and dish read in Chinese; an order made before they had Chinese names keeps the English.
    stall, dish = order.stall_name, order.dish_name
    if lang == "zh":
        stall, dish = order.stall_name_zh or stall, order.dish_name_zh or dish
    return render(text("meal.label", dish_name=dish, stall_name=stall, centre_name=order.centre_name), lang)


def order_out(order: MealOrder) -> MealOrderOut:
    start, end = rules.delivery_window(order.day, order.meal)
    return MealOrderOut(id=order.id, day=order.day, meal=order.meal, centre_id=order.centre_id,
                        centre_name=order.centre_name, stall_name=order.stall_name,
                        stall_name_zh=order.stall_name_zh, dish_id=order.dish_id, dish_name=order.dish_name,
                        dish_name_zh=order.dish_name_zh, price_cents=order.price_cents, tags=list(order.tags),
                        status=order.status, window_start=start, window_end=end)


def spent_cents(session: Session, senior_id: int, day: date) -> int:
    """Credit used in the Monday-to-Sunday week of `day`: every order that was not cancelled."""
    monday, sunday = rules.week_of(day)
    return session.scalar(select(func.coalesce(func.sum(MealOrder.price_cents), 0)).where(
        MealOrder.senior_id == senior_id, MealOrder.status != "cancelled", MealOrder.day >= monday,
        MealOrder.day <= sunday))


def _nearby(client: HawkerClient, senior: Senior, day: date) -> list[dict]:
    return client.nearest(senior.x, senior.y, day, NEARBY_CENTRES)


def options(session: Session, client: HawkerClient, user: User, meal: str, now: datetime) -> MealOptionsOut:
    senior = session.get(Senior, user.id)
    day = sgt_day(now)
    centres = _nearby(client, senior, day)
    left = max(0, senior.weekly_meal_credit_cents - spent_cents(session, senior.user_id, day))
    return MealOptionsOut(centres=centres, credit_left_cents=left, order_closes_at=rules.cutoff(day, meal))


def stalls(session: Session, client: HawkerClient, user: User, centre_id: str, now: datetime) -> list[dict]:
    senior = session.get(Senior, user.id)
    if centre_id not in {c["id"] for c in _nearby(client, senior, sgt_day(now))}:
        raise Invalid("centre_not_nearby", text("error.centre_not_nearby"))
    flags = list(senior.diet_flags)
    return [{**stall, "dishes": [{**dish, "diet_warnings": rules.diet_warnings(flags, dish["tags"])}
                                 for dish in stall["dishes"]]}
            for stall in client.stalls(centre_id)]


def place_order(session: Session, client: HawkerClient, user: User, dish_id: str, meal: str, now: datetime) -> MealOrder:
    senior = session.get(Senior, user.id)
    day = sgt_day(now)
    found = client.dish(dish_id)  # network calls first, so no database lock is held while we wait
    if found["centre_id"] not in {c["id"] for c in _nearby(client, senior, day)}:
        raise Invalid("centre_not_nearby", text("error.centre_not_nearby"))
    # The senior lock makes "one order per meal" and "within the credit" safe against a second request.
    session.scalars(select(Senior.user_id).where(Senior.user_id == senior.user_id).with_for_update()).first()
    taken = session.scalar(select(MealOrder.id).where(MealOrder.senior_id == senior.user_id, MealOrder.day == day,
                                                      MealOrder.meal == meal, MealOrder.status != "cancelled"))
    if taken is not None:
        session.rollback()
        raise Conflict("already_ordered", text("error.already_ordered", meal=text(f"meal.{meal}")))
    dish = found["dish"]
    try:
        rules.check_order(now, day, meal, dish["price_cents"], spent_cents(session, senior.user_id, day),
                          senior.weekly_meal_credit_cents)
    except Invalid:
        session.rollback()
        raise
    order = MealOrder(senior_id=senior.user_id, day=day, meal=meal, centre_id=found["centre_id"],
                      centre_name=found["centre_name"], stall_name=found["stall_name"],
                      stall_name_zh=found.get("stall_name_zh"), dish_id=dish["id"], dish_name=dish["name"],
                      dish_name_zh=dish.get("name_zh"), price_cents=dish["price_cents"], tags=list(dish["tags"]),
                      status="placed", created_at=now)
    session.add(order)
    session.flush()
    start, end = rules.delivery_window(day, meal)
    session.add(Task(centre_id=user.centre_id, kind="meal", senior_id=senior.user_id, meal_order_id=order.id,
                     status="open", window_start=start, window_end=end))
    record_audit(session, actor_id=user.id, centre_id=user.centre_id, action="meal.ordered", entity_type="meal_order",
                 entity_id=order.id, at=now, detail={"meal": meal, "dish_id": order.dish_id,
                                                     "price_cents": order.price_cents})
    session.commit()
    return order


def cancel_order(session: Session, user: User, order_id: int, now: datetime) -> MealOrder:
    order = session.get(MealOrder, order_id)
    if order is None or order.senior_id != user.id:
        raise NotFound("not_found", text("error.not_found"))
    # Task first, then the order: the same order complete_task locks them in.
    task = session.scalars(select(Task).where(Task.meal_order_id == order.id).with_for_update()).first()
    session.refresh(order, with_for_update=True)
    if order.status != "placed" or not rules.can_cancel(now, order.day, order.meal):
        session.rollback()
        raise Conflict("order_closed", text("error.order_not_cancellable"))
    order.status = "cancelled"
    order.cancelled_at = now
    if task is not None and task.status in ("open", "assigned"):
        if task.status == "assigned" and task.volunteer_id is not None:
            send_message(session, task.volunteer_id, "in_app", text("notice.meal_cancelled", name=user.name), now)
        task.status = "cancelled"
    record_audit(session, actor_id=user.id, centre_id=user.centre_id, action="meal.cancelled",
                 entity_type="meal_order", entity_id=order.id, at=now, detail={"meal": order.meal})
    session.commit()
    return order


def staff_orders(session: Session, staff: User, day: date) -> list[StaffMealOut]:
    rows = session.execute(
        select(MealOrder, User, Task).join(User, User.id == MealOrder.senior_id)
        .outerjoin(Task, Task.meal_order_id == MealOrder.id)
        .where(User.centre_id == staff.centre_id, MealOrder.day == day)
        .order_by(MealOrder.meal.desc(), MealOrder.id))  # lunch before dinner
    out = []
    for order, senior_user, task in rows:
        volunteer = session.get(User, task.volunteer_id) if task and task.volunteer_id else None
        out.append(StaffMealOut(
            id=order.id, senior_id=order.senior_id, senior_name=senior_user.name, day=order.day, meal=order.meal,
            dish_name=order.dish_name, dish_name_zh=order.dish_name_zh, stall_name=order.stall_name,
            stall_name_zh=order.stall_name_zh, centre_name=order.centre_name, price_cents=order.price_cents,
            status=order.status, task_id=task.id if task else None, task_status=task.status if task else None,
            volunteer_first_name=volunteer.name.split(" ")[0] if volunteer else None))
    return out
