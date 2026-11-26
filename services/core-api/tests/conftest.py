import os
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.clock import FixedClock
from app.config import Settings
from app.main import create_app
from app.models import Base

TEST_DATABASE_URL = os.environ["TEST_DATABASE_URL"]
TEST_DATABASE_OWNER_URL = os.environ["TEST_DATABASE_OWNER_URL"]
TEST_SECRET = "test-secret-at-least-32-bytes-long"


def alembic_config() -> Config:
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_OWNER_URL)
    return cfg


@pytest.fixture(scope="session")
def owner_engine():
    command.upgrade(alembic_config(), "head")
    engine = create_engine(TEST_DATABASE_OWNER_URL)
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def app_engine(owner_engine):
    engine = create_engine(TEST_DATABASE_URL)
    yield engine
    engine.dispose()


@pytest.fixture
def clean_db(owner_engine):
    yield
    # Until the first model exists there is nothing to truncate.
    if not Base.metadata.sorted_tables:
        return
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    with owner_engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))


@pytest.fixture
def clock():
    return FixedClock(datetime(2026, 12, 1, 2, 0, tzinfo=UTC))


@pytest.fixture
def settings():
    return Settings(
        database_url=TEST_DATABASE_URL,
        database_owner_url=TEST_DATABASE_OWNER_URL,
        secret_key=TEST_SECRET,
        hawker_directory_url="http://hawker-directory.test",
        service_token="test-token",
    )


@pytest.fixture
def owner_session(owner_engine, clean_db):
    """A session as the database owner, for seed and reset code that the runtime role may not run."""
    session = Session(owner_engine, expire_on_commit=False)
    yield session
    session.close()


@pytest.fixture
def db(app_engine, clean_db):
    session = Session(app_engine, expire_on_commit=False)
    yield session
    session.close()


@pytest.fixture
def client(settings, clock, clean_db):
    app = create_app(settings, clock=clock)
    with TestClient(app) as c:
        yield c
    app.state.engine.dispose()
