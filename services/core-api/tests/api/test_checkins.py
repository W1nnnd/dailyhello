from datetime import date, timedelta

from sqlalchemy import select

from app.models import Checkin, Escalation, Message, Senior, Task
from app.services.checkins import check_in, run_tick
from tests.factories import (keys, link, make_centre, make_family, make_senior, make_staff, make_volunteer,
                             messages, open_escalation, scene)


def test_family_sees_only_linked_seniors_and_no_private_fields(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    other, _ = make_senior(db, centre, name="Mr Other", staff_notes="private note")
    link(db, other, make_family(db, centre, "Someone Else")[0], 1)
    for s in (senior, other):  # enrolled long ago, so the full 14 days show
        s.user.created_at -= timedelta(days=30)
    db.commit()
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    clock.advance(days=1, hours=1)  # tomorrow 11:00: yesterday was checked in, today was missed
    run_tick(db, centre, clock.now())
    # Today's case. (The tick also opened one for each of the two days before her check-in that it never reached.)
    escalation = db.scalars(select(Escalation).where(Escalation.senior_id == senior.user_id,
                                                     Escalation.day == date(2026, 12, 2))).one()

    r = client.get("/api/family/seniors", headers=first_h)
    assert r.status_code == 200
    body = r.json()
    assert [s["senior_id"] for s in body] == [senior.user_id]
    assert keys(body) == {"senior_id", "name", "days", "open_escalation_id", "family_reply", "day", "state",
                          "checked_in_at"}
    days = body[0]["days"]
    assert len(days) == 14 and days[-1]["day"] == "2026-12-02" and days[-2]["state"] == "CHECKED_IN"
    assert days[-1]["state"] == "FAMILY_ALERTED" and body[0]["open_escalation_id"] == escalation.id
    assert body[0]["name"] == "Mdm Tan"
    # Other roles do not get the family view.
    assert client.get("/api/family/seniors", headers=staff_h).status_code == 403
    # A family member cannot touch another senior's escalation: 404, not 403.
    stranger_h = make_family(db, centre, "Stranger")[1]
    r = client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "reached_ok"}, headers=stranger_h)
    assert r.status_code == 404


def test_checkin_at_0730_sgt_counts_for_that_singapore_day(client, db, clock):
    centre, _, _, senior, senior_h, _, _, _ = scene(db)
    clock.advance(hours=-2, minutes=-30)  # 23:30 UTC on 30 Nov is 07:30 SGT on 1 Dec
    r = client.post("/api/me/checkin", json={}, headers=senior_h)
    assert r.status_code == 201 and r.json()["day"] == "2026-12-01" and r.json()["source"] == "self"
    assert db.scalars(select(Checkin)).one().day.isoformat() == "2026-12-01"


def test_second_checkin_same_day_is_not_counted_twice(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    first = client.post("/api/me/checkin", json={"mood": "good"}, headers=senior_h)
    clock.advance(minutes=20)
    second = client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    assert (first.status_code, second.status_code) == (201, 200) and second.json() == first.json()
    third = client.post(f"/api/seniors/{senior.user_id}/checkins", json={}, headers=staff_h)
    assert third.status_code == 200 and third.json() == first.json()
    assert len(list(db.scalars(select(Checkin)))) == 1


def test_checkin_roles_and_centres(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    assert client.post("/api/me/checkin", json={}, headers=staff_h).status_code == 403
    assert client.post("/api/me/checkin", json={}, headers=first_h).status_code == 403
    assert client.post("/api/me/checkin", json={"mood": "angry"}, headers=senior_h).status_code == 422
    far_h = make_staff(db, make_centre(db), "Far")[1]
    assert client.post(f"/api/seniors/{senior.user_id}/checkins", json={}, headers=far_h).status_code == 404
    assert client.post(f"/api/seniors/{senior.user_id}/checkins", json={}, headers=senior_h).status_code == 403
    ok = client.post(f"/api/seniors/{senior.user_id}/checkins", json={}, headers=staff_h)
    assert ok.status_code == 201 and ok.json()["source"] == "staff"
    assert db.scalars(select(Checkin)).one().recorded_by == staff.id


def test_late_checkin_closes_escalation_and_cancels_visit(client, db, clock):
    centre, staff, _, senior, senior_h, first, _, _ = scene(db)
    volunteer, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    db.add_all([
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="assigned"),
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id, status="open"),
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="done"),
    ])
    db.commit()
    clock.advance(minutes=30)
    assert client.post("/api/me/checkin", json={}, headers=senior_h).status_code == 201
    db.expire_all()
    escalation = db.get(Escalation, escalation.id)
    assert escalation.outcome == "late_checkin" and escalation.closed_at == clock.now()
    assert escalation.closed_by == senior.user_id
    assert sorted(t.status for t in db.scalars(select(Task))) == ["cancelled", "cancelled", "done"]
    assert [m.body for m in messages(db, volunteer)] == ["Visit to Mdm Tan is cancelled: they have checked in."]
    # A tick afterwards finds nothing left to do.
    assert run_tick(db, centre, clock.now()).centre_alerted == 0


def test_volunteer_check_in_closes_with_seen_well(db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    volunteer, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    check_in(db, senior, source="volunteer", mood=None, actor=volunteer, now=clock.now())
    db.refresh(escalation)
    assert escalation.outcome == "volunteer_seen_well" and escalation.closed_by == volunteer.id


def test_escalation_cannot_close_without_outcome(client, db, clock):
    centre, staff, staff_h, senior, _, first, first_h, _ = scene(db)
    escalation = open_escalation(db, centre, clock)
    url = f"/api/escalations/{escalation.id}/close"
    for body in ({}, {"note": "x"}, {"outcome": None}, {"outcome": "late_checkin"}, {"outcome": "nonsense"}):
        r = client.post(url, json=body, headers=staff_h)
        assert r.status_code == 422 and r.json()["error"] == "outcome_required", body
    db.expire_all()
    assert db.get(Escalation, escalation.id).closed_at is None

    assert client.post(url, json={"outcome": "ok_forgot"}, headers=first_h).status_code == 403
    far_h = make_staff(db, make_centre(db), "Far")[1]
    assert client.post(url, json={"outcome": "ok_forgot"}, headers=far_h).status_code == 404
    ok = client.post(url, json={"outcome": "unwell_referred", "note": "Sent to clinic"}, headers=staff_h)
    assert ok.status_code == 200 and ok.json()["outcome"] == "unwell_referred" and ok.json()["note"] == "Sent to clinic"
    db.expire_all()
    closed = db.get(Escalation, escalation.id)
    assert closed.closed_by == staff.id and closed.closed_at == clock.now()
    assert client.post(url, json={"outcome": "ok_forgot"}, headers=staff_h).status_code == 409


def test_family_can_reply_only_for_own_senior(client, db, clock):
    centre, staff, _, senior, _, first, first_h, second = scene(db)
    _, second_h = make_family(db, centre, "Unlinked")
    escalation = open_escalation(db, centre, clock)
    url = f"/api/escalations/{escalation.id}/family-reply"
    assert client.post(url, json={"reply": "reached_ok"}, headers=second_h).status_code == 404
    assert client.post("/api/escalations/9999/family-reply", json={"reply": "reached_ok"},
                       headers=first_h).status_code == 404
    assert client.post(url, json={"reply": "maybe"}, headers=first_h).status_code == 422

    ok = client.post(url, json={"reply": "reached_ok"}, headers=first_h)
    assert ok.status_code == 200
    assert "note" not in ok.json() and "closed_by" not in ok.json()
    db.expire_all()
    done = db.get(Escalation, escalation.id)
    assert (done.family_reply, done.outcome, done.closed_by) == ("reached_ok", "family_confirmed_ok", first.id)
    assert done.family_reply_at == clock.now() and done.closed_at == clock.now()
    assert client.post(url, json={"reply": "not_reached"}, headers=first_h).status_code == 409
    clock.advance(hours=2)
    assert run_tick(db, centre, clock.now()).centre_alerted == 0  # closed cases are not escalated further


def test_messages_and_outbox(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    other_centre = make_centre(db)
    other_senior, _ = make_senior(db, other_centre, name="Mr Far")
    other_family, _ = make_family(db, other_centre, "Far Family")
    link(db, other_senior, other_family, 1)
    run_tick(db, centre, clock.now())
    run_tick(db, other_centre, clock.now())
    clock.advance(hours=1)
    run_tick(db, centre, clock.now())

    mine = client.get("/api/me/messages", headers=first_h)
    assert mine.status_code == 200 and [m["channel"] for m in mine.json()] == ["in_app", "sms"]
    assert keys(mine.json()) == {"id", "channel", "body", "created_at", "read_at"}
    staff_messages = client.get("/api/me/messages", headers=staff_h).json()
    assert len(staff_messages) == 1 and staff_messages[0]["channel"] == "in_app"

    box = client.get("/api/outbox", headers=staff_h)
    assert box.status_code == 200
    assert [(m["recipient_name"], m["body"]) for m in box.json()] == [
        ("First Contact", "DailyHello: Mdm Tan has not checked in today. Please reply in the app once you have reached them.")]
    assert keys(box.json()) == {"id", "recipient_name", "body", "created_at"}
    assert client.get("/api/outbox", headers=first_h).status_code == 403


def test_family_view_starts_at_enrolment_day(client, db, clock):
    centre, _, _, senior, _, first, first_h, _ = scene(db)  # enrolled 1 Dec SGT
    clock.advance(days=1)
    days = client.get("/api/family/seniors", headers=first_h).json()[0]["days"]
    assert [d["day"] for d in days] == ["2026-12-01", "2026-12-02"]
    clock.advance(days=20)
    days = client.get("/api/family/seniors", headers=first_h).json()[0]["days"]
    assert len(days) == 14 and days[0]["day"] == "2026-12-09" and days[-1]["day"] == "2026-12-22"


def test_closing_a_case_cancels_its_visits(client, db, clock):
    centre, staff, staff_h, senior, _, first, _, _ = scene(db)
    volunteer, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    db.add_all([
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="assigned"),
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id, status="open"),
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="done"),
    ])
    db.commit()
    r = client.post(f"/api/escalations/{escalation.id}/close", json={"outcome": "ok_forgot"}, headers=staff_h)
    assert r.status_code == 200
    db.expire_all()
    assert sorted(t.status for t in db.scalars(select(Task))) == ["cancelled", "cancelled", "done"]
    assert [m.body for m in messages(db, volunteer)] == ["Visit to Mdm Tan is cancelled: the case is closed."]


def test_family_ok_cancels_the_visits(client, db, clock):
    centre, staff, _, senior, _, first, first_h, _ = scene(db)
    volunteer, _ = make_volunteer(db, centre)
    escalation = open_escalation(db, centre, clock)
    db.add_all([
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="assigned"),
        Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
             volunteer_id=volunteer.id, status="done"),
    ])
    db.commit()
    r = client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "reached_ok"}, headers=first_h)
    assert r.status_code == 200
    db.expire_all()
    assert sorted(t.status for t in db.scalars(select(Task))) == ["cancelled", "done"]
    assert [m.body for m in messages(db, volunteer)] == [
        "Visit to Mdm Tan is cancelled: the family has confirmed they are safe."]


def _family_row(client, headers):
    return client.get("/api/family/seniors", headers=headers).json()[0]


def test_family_view_carries_the_reply_and_ok_still_closes_after_not_reached(client, db, clock):
    centre, _, _, senior, _, _, first_h, _ = scene(db)
    escalation = open_escalation(db, centre, clock)
    url = f"/api/escalations/{escalation.id}/family-reply"
    row = _family_row(client, first_h)
    assert (row["open_escalation_id"], row["family_reply"]) == (escalation.id, None)

    assert client.post(url, json={"reply": "not_reached"}, headers=first_h).status_code == 200
    row = _family_row(client, first_h)
    assert (row["open_escalation_id"], row["family_reply"]) == (escalation.id, "not_reached")
    assert row["days"][-1]["state"] == "CENTRE_ALERTED"

    clock.advance(minutes=30)
    r = client.post(url, json={"reply": "reached_ok"}, headers=first_h)
    assert r.status_code == 200 and r.json()["closed_at"] is not None
    db.expire_all()
    assert db.get(Escalation, escalation.id).outcome == "family_confirmed_ok"
    row = _family_row(client, first_h)
    assert (row["open_escalation_id"], row["family_reply"]) == (None, None)


def test_family_can_still_say_ok_after_the_hour_passes_and_the_centre_is_alerted(client, db, clock):
    centre, _, _, senior, _, _, first_h, _ = scene(db)
    escalation = open_escalation(db, centre, clock)
    clock.advance(minutes=61)
    run_tick(db, centre, clock.now())
    db.expire_all()
    assert db.get(Escalation, escalation.id).centre_alerted_at is not None
    row = _family_row(client, first_h)
    assert row["days"][-1]["state"] == "CENTRE_ALERTED" and row["family_reply"] is None

    r = client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "reached_ok"}, headers=first_h)
    assert r.status_code == 200
    db.expire_all()
    closed = db.get(Escalation, escalation.id)
    assert closed.closed_at is not None and closed.outcome == "family_confirmed_ok"
