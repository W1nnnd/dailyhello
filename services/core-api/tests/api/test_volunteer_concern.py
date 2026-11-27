"""A task finished with "No. I did not see them, or they were not well" when the senior has no open case today gives
staff a call-back on the today board, with the volunteer's words. With an open case, the case already asks for staff."""

from sqlalchemy import select

from app.models import AuditEntry, Escalation, FollowUp, Task
from tests.factories import (keys, make_centre, make_donor, make_staff, make_volunteer, open_escalation, scene)
from tests.api.test_follow_ups import FOLLOW_UP_KEYS, board_row


def delivery(client, db, centre, senior, staff_h, vol, kind="meal"):
    task = Task(centre_id=centre.id, kind=kind, senior_id=senior.user_id, status="open")
    db.add(task)
    db.commit()
    assert client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": vol.id}, headers=staff_h).status_code == 200
    return task.id


def done(client, task_id, vol_h, seen_well, note=None):
    body = {"seen_well": seen_well} | ({"note": note} if note else {})
    return client.post(f"/api/tasks/{task_id}/done", json=body, headers=vol_h)


def test_a_delivery_recorded_as_no_gives_staff_one_call_back_with_the_words(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre, "Ahmad Ismail")
    first = delivery(client, db, centre, senior, staff_h, vol)
    assert done(client, first, vol_h, False, "No answer at the door").status_code == 200

    item = db.scalars(select(FollowUp)).one()
    assert (item.reason, item.detail, item.senior_id, item.centre_id, item.done_at) == (
        "volunteer_concern", "No answer at the door", senior.user_id, centre.id, None)
    audit = db.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.created")).one()
    assert (audit.actor_id, audit.entity_id, audit.detail) == (vol.id, str(item.id), {"reason": "volunteer_concern"})
    row = board_row(client, staff_h, "Mdm Tan")
    assert set(row["follow_up"]) == FOLLOW_UP_KEYS
    assert row["follow_up"]["reason"] == "volunteer_concern"
    assert row["follow_up"]["detail"] == "No answer at the door"

    # A second "No" the same day: no second call-back.
    second = delivery(client, db, centre, senior, staff_h, vol, kind="goods")
    assert done(client, second, vol_h, False, "Still no answer").status_code == 200
    assert len(db.scalars(select(FollowUp)).all()) == 1

    # Staff mark it called as for the mood item; another centre's staff cannot (404).
    far_h = make_staff(db, make_centre(db), "Far Staff")[1]
    assert client.post(f"/api/follow-ups/{item.id}/done", json={}, headers=far_h).status_code == 404
    r = client.post(f"/api/follow-ups/{item.id}/done", json={"note": "Was asleep, fine now"}, headers=staff_h)
    assert r.status_code == 200 and r.json()["detail"] == "No answer at the door"


def test_yes_creates_no_call_back(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    assert done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, True).status_code == 200
    assert db.scalars(select(FollowUp)).all() == []


def test_a_visit_recorded_as_no_on_an_open_case_creates_none_and_the_case_stays_open(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    assert done(client, r.json()["id"], vol_h, False, "No answer at the door").status_code == 200
    assert db.scalars(select(FollowUp)).all() == []
    db.expire_all()
    assert db.get(Escalation, escalation.id).closed_at is None


def test_the_concern_never_reaches_volunteers_family_seniors_or_donors(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    other = delivery(client, db, centre, senior, staff_h, vol, kind="goods")  # still assigned: on the volunteer's list
    done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, False, "Feverish and confused")
    assert db.scalars(select(FollowUp)).one().detail == "Feverish and confused"
    donor_h = make_donor(db, centre)[1]
    responses = [client.get("/api/me/tasks", headers=vol_h), client.get("/api/family/seniors", headers=first_h),
                 client.get("/api/me/today", headers=senior_h), client.get("/api/me/pledges", headers=donor_h),
                 client.get("/api/me/messages", headers=vol_h), client.get("/api/me/messages", headers=first_h)]
    assert [t["id"] for t in responses[0].json()] == [other]
    for r in responses:
        assert r.status_code == 200, r.text
        assert "Feverish" not in r.text and "volunteer_concern" not in r.text and "follow" not in r.text
        assert not keys(r.json()) & {"follow_up", "follow_ups", "detail", "reason", "done_at"}


def test_the_owner_is_checked_before_the_note(client, db, clock):
    """Someone else's task is 404 even when the "No" has no note (it was 422)."""
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol = make_volunteer(db, centre)[0]
    other_h = make_volunteer(db, centre, "Otto Other")[1]
    task_id = delivery(client, db, centre, senior, staff_h, vol)
    assert done(client, task_id, other_h, False).status_code == 404


def test_the_board_shows_an_open_call_back_before_a_done_one(client, db, clock):
    """A senior with both items today: the board shows the open one; marking it shows the other."""
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    mood = db.scalars(select(FollowUp)).one()
    client.post(f"/api/follow-ups/{mood.id}/done", json={}, headers=staff_h)
    done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, False, "Coughing badly")
    row = board_row(client, staff_h, "Mdm Tan")
    assert (row["follow_up"]["reason"], row["follow_up"]["done_at"]) == ("volunteer_concern", None)
