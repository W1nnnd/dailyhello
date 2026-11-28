"""The staff today board and the senior's own today. Day states come from the shared snapshot and day_state."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.checkins import DayState, day_state
from app.domain.meals import delivery_window
from app.models import Absence, Checkin, Escalation, MealOrder, Senior, SeniorContact, Task, User
from app.schemas import SeniorGoodsOut, SeniorMealOut, SeniorTodayOut, SeniorVisitOut, TodayOut, TodayRow
from app.services.checkins import make_snapshot
from app.services.donations import senior_goods, todays_goods
from app.services.follow_ups import open_concerns, row_follow_ups
from app.sgt import sgt_day

# After the centre-alerted rows, the rows with unclosed earlier days, the family-asked rows and the open call-backs.
_STATE_ORDER = [DayState.WAITING, DayState.NOT_YET, DayState.CLOSED, DayState.CHECKED_IN, DayState.AWAY]


def _rank(row: TodayRow) -> tuple[int, str]:
    if row.state is DayState.CENTRE_ALERTED:
        return 0, row.name
    if row.unclosed_earlier > 0:
        return 1, row.name
    if row.state is DayState.FAMILY_ALERTED:
        return 2, row.name
    if row.follow_up is not None and row.follow_up.done_at is None:
        return 3, row.name
    return 4 + _STATE_ORDER.index(row.state), row.name


def _meal_row(order: MealOrder) -> dict:
    start, end = delivery_window(order.day, order.meal)
    return {"meal": order.meal, "dish_name": order.dish_name, "dish_name_zh": order.dish_name_zh,
            "stall_name": order.stall_name, "stall_name_zh": order.stall_name_zh, "window_start": start,
            "window_end": end, "status": order.status}


def today_board(session: Session, staff: User, now: datetime) -> TodayOut:
    today = sgt_day(now)
    seniors = list(session.scalars(select(Senior).join(User, User.id == Senior.user_id)
                                   .where(User.centre_id == staff.centre_id)))
    ids = [s.user_id for s in seniors]
    checkins = {c.senior_id: c for c in session.scalars(select(Checkin).where(Checkin.senior_id.in_(ids),
                                                                              Checkin.day == today))}
    away = set(session.scalars(select(Absence.senior_id).where(Absence.senior_id.in_(ids), Absence.start_day <= today,
                                                               Absence.end_day >= today)))
    with_family = set(session.scalars(select(SeniorContact.senior_id).where(SeniorContact.senior_id.in_(ids))))
    todays = {e.senior_id: e for e in session.scalars(select(Escalation).where(Escalation.senior_id.in_(ids),
                                                                              Escalation.day == today))}
    earlier: dict[int, list[Escalation]] = {}
    for e in session.scalars(select(Escalation).where(Escalation.senior_id.in_(ids), Escalation.day < today,
                                                      Escalation.closed_at.is_(None)).order_by(Escalation.day)):
        earlier.setdefault(e.senior_id, []).append(e)
    meals_today: dict[int, list[MealOrder]] = {}
    for m in session.scalars(select(MealOrder).where(MealOrder.senior_id.in_(ids), MealOrder.day == today,
                                                     MealOrder.status != "cancelled").order_by(MealOrder.id)):
        meals_today.setdefault(m.senior_id, []).append(m)
    goods_today = todays_goods(session, ids, today)
    follow_ups = row_follow_ups(session, ids, today)
    concerns = open_concerns(session, ids, today)
    overdue: dict[int, int] = {}
    for t in session.scalars(select(Task).where(Task.senior_id.in_(ids), Task.kind == "meal",
                                                Task.status.notin_(("done", "cancelled")),
                                                Task.window_end < now)):
        if sgt_day(t.window_end) == today:
            overdue[t.senior_id] = overdue.get(t.senior_id, 0) + 1
    rows = []
    for senior in seniors:
        snapshot = make_snapshot(senior, today, checkin=checkins.get(senior.user_id), away=senior.user_id in away,
                                 has_family=senior.user_id in with_family, escalation=todays.get(senior.user_id))
        state = day_state(snapshot, now)
        today_escalation = todays.get(senior.user_id)
        open_earlier = earlier.get(senior.user_id, [])
        # The case staff can act on: an open one first (today's, else the latest earlier one), else today's closed one.
        if today_escalation is not None and today_escalation.closed_at is None:
            case = today_escalation
        elif open_earlier:
            case = open_earlier[-1]
        else:
            case = today_escalation
        stage = {DayState.CENTRE_ALERTED: "centre", DayState.FAMILY_ALERTED: "family"}.get(state)
        rows.append(TodayRow(senior_id=senior.user_id, name=senior.user.name, state=state,
                             checked_in_at=snapshot.checked_in_at, escalation_id=case.id if case else None,
                             escalation_stage=stage, unclosed_earlier=len(open_earlier), meals=[_meal_row(m) for m in meals_today.get(senior.user_id, [])],
                             goods=goods_today.get(senior.user_id, []), overdue_deliveries=overdue.get(senior.user_id, 0),
                             family_asked_at=case.family_notified_at if case else None,
                             centre_alerted_at=case.centre_alerted_at if case else None,
                             follow_up=follow_ups.get(senior.user_id), concerns=concerns.get(senior.user_id, [])))
    return TodayOut(rows=sorted(rows, key=_rank))


def senior_today(session: Session, user: User, now: datetime) -> SeniorTodayOut:
    today = sgt_day(now)
    checkin = session.scalars(select(Checkin).where(Checkin.senior_id == user.id, Checkin.day == today)).first()
    tasks = session.scalars(select(Task).where(Task.senior_id == user.id, Task.kind == "visit",
                                               Task.status.in_(("assigned", "done"))).order_by(Task.window_start, Task.id))
    visits = []
    for task in tasks:
        if task.window_start is None or sgt_day(task.window_start) != today or task.volunteer_id is None:
            continue
        name = session.get(User, task.volunteer_id).name
        visits.append(SeniorVisitOut(kind=task.kind, window_start=task.window_start, window_end=task.window_end,
                                     volunteer_first_name=name.split(" ")[0]))
    orders = session.scalars(select(MealOrder).where(MealOrder.senior_id == user.id, MealOrder.day == today,
                                                     MealOrder.status != "cancelled").order_by(MealOrder.id))
    meals = [SeniorMealOut(id=o.id, **_meal_row(o)) for o in orders]
    return SeniorTodayOut(checked_in_at=checkin.at if checkin else None, mood=checkin.mood if checkin else None,
                          visits=visits, meals=meals,
                          goods=[SeniorGoodsOut(**g) for g in senior_goods(session, user.id)])
