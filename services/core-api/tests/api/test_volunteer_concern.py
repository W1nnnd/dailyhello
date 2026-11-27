"""A task finished with "No. I did not see them, or they were not well" gives staff a call-back on the today board,
with the volunteer's words: one for every "No", and it stays on the board until staff mark it called."""

from datetime import date, time, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import AuditEntry, Escalation, FollowUp, Task
from tests.factories import (keys, make_centre, make_donor, make_senior, make_staff, make_volunteer, open_escalation,
                             scene)
from tests.api.test_follow_ups import FOLLOW_UP_KEYS, board_row


FORBIDDEN = {"follow_up", "follow_ups", "detail", "reason", "done_at", "concern", "concerns", "words", "volunteer_name"}
CONCERN_KEYS = {"id", "words", "volunteer_name", "at"}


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

    assert row["concerns"] == [{"id": item.id, "words": "No answer at the door", "volunteer_name": "Ahmad Ismail",
                                "at": "2026-12-01T02:00:00Z"}]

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


def test_a_visit_recorded_as_no_on_an_open_case_creates_the_call_back_and_the_case_stays_open(client, db, clock):
    """Fix round 2: a volunteer's "No" is never lost. The case stays open; the words are on the row at once."""
    centre, staff, staff_h, senior, _, first, first_h, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre, "Ahmad Ismail")
    escalation = open_escalation(db, centre, clock)
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    clock.advance(minutes=2)
    assert done(client, r.json()["id"], vol_h, False, "No answer at the door").status_code == 200
    item = db.scalars(select(FollowUp)).one()
    assert (item.reason, item.detail, item.raised_by) == ("volunteer_concern", "No answer at the door", vol.id)
    db.expire_all()
    assert db.get(Escalation, escalation.id).closed_at is None
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["escalation_id"] == escalation.id and row["state"] in ("FAMILY_ALERTED", "CENTRE_ALERTED")
    assert row["concerns"] == [{"id": item.id, "words": "No answer at the door", "volunteer_name": "Ahmad Ismail",
                                "at": "2026-12-01T02:02:00Z"}]
    # The family reaches her: the case closes, and the concern is still there for staff, now with no case open.
    client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "reached_ok"}, headers=first_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["state"] == "CLOSED" and [c["words"] for c in row["concerns"]] == ["No answer at the door"]
    assert row["follow_up"]["reason"] == "volunteer_concern" and row["follow_up"]["done_at"] is None


def test_a_late_check_in_closes_the_case_and_keeps_the_concern(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    done(client, r.json()["id"], vol_h, False, "No answer at the door")
    assert client.post("/api/me/checkin", json={"mood": "good"}, headers=senior_h).status_code == 201
    db.expire_all()
    assert db.get(Escalation, escalation.id).closed_at is not None
    row = board_row(client, staff_h, "Mdm Tan")
    assert [c["words"] for c in row["concerns"]] == ["No answer at the door"] and row["follow_up"]["done_at"] is None


def test_a_delivery_no_while_a_case_is_open_creates_the_call_back(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    open_escalation(db, centre, clock)
    done(client, delivery(client, db, centre, senior, staff_h, vol, kind="goods"), vol_h, False, "Looked pale")
    assert db.scalars(select(FollowUp)).one().detail == "Looked pale"
    assert [c["words"] for c in board_row(client, staff_h, "Mdm Tan")["concerns"]] == ["Looked pale"]


def test_mood_and_concern_both_open_are_reached_one_after_the_other(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    clock.advance(minutes=30)
    done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, False, "Looked pale")
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["follow_up"]["reason"] == "mood_not_good" and [c["words"] for c in row["concerns"]] == ["Looked pale"]
    client.post(f"/api/follow-ups/{row['follow_up']['id']}/done", json={}, headers=staff_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["follow_up"]["reason"] == "volunteer_concern" and row["follow_up"]["done_at"] is None
    client.post(f"/api/follow-ups/{row['follow_up']['id']}/done", json={}, headers=staff_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["concerns"] == [] and row["follow_up"]["done_at"] is not None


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
        assert not keys(r.json()) & FORBIDDEN
    # The next day the concern is still open for staff, and still reaches no one else.
    clock.advance(days=1)
    assert [c["words"] for c in board_row(client, staff_h, "Mdm Tan")["concerns"]] == ["Feverish and confused"]
    for path, headers in (("/api/me/tasks", vol_h), ("/api/family/seniors", first_h), ("/api/me/today", senior_h),
                          ("/api/me/pledges", donor_h), ("/api/me/messages", vol_h), ("/api/me/messages", first_h),
                          ("/api/me/messages", senior_h)):
        r = client.get(path, headers=headers)
        assert r.status_code == 200, r.text
        assert "Feverish" not in r.text and "volunteer_concern" not in r.text and "follow" not in r.text
        assert not keys(r.json()) & FORBIDDEN


def test_the_owner_is_checked_before_the_note(client, db, clock):
    """Someone else's task is 404 even when the "No" has no note (it was 422), and so is "could not do it" with no
    reason: a volunteer learns nothing about a task that is not theirs."""
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    other_h = make_volunteer(db, centre, "Otto Other")[1]
    task_id = delivery(client, db, centre, senior, staff_h, vol)
    assert done(client, task_id, other_h, False).status_code == 404
    for body in ({}, {"reason": ""}, {"reason": "   "}, {"reason": "Lift was out of order"}):
        r = client.post(f"/api/tasks/{task_id}/failed", json=body, headers=other_h)
        assert r.status_code == 404 and r.json()["error"] == "not_found", body
    assert client.post("/api/tasks/999999/failed", json={}, headers=other_h).status_code == 404
    # The owner without a reason is still told to give one, the task stays theirs, and the next try goes through.
    r = client.post(f"/api/tasks/{task_id}/failed", json={"reason": "  "}, headers=vol_h)
    assert r.status_code == 422 and r.json()["error"] == "reason_required"
    db.expire_all()
    assert db.get(Task, task_id).status == "assigned"
    r = client.post(f"/api/tasks/{task_id}/failed", json={"reason": "Lift was out of order"}, headers=vol_h)
    assert r.status_code == 200 and r.json()["status"] == "failed"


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


def test_the_mood_item_is_offered_before_a_concern_waiting_on_an_earlier_case(client, db, clock):
    """Fix round 3: the row's main call-back is the mood item before the concern, whichever came first."""
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre)
    senior.user.created_at -= timedelta(days=1)  # enrolled before yesterday's window
    db.commit()
    clock.advance(days=-1)
    escalation = open_escalation(db, centre, clock)  # yesterday's case, still open
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": vol.id}, headers=staff_h)
    clock.advance(days=1, hours=-2, minutes=-30)  # this morning, 07:30
    done(client, r.json()["id"], vol_h, False, "No answer at the door")  # the concern first, today
    clock.advance(minutes=30)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["unclosed_earlier"] == 1
    assert row["follow_up"]["reason"] == "mood_not_good"
    assert [c["words"] for c in row["concerns"]] == ["No answer at the door"]
    client.post(f"/api/follow-ups/{row['follow_up']['id']}/done", json={}, headers=staff_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["follow_up"]["reason"] == "volunteer_concern" and row["follow_up"]["done_at"] is None


# --- every "No" is its own call-back, and an open call-back stays until it is called ---------------------------------

def test_two_nos_on_one_day_are_two_call_backs_reached_one_after_the_other(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    ahmad, ahmad_h = make_volunteer(db, centre, "Ahmad Ismail")
    siti, siti_h = make_volunteer(db, centre, "Siti Rahman")
    assert done(client, delivery(client, db, centre, senior, staff_h, ahmad), ahmad_h, False,
                "No answer at the door").status_code == 200
    clock.advance(minutes=30)
    assert done(client, delivery(client, db, centre, senior, staff_h, siti, kind="goods"), siti_h, False,
                "Still no answer").status_code == 200

    first, second = db.scalars(select(FollowUp).order_by(FollowUp.id)).all()
    assert (first.detail, first.raised_by, first.done_at) == ("No answer at the door", ahmad.id, None)
    assert (second.detail, second.raised_by, second.done_at) == ("Still no answer", siti.id, None)
    assert first.day == second.day == date(2026, 12, 1)
    created = db.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.created")).all()
    assert [(a.actor_id, a.entity_id) for a in created] == [(ahmad.id, str(first.id)), (siti.id, str(second.id))]

    row = board_row(client, staff_h, "Mdm Tan")
    assert all(set(c) == CONCERN_KEYS for c in row["concerns"])
    assert row["concerns"] == [  # one words line each, the oldest first
        {"id": first.id, "words": "No answer at the door", "volunteer_name": "Ahmad Ismail",
         "at": "2026-12-01T02:00:00Z"},
        {"id": second.id, "words": "Still no answer", "volunteer_name": "Siti Rahman", "at": "2026-12-01T02:30:00Z"}]
    assert (row["follow_up"]["id"], row["follow_up"]["done_at"]) == (first.id, None)  # the row's main call-back

    assert client.post(f"/api/follow-ups/{first.id}/done", json={}, headers=staff_h).status_code == 200
    row = board_row(client, staff_h, "Mdm Tan")  # marking the first called reveals the second
    assert (row["follow_up"]["id"], row["follow_up"]["detail"], row["follow_up"]["done_at"]) == (
        second.id, "Still no answer", None)
    assert [c["id"] for c in row["concerns"]] == [second.id]

    clock.advance(minutes=5)
    assert client.post(f"/api/follow-ups/{second.id}/done", json={}, headers=staff_h).status_code == 200
    row = board_row(client, staff_h, "Mdm Tan")  # nothing open: the row shows the latest call made
    assert row["concerns"] == [] and row["follow_up"]["id"] == second.id and row["follow_up"]["done_at"] is not None


def test_a_second_no_after_the_first_was_called_reopens_the_call_back(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre, "Ahmad Ismail")
    done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, False, "No answer at the door")
    first = db.scalars(select(FollowUp)).one()
    client.post(f"/api/follow-ups/{first.id}/done", json={"note": "Was asleep"}, headers=staff_h)
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["concerns"] == [] and row["follow_up"]["done_at"] is not None

    clock.advance(hours=2)  # the same day, a second delivery
    assert done(client, delivery(client, db, centre, senior, staff_h, vol, kind="goods"), vol_h, False,
                "Did not come to the door again").status_code == 200
    db.expire_all()
    first, second = db.scalars(select(FollowUp).order_by(FollowUp.id)).all()
    assert first.done_at is not None and first.note == "Was asleep"  # the first call stays on record as it was
    assert (second.detail, second.done_at, second.day) == ("Did not come to the door again", None, first.day)
    row = board_row(client, staff_h, "Mdm Tan")
    assert (row["follow_up"]["id"], row["follow_up"]["done_at"]) == (second.id, None)
    assert row["concerns"] == [{"id": second.id, "words": "Did not come to the door again",
                                "volunteer_name": "Ahmad Ismail", "at": "2026-12-01T04:00:00Z"}]


def test_an_open_call_back_from_yesterday_stays_on_the_board_until_called(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    vol, vol_h = make_volunteer(db, centre, "Ahmad Ismail")
    _, fine_h = make_senior(db, centre, name="Zed Fine", checkin_end=time(11, 0))
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)  # 10:00 on 1 Dec
    clock.advance(hours=8, minutes=30)  # 18:30: the dinner delivery
    done(client, delivery(client, db, centre, senior, staff_h, vol), vol_h, False, "Nobody came to the door")
    mood, concern = db.scalars(select(FollowUp).order_by(FollowUp.id)).all()

    clock.advance(hours=13, minutes=30)  # 08:00 on 2 Dec: staff are back, nobody has called
    rows = client.get("/api/today", headers=staff_h).json()["rows"]
    assert [r["name"] for r in rows] == ["Mdm Tan", "Zed Fine"]  # an open call-back sorts before a waiting row
    row = rows[0]
    assert row["state"] == "WAITING" and row["escalation_id"] is None
    assert (row["follow_up"]["id"], row["follow_up"]["reason"], row["follow_up"]["done_at"]) == (
        mood.id, "mood_not_good", None)  # mood before concern
    assert row["concerns"] == [{"id": concern.id, "words": "Nobody came to the door",
                                "volunteer_name": "Ahmad Ismail", "at": "2026-12-01T10:30:00Z"}]

    assert client.post(f"/api/follow-ups/{mood.id}/done", json={}, headers=staff_h).status_code == 200
    row = board_row(client, staff_h, "Mdm Tan")
    assert (row["follow_up"]["id"], row["follow_up"]["done_at"]) == (concern.id, None)
    clock.advance(minutes=5)
    assert client.post(f"/api/follow-ups/{concern.id}/done", json={"note": "Was at her sister's"},
                       headers=staff_h).status_code == 200
    row = board_row(client, staff_h, "Mdm Tan")  # called today: the row says so for the rest of the day
    assert row["concerns"] == []
    assert (row["follow_up"]["id"], row["follow_up"]["done_at"], row["follow_up"]["note"]) == (
        concern.id, "2026-12-02T00:05:00Z", "Was at her sister's")

    clock.advance(days=1)  # 3 Dec: nothing is owed any more
    row = board_row(client, staff_h, "Mdm Tan")
    assert row["follow_up"] is None and row["concerns"] == []


def test_the_database_allows_many_concerns_a_day_and_one_mood_item(db, clock):
    centre, _, _, senior, _, _, _, _ = scene(db)
    item = lambda reason: FollowUp(centre_id=centre.id, senior_id=senior.user_id, day=date(2026, 12, 1),
                                   reason=reason, created_at=clock.now())
    db.add_all([item("volunteer_concern"), item("volunteer_concern"), item("mood_not_good")])
    db.commit()
    db.add(item("mood_not_good"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
    assert len(db.scalars(select(FollowUp)).all()) == 3
