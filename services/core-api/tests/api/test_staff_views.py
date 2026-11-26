"""Staff reads behind the today board, the follow-up panel and the tasks page."""

from datetime import UTC, date, datetime, timedelta

import pytest

from app.models import ItemRequest, MealOrder, Task
from tests.factories import (make_centre, make_donor, make_family, make_senior, make_staff, make_volunteer,
                             open_escalation, scene)

STAFF_TASK_KEYS = {"id", "kind", "senior_id", "senior_name", "address", "window_start", "window_end", "status",
                   "volunteer_id", "volunteer_name", "what", "escalation_id", "seen_well", "note", "completed_at",
                   "overdue"}
USER_KEYS = {"id", "name", "email", "role"}
ESCALATION_KEYS = {"id", "senior_id", "senior_name", "day", "opened_at", "family_contact_name", "family_notified_at",
                   "family_reply", "family_reply_at", "centre_alerted_at", "closed_at", "outcome", "note", "visits"}
VISIT_KEYS = {"id", "volunteer_name", "status", "window_end", "completed_at", "seen_well", "note"}

# The `clock` fixture is 10:00 SGT on 1 Dec 2026 (02:00 UTC).
TODAY = date(2026, 12, 1)


def at_sgt(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC) - timedelta(hours=8)


def _task(db, centre, senior, **fields):
    task = Task(centre_id=centre.id, senior_id=senior.user_id, **fields)
    db.add(task)
    db.commit()
    return task


def _meal(db, senior, day=TODAY):
    order = MealOrder(senior_id=senior.user_id, day=day, meal="lunch", centre_id="c1", centre_name="Alpha Hawker Centre",
                      stall_name="Ah Lim Stall", dish_id="d-porridge", dish_name="Fish porridge", price_cents=450,
                      tags=[], created_at=at_sgt(day, 8))
    db.add(order)
    db.commit()
    return order


# --- GET /api/tasks ---------------------------------------------------------------------------------------------

def test_staff_task_list_shape_what_and_overdue(client, db, clock):
    centre, staff, staff_h, senior, *_ = scene(db)
    vol, _ = make_volunteer(db, centre, "Ahmad Ismail")
    order = _meal(db, senior)
    meal = _task(db, centre, senior, kind="meal", meal_order_id=order.id, status="open",
                 window_start=at_sgt(TODAY, 12), window_end=at_sgt(TODAY, 13))
    request = ItemRequest(centre_id=centre.id, senior_id=senior.user_id, category="rice", qty=2, delivery="deliver",
                          status="allocated", created_at=at_sgt(TODAY, 8))
    db.add(request)
    db.commit()
    goods = _task(db, centre, senior, kind="goods", item_request_id=request.id, status="assigned",
                  volunteer_id=vol.id, window_start=at_sgt(TODAY, 9), window_end=at_sgt(TODAY + timedelta(days=2), 18))
    late = _task(db, centre, senior, kind="meal", status="assigned", volunteer_id=vol.id,
                 window_start=at_sgt(TODAY, 8), window_end=at_sgt(TODAY, 9))

    r = client.get("/api/tasks", headers=staff_h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert all(set(t) == STAFF_TASK_KEYS for t in body)
    assert [t["id"] for t in body] == [late.id, meal.id, goods.id]  # by window end
    by_id = {t["id"]: t for t in body}
    assert by_id[meal.id]["what"] == "Fish porridge from Ah Lim Stall, Alpha Hawker Centre"
    assert by_id[meal.id]["volunteer_id"] is None and by_id[meal.id]["volunteer_name"] is None
    assert by_id[meal.id]["overdue"] is False
    assert by_id[goods.id]["what"].startswith("Rice") and "2" in by_id[goods.id]["what"]
    assert by_id[goods.id]["volunteer_name"] == "Ahmad Ismail" and by_id[goods.id]["volunteer_id"] == vol.id
    assert by_id[late.id]["overdue"] is True
    assert by_id[late.id]["senior_name"] == "Mdm Tan" and by_id[late.id]["address"] == senior.address


def test_visit_task_reads_home_visit_and_carries_its_case(client, db, clock):
    centre, staff, staff_h, senior, *_ = scene(db)
    vol, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    [visit] = client.get("/api/tasks", headers=staff_h).json()
    assert visit["kind"] == "visit" and visit["what"] == "Home visit" and visit["escalation_id"] == escalation.id
    assert visit["status"] == "assigned" and visit["overdue"] is False


def test_todo_scope_is_open_and_assigned_of_any_day_and_today_scope_is_every_task_touching_today(client, db, clock):
    centre, staff, staff_h, senior, *_ = scene(db)
    vol, _ = make_volunteer(db, centre)
    yesterday = TODAY - timedelta(days=1)
    old_open = _task(db, centre, senior, kind="meal", status="open", window_start=at_sgt(yesterday, 12),
                     window_end=at_sgt(yesterday, 13))
    done_today = _task(db, centre, senior, kind="meal", status="done", volunteer_id=vol.id, seen_well=True,
                       window_start=at_sgt(TODAY, 8), window_end=at_sgt(TODAY, 9), completed_at=at_sgt(TODAY, 8, 30))
    failed_today = _task(db, centre, senior, kind="meal", status="failed", volunteer_id=vol.id, note="No one home",
                         window_start=at_sgt(TODAY, 8), window_end=at_sgt(TODAY, 9, 30),
                         completed_at=at_sgt(TODAY, 9))
    open_today = _task(db, centre, senior, kind="meal", status="open", window_start=at_sgt(TODAY, 12),
                       window_end=at_sgt(TODAY, 13))
    tomorrow = _task(db, centre, senior, kind="meal", status="assigned", volunteer_id=vol.id,
                     window_start=at_sgt(TODAY + timedelta(days=1), 12), window_end=at_sgt(TODAY + timedelta(days=1), 13))
    cancelled = _task(db, centre, senior, kind="visit", status="cancelled", window_start=at_sgt(TODAY, 7),
                      window_end=at_sgt(TODAY, 9, 45))

    todo = client.get("/api/tasks?scope=todo", headers=staff_h).json()
    assert [t["id"] for t in todo] == [old_open.id, open_today.id, tomorrow.id]
    assert client.get("/api/tasks", headers=staff_h).json() == todo
    assert todo[0]["overdue"] is True

    today = client.get("/api/tasks?scope=today", headers=staff_h).json()
    assert [t["id"] for t in today] == [done_today.id, failed_today.id, cancelled.id, open_today.id]
    by_id = {t["id"]: t for t in today}
    assert by_id[failed_today.id]["note"] == "No one home" and by_id[failed_today.id]["overdue"] is False
    assert by_id[done_today.id]["seen_well"] is True and by_id[done_today.id]["completed_at"] is not None
    assert by_id[cancelled.id]["overdue"] is False

    assert client.get("/api/tasks?scope=everything", headers=staff_h).status_code == 422


def test_task_list_today_uses_the_singapore_day(client, db, clock):
    centre, staff, staff_h, senior, *_ = scene(db)
    # 22:00-23:30 SGT on 30 Nov is yesterday in Singapore.
    late_last_night = _task(db, centre, senior, kind="meal", status="done",
                            window_start=at_sgt(TODAY - timedelta(days=1), 22),
                            window_end=at_sgt(TODAY - timedelta(days=1), 23, 30))
    # 00:30 SGT on 1 Dec is 16:30 UTC on 30 Nov, and it belongs to today.
    early = _task(db, centre, senior, kind="meal", status="done", window_start=at_sgt(TODAY, 0, 15),
                  window_end=at_sgt(TODAY, 0, 30))
    ids = [t["id"] for t in client.get("/api/tasks?scope=today", headers=staff_h).json()]
    assert ids == [early.id] and late_last_night.id not in ids


def test_another_centres_tasks_never_appear(client, db, clock):
    centre, staff, staff_h, senior, *_ = scene(db)
    other = make_centre(db)
    other_senior, _ = make_senior(db, other)
    _task(db, other, other_senior, kind="meal", status="open", window_start=at_sgt(TODAY, 12),
          window_end=at_sgt(TODAY, 13))
    mine = _task(db, centre, senior, kind="meal", status="open", window_start=at_sgt(TODAY, 12),
                 window_end=at_sgt(TODAY, 13))
    for scope in ("todo", "today"):
        assert [t["id"] for t in client.get(f"/api/tasks?scope={scope}", headers=staff_h).json()] == [mine.id]


# --- GET /api/users ---------------------------------------------------------------------------------------------

def test_staff_list_volunteers_and_family_of_own_centre_by_name(client, db):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    zed, _ = make_volunteer(db, centre, "Zed Tan")
    ahmad, _ = make_volunteer(db, centre, "Ahmad Ismail")
    fam, _ = make_family(db, centre, "Lim Mei Ling")
    make_donor(db, centre, "Dora Donor")
    make_volunteer(db, make_centre(db), "Outside Volunteer")

    r = client.get("/api/users?role=volunteer", headers=staff_h)
    assert r.status_code == 200
    assert r.json() == [{"id": ahmad.id, "name": "Ahmad Ismail", "email": ahmad.email, "role": "volunteer"},
                        {"id": zed.id, "name": "Zed Tan", "email": zed.email, "role": "volunteer"}]
    family = client.get("/api/users?role=family", headers=staff_h).json()
    assert [u["id"] for u in family] == [fam.id] and set(family[0]) == USER_KEYS


@pytest.mark.parametrize("role", ["staff", "senior", "donor", "", "admin"])
def test_user_list_rejects_other_roles(client, db, role):
    _, staff_h = make_staff(db, make_centre(db))
    r = client.get(f"/api/users?role={role}", headers=staff_h)
    assert r.status_code == 422


def test_user_list_requires_a_role_and_staff(client, db):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    _, vol_h = make_volunteer(db, centre)
    _, senior_h = make_senior(db, centre)
    assert client.get("/api/users", headers=staff_h).status_code == 422
    assert client.get("/api/users?role=volunteer", headers=vol_h).status_code == 403
    assert client.get("/api/users?role=volunteer", headers=senior_h).status_code == 403
    assert client.get("/api/users?role=volunteer").status_code == 401


# --- GET /api/escalations/{id} ------------------------------------------------------------------------------------

def test_escalation_detail_names_the_contact_and_lists_visits(client, db, clock):
    centre, staff, staff_h, senior, _, first, *_ = scene(db)
    vol, _ = make_volunteer(db, centre, "Ahmad Ismail")
    escalation = open_escalation(db, centre, clock)  # 10:00 SGT: the family is asked
    client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)

    r = client.get(f"/api/escalations/{escalation.id}", headers=staff_h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == ESCALATION_KEYS
    assert body["senior_id"] == senior.user_id and body["senior_name"] == "Mdm Tan"
    assert body["family_contact_name"] == "First Contact" and body["family_notified_at"] is not None
    assert body["day"] == "2026-12-01" and body["closed_at"] is None and body["outcome"] is None
    [visit] = body["visits"]
    assert set(visit) == VISIT_KEYS
    assert visit["volunteer_name"] == "Ahmad Ismail" and visit["status"] == "assigned"
    assert visit["window_end"] is not None and visit["seen_well"] is None


def test_escalation_detail_without_family_has_no_contact_name(client, db, clock):
    centre, staff, staff_h, *_ = scene(db, family=False)
    escalation = open_escalation(db, centre, clock)
    body = client.get(f"/api/escalations/{escalation.id}", headers=staff_h).json()
    assert body["family_contact_name"] is None and body["centre_alerted_at"] is not None and body["visits"] == []


def test_escalation_detail_is_staff_of_its_centre_only(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    escalation = open_escalation(db, centre, clock)
    _, outsider_h = make_staff(db, make_centre(db))
    _, vol_h = make_volunteer(db, centre)
    assert client.get(f"/api/escalations/{escalation.id}", headers=outsider_h).status_code == 404
    assert client.get("/api/escalations/99999", headers=staff_h).status_code == 404
    for h in (vol_h, senior_h, first_h):
        assert client.get(f"/api/escalations/{escalation.id}", headers=h).status_code == 403
    assert client.get(f"/api/escalations/{escalation.id}").status_code == 401
