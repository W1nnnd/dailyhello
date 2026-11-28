from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select

from app.models import AuditEntry, Checkin, Escalation, MealOrder, Message, Task
from app.sgt import SGT
from tests.factories import (keys, make_centre, make_senior, make_staff, make_volunteer, messages, open_escalation,
                             scene)

TODAY = date(2026, 12, 1)  # the `clock` fixture reads 10:00 SGT on this Tuesday


def sgt(h, m, day=TODAY):
    return datetime(day.year, day.month, day.day, h, m, tzinfo=SGT).astimezone(UTC)


def order(client, headers, dish_id="d-rice", meal="lunch"):
    return client.post("/api/me/meals", json={"dish_id": dish_id, "meal": meal}, headers=headers)


def refresh(db, *objs):
    db.expire_all()
    return objs


def task_of(db, order_id):
    return db.scalars(select(Task).where(Task.meal_order_id == order_id)).one()


def test_meal_options_list_three_nearest_and_credit_left(client, db, hawker):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    r = client.get("/api/me/meal-options?meal=lunch", headers=senior_h)
    assert r.status_code == 200
    body = r.json()
    assert [c["id"] for c in body["centres"]] == ["c1", "c2", "c3"]
    assert keys(body["centres"]) == {"id", "name", "address", "distance_m"}
    assert body["credit_left_cents"] == 3000
    assert datetime.fromisoformat(body["order_closes_at"]) == sgt(10, 30)
    assert hawker.calls == [dict(op="nearest", x=senior.x, y=senior.y, day=TODAY, limit=3)]
    assert client.get("/api/me/meal-options?meal=brunch", headers=senior_h).status_code == 422
    assert client.get("/api/me/meal-options?meal=lunch", headers=staff_h).status_code == 403
    assert client.get("/api/me/meal-options?meal=lunch").status_code == 401


def test_stalls_pass_through_only_for_nearby_centres(client, db, hawker):
    centre, _, _, senior, senior_h, *_ = scene(db)
    r = client.get("/api/me/meal-options/c1/stalls", headers=senior_h)
    assert r.status_code == 200
    stalls = r.json()
    assert stalls[0]["name"] == "Ah Lim Stall" and {d["id"] for d in stalls[0]["dishes"]} >= {"d-rice", "d-cheap"}
    far = client.get("/api/me/meal-options/c4/stalls", headers=senior_h)
    assert far.status_code == 422 and far.json()["error"] == "centre_not_nearby"


def test_a_dish_from_a_centre_closed_today_is_refused(client, db, hawker):
    """The directory leaves out a centre closed for cleaning; its stalls and dishes are then not nearby."""
    centre, _, _, senior, senior_h, *_ = scene(db)
    hawker.closed = {"c1"}
    options = client.get("/api/me/meal-options?meal=lunch", headers=senior_h).json()
    assert [c["id"] for c in options["centres"]] == ["c2", "c3", "c4"]
    stalls = client.get("/api/me/meal-options/c1/stalls", headers=senior_h)
    assert stalls.status_code == 422 and stalls.json()["error"] == "centre_not_nearby"
    refused = order(client, senior_h, "d-rice")
    assert refused.status_code == 422 and refused.json()["error"] == "centre_not_nearby"
    assert db.scalars(select(MealOrder)).all() == []


DISH_KEYS = {"id", "name", "name_zh", "price_cents", "tags", "diet_warnings"}


def test_beef_dish_is_marked_for_a_no_beef_senior(client, db):
    centre, _, _, senior, senior_h, *_ = scene(db)
    senior.diet_flags = ["no_beef", "soft"]
    db.commit()
    stalls = client.get("/api/me/meal-options/c1/stalls", headers=senior_h).json()
    dishes = {d["id"]: d for s in stalls for d in s["dishes"]}
    assert keys(stalls) == {"id", "name", "name_zh", "dishes"} | DISH_KEYS
    assert dishes["d-beef"]["diet_warnings"] == ["has_beef", "not_soft"]
    assert dishes["d-porridge"]["diet_warnings"] == []  # soft and no beef: nothing to say
    assert dishes["d-rice"]["diet_warnings"] == ["not_soft"]


def test_a_senior_without_diet_notes_gets_no_warnings(client, db):
    centre, _, _, senior, senior_h, *_ = scene(db)
    stalls = client.get("/api/me/meal-options/c1/stalls", headers=senior_h).json()
    assert all(d["diet_warnings"] == [] for s in stalls for d in s["dishes"])


def test_a_warned_dish_can_still_be_ordered(client, db):
    centre, _, _, senior, senior_h, *_ = scene(db)
    senior.diet_flags = ["no_beef"]
    db.commit()
    r = order(client, senior_h, "d-beef", "lunch")
    assert r.status_code == 201, r.text
    assert db.get(MealOrder, r.json()["id"]).dish_name == "Beef hor fun"


def test_order_creates_meal_task_with_delivery_window(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    r = order(client, senior_h, "d-rice", "lunch")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "placed" and body["dish_name"] == "Chicken rice" and body["price_cents"] == 500
    assert body["centre_name"] == "Alpha Hawker Centre" and body["stall_name"] == "Ah Lim Stall"
    assert datetime.fromisoformat(body["window_start"]) == sgt(12, 0)
    saved = db.get(MealOrder, body["id"])
    assert saved.senior_id == senior.user_id and saved.day == TODAY and saved.meal == "lunch"
    assert saved.centre_id == "c1" and saved.dish_id == "d-rice" and saved.tags == []
    task = task_of(db, saved.id)
    assert (task.kind, task.status, task.senior_id, task.centre_id) == ("meal", "open", senior.user_id, centre.id)
    assert (task.window_start, task.window_end) == (sgt(12, 0), sgt(13, 0))
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "meal.ordered")).one().actor_id == senior.user_id
    assert client.get("/api/me/meal-options?meal=lunch", headers=senior_h).json()["credit_left_cents"] == 2500
    dinner = order(client, senior_h, "d-noodle", "dinner").json()
    assert (datetime.fromisoformat(dinner["window_start"]), datetime.fromisoformat(dinner["window_end"])) == \
        (sgt(18, 0), sgt(19, 0))


def test_order_rules(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    assert order(client, staff_h).status_code == 403
    assert client.post("/api/me/meals", json={"dish_id": "d-rice", "meal": "supper"}, headers=senior_h).status_code == 422
    far = order(client, senior_h, "d-far")
    assert far.status_code == 422 and far.json()["error"] == "centre_not_nearby"
    assert order(client, senior_h, "no-such-dish").status_code == 404
    big = order(client, senior_h, "d-big")
    assert big.status_code == 422 and big.json()["error"] == "credit_exceeded"
    assert order(client, senior_h, "d-rice", "lunch").status_code == 201
    again = order(client, senior_h, "d-cheap", "lunch")
    assert again.status_code == 409 and again.json()["error"] == "already_ordered"
    assert order(client, senior_h, "d-cheap", "dinner").status_code == 201  # another meal, same day
    assert db.scalar(select(MealOrder.id).where(MealOrder.dish_id == "d-big")) is None
    clock.advance(minutes=30)  # 10:30 SGT: lunch has closed, dinner has not
    other_h = make_senior(db, centre)[1]
    closed = order(client, other_h, "d-rice", "lunch")
    assert closed.status_code == 422 and closed.json()["error"] == "order_closed"
    assert order(client, other_h, "d-rice", "dinner").status_code == 201


def test_credit_is_per_sgt_week_and_ignores_cancelled_orders(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)

    def past(day, price, status="placed"):
        db.add(MealOrder(senior_id=senior.user_id, day=day, meal="dinner", centre_id="c1", centre_name="x",
                         stall_name="y", dish_id="p", dish_name="p", price_cents=price, tags=[], status=status,
                         created_at=clock.now()))

    past(date(2026, 11, 29), 2900)  # Sunday of the previous week: not counted
    past(date(2026, 12, 6), 2000)  # Sunday of this week: counted
    past(date(2026, 12, 2), 900, "cancelled")  # cancelled: not counted
    db.commit()
    assert client.get("/api/me/meal-options?meal=lunch", headers=senior_h).json()["credit_left_cents"] == 1000
    assert order(client, senior_h, "d-rice").status_code == 201  # 500 of the 1000 left
    assert order(client, senior_h, "d-rice", "dinner").status_code == 201
    left = client.get("/api/me/meal-options?meal=dinner", headers=senior_h).json()["credit_left_cents"]
    assert left == 0
    assert order(client, make_senior(db, centre)[1], "d-big").json()["error"] == "credit_exceeded"


def test_cancel_refunds_credit_and_cancels_task(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    placed = order(client, senior_h, "d-rice").json()
    task = task_of(db, placed["id"])
    assert client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id}, headers=staff_h).status_code == 200
    assert client.get("/api/me/meal-options?meal=lunch", headers=senior_h).json()["credit_left_cents"] == 2500
    # Someone else's order does not exist for this senior.
    other_h = make_senior(db, centre)[1]
    assert client.post(f"/api/meals/{placed['id']}/cancel", headers=other_h).status_code == 404
    assert client.post(f"/api/meals/{placed['id']}/cancel", headers=staff_h).status_code == 403

    r = client.post(f"/api/meals/{placed['id']}/cancel", headers=senior_h)
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    db.expire_all()
    saved = db.get(MealOrder, placed["id"])
    assert saved.status == "cancelled" and saved.cancelled_at == clock.now()
    assert db.get(Task, task.id).status == "cancelled"
    assert messages(db, vol, "in_app")[-1].body == "Meal delivery for Mdm Tan is cancelled: the order was cancelled."
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "meal.cancelled")).one().entity_id == str(saved.id)
    assert client.get("/api/me/meal-options?meal=lunch", headers=senior_h).json()["credit_left_cents"] == 3000
    assert client.get("/api/me/tasks", headers=vol_h).json() == []
    # It is cancelled for good, but the senior may order again.
    assert client.post(f"/api/meals/{placed['id']}/cancel", headers=senior_h).json()["error"] == "order_closed"
    assert order(client, senior_h, "d-cheap").status_code == 201


def test_cancel_after_cutoff_is_refused(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    placed = order(client, senior_h, "d-rice").json()
    clock.advance(minutes=30)
    r = client.post(f"/api/meals/{placed['id']}/cancel", headers=senior_h)
    assert r.status_code == 409 and r.json()["error"] == "order_closed"
    db.expire_all()
    assert db.get(MealOrder, placed["id"]).status == "placed"
    assert task_of(db, placed["id"]).status == "open"


def test_core_api_sends_only_coordinates_to_the_directory(client, db, hawker):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    client.get("/api/me/meal-options?meal=lunch", headers=senior_h)
    client.get("/api/me/meal-options/c1/stalls", headers=senior_h)
    assert order(client, senior_h, "d-rice").status_code == 201
    assert hawker.calls
    allowed = {"op", "x", "y", "day", "limit", "centre_id", "dish_id"}
    for call in hawker.calls:
        assert set(call) <= allowed
        assert call["op"] in {"nearest", "stalls", "dish"}
    nearest = [c for c in hawker.calls if c["op"] == "nearest"]
    assert nearest and all((c["x"], c["y"], c["day"], c["limit"]) == (senior.x, senior.y, TODAY, 3) for c in nearest)
    sent = repr(hawker.calls)
    for private in (senior.user.name, senior.user.phone, senior.address, "Mdm Tan"):
        assert private not in sent
    values = [v for call in hawker.calls for v in call.values()]
    assert senior.user_id not in values and set(values) <= {"nearest", "stalls", "dish", senior.x, senior.y, TODAY, 3,
                                                           "c1", "d-rice"}
    assert {c.get("centre_id") for c in hawker.calls if c["op"] == "stalls"} == {"c1"}


@pytest.mark.parametrize("dish_id", ["../health", "a/b", "x?y=1", "a\x00b", "..", "d rice", "d%2Frice", "x" * 129, ""])
def test_a_dish_id_with_path_characters_is_refused(client, db, hawker, dish_id):
    """The id goes into the directory's URL, with the service token: only letters, digits, "-" and "_" pass."""
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    r = order(client, senior_h, dish_id)
    assert r.status_code == 422, r.text
    assert hawker.calls == []  # refused before any call to the directory
    assert db.scalars(select(MealOrder)).all() == []


@pytest.mark.parametrize("centre_id", ["%2E%2E", "c1%3Fx%3D1", "a.b", "c%201", "x" * 129])
def test_a_centre_id_with_path_characters_is_refused(client, db, hawker, centre_id):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    r = client.get(f"/api/me/meal-options/{centre_id}/stalls", headers=senior_h)
    assert r.status_code == 422, r.text
    assert hawker.calls == []


def test_real_looking_ids_still_pass(client, db, hawker):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    assert client.get("/api/me/meal-options/c1/stalls", headers=senior_h).status_code == 200
    # An id in the directory's own style that it does not know: asked for, and not found there
    r = order(client, senior_h, "redhill-lane-blk-85-redhill-food-centre-s1-d1")
    assert r.status_code == 404
    assert hawker.calls[-1] == dict(op="dish", dish_id="redhill-lane-blk-85-redhill-food-centre-s1-d1")


def test_directory_down_returns_502(client, db, hawker):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    hawker.down = True
    for r in (client.get("/api/me/meal-options?meal=lunch", headers=senior_h),
              client.get("/api/me/meal-options/c1/stalls", headers=senior_h), order(client, senior_h)):
        assert r.status_code == 502 and r.json()["error"] == "hawker_directory_unavailable"
    assert db.scalar(select(MealOrder.id)) is None


def _delivery(client, db, clock, *, meal_status_seen=True):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    placed = order(client, senior_h, "d-rice").json()
    task = task_of(db, placed["id"])
    client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id}, headers=staff_h)
    return centre, staff_h, senior, senior_h, vol, vol_h, placed, task


def test_delivered_meal_with_seen_well_counts_as_checkin(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    clock.advance(hours=2, minutes=10)  # 12:10 SGT
    listed = client.get("/api/me/tasks", headers=vol_h).json()
    assert listed[0]["meal"] == "Chicken rice from Ah Lim Stall, Alpha Hawker Centre" and listed[0]["items"] == []
    r = client.post(f"/api/tasks/{task.id}/done", json={"seen_well": True}, headers=vol_h)
    assert r.status_code == 200 and r.json()["status"] == "done"
    db.expire_all()
    assert db.get(MealOrder, placed["id"]).status == "delivered"
    checkin = db.scalars(select(Checkin).where(Checkin.senior_id == senior.user_id)).one()
    assert checkin.source == "volunteer" and checkin.day == TODAY and checkin.recorded_by == vol.id
    assert client.get("/api/me/today", headers=senior_h).json()["checked_in_at"] is not None


def test_delivered_without_seen_well_and_failed_deliveries(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    r = client.post(f"/api/tasks/{task.id}/done", json={"seen_well": False, "note": "left at door"}, headers=vol_h)
    assert r.status_code == 200
    db.expire_all()
    assert db.get(MealOrder, placed["id"]).status == "delivered"
    assert db.scalar(select(Checkin.id)) is None  # not seen well: no check-in

    dinner = order(client, senior_h, "d-cheap", "dinner").json()
    dtask = task_of(db, dinner["id"])
    client.post(f"/api/tasks/{dtask.id}/assign", json={"volunteer_id": vol.id}, headers=staff_h)
    r = client.post(f"/api/tasks/{dtask.id}/failed", json={"reason": "No answer"}, headers=vol_h)
    assert r.status_code == 200
    db.expire_all()
    assert db.get(MealOrder, dinner["id"]).status == "failed"
    assert db.scalar(select(Checkin.id)) is None


def test_task_done_and_checkin_are_one_transaction(client, db, clock, monkeypatch):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)

    def boom(*args, **kwargs):
        raise RuntimeError("check-in failed")

    monkeypatch.setattr("app.services.tasks.record_checkin", boom)
    with pytest.raises(RuntimeError):
        client.post(f"/api/tasks/{task.id}/done", json={"seen_well": True}, headers=vol_h)
    db.expire_all()
    assert db.get(Task, task.id).status == "assigned" and db.get(Task, task.id).completed_at is None
    assert db.get(MealOrder, placed["id"]).status == "placed"
    assert db.scalar(select(AuditEntry.id).where(AuditEntry.action == "task.done")) is None


def test_seen_well_closes_an_open_case_from_an_earlier_day(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)  # 10:00 SGT on 1 Dec
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    task_id = r.json()["id"]
    clock.advance(days=1, hours=1)  # the volunteer gets there the next day
    r = client.post(f"/api/tasks/{task_id}/done", json={"seen_well": True}, headers=vol_h)
    assert r.status_code == 200
    db.expire_all()
    closed = db.get(Escalation, escalation.id)
    assert closed.closed_at == clock.now() and closed.outcome == "volunteer_seen_well" and closed.closed_by == vol.id
    assert db.scalars(select(Checkin.day)).one() == date(2026, 12, 2)  # today's check-in is recorded as before
    assert db.scalar(select(AuditEntry.id).where(AuditEntry.action == "escalation.closed",
                                                 AuditEntry.entity_id == str(escalation.id))) is not None


def test_meal_not_delivered_by_window_end_shows_on_today_board(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    row = client.get("/api/today", headers=staff_h).json()["rows"][0]
    assert row["overdue_deliveries"] == 0
    assert row["meals"] == [{"meal": "lunch", "dish_name": "Chicken rice", "dish_name_zh": "鸡饭",
                             "stall_name": "Ah Lim Stall", "stall_name_zh": "阿林摊",
                             "window_start": "2026-12-01T04:00:00Z", "window_end": "2026-12-01T05:00:00Z",
                             "status": "placed"}]
    clock.advance(hours=2, minutes=59)  # 12:59
    assert client.get("/api/today", headers=staff_h).json()["rows"][0]["overdue_deliveries"] == 0
    clock.advance(minutes=2)  # 13:01
    assert client.get("/api/today", headers=staff_h).json()["rows"][0]["overdue_deliveries"] == 1
    client.post(f"/api/tasks/{task.id}/done", json={"seen_well": False, "note": "Left at the door"}, headers=vol_h)
    assert client.get("/api/today", headers=staff_h).json()["rows"][0]["overdue_deliveries"] == 0


def test_senior_today_lists_todays_meals_without_private_fields(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    cancelled = order(client, senior_h, "d-cheap", "dinner").json()
    client.post(f"/api/meals/{cancelled['id']}/cancel", headers=senior_h)
    body = client.get("/api/me/today", headers=senior_h).json()
    assert [(m["meal"], m["dish_name"], m["stall_name"], m["status"]) for m in body["meals"]] == [
        ("lunch", "Chicken rice", "Ah Lim Stall", "placed")]
    assert keys(body["meals"]) == {"id", "meal", "dish_name", "dish_name_zh", "stall_name", "stall_name_zh",
                                   "window_start", "window_end", "status"}
    assert [m["id"] for m in body["meals"]] == [placed["id"]]
    assert client.post(f"/api/meals/{body['meals'][0]['id']}/cancel", headers=senior_h).status_code == 200


def test_staff_lists_the_centres_orders_for_a_day(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    far_centre = make_centre(db)
    far_senior_h = make_senior(db, far_centre)[1]
    assert order(client, far_senior_h, "d-rice").status_code == 201
    r = client.get("/api/meals", headers=staff_h)
    assert r.status_code == 200
    rows = r.json()
    assert len(rows) == 1
    assert rows[0] | {"id": 0} == {
        "id": 0, "senior_id": senior.user_id, "senior_name": "Mdm Tan", "day": "2026-12-01", "meal": "lunch",
        "dish_name": "Chicken rice", "dish_name_zh": "鸡饭", "stall_name": "Ah Lim Stall", "stall_name_zh": "阿林摊",
        "centre_name": "Alpha Hawker Centre", "price_cents": 500, "status": "placed", "task_id": task.id,
        "task_status": "assigned",
        "volunteer_first_name": "Vera"}
    assert client.get("/api/meals?day=2026-12-02", headers=staff_h).json() == []
    assert client.get("/api/meals", headers=senior_h).status_code == 403
    assert client.get("/api/meals", headers=vol_h).status_code == 403


def test_order_keeps_both_names(client, db):
    centre, _, _, senior, senior_h, *_ = scene(db)
    body = order(client, senior_h, "d-rice").json()
    assert (body["dish_name"], body["dish_name_zh"]) == ("Chicken rice", "鸡饭")
    assert (body["stall_name"], body["stall_name_zh"]) == ("Ah Lim Stall", "阿林摊")
    saved = db.get(MealOrder, body["id"])
    assert (saved.dish_name_zh, saved.stall_name_zh) == ("鸡饭", "阿林摊")
    cancelled = client.post(f"/api/meals/{body['id']}/cancel", headers=senior_h).json()
    assert (cancelled["dish_name_zh"], cancelled["stall_name_zh"]) == ("鸡饭", "阿林摊")


def test_old_order_without_chinese_name_returns_null(client, db, clock):
    centre, staff, staff_h, senior, senior_h, *_ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    old = MealOrder(senior_id=senior.user_id, day=TODAY, meal="lunch", centre_id="c1",
                    centre_name="Alpha Hawker Centre", stall_name="Ah Lim Stall", dish_id="d-rice", dish_name="Chicken rice", price_cents=500, tags=[],
                    status="placed", created_at=clock.now())
    db.add(old)
    db.flush()
    task = Task(centre_id=centre.id, kind="meal", senior_id=senior.user_id, meal_order_id=old.id, status="assigned",
                volunteer_id=vol.id)
    db.add(task)
    db.commit()
    today = client.get("/api/me/today", headers=senior_h).json()["meals"][0]
    assert (today["dish_name_zh"], today["stall_name_zh"]) == (None, None)
    listed = client.get("/api/meals", headers=staff_h).json()[0]
    assert (listed["dish_name_zh"], listed["stall_name_zh"]) == (None, None)
    # The volunteer reading Chinese falls back to the English names, so the line is still complete (a space settles
    # between Latin and Chinese).
    label = client.get("/api/me/tasks", headers=vol_h | {"Accept-Language": "zh"}).json()[0]["meal"]
    assert label == "Ah Lim Stall 的 Chicken rice，Alpha Hawker Centre"


def test_volunteer_delivery_task_carries_both_names(client, db, clock):
    centre, staff_h, senior, senior_h, vol, vol_h, placed, task = _delivery(client, db, clock)
    english = client.get("/api/me/tasks", headers=vol_h).json()[0]["meal"]
    assert english == "Chicken rice from Ah Lim Stall, Alpha Hawker Centre"
    chinese = client.get("/api/me/tasks", headers=vol_h | {"Accept-Language": "zh"}).json()[0]["meal"]
    assert chinese == "阿林摊的鸡饭，Alpha Hawker Centre"
