from datetime import datetime, timedelta

from sqlalchemy import select

from app.models import AuditEntry, Centre, Checkin, Escalation, Message, User
from app.sgt import SGT
from app.security.tokens import create_access_token
from tests.factories import (TEST_PASSWORD, link, make_centre, make_family, make_senior, make_staff, messages,
                             scene)

TICK = {"X-Service-Token": "test-token"}


def iso(dt):
    return dt.isoformat()


def demo_scene(db):
    """A demo centre with staff, a senior (window 07:00-10:00 SGT) and one family contact."""
    centre = make_centre(db, is_demo=True)
    staff, staff_h = make_staff(db, centre)
    senior, senior_h = make_senior(db, centre, name="Mdm Tan")
    family, family_h = make_family(db, centre)
    link(db, senior, family, 1)
    return centre, staff, staff_h, senior, senior_h, family, family_h


def set_clock(client, headers, when):
    return client.post("/api/demo-clock", json={"set_to": iso(when)}, headers=headers)


def test_demo_clock_rejected_outside_demo_centre(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    r = set_clock(client, staff_h, clock.now() + timedelta(hours=1))
    assert r.status_code == 403 and r.json()["error"] == "not_demo_centre"
    assert client.delete("/api/demo-clock", headers=staff_h).status_code == 403
    db.expire_all()
    assert db.get(Centre, centre.id).demo_offset_minutes == 0


def test_only_staff_can_set_the_demo_clock(client, db, clock):
    centre, _, _, _, senior_h, _, family_h = demo_scene(db)
    for h in (senior_h, family_h):
        assert set_clock(client, h, clock.now()).status_code == 403
    assert client.post("/api/demo-clock", json={"set_to": iso(clock.now())}).status_code == 401


def test_moving_the_demo_clock_runs_the_tick_for_that_centre(client, db, clock):
    """Mr Lim's morning: the family notice and the centre alert appear the moment staff move the clock."""
    centre, staff, staff_h, senior, _, family, _ = demo_scene(db)
    clock.advance(hours=-2)  # real time is 08:00 SGT, inside the check-in window
    assert set_clock(client, staff_h, clock.now()).status_code == 200
    db.expire_all()
    assert db.scalars(select(Escalation)).all() == []

    r = set_clock(client, staff_h, clock.now() + timedelta(hours=2, minutes=1))  # 10:01 SGT
    assert r.status_code == 200 and r.json()["offset_minutes"] == 121 and r.json()["is_demo"] is True
    db.expire_all()
    escalation = db.scalars(select(Escalation)).one()
    assert escalation.family_notified_at - clock.now() == timedelta(hours=2, minutes=1)
    assert escalation.centre_alerted_at is None
    [sms] = messages(db, family, "sms")
    assert "Mdm Tan has not checked in today" in sms.body

    set_clock(client, staff_h, clock.now() + timedelta(hours=3, minutes=1))  # 11:01 SGT, no reply
    db.expire_all()
    escalation = db.scalars(select(Escalation)).one()
    assert escalation.centre_alerted_at - clock.now() == timedelta(hours=3, minutes=1)
    assert [m.body for m in messages(db, staff, "in_app")][-1].startswith("Mdm Tan has not checked in today")
    # Nothing is left for the scheduled tick, and it never sends a second notice.
    assert client.post("/api/internal/tick", headers=TICK).json() == {"family_notified": 0, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}
    assert len(messages(db, family, "sms")) == 1


def test_quick_times_work_whatever_the_seconds_of_the_real_clock(client, db, clock):
    """The offset is whole minutes. Staff press 10:00 at hh:mm:40 and 11:00 at hh:mm:05: the family is still asked
    at 10:00 and the centre still alerted at 11:00, and the board agrees at once."""
    centre, staff, staff_h, senior, _, family, _ = demo_scene(db)
    clock.advance(hours=-2, seconds=40)  # real time 08:00:40 SGT
    day = clock.now().date()

    def sgt(hour):
        return datetime(day.year, day.month, day.day, hour, 0, tzinfo=SGT)

    r = set_clock(client, staff_h, sgt(10))
    assert r.json()["offset_minutes"] == 120  # rounded up: the centre is never behind the time staff chose
    db.expire_all()
    escalation = db.scalars(select(Escalation)).one()
    assert escalation.family_notified_at == sgt(10)

    clock.advance(seconds=25)  # real time 08:01:05
    set_clock(client, staff_h, sgt(11))
    db.expire_all()
    assert db.scalars(select(Escalation)).one().centre_alerted_at == sgt(11)
    [row] = client.get("/api/today", headers=staff_h).json()["rows"]
    assert row["state"] == "CENTRE_ALERTED"


def test_a_failing_tick_after_the_clock_change_still_answers_200(client, db, clock, monkeypatch, caplog):
    centre, staff, staff_h, *_ = demo_scene(db)

    def broken(*_args, **_kwargs):
        raise RuntimeError("tick broke")

    monkeypatch.setattr("app.api.demo.run_tick", broken)
    r = set_clock(client, staff_h, clock.now() + timedelta(hours=1))
    assert r.status_code == 200 and r.json()["offset_minutes"] == 60
    assert client.delete("/api/demo-clock", headers=staff_h).status_code == 200
    assert "The tick after the demo clock change failed" in caplog.text
    db.expire_all()
    assert db.get(Centre, centre.id).demo_offset_minutes == 0  # the change itself was kept


def test_the_set_audit_row_carries_the_chosen_time_before_the_notices(client, db, clock):
    centre, staff, staff_h, *_ = demo_scene(db)
    clock.advance(hours=-2, seconds=40)  # real time 08:00:40 SGT
    ten = clock.now().replace(second=0) + timedelta(hours=2)  # 10:00:00 SGT
    set_clock(client, staff_h, ten)
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "demo_clock.set")).one()
    notified = db.scalars(select(AuditEntry).where(AuditEntry.action == "escalation.family_notified")).one()
    assert entry.at == ten and entry.at <= notified.at


def test_resetting_the_demo_clock_also_runs_the_tick(client, db, clock):
    centre, staff, staff_h, senior, _, family, _ = demo_scene(db)
    centre.demo_offset_minutes = -120  # 08:00 SGT on the demo clock; real time is 10:00
    db.commit()
    assert client.delete("/api/demo-clock", headers=staff_h).status_code == 200
    db.expire_all()
    assert db.scalars(select(Escalation)).one().family_notified_at == clock.now()


def test_moving_the_demo_clock_leaves_a_real_centre_alone(client, db, clock):
    _, _, staff_h, demo_senior, *_ = demo_scene(db)
    real_centre, real_staff, _, real_senior, _, real_family, _, _ = scene(db)
    clock.advance(hours=1)  # 11:00 SGT real time: the real centre's senior is past the window too
    set_clock(client, staff_h, clock.now())
    db.expire_all()
    escalation = db.scalars(select(Escalation)).one()  # only the demo centre's senior escalated
    assert escalation.senior_id == demo_senior.user_id
    assert messages(db, real_family) == [] and messages(db, real_staff) == []


def test_tick_uses_real_time_for_a_real_centre_beside_a_demo_one(client, db, clock):
    _, _, staff_h, demo_senior, *_ = demo_scene(db)
    scene(db)
    clock.advance(hours=-2)
    set_clock(client, staff_h, clock.now() + timedelta(hours=2))  # the demo centre ticks here
    assert client.post("/api/internal/tick", headers=TICK).json() == {"family_notified": 0, "centre_alerted": 0, "pledges_voided": 0, "failed": 0}
    db.expire_all()
    escalation = db.scalars(select(Escalation)).one()  # only the demo centre's senior escalated
    assert escalation.senior_id == demo_senior.user_id


def test_records_made_under_demo_clock_carry_demo_time(client, db, clock):
    centre, staff, staff_h, senior, senior_h, family, _ = demo_scene(db)
    demo_time = clock.now() + timedelta(hours=3)
    set_clock(client, staff_h, demo_time)
    now = demo_time  # the fixed clock does not move
    assert client.post("/api/me/checkin", json={"mood": "good"}, headers=senior_h).status_code == 201
    r = client.post("/api/users", json={"role": "volunteer", "name": "Vic", "email": "vic@example.com",
                                        "password": TEST_PASSWORD}, headers=staff_h)
    assert r.status_code == 201
    db.expire_all()
    assert db.scalars(select(Checkin)).one().at == now
    assert db.scalars(select(User).where(User.email == "vic@example.com")).one().created_at == now
    created = db.scalars(select(AuditEntry).where(AuditEntry.action == "user.created")).one()
    assert created.at == now
    assert client.get("/api/demo-clock", headers=staff_h).json()["now"].startswith(iso(now)[:16])


def test_non_demo_centre_ignores_offset(client, db, clock):
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    senior, senior_h = make_senior(db, centre)
    centre.demo_offset_minutes = 180  # a stale offset must not leak into a real centre
    db.commit()
    r = client.get("/api/demo-clock", headers=staff_h)
    assert r.status_code == 200
    body = r.json()
    assert body["is_demo"] is False and body["offset_minutes"] == 180
    assert body["now"].startswith(clock.now().isoformat()[:16])
    assert client.post("/api/me/checkin", json={"mood": "good"}, headers=senior_h).status_code == 201
    db.expire_all()
    assert db.scalars(select(Checkin)).one().at == clock.now()


def test_get_demo_clock_reports_not_demo_for_a_real_centre(client, db, clock):
    _, _, _, _, senior_h, *_ = scene(db)
    r = client.get("/api/demo-clock", headers=senior_h)
    assert r.status_code == 200
    assert r.json()["is_demo"] is False and r.json()["offset_minutes"] == 0
    assert client.get("/api/demo-clock").status_code == 401


def test_set_and_reset_are_audited_with_old_and_new_offset(client, db, clock):
    centre, staff, staff_h, *_ = demo_scene(db)
    set_clock(client, staff_h, clock.now() + timedelta(hours=1))
    set_clock(client, staff_h, clock.now() + timedelta(hours=3))
    r = client.delete("/api/demo-clock", headers=staff_h)
    assert r.status_code == 200 and r.json()["offset_minutes"] == 0
    rows = list(db.scalars(select(AuditEntry).where(AuditEntry.action.like("demo_clock.%")).order_by(AuditEntry.id)))
    assert [(a.action, a.detail, a.actor_id, a.centre_id) for a in rows] == [
        ("demo_clock.set", {"old_offset_minutes": 0, "new_offset_minutes": 60}, staff.id, centre.id),
        ("demo_clock.set", {"old_offset_minutes": 60, "new_offset_minutes": 180}, staff.id, centre.id),
        ("demo_clock.reset", {"old_offset_minutes": 180, "new_offset_minutes": 0}, staff.id, centre.id)]


def test_demo_time_must_be_aware_and_within_seven_days(client, db, clock):
    centre, _, staff_h, *_ = demo_scene(db)
    ok = set_clock(client, staff_h, clock.now() + timedelta(days=7))
    assert ok.status_code == 200
    for bad in (clock.now() + timedelta(days=7, minutes=1), clock.now() - timedelta(days=7, minutes=1)):
        r = set_clock(client, staff_h, bad)
        assert r.status_code == 422 and r.json()["error"] == "demo_time_out_of_range"
    r = client.post("/api/demo-clock", json={"set_to": "2026-12-01T10:00:00"}, headers=staff_h)
    assert r.status_code == 422 and r.json()["error"] == "demo_time_out_of_range"
    db.expire_all()
    assert db.get(Centre, centre.id).demo_offset_minutes == 7 * 24 * 60


def test_token_expiry_ignores_the_demo_offset(client, db, clock, settings):
    centre, staff, staff_h, *_ = demo_scene(db)
    set_clock(client, staff_h, clock.now() + timedelta(hours=3))
    token = create_access_token(staff.id, clock.now(), settings.model_copy(update={"token_ttl_hours": 8}))
    headers = {"Authorization": f"Bearer {token}"}
    clock.advance(hours=7)  # 10 hours on the demo clock, but only 7 real hours
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    clock.advance(hours=1, minutes=1)
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_lockout_ignores_the_demo_offset(client, db, clock):
    centre, staff, staff_h, *_ = demo_scene(db)
    set_clock(client, staff_h, clock.now() + timedelta(hours=3))
    for _ in range(5):
        assert client.post("/api/auth/login", json={"email": staff.email, "password": "wrong-password-1"}
                           ).status_code == 401
    good = {"email": staff.email, "password": TEST_PASSWORD}
    assert client.post("/api/auth/login", json=good).status_code == 423
    clock.advance(minutes=14)
    assert client.post("/api/auth/login", json=good).status_code == 423
    clock.advance(minutes=1)
    assert client.post("/api/auth/login", json=good).status_code == 200
