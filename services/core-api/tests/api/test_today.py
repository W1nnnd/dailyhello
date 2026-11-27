from datetime import date

from app.models import Absence, Checkin, Escalation, Task
from tests.factories import (keys, link, make_centre, make_family, make_senior, make_staff, make_volunteer)
from datetime import time

ROW_KEYS = {"senior_id", "name", "state", "checked_in_at", "escalation_id", "escalation_stage", "unclosed_earlier",
            "meals", "goods", "overdue_deliveries", "family_asked_at", "centre_alerted_at", "follow_up",
            "concerns"}


def test_today_board_puts_centre_alerts_first_and_carries_unclosed_days(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    day = date(2026, 12, 1)
    now = clock.now()  # 10:00 SGT, window end for the default seniors
    ann, _ = make_senior(db, centre, name="Ann NoFamily")  # centre alert (no family)
    bob, _ = make_senior(db, centre, name="Bob Family")  # family alerted
    link(db, bob, make_family(db, centre, "Bob's Daughter")[0], 1)
    cat, _ = make_senior(db, centre, name="Cat Earlier")  # checked in today, an earlier case still open
    dan, _ = make_senior(db, centre, name="Dan CheckedIn")
    eve, _ = make_senior(db, centre, name="Eve Away")
    gus, _ = make_senior(db, centre, name="Gus Waiting", checkin_end=time(11, 0))
    fay, _ = make_senior(db, centre, name="Fay NotYet", checkin_start=time(11, 0), checkin_end=time(12, 0))
    hal, _ = make_senior(db, centre, name="Hal Closed")
    far_senior, _ = make_senior(db, make_centre(db), name="Zed Elsewhere")
    db.add_all([
        Checkin(senior_id=cat.user_id, day=day, at=now, source="self"),
        Checkin(senior_id=dan.user_id, day=day, at=now, source="self"),
        Absence(senior_id=eve.user_id, start_day=day, end_day=day),
        Escalation(senior_id=cat.user_id, day=date(2026, 11, 30), opened_at=now),
        Escalation(senior_id=hal.user_id, day=day, opened_at=now, closed_at=now, outcome="ok_forgot"),
    ])
    db.commit()

    r = client.get("/api/today", headers=staff_h)
    assert r.status_code == 200
    rows = r.json()["rows"]
    assert [(x["name"], x["state"]) for x in rows] == [
        ("Ann NoFamily", "CENTRE_ALERTED"), ("Cat Earlier", "CHECKED_IN"), ("Bob Family", "FAMILY_ALERTED"),
        ("Gus Waiting", "WAITING"), ("Fay NotYet", "NOT_YET"), ("Hal Closed", "CLOSED"),
        ("Dan CheckedIn", "CHECKED_IN"), ("Eve Away", "AWAY")]
    by_name = {x["name"]: x for x in rows}
    assert keys(r.json()) == ROW_KEYS | {"rows"}
    assert by_name["Ann NoFamily"]["escalation_stage"] == "centre" and by_name["Bob Family"]["escalation_stage"] == "family"
    assert by_name["Gus Waiting"]["escalation_stage"] is None and by_name["Dan CheckedIn"]["escalation_stage"] is None
    assert by_name["Cat Earlier"]["unclosed_earlier"] == 1 and by_name["Dan CheckedIn"]["unclosed_earlier"] == 0
    assert by_name["Cat Earlier"]["checked_in_at"] is not None and by_name["Bob Family"]["checked_in_at"] is None
    assert by_name["Hal Closed"]["escalation_id"] is not None
    assert by_name["Cat Earlier"]["escalation_id"] is not None  # the open earlier case, so staff can reach it
    assert all(x["meals"] == [] and x["goods"] == [] and x["overdue_deliveries"] == 0 for x in rows)
    assert far_senior.user_id not in {x["senior_id"] for x in rows}
    assert client.get("/api/today", headers=make_volunteer(db, centre)[1]).status_code == 403
    assert client.get("/api/today").status_code == 401
    assert client.get("/api/today", headers=make_staff(db, make_centre(db), "Far")[1]).json() == {"rows": []}


def test_today_rows_carry_when_the_family_was_asked_and_the_centre_alerted(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    now = clock.now()  # 10:00 SGT
    bob, _ = make_senior(db, centre, name="Bob Family")
    link(db, bob, make_family(db, centre, "Bob's Daughter")[0], 1)
    dan, _ = make_senior(db, centre, name="Dan Waiting", checkin_end=time(11, 0))
    db.add(Escalation(senior_id=bob.user_id, day=date(2026, 12, 1), opened_at=now, family_notified_at=now))
    db.commit()
    by_name = {x["name"]: x for x in client.get("/api/today", headers=staff_h).json()["rows"]}
    assert by_name["Bob Family"]["family_asked_at"] == "2026-12-01T02:00:00Z"
    assert by_name["Bob Family"]["centre_alerted_at"] is None
    assert by_name["Dan Waiting"]["family_asked_at"] is None and by_name["Dan Waiting"]["centre_alerted_at"] is None

    clock.advance(hours=1, minutes=1)  # 11:01: no reply, the centre is alerted
    client.post("/api/internal/tick", headers={"X-Service-Token": "test-token"})
    row = next(x for x in client.get("/api/today", headers=staff_h).json()["rows"] if x["name"] == "Bob Family")
    assert row["state"] == "CENTRE_ALERTED" and row["centre_alerted_at"] == "2026-12-01T03:01:00Z"


def test_a_row_points_to_its_open_case_before_a_closed_one(client, db, clock):
    """Yesterday's case is still open; today's was closed by a late check-in. Follow up must reach yesterday's."""
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    now = clock.now()
    cat, _ = make_senior(db, centre, name="Cat Earlier")
    older = Escalation(senior_id=cat.user_id, day=date(2026, 11, 29), opened_at=now)
    earlier = Escalation(senior_id=cat.user_id, day=date(2026, 11, 30), opened_at=now)
    closed_today = Escalation(senior_id=cat.user_id, day=date(2026, 12, 1), opened_at=now, closed_at=now,
                              outcome="late_checkin")
    db.add_all([older, earlier, closed_today, Checkin(senior_id=cat.user_id, day=date(2026, 12, 1), at=now,
                                                      source="self")])
    db.commit()
    [row] = client.get("/api/today", headers=staff_h).json()["rows"]
    assert row["unclosed_earlier"] == 2 and row["escalation_id"] == earlier.id

    # With nothing open, the row still points to today's closed case.
    earlier.closed_at = older.closed_at = now
    db.commit()
    [row] = client.get("/api/today", headers=staff_h).json()["rows"]
    assert row["escalation_id"] == closed_today.id


def test_seniors_own_today_lists_visitors_by_first_name_only(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    senior, senior_h = make_senior(db, centre, name="Mdm Tan", staff_notes="private", care_note="Ring twice")
    vol, _ = make_volunteer(db, centre, "Vera Lim Volunteer")
    gone, _ = make_volunteer(db, centre, "Gina Cancelled")
    now, tomorrow = clock.now(), clock.now().replace(day=2)
    def task(volunteer, status, start=now):
        t = Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, volunteer_id=volunteer.id,
                 status=status, window_start=start, window_end=start)
        db.add(t)
    task(vol, "assigned")
    task(gone, "cancelled")
    task(gone, "failed")
    task(gone, "assigned", tomorrow)
    db.add(Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, status="open", window_start=now,
                window_end=now))
    db.commit()
    r = client.get("/api/me/today", headers=senior_h)
    assert r.status_code == 200
    body = r.json()
    assert body["checked_in_at"] is None
    assert body["mood"] is None
    assert [(v["kind"], v["volunteer_first_name"]) for v in body["visits"]] == [("visit", "Vera")]
    assert keys(body) == {"checked_in_at", "mood", "visits", "meals", "goods", "kind", "window_start", "window_end",
                         "volunteer_first_name"}
    for secret in ("private", "Ring twice", "Lim", "Volunteer", senior.address):
        assert secret not in r.text
    client.post("/api/me/checkin", json={"mood": "not_good"}, headers=senior_h)
    after = client.get("/api/me/today", headers=senior_h).json()
    assert after["checked_in_at"] is not None
    assert after["mood"] == "not_good"  # the senior's own mood, so the home page can say the centre will call
    assert client.get("/api/me/today", headers=staff_h).status_code == 403
