"""Two requests about one senior at the same moment. Every write path takes the senior's row lock first (the lock
order is written in app/services/checkins.py), so they run one after the other: no deadlock, and neither overwrites
what the other saved."""

import threading
import time

import pytest
from sqlalchemy.orm import Session

from app.errors import Conflict
from app.models import Escalation, ItemRequest, Task, User
from app.services import checkins, donations, tasks
from tests.factories import make_donor, make_volunteer, open_escalation, scene


def start_meanwhile(monkeypatch, app_engine, meanwhile):
    """While `complete_task` holds the senior's and the task's locks, start `meanwhile` on another connection and
    give it half a second to take whichever lock it takes first. Returns what became of it."""
    real = tasks._meal_order_of
    outcome = {}

    def run():
        with Session(app_engine, expire_on_commit=False) as s:
            try:
                meanwhile(s)
            except Exception as exc:  # kept for the test to look at
                outcome["error"] = exc

    def hooked(session, task):
        if "thread" not in outcome:
            outcome["thread"] = threading.Thread(target=run)
            outcome["thread"].start()
            time.sleep(0.5)
        return real(session, task)

    monkeypatch.setattr(tasks, "_meal_order_of", hooked)
    return outcome


@pytest.mark.parametrize("meanwhile, seen_well", [("staff_close", False), ("staff_close", True), ("family_reply", False)])
def test_a_visit_finished_while_the_case_is_being_closed(db, clock, app_engine, monkeypatch, meanwhile, seen_well):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    vol, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    task = tasks.create_visit(db, staff, escalation.id, vol.id, clock.now())
    # Plain ids for the other thread: it has its own session and must never touch this one's objects.
    case_id, task_id, staff_id, family_id, now = escalation.id, task.id, staff.id, first.id, clock.now()

    def staff_close(s):
        checkins.close_escalation(s, s.get(Escalation, case_id), s.get(User, staff_id), "ok_forgot", None, now)

    def family_reply(s):
        checkins.family_reply(s, s.get(Escalation, case_id), s.get(User, family_id), "reached_ok", now)

    outcome = start_meanwhile(monkeypatch, app_engine, {"staff_close": staff_close, "family_reply": family_reply}[meanwhile])
    tasks.complete_task(db, vol, task_id, seen_well, None if seen_well else "No answer at the door", now)
    outcome["thread"].join(15)
    assert not outcome["thread"].is_alive()

    db.expire_all()
    assert db.get(Task, task_id).status == "done"  # the volunteer's work is never overwritten by "cancelled"
    case = db.get(Escalation, case_id)
    if seen_well:
        # The visit closed the case first. Staff's close is told so (409): it is not broken by a deadlock.
        assert isinstance(outcome.get("error"), Conflict) and outcome["error"].code == "escalation_closed"
        assert case.outcome == "volunteer_seen_well"
    else:
        assert "error" not in outcome, outcome["error"]
        assert case.closed_at is not None
        assert case.outcome == ("ok_forgot" if meanwhile == "staff_close" else "family_confirmed_ok")


def test_a_goods_delivery_finished_while_staff_mark_it_collected(client, db, clock, app_engine, monkeypatch):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    vol, _ = make_volunteer(db, centre)
    _, donor_h = make_donor(db, centre)
    pledge = client.post("/api/pledges", json={"category": "adult_diapers", "qty": 2, "condition": "new",
                                               "drop_off_date": "2026-12-01"}, headers=donor_h).json()
    assert client.post(f"/api/pledges/{pledge['id']}/receive", json={"qty": 2}, headers=staff_h).status_code == 200
    request = client.post("/api/me/item-requests", json={"category": "adult_diapers", "qty": 1, "delivery": "deliver"},
                          headers=senior_h).json()
    assert request["status"] == "allocated"
    task = db.query(Task).filter(Task.item_request_id == request["id"]).one()
    tasks.assign_task(db, staff, task.id, vol.id, clock.now())
    task_id, staff_id, now = task.id, staff.id, clock.now()  # plain values for the other thread

    def collected(s):
        donations.mark_collected(s, s.get(User, staff_id), request["id"], now)

    outcome = start_meanwhile(monkeypatch, app_engine, collected)
    tasks.complete_task(db, vol, task_id, True, None, now)
    outcome["thread"].join(15)
    assert not outcome["thread"].is_alive()

    db.expire_all()
    assert db.get(Task, task_id).status == "done"
    assert db.get(ItemRequest, request["id"]).status == "delivered"
    # The delivery was recorded first: "collected" is refused (409), not broken by a deadlock.
    assert isinstance(outcome.get("error"), Conflict) and outcome["error"].code == "not_allocated"
