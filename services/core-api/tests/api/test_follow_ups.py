"""Mood "not good" at a senior's own check-in gives staff a call-back item for that Singapore day."""

from datetime import date, time, timedelta

from sqlalchemy import select

from app.models import AuditEntry, Escalation, FollowUp
from tests.factories import keys, link, make_centre, make_family, make_senior, make_staff, make_volunteer, scene

FOLLOW_UP_KEYS = {"id", "reason", "created_at", "done_at", "note", "detail"}


def board_row(client, staff_h, name):
    return next(r for r in client.get("/api/today", headers=staff_h).json()["rows"] if r["name"] == name)


def test_not_good_mood_creates_a_follow_up(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    assert board_row(client, staff_h, "Mdm Tan")["follow_up"] is None

    assert client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h).status_code == 201

    item = db.scalars(select(FollowUp)).one()
    assert (item.senior_id, item.centre_id, item.day, item.reason) == (senior.user_id, centre.id, date(2026, 12, 1),
                                                                       "mood_not_good")
    assert item.done_at is None and item.done_by is None and item.note is None
    row = board_row(client, staff_h, "Mdm Tan")
    assert set(row["follow_up"]) == FOLLOW_UP_KEYS
    assert row["follow_up"] == {"id": item.id, "reason": "mood_not_good", "created_at": "2026-12-01T02:00:00Z",
                                "done_at": None, "note": None, "detail": None}
    audit = db.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.created")).one()
    assert (audit.actor_id, audit.centre_id, audit.entity_type, audit.entity_id) == (
        senior.user_id, centre.id, "follow_up", str(item.id))
    entries = client.get("/api/audit", headers=staff_h).json()
    assert next(e for e in entries if e["action"] == "follow_up.created")["subject"] == "Mdm Tan"


def test_the_follow_up_counts_for_the_singapore_day(client, db, clock):
    centre, _, staff_h, senior, senior_h, _, _, _ = scene(db)
    clock.advance(hours=-2, minutes=-30)  # 23:30 UTC on 30 Nov is 07:30 SGT on 1 Dec
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    item = db.scalars(select(FollowUp)).one()
    assert item.day == date(2026, 12, 1)
    clock.advance(days=1, hours=2, minutes=30)  # 10:00 the next morning: nobody has called, so it is still there
    assert board_row(client, staff_h, "Mdm Tan")["follow_up"] == {
        "id": item.id, "reason": "mood_not_good", "created_at": "2026-11-30T23:30:00Z", "done_at": None, "note": None,
        "detail": None}
    assert client.post(f"/api/follow-ups/{item.id}/done", json={}, headers=staff_h).status_code == 200
    assert board_row(client, staff_h, "Mdm Tan")["follow_up"]["done_at"] == "2026-12-02T02:00:00Z"  # called today
    clock.advance(days=1)  # the day after the call it has left the board
    assert board_row(client, staff_h, "Mdm Tan")["follow_up"] is None


def test_staff_recorded_not_good_creates_no_follow_up(client, db, clock):
    centre, staff, staff_h, senior, _, _, _, _ = scene(db)
    r = client.post(f"/api/seniors/{senior.user_id}/checkins", json={"mood": "not_good"}, headers=staff_h)
    assert r.status_code == 201
    assert db.scalars(select(FollowUp)).all() == []
    assert board_row(client, staff_h, "Mdm Tan")["follow_up"] is None


def test_good_and_okay_create_no_follow_up(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    for mood in ("good", "okay", None):
        _, senior_h = make_senior(db, centre)
        body = {"mood": mood} if mood else {}
        assert client.post("/api/me/checkin", json=body, headers=senior_h).status_code == 201
    assert db.scalars(select(FollowUp)).all() == []


def test_a_second_checkin_attempt_creates_no_second_follow_up(client, db, clock):
    centre, _, staff_h, senior, senior_h, _, _, _ = scene(db)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    clock.advance(minutes=10)
    assert client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h).status_code == 200
    assert len(db.scalars(select(FollowUp)).all()) == 1
    assert len(db.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.created")).all()) == 1

    # A later "not good" after a "good" first answer is not a new check-in either.
    other, other_h = make_senior(db, centre, name="Mr Lee")
    client.post("/api/me/checkin", json={"mood": "good"}, headers=other_h)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=other_h)
    assert [f.senior_id for f in db.scalars(select(FollowUp))] == [senior.user_id]


def test_staff_mark_the_call_back_done_once(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    item = db.scalars(select(FollowUp)).one()
    clock.advance(minutes=40)  # 10:40 SGT

    too_long = client.post(f"/api/follow-ups/{item.id}/done", json={"note": "x" * 501}, headers=staff_h)
    assert too_long.status_code == 422
    r = client.post(f"/api/follow-ups/{item.id}/done", json={"note": "  Has a cold, resting  "}, headers=staff_h)
    assert r.status_code == 200, r.text
    assert r.json() == {"id": item.id, "reason": "mood_not_good", "created_at": "2026-12-01T02:00:00Z",
                        "done_at": "2026-12-01T02:40:00Z", "note": "Has a cold, resting", "detail": None}
    db.refresh(item)
    assert item.done_by == staff.id and item.note == "Has a cold, resting"
    done = board_row(client, staff_h, "Mdm Tan")["follow_up"]
    assert (done["done_at"], done["note"]) == ("2026-12-01T02:40:00Z", "Has a cold, resting")
    audit = db.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.done")).one()
    assert (audit.actor_id, audit.entity_id) == (staff.id, str(item.id))

    again = client.post(f"/api/follow-ups/{item.id}/done", json={}, headers=staff_h)
    assert again.status_code == 409 and again.json()["error"] == "already_done"


def test_a_note_is_optional_and_a_blank_one_is_none(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    item = db.scalars(select(FollowUp)).one()
    assert client.post(f"/api/follow-ups/{item.id}/done", json={"note": "   "}, headers=staff_h).status_code == 200
    db.refresh(item)
    assert item.note is None and item.done_at is not None


def test_only_staff_of_the_items_centre_may_mark_it_done(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    item = db.scalars(select(FollowUp)).one()
    far_staff_h = make_staff(db, make_centre(db), "Far Staff")[1]
    volunteer_h = make_volunteer(db, centre)[1]
    for headers in (far_staff_h, volunteer_h, first_h, senior_h):
        r = client.post(f"/api/follow-ups/{item.id}/done", json={}, headers=headers)
        assert r.status_code == 404, r.text
    assert client.post(f"/api/follow-ups/{item.id}/done", json={}).status_code == 401
    assert client.post("/api/follow-ups/999999/done", json={}, headers=staff_h).status_code == 404
    db.refresh(item)
    assert item.done_at is None


def test_an_open_call_back_sorts_after_family_asked_and_before_waiting(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    now = clock.now()  # 10:00 SGT
    bob, _ = make_senior(db, centre, name="Bob Family")
    link(db, bob, make_family(db, centre, "Bob's Daughter")[0], 1)
    db.add(Escalation(senior_id=bob.user_id, day=date(2026, 12, 1), opened_at=now, family_notified_at=now))
    make_senior(db, centre, name="Ann Waiting", checkin_end=time(11, 0))
    _, cal_h = make_senior(db, centre, name="Zoe Unwell")
    _, dan_h = make_senior(db, centre, name="Dan Fine")
    db.commit()
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=cal_h)
    client.post("/api/me/checkin", json={"mood": "good"}, headers=dan_h)
    names = [r["name"] for r in client.get("/api/today", headers=staff_h).json()["rows"]]
    assert names == ["Bob Family", "Zoe Unwell", "Ann Waiting", "Dan Fine"]

    item = db.scalars(select(FollowUp)).one()
    client.post(f"/api/follow-ups/{item.id}/done", json={}, headers=staff_h)
    names = [r["name"] for r in client.get("/api/today", headers=staff_h).json()["rows"]]
    assert names == ["Bob Family", "Ann Waiting", "Dan Fine", "Zoe Unwell"]  # done: back with the checked-in rows


def test_no_follow_up_or_mood_reaches_volunteers_family_or_the_senior(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    volunteer, volunteer_h = make_volunteer(db, centre)
    senior.user.created_at -= timedelta(days=30)
    db.commit()
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    clock.advance(days=1, hours=1)  # tomorrow 11:00: missed, so the family is asked and a visit can be assigned
    client.post("/api/internal/tick", headers={"X-Service-Token": "test-token"})
    escalation = db.scalars(select(Escalation).where(Escalation.day == date(2026, 12, 2))).one()  # today's case
    client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "not_reached"}, headers=first_h)
    assert client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": volunteer.id},
                       headers=staff_h).status_code == 201

    tasks = client.get("/api/me/tasks", headers=volunteer_h)
    family = client.get("/api/family/seniors", headers=first_h)
    clock.advance(days=-1, hours=-1)  # back to the "not good" morning, for the senior's own view of that day
    own = client.get("/api/me/today", headers=senior_h)
    assert tasks.json() and family.json() and own.json()["checked_in_at"] is not None
    for r in (tasks, family):
        assert not keys(r.json()) & {"follow_up", "follow_ups", "mood", "reason", "note", "done_at"}
        assert "not_good" not in r.text and "mood_not_good" not in r.text and "follow" not in r.text
    # The senior keeps their own answer (the home says what happens next), but never sees the staff item.
    assert not keys(own.json()) & {"follow_up", "follow_ups", "reason", "done_at", "done_by"}
    assert "mood_not_good" not in own.text
