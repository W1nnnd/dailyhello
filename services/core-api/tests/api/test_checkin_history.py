"""GET /api/seniors/{id}/checkins: a senior's check-ins day by day, for the staff record. Staff of the centre only."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models import Absence, AuditEntry, Checkin, Escalation
from tests.factories import link, make_centre, make_donor, make_family, make_senior, make_staff, make_volunteer

DAY_KEYS = {"day", "state", "at", "source", "mood"}


def sgt(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC) - timedelta(hours=8)


def history(client, senior, headers, query=""):
    return client.get(f"/api/seniors/{senior.user_id}/checkins{query}", headers=headers)


def test_history_lists_each_day_newest_first_with_state_time_source_and_mood(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    vol, _ = make_volunteer(db, centre)
    # Enrolled on 24 Nov at 06:00, before that day's window. The clock reads 10:00 on 1 Dec; put it at 08:00.
    senior, _ = make_senior(db, centre, name="Mdm Tan", enrolled_at=sgt(date(2026, 11, 24), 6))
    clock.advance(hours=-2)
    d = lambda n: date(2026, 11, n)
    db.add_all([
        # 24 Nov: missed, and nothing was ever done about it
        Checkin(senior_id=senior.user_id, day=d(25), at=sgt(d(25), 8, 12), source="self", mood="not_good",
                recorded_by=senior.user_id),
        Checkin(senior_id=senior.user_id, day=d(26), at=sgt(d(26), 7, 5), source="self", mood="good",
                recorded_by=senior.user_id),
        Checkin(senior_id=senior.user_id, day=d(27), at=sgt(d(27), 9, 40), source="staff", mood="okay",
                recorded_by=staff.id),
        Checkin(senior_id=senior.user_id, day=d(28), at=sgt(d(28), 12, 15), source="volunteer", recorded_by=vol.id),
        Escalation(senior_id=senior.user_id, day=d(28), opened_at=sgt(d(28), 10), centre_alerted_at=sgt(d(28), 10),
                   closed_at=sgt(d(28), 12, 15), outcome="volunteer_seen_well", closed_by=vol.id),
        Absence(senior_id=senior.user_id, start_day=d(29), end_day=d(29), reason="Hospital"),
        Escalation(senior_id=senior.user_id, day=d(30), opened_at=sgt(d(30), 10), centre_alerted_at=sgt(d(30), 10),
                   closed_at=sgt(d(30), 11), outcome="ok_forgot", closed_by=staff.id),
        # today, 1 Dec: checked in at 07:30 SGT, which is 23:30 UTC on 30 Nov
        Checkin(senior_id=senior.user_id, day=date(2026, 12, 1), at=sgt(date(2026, 12, 1), 7, 30), source="self",
                recorded_by=senior.user_id),
    ])
    db.commit()
    audit_before = db.scalar(select(func.count(AuditEntry.id)))

    r = history(client, senior, staff_h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert all(set(row) == DAY_KEYS for row in body)  # nothing else: no name, phone, notes or who recorded it
    assert body == [
        {"day": "2026-12-01", "state": "CHECKED_IN", "at": "2026-11-30T23:30:00Z", "source": "self", "mood": None},
        {"day": "2026-11-30", "state": "CLOSED", "at": None, "source": None, "mood": None},
        {"day": "2026-11-29", "state": "AWAY", "at": None, "source": None, "mood": None},
        {"day": "2026-11-28", "state": "CHECKED_IN", "at": "2026-11-28T04:15:00Z", "source": "volunteer", "mood": None},
        {"day": "2026-11-27", "state": "CHECKED_IN", "at": "2026-11-27T01:40:00Z", "source": "staff", "mood": "okay"},
        {"day": "2026-11-26", "state": "CHECKED_IN", "at": "2026-11-25T23:05:00Z", "source": "self", "mood": "good"},
        {"day": "2026-11-25", "state": "CHECKED_IN", "at": "2026-11-25T00:12:00Z", "source": "self", "mood": "not_good"},
        {"day": "2026-11-24", "state": "CENTRE_ALERTED", "at": None, "source": None, "mood": None},
    ]  # and it starts on the enrolment day: nothing for 23 Nov or before
    # Reading the history writes no audit entry of its own (opening the record already wrote "senior.viewed").
    db.expire_all()
    assert db.scalar(select(func.count(AuditEntry.id))) == audit_before


def test_history_uses_the_family_views_day_states(client, db, clock):
    """One rule for a day's state: the staff history and the family's 14 days agree on every day."""
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    family, family_h = make_family(db, centre)
    senior, senior_h = make_senior(db, centre, enrolled_at=sgt(date(2026, 11, 20), 6))
    link(db, senior, family, 1)
    db.add_all([
        Checkin(senior_id=senior.user_id, day=date(2026, 11, 22), at=sgt(date(2026, 11, 22), 8), source="self"),
        Absence(senior_id=senior.user_id, start_day=date(2026, 11, 24), end_day=date(2026, 11, 25)),
        Escalation(senior_id=senior.user_id, day=date(2026, 11, 27), opened_at=sgt(date(2026, 11, 27), 10),
                   family_notified_at=sgt(date(2026, 11, 27), 10), family_reply="reached_ok",
                   family_reply_at=sgt(date(2026, 11, 27), 10, 20), closed_at=sgt(date(2026, 11, 27), 10, 20),
                   outcome="family_confirmed_ok", closed_by=family.id),
    ])
    db.commit()
    for advance in (timedelta(hours=-2), timedelta(hours=2, minutes=30), timedelta(hours=1)):  # 08:00, 10:30, 11:30
        clock.advance(seconds=advance.total_seconds())
        staff_days = {row["day"]: row["state"] for row in history(client, senior, staff_h).json()}
        family_days = {row["day"]: row["state"] for row in client.get("/api/family/seniors",
                                                                      headers=family_h).json()[0]["days"]}
        assert staff_days == family_days and len(staff_days) == 12  # 20 Nov to 1 Dec
    assert staff_days["2026-12-01"] == "CENTRE_ALERTED" and staff_days["2026-11-27"] == "CLOSED"
    assert "mood" not in client.get("/api/family/seniors", headers=family_h).text  # mood stays with staff


def test_history_days_parameter(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    long_ago, _ = make_senior(db, centre, enrolled_at=clock.now() - timedelta(days=60))
    assert [row["day"] for row in history(client, long_ago, staff_h, "?days=3").json()] == [
        "2026-12-01", "2026-11-30", "2026-11-29"]
    assert len(history(client, long_ago, staff_h).json()) == 14  # the default
    assert len(history(client, long_ago, staff_h, "?days=31").json()) == 31
    assert len(history(client, long_ago, staff_h, "?days=1").json()) == 1
    for bad in ("0", "32", "-1", "x", "1.5"):
        assert history(client, long_ago, staff_h, f"?days={bad}").status_code == 422, bad
    # A senior enrolled today has one day; one enrolled after the centre's "now" (a demo clock moved back) has none.
    new, _ = make_senior(db, centre)
    assert [row["day"] for row in history(client, new, staff_h).json()] == ["2026-12-01"]
    later, _ = make_senior(db, centre, enrolled_at=clock.now() + timedelta(days=2))
    assert history(client, later, staff_h).json() == []


@pytest.mark.parametrize("role", ["volunteer", "family", "donor", "senior"])
def test_history_is_for_staff_only(client, db, clock, role):
    centre = make_centre(db)
    senior, senior_h = make_senior(db, centre)
    family, family_h = make_family(db, centre)
    link(db, senior, family, 1)  # even the senior's own family contact, and the senior themself
    headers = {"volunteer": make_volunteer(db, centre)[1], "family": family_h, "donor": make_donor(db, centre)[1],
               "senior": senior_h}[role]
    r = history(client, senior, headers)
    assert r.status_code == 403, r.text
    assert set(r.json()) == {"error", "message"}


def test_history_of_another_centre_or_an_unknown_senior_is_404(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    _, outsider_h = make_staff(db, make_centre(db), "Far Staff")
    assert history(client, senior, outsider_h).status_code == 404
    assert client.get("/api/seniors/99999/checkins", headers=staff_h).status_code == 404
    assert client.get(f"/api/seniors/{staff.id}/checkins", headers=staff_h).status_code == 404  # not a senior
    assert history(client, senior, None).status_code == 401
    assert history(client, senior, staff_h).status_code == 200
