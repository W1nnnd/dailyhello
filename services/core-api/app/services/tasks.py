"""Volunteer tasks: creating and assigning, completing and failing them. Every state change is audited."""

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, Invalid, NotFound
from app.i18n import Lang, render, text
from app.models import Escalation, ItemRequest, MealOrder, Senior, SeniorContact, Task, User
from app.schemas import EscalationDetailOut, EscalationVisitOut, StaffTaskOut, VolunteerTaskOut
from app.services.checkins import close_escalation_seen_well, get_escalation_for_staff, lock_senior, record_checkin
from app.services.donations import goods_items
from app.services.follow_ups import open_for_volunteer
from app.services.meals import meal_label
from app.services.notify import send_message
from app.sgt import SGT, sgt_day

VISIT_WINDOW = timedelta(hours=2)


def task_out(session: Session, task: Task, lang: Lang) -> VolunteerTaskOut:
    senior = session.get(Senior, task.senior_id) if task.senior_id is not None else None
    # The address is only for the volunteer who holds the task, and only while there is something to do.
    show = senior is not None and task.status == "assigned"
    order = session.get(MealOrder, task.meal_order_id) if task.kind == "meal" and task.meal_order_id else None
    return VolunteerTaskOut(
        id=task.id, kind=task.kind, senior_name=senior.user.name if senior else "",
        address=senior.address if show else None, window_start=task.window_start, window_end=task.window_end,
        items=goods_items(session, task, lang) if task.kind == "goods" else [],
        meal=meal_label(order, lang) if order else None,
        care_note=senior.care_note if show else None, status=task.status)


def my_tasks(session: Session, volunteer: User, lang: Lang) -> list[VolunteerTaskOut]:
    tasks = session.scalars(select(Task).where(Task.volunteer_id == volunteer.id, Task.status == "assigned")
                            .order_by(Task.window_end, Task.id))
    return [task_out(session, t, lang) for t in tasks]


# --- staff views ----------------------------------------------------------------------------------------------

FINISHED = ("done", "failed", "cancelled")


def _what(session: Session, task: Task, lang: Lang) -> str:
    if task.kind == "visit":
        return render(text("task_what.visit"), lang)
    if task.kind == "goods":
        return ", ".join(goods_items(session, task, lang)) or render(text("task_what.goods"), lang)
    order = session.get(MealOrder, task.meal_order_id) if task.meal_order_id else None
    return meal_label(order, lang) if order else render(text("task_what.meal"), lang)


def staff_task_out(session: Session, task: Task, now: datetime, lang: Lang) -> StaffTaskOut:
    senior = session.get(Senior, task.senior_id) if task.senior_id is not None else None
    volunteer = session.get(User, task.volunteer_id) if task.volunteer_id is not None else None
    overdue = task.window_end is not None and task.window_end < now and task.status not in FINISHED
    return StaffTaskOut(
        id=task.id, kind=task.kind, senior_id=task.senior_id, senior_name=senior.user.name if senior else "",
        address=senior.address if senior else None, window_start=task.window_start, window_end=task.window_end,
        status=task.status, volunteer_id=task.volunteer_id, volunteer_name=volunteer.name if volunteer else None,
        what=_what(session, task, lang), escalation_id=task.escalation_id, seen_well=task.seen_well, note=task.note,
        completed_at=task.completed_at, overdue=overdue)


def staff_tasks(session: Session, staff: User, scope: str, now: datetime, lang: Lang) -> list[StaffTaskOut]:
    """`todo`: open and assigned tasks of any day. `today`: every task whose window touches today's Singapore day."""
    query = select(Task).where(Task.centre_id == staff.centre_id)
    if scope == "todo":
        query = query.where(Task.status.in_(("open", "assigned")))
    else:
        query = query.where(Task.window_start.is_not(None), Task.window_end.is_not(None))
    tasks = session.scalars(query.order_by(Task.window_end.asc().nulls_last(), Task.id))
    if scope == "today":
        today = sgt_day(now)
        tasks = [t for t in tasks if sgt_day(t.window_start) <= today <= sgt_day(t.window_end)]
    return [staff_task_out(session, t, now, lang) for t in tasks]


def escalation_detail(session: Session, staff: User, escalation_id: int) -> EscalationDetailOut:
    escalation = get_escalation_for_staff(session, escalation_id, staff)
    senior = session.get(Senior, escalation.senior_id)
    contact = session.scalars(select(User.name).join(SeniorContact, SeniorContact.family_id == User.id)
                              .where(SeniorContact.senior_id == senior.user_id)
                              .order_by(SeniorContact.priority).limit(1)).first()
    visits = []
    for task in session.scalars(select(Task).where(Task.escalation_id == escalation.id, Task.kind == "visit")
                                .order_by(Task.id)):
        volunteer = session.get(User, task.volunteer_id) if task.volunteer_id is not None else None
        visits.append(EscalationVisitOut(id=task.id, volunteer_name=volunteer.name if volunteer else None,
                                         status=task.status, window_end=task.window_end,
                                         completed_at=task.completed_at, seen_well=task.seen_well, note=task.note))
    return EscalationDetailOut(
        id=escalation.id, senior_id=senior.user_id, senior_name=senior.user.name, day=escalation.day,
        opened_at=escalation.opened_at, family_contact_name=contact, family_notified_at=escalation.family_notified_at,
        family_reply=escalation.family_reply, family_reply_at=escalation.family_reply_at,
        centre_alerted_at=escalation.centre_alerted_at, closed_at=escalation.closed_at, outcome=escalation.outcome,
        note=escalation.note, visits=visits)


def _volunteer_of_centre(session: Session, volunteer_id: int, centre_id: int) -> User:
    volunteer = session.get(User, volunteer_id)
    if volunteer is None or volunteer.role != "volunteer" or volunteer.centre_id != centre_id:
        raise Invalid("invalid_volunteer", text("error.invalid_volunteer"))
    return volunteer


def _tell_volunteer(session: Session, task: Task, volunteer: User, now: datetime) -> None:
    senior = session.get(Senior, task.senior_id)
    # Notices remain in the inbox after completion or reassignment. Only the active task carries the address.
    about = dict(kind=text(f"task_what.{task.kind}"), name=senior.user.name)
    if task.window_end is None:
        body = text("notice.new_task", **about)
    else:
        end = task.window_end.astimezone(SGT)
        # A goods task can run over days: name its last day unless that is today in Singapore.
        if sgt_day(task.window_end) == sgt_day(now):
            body = text("notice.new_task_by_today", **about, time=f"{end:%H:%M}")
        else:
            body = text("notice.new_task_by_day", **about, time=f"{end:%H:%M}", day=end.date())
    send_message(session, volunteer.id, "in_app", body, now)


def create_visit(session: Session, staff: User, escalation_id: int, volunteer_id: int, now: datetime) -> Task:
    escalation = get_escalation_for_staff(session, escalation_id, staff)
    volunteer = _volunteer_of_centre(session, volunteer_id, staff.centre_id)
    lock_senior(session, escalation.senior_id)  # the senior first, then the case (the lock order in checkins.py)
    session.refresh(escalation, with_for_update=True)
    if escalation.closed_at is not None:
        raise Conflict("escalation_closed", text("error.escalation_closed"))
    task = Task(centre_id=staff.centre_id, kind="visit", senior_id=escalation.senior_id, escalation_id=escalation.id,
                window_start=now, window_end=now + VISIT_WINDOW, volunteer_id=volunteer.id, status="assigned")
    session.add(task)
    session.flush()
    _tell_volunteer(session, task, volunteer, now)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="task.created", entity_type="task",
                 entity_id=task.id, at=now, detail={"kind": "visit", "volunteer_id": volunteer.id,
                                                    "escalation_id": escalation.id})
    session.commit()
    return task


def assign_task(session: Session, staff: User, task_id: int, volunteer_id: int, now: datetime) -> Task:
    task = session.get(Task, task_id)
    if task is None or task.centre_id != staff.centre_id:
        raise NotFound("not_found", text("error.not_found"))
    volunteer = _volunteer_of_centre(session, volunteer_id, staff.centre_id)
    session.refresh(task, with_for_update=True)
    if task.status not in ("open", "assigned"):
        raise Conflict("task_not_assignable", text("error.task_not_assignable"))
    task.volunteer_id = volunteer.id
    task.status = "assigned"
    if task.senior_id is not None:
        _tell_volunteer(session, task, volunteer, now)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="task.assigned", entity_type="task",
                 entity_id=task.id, at=now, detail={"volunteer_id": volunteer.id})
    session.commit()
    return task


def _own_assigned_task(session: Session, volunteer: User, task_id: int) -> Task:
    """Someone else's task, or one reassigned away, does not exist for this volunteer.

    Locks the senior before the task (the lock order in checkins.py), so a check-in, a closing case and a completion
    cannot wait on each other."""
    task = session.get(Task, task_id)
    if task is None or task.volunteer_id != volunteer.id:
        raise NotFound("not_found", text("error.not_found"))
    if task.senior_id is not None:
        lock_senior(session, task.senior_id)
    session.refresh(task, with_for_update=True)
    if task.volunteer_id != volunteer.id:
        session.rollback()
        raise NotFound("not_found", text("error.not_found"))
    if task.status != "assigned":
        session.rollback()
        raise Conflict("task_not_open", text("error.task_not_open"))
    return task


def _meal_order_of(session: Session, task: Task) -> MealOrder | None:
    if task.kind != "meal" or task.meal_order_id is None:
        return None
    order = session.get(MealOrder, task.meal_order_id)
    session.refresh(order, with_for_update=True)
    return order


def _item_request_of(session: Session, task: Task) -> ItemRequest | None:
    if task.kind != "goods" or task.item_request_id is None:
        return None
    request = session.get(ItemRequest, task.item_request_id)
    session.refresh(request, with_for_update=True)
    return request


def complete_task(session: Session, volunteer: User, task_id: int, seen_well: bool, note: str | None,
                  now: datetime) -> Task:
    """One transaction: the task, its meal order, the check-in and the closed case are saved together or not at all.

    "No" (`seen_well` false) means "I did not see them, or they were not well": the volunteer must say what they found,
    no check-in is recorded, an open case stays open, and staff always get a call-back with the words."""
    note = (note or "").strip() or None
    task = _own_assigned_task(session, volunteer, task_id)  # someone else's task is 404 before any other answer
    if not seen_well and note is None:
        session.rollback()
        raise Invalid("note_required", text("error.note_required"))
    task.status = "done"
    task.seen_well = seen_well
    task.note = note
    task.completed_at = now
    order = _meal_order_of(session, task)
    if order is not None:
        order.status = "delivered"
    request = _item_request_of(session, task)
    if request is not None and request.status == "allocated":
        request.status = "delivered"
    record_audit(session, actor_id=volunteer.id, centre_id=task.centre_id, action="task.done", entity_type="task",
                 entity_id=task.id, at=now, detail={"seen_well": seen_well})
    # A senior seen well counts as checked in, which also closes today's open case. The task is already marked done
    # in this session, so the check-in's visit cancelling leaves it alone.
    if not seen_well and task.senior_id is not None:
        # A volunteer's "No" is never lost: every one gives staff its own call-back with the words, whether or not
        # a case is open; the case, if any, stays open as well.
        open_for_volunteer(session, session.get(Senior, task.senior_id), volunteer, note, now, sgt_day(now))
    if seen_well and task.senior_id is not None:
        senior = session.get(Senior, task.senior_id)
        record_checkin(session, senior, source="volunteer", mood=None, actor=volunteer, now=now)
        # The case this task was for ends with it, even when it was opened on an earlier day.
        escalation = session.get(Escalation, task.escalation_id) if task.escalation_id is not None else None
        if escalation is not None:
            session.refresh(escalation, with_for_update=True)
            if escalation.closed_at is None:
                close_escalation_seen_well(session, escalation, senior, volunteer, "volunteer", now)
    session.commit()
    return task


def fail_task(session: Session, volunteer: User, task_id: int, reason: str | None, now: datetime) -> Task:
    reason = (reason or "").strip()
    task = _own_assigned_task(session, volunteer, task_id)  # someone else's task is 404 before any other answer
    if not reason:
        session.rollback()
        raise Invalid("reason_required", text("error.task_reason_required"))
    task.status = "failed"
    task.note = reason
    task.completed_at = now
    order = _meal_order_of(session, task)
    if order is not None:
        order.status = "failed"
    senior = session.get(Senior, task.senior_id) if task.senior_id is not None else None
    who = senior.user.name if senior else text("person.unknown")
    body = text("notice.task_failed", kind=text(f"task_kind.{task.kind}"), who=who, reason=reason)
    for staff_id in session.scalars(select(User.id).where(User.centre_id == task.centre_id, User.role == "staff")
                                   .order_by(User.id)):
        send_message(session, staff_id, "in_app", body, now)
    record_audit(session, actor_id=volunteer.id, centre_id=task.centre_id, action="task.failed", entity_type="task",
                 entity_id=task.id, at=now, detail={"reason": reason})
    session.commit()
    return task
