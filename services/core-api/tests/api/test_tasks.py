from datetime import timedelta

from sqlalchemy import select

from app.models import AuditEntry, Checkin, Escalation, Message, Task
from tests.factories import (keys, make_centre, make_staff, make_volunteer, messages, open_escalation, scene)

TASK_KEYS = {"id", "kind", "senior_name", "address", "window_start", "window_end", "items", "meal", "care_note",
             "status"}


def assign_visit(client, escalation, volunteer, headers):
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": volunteer.id}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_volunteer_sees_only_own_tasks_and_no_private_fields(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    senior.staff_notes = "Owes money, hard of hearing"
    senior.care_note = "Ring twice and wait a while"
    db.commit()
    mine, mine_h = make_volunteer(db, centre, "Vera Volunteer")
    other, other_h = make_volunteer(db, centre, "Otto Other")
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    clock.advance(days=1, hours=1)  # tomorrow 11:00, nothing checked in today
    escalation = open_escalation(db, centre, clock)
    db.add(Task(centre_id=centre.id, kind="meal", senior_id=senior.user_id, status="open"))
    db.commit()
    assign_visit(client, escalation, mine, staff_h)

    r = client.get("/api/me/tasks", headers=mine_h)
    assert r.status_code == 200
    body = r.json()
    assert len(body) == 1 and keys(body) == TASK_KEYS
    task = body[0]
    assert task["kind"] == "visit" and task["status"] == "assigned" and task["senior_name"] == "Mdm Tan"
    assert task["address"] == senior.address and task["care_note"] == "Ring twice and wait a while"
    assert task["items"] == [] and task["meal"] is None
    for secret in ("Owes money", "not_good", "mood", "staff_notes", senior.user.phone, first.email, "First Contact"):
        assert secret not in r.text
    assert client.get("/api/me/tasks", headers=other_h).json() == []
    assert client.get("/api/me/tasks", headers=staff_h).status_code == 403


def test_address_hidden_until_assigned(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    task = Task(centre_id=centre.id, kind="meal", senior_id=senior.user_id, status="open")
    db.add(task)
    db.commit()
    assert client.get("/api/me/tasks", headers=vol_h).json() == []
    assert client.post(f"/api/tasks/{task.id}/done", json={"seen_well": True}, headers=vol_h).status_code == 404
    r = client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id}, headers=staff_h)
    assert r.status_code == 200
    listed = client.get("/api/me/tasks", headers=vol_h).json()
    assert [t["address"] for t in listed] == [senior.address] and listed[0]["status"] == "assigned"
    [notice] = messages(db, vol, "in_app")
    assert notice.body == "Meal delivery for Mdm Tan. See My tasks for the address."
    # Reassigned away: invisible to the first volunteer, 404 on its routes.
    second, second_h = make_volunteer(db, centre, "Second Vol")
    client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": second.id}, headers=staff_h)
    assert client.get("/api/me/tasks", headers=vol_h).json() == []
    assert senior.address not in client.get("/api/me/messages", headers=vol_h).text
    assert client.get("/api/me/tasks", headers=second_h).json()[0]["address"] == senior.address
    assert client.post(f"/api/tasks/{task.id}/done", json={"seen_well": True}, headers=vol_h).status_code == 404
    assert client.post(f"/api/tasks/{task.id}/failed", json={"reason": "x"}, headers=vol_h).status_code == 404
    # Rules for assign.
    far_h = make_staff(db, make_centre(db), "Far")[1]
    assert client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id}, headers=far_h).status_code == 404
    assert client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": staff.id},
                       headers=staff_h).json()["error"] == "invalid_volunteer"
    assert client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id},
                       headers=vol_h).status_code == 403
    assert client.post("/api/tasks/9999/assign", json={"volunteer_id": vol.id}, headers=staff_h).status_code == 404


def test_visit_creation_rules_and_message(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)  # 10:00 SGT
    outsider = make_volunteer(db, make_centre(db))[0]
    post = lambda vid, h=staff_h: client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vid},
                                              headers=h)
    assert post(outsider.id).status_code == 422 and post(outsider.id).json()["error"] == "invalid_volunteer"
    assert post(staff.id).json()["error"] == "invalid_volunteer"
    assert post(vol.id, vol_h).status_code == 403
    assert post(vol.id, make_staff(db, make_centre(db), "Far")[1]).status_code == 404
    assert post(vol.id).status_code == 201
    task = db.scalars(select(Task)).one()
    assert (task.kind, task.status, task.volunteer_id, task.escalation_id, task.senior_id, task.centre_id) == \
        ("visit", "assigned", vol.id, escalation.id, senior.user_id, centre.id)
    assert task.window_start == clock.now() and task.window_end == clock.now() + timedelta(hours=2)
    assert [m.body for m in messages(db, vol, "in_app")] == [
        "Home visit for Mdm Tan by 12:00 today. See My tasks for the address."]
    assert db.scalars(select(AuditEntry).where(AuditEntry.entity_type == "task")).first().action == "task.created"
    # A closed case takes no more visits.
    client.post(f"/api/escalations/{escalation.id}/close", json={"outcome": "ok_forgot"}, headers=staff_h)
    assert post(vol.id).status_code == 409 and post(vol.id).json()["error"] == "escalation_closed"


def test_legacy_assignment_messages_do_not_disclose_old_addresses(client, db, clock):
    centre = make_centre(db)
    volunteer, headers = make_volunteer(db, centre)
    old = [
        "New visit: Mdm Tan, Blk 1, #01-01, by 12:00 today",
        "New meal: Mdm Tan, Blk 1, #01-01",
        "New goods: Mdm Tan, Blk 1, #01-01, by 18:00 on Thu 3 Dec",
        "新探访任务：陈女士，旧地址，#01-01，请在今天 12:00 前完成",
        "新送餐任务：陈女士，旧地址，#01-01",
        "新派送任务：陈女士，旧地址，#01-01，请在12月3日（周四）18:00 前完成",
    ]
    cancellation = "Visit to Mdm Tan is cancelled: the case is closed."
    db.add_all(Message(user_id=volunteer.id, channel="in_app", body=body, created_at=clock.now())
               for body in [*old, cancellation])
    db.commit()

    inbox = client.get("/api/me/messages", headers=headers)
    assert inbox.status_code == 200 and "#01-01" not in inbox.text
    assert [m["body"] for m in inbox.json()] == [
        cancellation, *(["已收到任务分配通知。请到「我的任务」查看当前任务。"] * 3),
        *(["Task assigned. See My tasks for current assignments."] * 3)]


def test_seen_well_on_visit_counts_as_checkin_and_closes_escalation(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    task_id = assign_visit(client, escalation, vol, staff_h)["id"]
    clock.advance(minutes=30)
    r = client.post(f"/api/tasks/{task_id}/done", json={"seen_well": True, "note": "Having tea"}, headers=vol_h)
    assert r.status_code == 200 and keys(r.json()) == TASK_KEYS and r.json()["status"] == "done"
    assert r.json()["address"] is None and r.json()["care_note"] is None
    assert client.get("/api/me/tasks", headers=vol_h).json() == []
    assert senior.address not in client.get("/api/me/messages", headers=vol_h).text
    db.expire_all()
    task = db.get(Task, task_id)
    assert (task.status, task.seen_well, task.note, task.completed_at) == ("done", True, "Having tea", clock.now())
    checkin = db.scalars(select(Checkin)).one()
    assert checkin.source == "volunteer" and checkin.recorded_by == vol.id and checkin.senior_id == senior.user_id
    closed = db.get(Escalation, escalation.id)
    assert closed.closed_at is not None and closed.outcome == "volunteer_seen_well" and closed.closed_by == vol.id
    actions = {a.action for a in db.scalars(select(AuditEntry))}
    assert {"task.done", "checkin.recorded", "escalation.closed"} <= actions
    # Done twice: conflict, and the volunteer's list keeps it as done.
    again = client.post(f"/api/tasks/{task_id}/done", json={"seen_well": True}, headers=vol_h)
    assert again.status_code == 409


def test_not_seen_well_does_not_checkin(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    other_h = make_volunteer(db, centre, "Otto")[1]
    escalation = open_escalation(db, centre, clock)
    task_id = assign_visit(client, escalation, vol, staff_h)["id"]
    assert client.post(f"/api/tasks/{task_id}/done", json={"seen_well": True}, headers=other_h).status_code == 404
    r = client.post(f"/api/tasks/{task_id}/done", json={"seen_well": False, "note": "Not well"}, headers=vol_h)
    assert r.status_code == 200
    assert db.scalars(select(Checkin)).first() is None
    assert db.get(Escalation, escalation.id).closed_at is None
    assert client.post(f"/api/tasks/{task_id}/done", json={}, headers=vol_h).status_code in (409, 422)


def test_failed_task_needs_a_reason(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    staff2, _ = make_staff(db, centre, "Second Staff")
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    task_id = assign_visit(client, escalation, vol, staff_h)["id"]
    for body in ({"reason": ""}, {"reason": "   "}, {}):
        r = client.post(f"/api/tasks/{task_id}/failed", json=body, headers=vol_h)
        assert r.status_code == 422 and r.json()["error"] == "reason_required", body
    before = len(messages(db, staff))
    r = client.post(f"/api/tasks/{task_id}/failed", json={"reason": "No answer at the door"}, headers=vol_h)
    assert r.status_code == 200 and r.json()["status"] == "failed"
    db.expire_all()
    task = db.get(Task, task_id)
    assert task.status == "failed" and task.note == "No answer at the door"
    expected = "Task not completed: visit for Mdm Tan: No answer at the door"
    assert [m.body for m in messages(db, staff, "in_app")][before:] == [expected]
    assert messages(db, staff2, "in_app")[-1].body == expected
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "task.failed")).one().actor_id == vol.id
    assert client.post(f"/api/tasks/{task_id}/failed", json={"reason": "again"}, headers=vol_h).status_code == 409


def test_not_seen_or_not_well_needs_what_was_found_and_keeps_the_case_open(client, db, clock):
    """Task 16 (W4): "No. I did not see them, or they were not well" needs a note; the case stays open for staff."""
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    task_id = assign_visit(client, escalation, vol, staff_h)["id"]
    for body in ({"seen_well": False}, {"seen_well": False, "note": "  "}):
        r = client.post(f"/api/tasks/{task_id}/done", json=body, headers=vol_h)
        assert r.status_code == 422 and r.json()["error"] == "note_required", body
    db.expire_all()
    assert db.get(Task, task_id).status == "assigned"
    r = client.post(f"/api/tasks/{task_id}/done", json={"seen_well": False, "note": "Feverish, could not stand"},
                    headers=vol_h)
    assert r.status_code == 200 and r.json()["status"] == "done"
    db.expire_all()
    assert db.get(Task, task_id).note == "Feverish, could not stand"
    assert db.scalars(select(Checkin)).first() is None
    assert db.get(Escalation, escalation.id).closed_at is None  # still the centre's case, on the board
    detail = client.get(f"/api/escalations/{escalation.id}", headers=staff_h).json()
    assert detail["closed_at"] is None
    assert [(v["status"], v["seen_well"], v["note"]) for v in detail["visits"]] == [
        ("done", False, "Feverish, could not stand")]


def test_open_send_close_writes_one_record_view(client, db, clock):
    """Task 16 (W6): the panel's opening reads the record once; its case reloads and actions write no view."""
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    assert client.get(f"/api/seniors/{senior.user_id}", headers=staff_h).status_code == 200  # the panel opens
    client.get(f"/api/escalations/{escalation.id}", headers=staff_h)
    assign_visit(client, escalation, vol, staff_h)  # Send
    client.get(f"/api/escalations/{escalation.id}", headers=staff_h)  # the panel reloads its case
    r = client.post(f"/api/escalations/{escalation.id}/close", json={"outcome": "ok_forgot"}, headers=staff_h)
    assert r.status_code == 200
    client.get(f"/api/escalations/{escalation.id}", headers=staff_h)
    views = db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.viewed")).all()
    assert [(v.actor_id, v.entity_id) for v in views] == [(staff.id, str(senior.user_id))]
