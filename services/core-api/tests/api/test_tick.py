import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Absence, Centre, AuditEntry, Checkin, Escalation, Message, SeniorContact
from app.services import checkins as service
from app.services.checkins import run_tick
from app.sgt import sgt_day
from tests.factories import link, make_centre, make_family, make_senior, make_staff, messages, scene

EARLIER_DAY = "{} did not check in on {} and no one was alerted that day. Please follow up."
TICK = {"X-Service-Token": "test-token"}

NOTICE = "DailyHello: {} has not checked in today. Please reply in the app once you have reached them."
WITH_FAMILY = "{} has not checked in today and their family has not confirmed they are safe. Please follow up."
NO_FAMILY = "{} has not checked in today and has no family contact. Please follow up."


def test_tick_notifies_first_family_contact_by_sms_once(db, clock):
    centre, staff, _, senior, _, first, _, second = scene(db)
    clock.advance(minutes=1)  # 10:01 SGT, just after the window
    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted) == (1, 0)
    again = run_tick(db, centre, clock.now())
    assert (again.family_notified, again.centre_alerted) == (0, 0)

    sms = list(db.scalars(select(Message).where(Message.channel == "sms")))
    assert [(m.user_id, m.body) for m in sms] == [(first.id, NOTICE.format("Mdm Tan"))]
    assert [m.body for m in messages(db, first, "in_app")] == [NOTICE.format("Mdm Tan")]
    assert messages(db, second) == []
    escalation = db.scalars(select(Escalation)).one()
    assert escalation.family_notified_at == clock.now() and escalation.centre_alerted_at is None
    audit = list(db.scalars(select(AuditEntry).where(AuditEntry.entity_type == "escalation")))
    assert audit and all(a.actor_id is None and a.centre_id == centre.id for a in audit)
    assert {a.action for a in audit} == {"escalation.opened", "escalation.family_notified"}


def test_tick_before_the_window_ends_or_after_check_in_does_nothing(db, clock):
    centre, _, _, senior, _, _, _, _ = scene(db)
    assert run_tick(db, centre, clock.now() - timedelta(minutes=30)).family_notified == 0
    assert db.scalars(select(Escalation)).first() is None


def test_family_silence_hands_over_to_centre_after_60_minutes(db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    other_staff, _ = make_staff(db, centre, "Other Staff")
    elsewhere, _ = make_staff(db, make_centre(db), "Far Staff")
    run_tick(db, centre, clock.now())  # 10:00, the window has just closed
    clock.advance(minutes=59)
    assert run_tick(db, centre, clock.now()).centre_alerted == 0
    clock.advance(minutes=1)  # 11:00, 60 minutes after the notice
    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted) == (0, 1)
    assert run_tick(db, centre, clock.now()).centre_alerted == 0
    for user in (staff, other_staff):
        assert [m.body for m in messages(db, user)] == [WITH_FAMILY.format("Mdm Tan")]
        assert messages(db, user)[0].channel == "in_app"
    assert messages(db, elsewhere) == []
    assert db.scalars(select(Escalation)).one().centre_alerted_at == clock.now()


def test_family_not_reached_hands_over_immediately(client, db, clock):
    centre, staff, _, senior, _, first, first_h, _ = scene(db)
    run_tick(db, centre, clock.now())
    escalation = db.scalars(select(Escalation)).one()
    r = client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "not_reached"}, headers=first_h)
    assert r.status_code == 200 and r.json()["family_reply"] == "not_reached" and r.json()["closed_at"] is None
    db.expire_all()
    escalation = db.get(Escalation, escalation.id)
    assert escalation.centre_alerted_at == clock.now() and escalation.family_reply_at == clock.now()
    assert [m.body for m in messages(db, staff)] == [WITH_FAMILY.format("Mdm Tan")]
    # The tick that follows must not alert the centre a second time.
    assert run_tick(db, centre, clock.now()).centre_alerted == 0
    assert len(messages(db, staff)) == 1


def test_senior_without_family_goes_straight_to_centre(db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db, family=False)
    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted) == (0, 1)
    assert run_tick(db, centre, clock.now()).centre_alerted == 0
    assert [m.body for m in messages(db, staff)] == [NO_FAMILY.format("Mdm Tan")]
    assert list(db.scalars(select(Message).where(Message.channel == "sms"))) == []


def test_away_senior_is_not_escalated(db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    day = sgt_day(clock.now())
    db.add(Absence(senior_id=senior.user_id, start_day=day, end_day=day, reason="Hospital"))
    db.commit()
    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted) == (0, 0)
    assert db.scalars(select(Escalation)).first() is None and db.scalars(select(Message)).first() is None


def test_tick_requires_service_token(client, db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    assert client.post("/api/internal/tick").status_code == 401
    assert client.post("/api/internal/tick", headers={"X-Service-Token": ""}).status_code == 401
    assert client.post("/api/internal/tick", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert db.scalars(select(Message)).first() is None
    ok = client.post("/api/internal/tick", headers={"X-Service-Token": "test-token"})
    assert ok.status_code == 200
    assert ok.json() == {"family_notified": 1, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}
    assert client.post("/api/internal/tick", headers={"X-Service-Token": "test-token"}).json() == {
        "family_notified": 0, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}


def test_empty_configured_token_fails_closed(settings, clock, clean_db):
    from fastapi.testclient import TestClient

    from app.main import create_app
    app = create_app(settings.model_copy(update={"service_token": ""}), clock=clock)
    with TestClient(app) as c:
        assert c.post("/api/internal/tick", headers={"X-Service-Token": ""}).status_code == 401
    app.state.engine.dispose()


def test_concurrent_ticks_send_one_notice(db, clock, app_engine):
    centre, _, _, senior, _, first, _, _ = scene(db)

    def tick():
        with Session(app_engine, expire_on_commit=False) as s:
            return run_tick(s, s.get(Centre, centre.id), clock.now())

    with ThreadPoolExecutor(4) as pool:
        reports = list(pool.map(lambda _: tick(), range(4)))
    assert sum(r.family_notified for r in reports) == 1
    assert len(list(db.scalars(select(Message).where(Message.channel == "sms")))) == 1
    assert len(list(db.scalars(select(Escalation)))) == 1


def test_late_checkin_racing_the_tick_never_leaves_a_case_open(db, clock, app_engine, monkeypatch):
    """The tick has opened the case (uncommitted) when the senior's check-in arrives on another connection."""
    import threading
    import time

    from app.models import Checkin, Senior
    from app.services import checkins as service

    centre, _, _, senior, _, first, _, _ = scene(db)
    real_notify = service.notify_family
    results = {}

    def check_in_meanwhile():
        with Session(app_engine, expire_on_commit=False) as s:
            seniors_row = s.get(Senior, senior.user_id)
            service.check_in(s, seniors_row, source="self", mood=None, actor=seniors_row.user, now=clock.now())
        results["done"] = True

    def notify_after_a_checkin_attempt(*args, **kwargs):
        worker = threading.Thread(target=check_in_meanwhile)
        worker.start()
        time.sleep(0.5)  # long enough for an unguarded check-in to commit first
        results["worker"] = worker
        return real_notify(*args, **kwargs)

    monkeypatch.setattr(service, "notify_family", notify_after_a_checkin_attempt)
    run_tick(db, centre, clock.now())
    results["worker"].join(10)
    assert results.get("done")

    db.expire_all()
    assert len(list(db.scalars(select(Checkin)))) == 1
    escalations = list(db.scalars(select(Escalation)))
    assert all(e.closed_at is not None and e.outcome == "late_checkin" for e in escalations)


# --- a senior enrolled after today's window (I2) ------------------------------------------------------------------

def test_a_senior_enrolled_after_todays_window_is_asked_from_the_next_day(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    family, family_h = make_family(db, centre)
    clock.advance(hours=4)  # 14:00 SGT on 1 Dec: the default 07:00-10:00 window is over
    r = client.post("/api/seniors", json={"name": "Mdm Late", "phone": "+6591230001", "pin": "135790",
                                          "address": "Blk 1 New Road #01-01", "x": 30000, "y": 30000,
                                          "consent": True}, headers=staff_h)
    assert r.status_code == 201, r.text
    senior_id = r.json()["id"]
    assert client.post(f"/api/seniors/{senior_id}/contacts", json={"family_id": family.id, "priority": 1},
                       headers=staff_h).status_code == 201

    def row():
        return next(x for x in client.get("/api/today", headers=staff_h).json()["rows"] if x["name"] == "Mdm Late")

    assert (row()["state"], row()["escalation_id"], row()["escalation_stage"]) == ("NOT_YET", None, None)
    assert client.post("/api/internal/tick", headers=TICK).json() == {
        "family_notified": 0, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}
    assert db.scalars(select(Escalation)).all() == [] and db.scalars(select(Message)).all() == []
    days = client.get("/api/family/seniors", headers=family_h).json()[0]["days"]
    assert [(d["day"], d["state"]) for d in days] == [("2026-12-01", "NOT_YET")]

    clock.advance(hours=20, minutes=1)  # 10:01 on 2 Dec: the first window she could have used has ended
    assert row()["state"] == "FAMILY_ALERTED"
    assert client.post("/api/internal/tick", headers=TICK).json() == {
        "family_notified": 1, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}
    assert [e.day for e in db.scalars(select(Escalation))] == [date(2026, 12, 2)]  # and nothing for 1 Dec
    days = client.get("/api/family/seniors", headers=family_h).json()[0]["days"]
    assert [(d["day"], d["state"]) for d in days] == [("2026-12-01", "NOT_YET"), ("2026-12-02", "FAMILY_ALERTED")]


# --- days the tick did not reach (I1) -----------------------------------------------------------------------------

def test_a_day_the_tick_missed_gets_its_case_the_next_morning(client, db, clock):
    centre, staff, staff_h, senior, _, first, _, _ = scene(db)  # Mdm Tan, with family; 10:00 SGT on 1 Dec
    checked, _ = make_senior(db, centre, name="Cara Checked")
    away, _ = make_senior(db, centre, name="Abe Away")
    db.add(Checkin(senior_id=checked.user_id, day=date(2026, 12, 1), at=clock.now(), source="self"))
    db.add(Absence(senior_id=away.user_id, start_day=date(2026, 12, 1), end_day=date(2026, 12, 1)))
    db.commit()
    clock.advance(hours=22, minutes=5)  # no tick ran on 1 Dec; the first one is at 08:05 on 2 Dec
    make_senior(db, centre, name="Ned New", enrolled_at=clock.now())  # enrolled on 2 Dec: 1 Dec was never his

    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted, report.failed) == (0, 1, 0)
    case = db.scalars(select(Escalation)).one()
    assert (case.senior_id, case.day) == (senior.user_id, date(2026, 12, 1))
    assert case.opened_at == clock.now() and case.centre_alerted_at == clock.now()
    assert case.family_notified_at is None and case.closed_at is None
    # The centre is told, with the day named; the family is not asked a day late.
    assert [m.body for m in messages(db, staff)] == [EARLIER_DAY.format("Mdm Tan", "Tue 1 Dec")]
    assert messages(db, first) == []
    audit = {a.action: a for a in db.scalars(select(AuditEntry).where(AuditEntry.entity_type == "escalation"))}
    assert set(audit) == {"escalation.opened", "escalation.centre_alerted"}
    assert all(a.actor_id is None and a.centre_id == centre.id and a.entity_id == str(case.id) for a in audit.values())
    assert audit["escalation.opened"].detail == {"senior_id": senior.user_id, "day": "2026-12-01"}
    assert audit["escalation.centre_alerted"].detail == {"day": "2026-12-01"}
    # On the board it is "Open from an earlier day", with the case for staff to act on.
    row = next(x for x in client.get("/api/today", headers=staff_h).json()["rows"] if x["name"] == "Mdm Tan")
    assert (row["state"], row["unclosed_earlier"], row["escalation_id"]) == ("WAITING", 1, case.id)

    # Running the tick again adds nothing.
    again = run_tick(db, centre, clock.now())
    assert (again.family_notified, again.centre_alerted, again.failed) == (0, 0, 0)
    assert len(db.scalars(select(Escalation)).all()) == 1 and len(messages(db, staff)) == 1

    # Today is then handled as always: at 10:01 her family is asked about 2 Dec (and so is Cara's and Abe's centre).
    clock.advance(hours=1, minutes=56)
    later = run_tick(db, centre, clock.now())
    assert later.family_notified == 1 and later.failed == 0
    assert sorted((e.senior_id, e.day) for e in db.scalars(select(Escalation)) if e.senior_id == senior.user_id) == [
        (senior.user_id, date(2026, 12, 1)), (senior.user_id, date(2026, 12, 2))]
    assert len(messages(db, first, "sms")) == 1


def test_the_tick_looks_back_three_days_and_no_further(db, clock):
    centre = make_centre(db)
    staff, _ = make_staff(db, centre)
    senior, _ = make_senior(db, centre, name="Mr Long", enrolled_at=clock.now() - timedelta(days=30))
    clock.advance(hours=-2)  # 08:00 SGT on 1 Dec: today's window is still open
    report = run_tick(db, centre, clock.now())
    assert (report.family_notified, report.centre_alerted) == (0, 3)
    assert [e.day for e in db.scalars(select(Escalation).order_by(Escalation.day))] == [
        date(2026, 11, 28), date(2026, 11, 29), date(2026, 11, 30)]
    assert [m.body for m in messages(db, staff)] == [
        EARLIER_DAY.format("Mr Long", day) for day in ("Sat 28 Nov", "Sun 29 Nov", "Mon 30 Nov")]
    assert run_tick(db, centre, clock.now()).centre_alerted == 0


def test_concurrent_ticks_settle_an_earlier_day_once(db, clock, app_engine):
    centre = make_centre(db)
    staff, _ = make_staff(db, centre)
    make_senior(db, centre, name="Mr Long", enrolled_at=clock.now() - timedelta(days=2))
    clock.advance(hours=-2)  # 08:00 SGT on 1 Dec

    def tick():
        with Session(app_engine, expire_on_commit=False) as s:
            return run_tick(s, s.get(Centre, centre.id), clock.now())

    with ThreadPoolExecutor(4) as pool:
        reports = list(pool.map(lambda _: tick(), range(4)))
    assert sum(r.centre_alerted for r in reports) == 1 and sum(r.failed for r in reports) == 0
    assert len(db.scalars(select(Escalation)).all()) == 1 and len(messages(db, staff)) == 1


def test_one_failing_senior_does_not_stop_the_seniors_after_it(db, clock, monkeypatch, caplog):
    centre = make_centre(db)
    staff, _ = make_staff(db, centre)
    ann, _ = make_senior(db, centre, name="Ann Broken")
    bob, _ = make_senior(db, centre, name="Bob Next")
    real = service.alert_centre

    def alert(session, escalation, senior, now):
        if senior.user_id == ann.user_id:
            # As a database error would read: its message carries the statement's values, here her name
            raise RuntimeError(f"could not insert message 'Ann Broken has not checked in today' for {senior.user.phone}")
        return real(session, escalation, senior, now)

    monkeypatch.setattr(service, "alert_centre", alert)
    with caplog.at_level(logging.INFO):
        report = run_tick(db, centre, clock.now())  # 10:00: both have missed, neither has family
    assert (report.centre_alerted, report.failed) == (1, 1)
    assert [e.senior_id for e in db.scalars(select(Escalation))] == [bob.user_id]  # Ann's half-made case is undone
    assert [m.body for m in messages(db, staff)] == [NO_FAMILY.format("Bob Next")]
    [record] = [r for r in caplog.records if r.name == "app.services.checkins"]
    assert record.levelno == logging.ERROR
    assert f"senior {ann.user_id} failed with RuntimeError" in record.getMessage()
    # The line names the senior by id and the error by its type. Nothing a production log keeps carries her name,
    # her phone or the error's own words (which can quote personal data).
    assert "Ann" not in caplog.text and ann.user.phone not in caplog.text and "could not insert" not in caplog.text

    monkeypatch.undo()
    report = run_tick(db, centre, clock.now())  # the next tick reaches her
    assert (report.centre_alerted, report.failed) == (1, 0)
    assert sorted(e.senior_id for e in db.scalars(select(Escalation))) == [ann.user_id, bob.user_id]
