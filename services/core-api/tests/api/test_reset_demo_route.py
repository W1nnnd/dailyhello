"""DEMO_MODE: the setting, start-up seeding and POST /api/internal/reset-demo (called by the nightly workflow)."""

import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import Settings
from app.main import create_app
from app.models import Centre, Message, Senior, User
from app.seed import reset_demo as reset_demo_module
from app.seed.demo import SENIORS
from app.seed.reset_demo import reset_demo
from tests.conftest import TEST_DATABASE_OWNER_URL, TEST_DATABASE_URL, TEST_SECRET
from tests.factories import make_centre, make_senior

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
