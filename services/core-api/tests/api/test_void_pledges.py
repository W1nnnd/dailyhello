"""A pledge still not received 14 days after its drop-off date is void; the centre's tick applies it."""

from datetime import date, timedelta

from sqlalchemy import select

from app.domain.donations import PLEDGE_VOID_DAYS, pledge_is_stale
from app.models import AuditEntry, Pledge
from app.services.checkins import run_tick
from tests.factories import make_centre, make_donor, make_staff

TODAY = date(2026, 12, 1)  # the `clock` fixture: 10:00 SGT on 1 Dec


def add_pledge(db, centre, donor, drop_off, status="pledged"):
    p = Pledge(centre_id=centre.id, donor_id=donor.id, category="rice", qty=3, expiry_date=date(2027, 6, 1),
               condition="new", drop_off_date=drop_off, status=status, created_at=TODAY.isoformat() + "T00:00:00Z")
    db.add(p)
    db.commit()
    return p


def status(db, pledge):
    db.expire_all()
    return db.get(Pledge, pledge.id).status


def test_the_rule_counts_from_the_drop_off_date():
    assert PLEDGE_VOID_DAYS == 14
    drop = date(2026, 11, 17)
    assert not pledge_is_stale(drop, drop + timedelta(days=13))
    assert pledge_is_stale(drop, drop + timedelta(days=14))
    assert pledge_is_stale(drop, drop + timedelta(days=40))


def test_unreceived_pledge_is_void_after_14_days(client, db, clock):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    donor, donor_h = make_donor(db, centre, "Grace Chua")
    stale = add_pledge(db, centre, donor, TODAY - timedelta(days=14))  # 14 days on: void today
    report = run_tick(db, centre, clock.now())
    assert report.pledges_voided == 1 and status(db, stale) == "void"
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "pledge.voided")).one()
    assert (entry.actor_id, entry.centre_id, entry.entity_type, entry.entity_id) == (None, centre.id, "pledge",
                                                                                      str(stale.id))
    logged = next(e for e in client.get("/api/audit", headers=staff_h).json() if e["action"] == "pledge.voided")
    assert logged["actor_name"] is None and logged["subject"] == "Rice (5 kg bag) × 3 from Grace Chua"
    # The donor sees it as void; staff can no longer receive it, and it is not "to receive".
    assert [p["status"] for p in client.get("/api/me/pledges", headers=donor_h).json()] == ["void"]
    r = client.post(f"/api/pledges/{stale.id}/receive", json={"qty": 3}, headers=staff_h)
    assert r.status_code == 409 and r.json()["error"] == "pledge_not_pending"
    assert client.get("/api/pledges?status=pledged", headers=staff_h).json() == []


def test_day_13_is_still_pledged_and_the_day_is_singapores(client, db, clock):
    centre = make_centre(db)
    donor, _ = make_donor(db, centre)
    young = add_pledge(db, centre, donor, TODAY - timedelta(days=13))
    assert run_tick(db, centre, clock.now()).pledges_voided == 0 and status(db, young) == "pledged"
    # 23:59 SGT is still the 13th day; 00:01 SGT the next morning (16:01 UTC) is the 14th.
    clock.advance(hours=13, minutes=59)
    assert run_tick(db, centre, clock.now()).pledges_voided == 0 and status(db, young) == "pledged"
    clock.advance(minutes=2)
    assert run_tick(db, centre, clock.now()).pledges_voided == 1 and status(db, young) == "void"


def test_a_received_pledge_is_untouched_and_a_second_tick_voids_nothing_more(client, db, clock):
    centre = make_centre(db)
    donor, _ = make_donor(db, centre)
    received = add_pledge(db, centre, donor, TODAY - timedelta(days=30), status="received")
    stale = add_pledge(db, centre, donor, TODAY - timedelta(days=20))
    assert run_tick(db, centre, clock.now()).pledges_voided == 1
    assert run_tick(db, centre, clock.now()).pledges_voided == 0
    assert (status(db, received), status(db, stale)) == ("received", "void")
    assert len(db.scalars(select(AuditEntry).where(AuditEntry.action == "pledge.voided")).all()) == 1


def test_another_centres_pledge_is_not_touched_by_this_centres_tick(client, db, clock):
    here, there = make_centre(db), make_centre(db)
    mine = add_pledge(db, here, make_donor(db, here)[0], TODAY - timedelta(days=15))
    theirs = add_pledge(db, there, make_donor(db, there, "Other Donor")[0], TODAY - timedelta(days=15))
    assert run_tick(db, here, clock.now()).pledges_voided == 1
    assert (status(db, mine), status(db, theirs)) == ("void", "pledged")


def test_the_scheduled_tick_reports_the_pledges_it_voided(client, db, clock):
    centre = make_centre(db)
    add_pledge(db, centre, make_donor(db, centre)[0], TODAY - timedelta(days=14))
    tick = {"X-Service-Token": "test-token"}
    assert client.post("/api/internal/tick", headers=tick).json() == {"family_notified": 0, "centre_alerted": 0,
                                                                     "pledges_voided": 1, "failed": 0}
    assert client.post("/api/internal/tick", headers=tick).json()["pledges_voided"] == 0
