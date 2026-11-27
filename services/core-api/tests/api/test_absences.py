"""Away periods: who may register, list and remove them, the rules on their dates, and what they do to the day."""

from datetime import timedelta

from sqlalchemy import select

from app.models import Absence, AuditEntry, Centre, Escalation
from app.services.checkins import run_tick
from app.sgt import sgt_day
from tests.factories import (link, make_centre, make_donor, make_family, make_senior, make_staff, make_volunteer,
                             scene)

ROW_KEYS = {"id", "start_day", "end_day", "reason", "in_progress"}
TODAY = "2026-12-01"  # the `clock` fixture is 10:00 SGT on 1 Dec


def _add(client, senior_id, headers, start=TODAY, end="2026-12-03", **extra):
    return client.post(f"/api/seniors/{senior_id}/absences", json={"start_day": start, "end_day": end} | extra,
                       headers=headers)


def _list(client, senior_id, headers):
    return client.get(f"/api/seniors/{senior_id}/absences", headers=headers)


def _state(client, staff_h, senior_id):
    rows = client.get("/api/today", headers=staff_h).json()["rows"]
    return next(r["state"] for r in rows if r["senior_id"] == senior_id)


def test_family_can_register_an_absence_for_own_senior_only(client, db):
    centre = make_centre(db)
    family, family_h = make_family(db, centre)
    mine, _ = make_senior(db, centre, name="Mine")
    also_mine, _ = make_senior(db, centre, name="Also Mine")
    someone_else, _ = make_senior(db, centre, name="Someone Else")
    link(db, mine, family, 1)
    link(db, also_mine, family, 2)

    r = _add(client, mine.user_id, family_h, reason="  Travelling  ")
    assert r.status_code == 201, r.text
    assert r.json() == {"id": r.json()["id"], "start_day": TODAY, "end_day": "2026-12-03", "reason": "Travelling",
                        "in_progress": True}
    assert _add(client, also_mine.user_id, family_h).status_code == 201  # linked to two seniors: both are theirs

    for method in ("POST", "GET"):
        refused = client.request(method, f"/api/seniors/{someone_else.user_id}/absences",
                                 json={"start_day": TODAY, "end_day": TODAY}, headers=family_h)
        assert refused.status_code == 404 and refused.json()["error"] == "not_found"
    assert client.delete(f"/api/seniors/{someone_else.user_id}/absences/{r.json()['id']}",
                         headers=family_h).status_code == 404
    assert db.scalars(select(Absence).where(Absence.senior_id == someone_else.user_id)).first() is None

    absence = db.get(Absence, r.json()["id"])
    assert (absence.senior_id, absence.created_by) == (mine.user_id, family.id)
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.added")
                       .order_by(AuditEntry.id)).first()
    assert (entry.actor_id, entry.centre_id, entry.entity_type, entry.entity_id) == (
        family.id, centre.id, "senior", str(mine.user_id))
    assert entry.detail == {"start_day": TODAY, "end_day": "2026-12-03", "reason": "Travelling"}


def test_senior_registers_their_own_absence_but_no_one_elses(client, db):
    centre = make_centre(db)
    senior, senior_h = make_senior(db, centre)
    other, _ = make_senior(db, centre)
    r = _add(client, senior.user_id, senior_h, start="2026-12-05", end="2026-12-05", reason="")
    assert r.status_code == 201
    assert r.json()["reason"] is None and r.json()["in_progress"] is False
    assert _list(client, senior.user_id, senior_h).json() == [r.json()]
    assert _add(client, other.user_id, senior_h).status_code == 404
    assert _list(client, other.user_id, senior_h).status_code == 404


def test_staff_of_the_centre_may_and_staff_of_another_centre_get_404(client, db):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    _, outsider_h = make_staff(db, make_centre(db))
    senior, _ = make_senior(db, centre)
    r = _add(client, senior.user_id, staff_h)
    assert r.status_code == 201
    assert _add(client, senior.user_id, outsider_h).status_code == 404
    assert _list(client, senior.user_id, outsider_h).status_code == 404
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/{r.json()['id']}",
                         headers=outsider_h).status_code == 404
    assert _add(client, 99999, staff_h).status_code == 404
    assert _add(client, staff.id, staff_h).status_code == 404  # a staff account's id is not a senior


def test_volunteers_donors_and_anonymous_callers_are_refused(client, db):
    centre = make_centre(db)
    senior, _ = make_senior(db, centre)
    _, staff_h = make_staff(db, centre)
    absence_id = _add(client, senior.user_id, staff_h).json()["id"]
    for _, headers in (make_volunteer(db, centre), make_donor(db, centre)):
        assert _add(client, senior.user_id, headers).status_code == 404
        assert _list(client, senior.user_id, headers).status_code == 404
        assert client.delete(f"/api/seniors/{senior.user_id}/absences/{absence_id}",
                             headers=headers).status_code == 404
    assert _add(client, senior.user_id, None).status_code == 401
    assert db.get(Absence, absence_id).end_day.isoformat() == "2026-12-03"


def test_absence_dates_are_checked(client, db):
    centre = make_centre(db)
    senior, senior_h = make_senior(db, centre)
    cases = [
        ("2026-11-30", "2026-12-02", "start_in_past"),
        ("2026-12-03", "2026-12-02", "bad_range"),
        ("2026-12-01", "2027-01-30", "too_long"),  # 61 days
    ]
    for start, end, code in cases:
        r = _add(client, senior.user_id, senior_h, start=start, end=end)
        assert r.status_code == 422 and r.json()["error"] == code, (start, end, r.text)
    assert _add(client, senior.user_id, senior_h, start="2026-12-01", end="2027-01-29").status_code == 201  # 60 days
    later = dict(start="2027-02-01", end="2027-02-01")
    assert _add(client, senior.user_id, senior_h, reason="x" * 256, **later).status_code == 422
    assert _add(client, senior.user_id, senior_h, reason="x" * 255, **later).status_code == 201
    assert len(db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.added")).all()) == 2


def test_today_is_the_singapore_date(client, db, clock):
    senior, senior_h = make_senior(db, make_centre(db))
    clock.advance(hours=14, minutes=30)  # 00:30 SGT on 2 Dec, still 1 Dec in UTC
    r = _add(client, senior.user_id, senior_h, start=TODAY, end=TODAY)
    assert r.status_code == 422 and r.json()["error"] == "start_in_past"
    assert _add(client, senior.user_id, senior_h, start="2026-12-02", end="2026-12-02").status_code == 201


def test_an_absence_starting_today_makes_today_away_and_the_tick_does_nothing(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    assert _add(client, senior.user_id, senior_h, end=TODAY).status_code == 201
    assert _state(client, staff_h, senior.user_id) == "AWAY"
    report = run_tick(db, centre, clock.now())  # 10:00 SGT: the window has just closed
    assert (report.family_notified, report.centre_alerted) == (0, 0)
    assert db.scalars(select(Escalation)).first() is None


def test_ending_an_absence_in_progress_keeps_today_away_and_asks_again_tomorrow(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    absence_id = _add(client, senior.user_id, senior_h, end="2026-12-10").json()["id"]
    r = client.delete(f"/api/seniors/{senior.user_id}/absences/{absence_id}", headers=senior_h)
    assert r.status_code == 204
    db.expire_all()
    assert db.get(Absence, absence_id).end_day.isoformat() == TODAY
    assert _list(client, senior.user_id, senior_h).json() == [
        {"id": absence_id, "start_day": TODAY, "end_day": TODAY, "reason": None, "in_progress": True}]
    assert _state(client, staff_h, senior.user_id) == "AWAY"
    assert run_tick(db, centre, clock.now()).family_notified == 0
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.ended")).one()
    assert (entry.actor_id, entry.entity_type, entry.entity_id) == (senior.user_id, "senior", str(senior.user_id))
    assert entry.detail == {"start_day": TODAY, "end_day": "2026-12-10", "reason": None}

    clock.advance(days=1)  # 10:00 SGT on 2 Dec
    assert _state(client, staff_h, senior.user_id) != "AWAY"
    assert run_tick(db, centre, clock.now()).family_notified == 1
    assert _list(client, senior.user_id, senior_h).json() == []


def test_removing_an_absence_that_has_not_started_deletes_it(client, db):
    centre, staff, staff_h, senior, _, first, first_h, _ = scene(db)
    later = _add(client, senior.user_id, first_h, start="2026-12-05", end="2026-12-08", reason="Travelling").json()
    r = client.delete(f"/api/seniors/{senior.user_id}/absences/{later['id']}", headers=staff_h)
    assert r.status_code == 204
    assert db.get(Absence, later["id"]) is None
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.removed")).one()
    assert (entry.actor_id, entry.entity_id) == (staff.id, str(senior.user_id))
    assert entry.detail == {"start_day": "2026-12-05", "end_day": "2026-12-08", "reason": "Travelling"}
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/{later['id']}", headers=staff_h).status_code == 404


def test_an_ended_absence_or_another_seniors_cannot_be_removed(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    other, _ = make_senior(db, centre)
    ended = Absence(senior_id=senior.user_id, start_day=sgt_day(clock.now()) - timedelta(days=5),
                    end_day=sgt_day(clock.now()) - timedelta(days=1))
    db.add(ended)
    db.commit()
    theirs = _add(client, other.user_id, staff_h).json()["id"]
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/{ended.id}", headers=staff_h).status_code == 404
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/{theirs}", headers=staff_h).status_code == 404
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/99999", headers=staff_h).status_code == 404
    db.expire_all()
    assert db.get(Absence, theirs).end_day.isoformat() == "2026-12-03"
    assert db.scalars(select(AuditEntry).where(AuditEntry.action.in_(("absence.ended", "absence.removed")))).first() \
        is None


def test_the_list_hides_ended_periods_and_puts_the_soonest_first(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    day = sgt_day(clock.now())
    db.add_all([Absence(senior_id=senior.user_id, start_day=day - timedelta(days=9), end_day=day - timedelta(days=1),
                        reason="Ended yesterday"),
                Absence(senior_id=senior.user_id, start_day=day - timedelta(days=2), end_day=day,
                        reason="Ends today")])
    db.commit()
    _add(client, senior.user_id, staff_h, start="2026-12-20", end="2026-12-21", reason="Later")
    _add(client, senior.user_id, staff_h, start="2026-12-04", end="2026-12-06", reason="Sooner")
    rows = _list(client, senior.user_id, staff_h).json()
    assert [(r["reason"], r["in_progress"]) for r in rows] == [("Ends today", True), ("Sooner", False),
                                                               ("Later", False)]
    assert all(set(r) == ROW_KEYS for r in rows)


def test_ending_a_one_day_absence_today_changes_nothing(client, db, clock):
    centre, staff, staff_h, senior, senior_h, _, _, _ = scene(db)
    absence_id = _add(client, senior.user_id, senior_h, end=TODAY).json()["id"]
    assert client.delete(f"/api/seniors/{senior.user_id}/absences/{absence_id}", headers=senior_h).status_code == 204
    db.expire_all()
    assert db.get(Absence, absence_id).end_day.isoformat() == TODAY
    assert _state(client, staff_h, senior.user_id) == "AWAY"
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.ended")).first() is None


def test_a_period_that_overlaps_a_saved_one_is_refused(client, db):
    senior, senior_h = make_senior(db, make_centre(db))
    assert _add(client, senior.user_id, senior_h, start="2026-12-05", end="2026-12-10").status_code == 201
    for start, end in (("2026-12-06", "2026-12-08"),  # inside
                       ("2026-12-03", "2026-12-05"),  # straddling the start
                       ("2026-12-10", "2026-12-12"),  # straddling the end
                       ("2026-12-05", "2026-12-10"),  # identical
                       ("2026-12-01", "2026-12-20")):  # around it
        r = _add(client, senior.user_id, senior_h, start=start, end=end)
        assert r.status_code == 409 and r.json()["error"] == "overlaps", (start, end, r.text)
    assert _add(client, senior.user_id, senior_h, start="2026-12-11", end="2026-12-11").status_code == 201  # adjacent
    assert _add(client, senior.user_id, senior_h, start="2026-12-01", end="2026-12-04").status_code == 201  # adjacent
    other, _ = make_senior(db, make_centre(db))
    assert _add(client, other.user_id, make_staff(db, db.get(Centre, other.user.centre_id))[1],
                start="2026-12-05", end="2026-12-10").status_code == 201  # another senior's days are theirs
    assert len(db.scalars(select(Absence).where(Absence.senior_id == senior.user_id)).all()) == 3


def test_a_period_that_has_ended_does_not_block_a_new_one(client, db, clock):
    senior, senior_h = make_senior(db, make_centre(db))
    day = sgt_day(clock.now())
    db.add(Absence(senior_id=senior.user_id, start_day=day - timedelta(days=5), end_day=day - timedelta(days=1)))
    db.commit()
    assert _add(client, senior.user_id, senior_h, start=TODAY, end="2026-12-02").status_code == 201


def test_two_overlapping_requests_at_once_save_one(settings, clock, hawker, db, app_engine):
    from concurrent.futures import ThreadPoolExecutor

    from fastapi.testclient import TestClient

    from app.main import create_app
    senior, senior_h = make_senior(db, make_centre(db))
    app = create_app(settings, clock=clock, hawker_client=hawker)
    with TestClient(app) as c, ThreadPoolExecutor(4) as pool:
        codes = sorted(pool.map(lambda _: _add(c, senior.user_id, senior_h).status_code, range(4)))
    app.state.engine.dispose()
    assert codes == [201, 409, 409, 409]
    assert len(db.scalars(select(Absence)).all()) == 1


def _case(db):
    db.expire_all()
    return db.scalars(select(Escalation)).one()


def test_an_absence_from_today_is_refused_while_todays_case_is_open(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())  # 10:00: the family is texted
    for headers in (senior_h, first_h, staff_h):
        r = _add(client, senior.user_id, headers, end=TODAY)
        assert r.status_code == 409 and r.json()["error"] == "case_open", r.text
    case = _case(db)
    assert case.closed_at is None and case.centre_alerted_at is None
    assert _state(client, staff_h, senior.user_id) == "FAMILY_ALERTED"

    clock.advance(minutes=60)  # 11:00: the hour is up, the centre is alerted
    assert run_tick(db, centre, clock.now()).centre_alerted == 1
    r = _add(client, senior.user_id, first_h, end="2026-12-02")
    assert r.status_code == 409 and r.json()["error"] == "case_open"
    assert _state(client, staff_h, senior.user_id) == "CENTRE_ALERTED"
    assert db.scalars(select(Absence)).first() is None
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "absence.added")).first() is None


def test_a_refusal_leaves_the_case_to_run_on_to_the_centre(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    assert _add(client, senior.user_id, first_h, end=TODAY).status_code == 409
    clock.advance(minutes=60)
    assert run_tick(db, centre, clock.now()).centre_alerted == 1
    assert _case(db).centre_alerted_at == clock.now()


def test_an_absence_from_today_is_accepted_once_the_family_has_reached_them(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    case = _case(db)
    assert client.post(f"/api/escalations/{case.id}/family-reply", json={"reply": "reached_ok"},
                       headers=first_h).status_code == 200
    assert _add(client, senior.user_id, first_h, end=TODAY).status_code == 201


def test_an_absence_from_today_is_accepted_after_a_late_check_in(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    assert client.post("/api/me/checkin", json={"mood": "good"}, headers=senior_h).status_code == 201
    assert _add(client, senior.user_id, senior_h, end=TODAY).status_code == 201


def test_an_absence_from_today_is_accepted_after_staff_close_the_case(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    case = _case(db)
    assert client.post(f"/api/escalations/{case.id}/close", json={"outcome": "away_unannounced"},
                       headers=staff_h).status_code == 200
    assert _add(client, senior.user_id, staff_h, end="2026-12-04").status_code == 201


def test_an_absence_from_tomorrow_is_accepted_while_todays_case_is_open(client, db, clock):
    centre, staff, staff_h, senior, senior_h, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    assert _add(client, senior.user_id, first_h, start="2026-12-02", end="2026-12-03").status_code == 201
    case = _case(db)
    assert case.closed_at is None and case.family_notified_at is not None
    assert _state(client, staff_h, senior.user_id) == "FAMILY_ALERTED"
