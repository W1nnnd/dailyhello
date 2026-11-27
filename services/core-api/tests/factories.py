"""Test data builders. They write straight through the ORM so a test only arranges what it needs."""

from datetime import UTC, datetime
from itertools import count
from types import SimpleNamespace

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Centre, Escalation, Message, Senior, SeniorContact, User
from app.services.checkins import run_tick
from app.security.passwords import hash_password
from app.security.tokens import create_access_token

TEST_PASSWORD = "correct-horse-1"
TEST_PIN = "123456"
TEST_SECRET = "test-secret-at-least-32-bytes-long"
FACTORY_NOW = datetime(2026, 12, 1, 2, 0, tzinfo=UTC)  # same instant as the `clock` fixture
# Seniors are enrolled at 00:00 SGT on 1 Dec: before that day's check-in window, so 1 Dec is their first day to
# check in, and after every earlier day's window, so no earlier day counts as missed.
ENROLLED_AT = datetime(2026, 11, 30, 16, 0, tzinfo=UTC)
# Tokens made here last a year, so tests can move the clock forward without logging in again.
_TOKEN_SETTINGS = SimpleNamespace(secret_key=TEST_SECRET, token_ttl_hours=24 * 365)

_hashes: dict[str, str] = {}
_seq = count(1)


def _hash(secret: str) -> str:
    # argon2 is deliberately slow; hash each shared test secret once.
    if secret not in _hashes:
        _hashes[secret] = hash_password(secret)
    return _hashes[secret]


def auth_headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, FACTORY_NOW, _TOKEN_SETTINGS)}"}


def make_centre(db: Session, *, is_demo: bool = False) -> Centre:
    centre = Centre(name=f"Centre {next(_seq)}", is_demo=is_demo)
    db.add(centre)
    db.commit()
    return centre


def _make_user(db: Session, centre: Centre, role: str, name: str, **overrides) -> tuple[User, dict]:
    n = next(_seq)
    fields = dict(centre_id=centre.id, role=role, name=name, email=f"{role}{n}@example.com",
                  secret_hash=_hash(TEST_PASSWORD), created_at=FACTORY_NOW)
    user = User(**(fields | overrides))
    db.add(user)
    db.commit()
    return user, auth_headers(user)


def make_staff(db: Session, centre: Centre, name: str = "Sam Staff") -> tuple[User, dict]:
    return _make_user(db, centre, "staff", name)


def make_volunteer(db: Session, centre: Centre, name: str = "Vera Volunteer") -> tuple[User, dict]:
    return _make_user(db, centre, "volunteer", name)


def make_family(db: Session, centre: Centre, name: str = "Faye Family") -> tuple[User, dict]:
    return _make_user(db, centre, "family", name)


def make_donor(db: Session, centre: Centre, name: str = "Dan Donor") -> tuple[User, dict]:
    return _make_user(db, centre, "donor", name)


def make_senior(db: Session, centre: Centre, **overrides) -> tuple[Senior, dict]:
    """A senior with a login (`senior.user`). Overrides apply to the Senior; `name`, `phone` and `enrolled_at` (the
    account's `created_at`) go to the User."""
    n = next(_seq)
    user = User(centre_id=centre.id, role="senior", name=overrides.pop("name", f"Senior {n}"),
                phone=overrides.pop("phone", f"+65{90000000 + n}"), secret_hash=_hash(TEST_PIN),
                created_at=overrides.pop("enrolled_at", ENROLLED_AT))
    db.add(user)
    db.flush()
    fields = dict(user_id=user.id, address=f"Blk {n} Test Road #01-01", x=30000.0, y=30000.0,
                  consent_at=FACTORY_NOW)
    senior = Senior(**(fields | overrides))
    db.add(senior)
    db.commit()
    senior.user = user
    return senior, auth_headers(user)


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


def keys(obj):
    """Every dict key at any depth."""
    if isinstance(obj, dict):
        return set(obj) | {k for v in obj.values() for k in keys(v)}
    if isinstance(obj, list):
        return {k for v in obj for k in keys(v)}
    return set()


def open_escalation(db, centre, clock):
    run_tick(db, centre, clock.now())
    return db.scalars(select(Escalation)).one()
