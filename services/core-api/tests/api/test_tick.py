from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Absence, Centre, AuditEntry, Escalation, Message, SeniorContact
from app.services.checkins import run_tick
from app.sgt import sgt_day
from tests.factories import make_centre, make_family, make_senior, make_staff

NOTICE = "DailyHello: {} has not checked in today. Please reply in the app once you have reached them."
WITH_FAMILY = "{} has not checked in today and their family has not confirmed they are safe. Please follow up."
NO_FAMILY = "{} has not checked in today and has no family contact. Please follow up."


def link(db, senior, family, priority):
    db.add(SeniorContact(senior_id=senior.user_id, family_id=family.id, priority=priority))
    db.commit()


def scene(db, family=True):
    """A centre with a staff user, a senior (window 07:00-10:00 SGT) and two family contacts."""
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    senior, senior_h = make_senior(db, centre, name="Mdm Tan")
    first, first_h = make_family(db, centre, "First Contact")
    second, _ = make_family(db, centre, "Second Contact")
    if family:
        link(db, senior, second, 2)
        link(db, senior, first, 1)
    return centre, staff, staff_h, senior, senior_h, first, first_h, second


def messages(db, user, channel=None):
    q = select(Message).where(Message.user_id == user.id).order_by(Message.id)
    if channel:
        q = q.where(Message.channel == channel)
    return list(db.scalars(q))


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
    assert ok.status_code == 200 and ok.json() == {"family_notified": 1, "centre_alerted": 0}
    assert client.post("/api/internal/tick", headers={"X-Service-Token": "test-token"}).json() == {
        "family_notified": 0, "centre_alerted": 0}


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
