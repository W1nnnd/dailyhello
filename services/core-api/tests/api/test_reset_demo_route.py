"""DEMO_MODE: the setting, start-up seeding and POST /api/internal/reset-demo (called by the nightly workflow)."""

import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import Settings
from app.main import create_app
from app.models import AuditEntry, Centre, Checkin, Message, Pledge, Senior, SeniorContact, User
from app.seed import reset_demo as reset_demo_module
from app.seed.demo import SENIORS
from app.seed.reset_demo import reset_demo
from tests.conftest import TEST_DATABASE_OWNER_URL, TEST_DATABASE_URL, TEST_SECRET
from tests.factories import auth_headers, make_centre, make_senior, make_staff

TOKEN = {"X-Service-Token": "test-token"}


@pytest.fixture
def demo_client(settings, clock, hawker, clean_db):
    app = create_app(settings.model_copy(update={"demo_mode": True}), clock=clock, hawker_client=hawker)
    with TestClient(app) as c:
        yield c
    app.state.engine.dispose()


def _demo_senior_names(session):
    return sorted(session.scalars(select(User.name).join(Senior, Senior.user_id == User.id)
                                  .join(Centre, Centre.id == User.centre_id).where(Centre.is_demo)))


def test_demo_mode_is_off_unless_set(monkeypatch):
    monkeypatch.delenv("DEMO_MODE", raising=False)
    s = Settings(database_url="x", database_owner_url="x", secret_key=TEST_SECRET, hawker_directory_url="x",
                 service_token="t")
    assert s.demo_mode is False
    monkeypatch.setenv("DEMO_MODE", "true")
    assert Settings(database_url="x", database_owner_url="x", secret_key=TEST_SECRET, hawker_directory_url="x",
                    service_token="t").demo_mode is True


def test_reset_route_needs_the_service_token(demo_client, owner_session):
    assert demo_client.post("/api/internal/reset-demo").status_code == 401
    assert demo_client.post("/api/internal/reset-demo", headers={"X-Service-Token": ""}).status_code == 401
    assert demo_client.post("/api/internal/reset-demo", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert owner_session.scalars(select(Centre).where(Centre.is_demo)).first() is None


def test_reset_route_is_404_when_demo_mode_is_off(client, owner_session):
    assert client.post("/api/internal/reset-demo", headers=TOKEN).status_code == 404
    assert client.post("/api/internal/reset-demo").status_code == 404
    assert owner_session.scalars(select(Centre).where(Centre.is_demo)).first() is None


def test_reset_route_rebuilds_only_the_demo_centre(demo_client, owner_session, db, clock):
    reset_demo(owner_session, clock.now())
    demo_staff = db.scalars(select(User).where(User.email == "staff@example.com")).one()
    db.add(Message(user_id=demo_staff.id, channel="in_app", body="Added before the reset", created_at=clock.now()))
    other = make_centre(db)
    other_senior, _ = make_senior(db, other)
    db.commit()

    r = demo_client.post("/api/internal/reset-demo", headers=TOKEN)
    assert r.status_code == 200 and r.json() == {"status": "reset"}

    db.expire_all()
    assert db.scalars(select(Message).where(Message.body == "Added before the reset")).first() is None
    assert _demo_senior_names(db) == sorted(spec.name for spec in SENIORS)
    assert db.get(Centre, other.id) is not None and db.get(Senior, other_senior.user_id) is not None
    assert len(list(db.scalars(select(Centre).where(Centre.is_demo)))) == 1


@pytest.mark.parametrize("via", ["module", "route"])
def test_reset_demo_removes_accounts_created_in_the_demo_centre(demo_client, owner_session, db, clock, via):
    """Accounts made at run time (a donor who registers, people demo staff add) carry no demo flag: the reset still
    removes them with their centre, by the module and by the route, and leaves every other centre alone."""
    other = make_centre(db)
    other_staff, _ = make_staff(db, other)
    other_staff.email = "other.staff@example.com"  # the factory's staffN@ addresses can collide with the demo logins
    other_senior, _ = make_senior(db, other)
    db.add(Message(user_id=other_staff.id, channel="in_app", body="keep me", created_at=clock.now()))
    db.add(AuditEntry(centre_id=other.id, actor_id=other_staff.id, action="senior.viewed", entity_type="senior",
                      entity_id=str(other_senior.user_id), at=clock.now()))
    db.commit()
    reset_demo(owner_session, clock.now())
    demo_id = db.scalars(select(Centre.id).where(Centre.is_demo)).one()
    staff_h = auth_headers(db.scalars(select(User).where(User.email == "staff@example.com")).one())

    # Through the API, as visitors and demo staff do: a donor registers and pledges; staff add a family member,
    # enrol a senior, link the two and record the senior's check-in.
    secret = "visitor-pass-1"
    r = demo_client.post("/api/auth/register-donor", json={"name": "Vera Visitor", "email": "visitor@example.org",
                                                            "password": secret, "centre_id": demo_id})
    assert r.status_code == 201, r.text
    donor_h = auth_headers(db.get(User, r.json()["id"]))
    r = demo_client.post("/api/pledges", json={"category": "adult_diapers", "qty": 2, "condition": "new",
                                               "drop_off_date": "2026-12-02"}, headers=donor_h)
    assert r.status_code == 201, r.text
    r = demo_client.post("/api/users", json={"role": "family", "name": "Nora New", "email": "nora@example.org",
                                             "password": secret}, headers=staff_h)
    assert r.status_code == 201, r.text
    family_id = r.json()["id"]
    r = demo_client.post("/api/seniors", json={"name": "Mr New", "phone": "+6591230000", "pin": "135790",
                                               "address": "Blk 1 New Road #01-01", "x": 26400, "y": 29800,
                                               "consent": True}, headers=staff_h)
    assert r.status_code == 201, r.text
    senior_id = r.json()["id"]
    assert demo_client.post(f"/api/seniors/{senior_id}/contacts", json={"family_id": family_id, "priority": 1},
                            headers=staff_h).status_code == 201
    assert demo_client.post(f"/api/seniors/{senior_id}/checkins", json={}, headers=staff_h).status_code == 201

    if via == "module":
        reset_demo(owner_session, clock.now())
    else:
        r = demo_client.post("/api/internal/reset-demo", headers=TOKEN)
        assert r.status_code == 200 and r.json() == {"status": "reset"}

    db.expire_all()
    assert db.scalars(select(User).where(User.email.in_(["visitor@example.org", "nora@example.org"]))).all() == []
    assert db.scalars(select(User).where(User.phone == "+6591230000")).first() is None
    assert db.get(Centre, demo_id) is None  # the old demo centre went with everything in it
    assert _demo_senior_names(db) == sorted(spec.name for spec in SENIORS)
    new_demo = db.scalars(select(Centre).where(Centre.is_demo)).one()
    assert db.scalars(select(User).where(User.centre_id == new_demo.id, ~User.is_demo)).all() == []
    assert db.scalars(select(Pledge).where(Pledge.category == "adult_diapers", Pledge.qty == 2)).all() == []
    assert db.scalars(select(SeniorContact).where(SeniorContact.family_id == family_id)).all() == []
    assert db.scalars(select(Checkin).where(Checkin.senior_id == senior_id)).all() == []
    # Another centre's rows are untouched.
    assert db.get(Centre, other.id) is not None and db.get(User, other_staff.id) is not None
    assert db.get(Senior, other_senior.user_id) is not None
    assert db.scalars(select(Message).where(Message.user_id == other_staff.id)).one().body == "keep me"
    assert len(db.scalars(select(AuditEntry).where(AuditEntry.centre_id == other.id)).all()) == 1
    # And the reset still works the next night.
    reset_demo(owner_session, clock.now())


def _startup_env(monkeypatch, demo_mode):
    for key, value in {"DATABASE_URL": TEST_DATABASE_URL, "DATABASE_OWNER_URL": TEST_DATABASE_OWNER_URL,
                       "SECRET_KEY": TEST_SECRET, "HAWKER_DIRECTORY_URL": "http://hawker-directory.test",
                       "SERVICE_TOKEN": "test-token", "DEMO_MODE": demo_mode}.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setattr(sys, "argv", ["reset_demo", "--if-missing", "--if-demo-mode"])


def test_start_up_does_not_seed_when_demo_mode_is_off(monkeypatch, owner_session):
    _startup_env(monkeypatch, "false")
    reset_demo_module.main()
    assert owner_session.scalars(select(Centre).where(Centre.is_demo)).first() is None


def test_start_up_seeds_once_when_demo_mode_is_on(monkeypatch, owner_session):
    _startup_env(monkeypatch, "true")
    reset_demo_module.main()
    first = owner_session.scalars(select(Centre.id).where(Centre.is_demo)).one()
    reset_demo_module.main()  # --if-missing: a restart leaves the demo centre as it is
    assert owner_session.scalars(select(Centre.id).where(Centre.is_demo)).all() == [first]
