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
from app.errors import BadGateway, NotFound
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
    # item_categories is reference data seeded by migration 0005; the tests rely on it staying.
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables if t.name != "item_categories")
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
        demo_mode=False,  # explicit: the test container sets DEMO_MODE=true like the dev stack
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


_CENTRES = {
    "c1": ("Alpha Hawker Centre", "1 Alpha Road", 120), "c2": ("Beta Hawker Centre", "2 Beta Road", 350),
    "c3": ("Gamma Hawker Centre", "3 Gamma Road", 800), "c4": ("Far Hawker Centre", "4 Far Road", 5000),
}
_DISHES = {  # id: (centre, stall, name, price_cents, tags)
    "d-porridge": ("c1", "Ah Lim Stall", "Fish porridge", 450, ["soft"]),
    "d-rice": ("c1", "Ah Lim Stall", "Chicken rice", 500, []),
    "d-cheap": ("c1", "Ah Lim Stall", "Kopi and toast", 300, []),
    "d-big": ("c1", "Ah Lim Stall", "Banquet set", 3500, []),
    "d-noodle": ("c2", "Beta Noodles", "Fishball noodles", 400, ["less_oil_salt"]),
    "d-far": ("c4", "Far Stall", "Far away rice", 400, []),
    "d-beef": ("c1", "Ah Lim Stall", "Beef hor fun", 550, ["beef"]),
}


_ZH = {  # id: (stall, dish) in Chinese, as the real directory carries them
    "d-porridge": ("阿林摊", "鱼片粥"), "d-rice": ("阿林摊", "鸡饭"), "d-cheap": ("阿林摊", "咖啡配吐司"),
    "d-big": ("阿林摊", "宴席套餐"), "d-noodle": ("贝塔面档", "鱼圆面"), "d-far": ("远方摊", "远方饭"),
    "d-beef": ("阿林摊", "牛肉河粉"),
}


class FakeHawkerClient:
    """A small fixed directory. Records every call's arguments, so tests can see exactly what core-api sent."""

    def __init__(self):
        self.calls: list[dict] = []
        self.down = False
        self.closed: set[str] = set()  # centres closed today (cleaning): /nearest leaves them out

    def _enter(self, **call):
        self.calls.append(call)
        if self.down:
            raise BadGateway("hawker_directory_unavailable", "The hawker directory is not available")

    def _dish(self, dish_id):
        centre, stall, name, price, tags = _DISHES[dish_id]
        dish = {"id": dish_id, "name": name, "name_zh": _ZH[dish_id][1], "price_cents": price, "tags": tags}
        return dish, stall, centre

    def nearest(self, x, y, day, limit):
        self._enter(op="nearest", x=x, y=y, day=day, limit=limit)
        open_ids = [i for i in _CENTRES if i not in self.closed]
        ids = open_ids[:limit]
        return [{"id": i, "name": _CENTRES[i][0], "address": _CENTRES[i][1], "distance_m": _CENTRES[i][2]}
                for i in ids]

    def stalls(self, centre_id):
        self._enter(op="stalls", centre_id=centre_id)
        if centre_id not in _CENTRES:
            raise NotFound("not_found", "Not found")
        stalls: dict[str, list] = {}
        for dish_id, (centre, stall, *_rest) in _DISHES.items():
            if centre == centre_id:
                stalls.setdefault(stall, []).append(self._dish(dish_id)[0])
        zh = {stall: _ZH[i][0] for i, (_c, stall, *_r) in _DISHES.items()}
        return [{"id": f"{centre_id}-{n}", "name": n, "name_zh": zh[n], "dishes": d} for n, d in stalls.items()]

    def dish(self, dish_id):
        self._enter(op="dish", dish_id=dish_id)
        if dish_id not in _DISHES:
            raise NotFound("not_found", "Not found")
        dish, stall, centre = self._dish(dish_id)
        return {"dish": dish, "stall_name": stall, "stall_name_zh": _ZH[dish_id][0], "centre_id": centre,
                "centre_name": _CENTRES[centre][0]}


@pytest.fixture
def hawker():
    return FakeHawkerClient()


@pytest.fixture
def client(settings, clock, hawker, clean_db):
    app = create_app(settings, clock=clock, hawker_client=hawker)
    with TestClient(app) as c:
        yield c
    app.state.engine.dispose()
