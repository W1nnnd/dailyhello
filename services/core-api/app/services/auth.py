from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, Invalid, Locked, Unauthorized
from app.i18n import Text, text
from app.models import Centre, User
from app.schemas import RegisterDonorIn
from app.security.lockout import is_locked, register_failure, register_success
from app.security.passwords import hash_password, verify_password

# Verified against when the account is unknown, so both failures take about the same time.
_DUMMY_HASH = hash_password("timing-equaliser")


def normalise_email(email: str) -> str:
    return email.strip().lower()


def register_donor(session: Session, data: RegisterDonorIn, now: datetime) -> User:
    if session.get(Centre, data.centre_id) is None:
        raise Invalid("centre_not_found", text("error.centre_not_found"))
    if session.scalars(select(User).where(User.email == data.email)).first():
        raise Conflict("email_taken", text("error.email_taken"))
    user = User(centre_id=data.centre_id, role="donor", name=data.name, email=data.email,
                secret_hash=hash_password(data.password), language=data.language, created_at=now)
    session.add(user)
    try:
        session.flush()
    except IntegrityError as exc:
        session.rollback()
        raise Conflict("email_taken", text("error.email_taken")) from exc
    record_audit(session, actor_id=user.id, centre_id=user.centre_id, action="user.registered",
                 entity_type="user", entity_id=user.id, at=now)
    session.commit()
    return user


def _authenticate(session: Session, user: User | None, secret: str, now: datetime, bad: Text) -> User:
    if user is None:
        verify_password(secret, _DUMMY_HASH)
        raise Unauthorized("invalid_credentials", bad)
    if is_locked(user, now):
        raise Locked("account_locked", text("error.account_locked"))
    if not verify_password(secret, user.secret_hash):
        register_failure(user, now)
        session.commit()  # keep the failure count even though the request fails
        raise Unauthorized("invalid_credentials", bad)
    register_success(user)
    session.commit()
    return user


def _locked_user(session: Session, column, value: str, role_is_senior: bool) -> User | None:
    # Locked and re-read, so parallel wrong secrets cannot overwrite each other's failure count.
    stmt = select(User).where(column == value, (User.role == "senior") == role_is_senior)
    return session.scalars(stmt.with_for_update().execution_options(populate_existing=True)).first()


def login_with_password(session: Session, email: str, password: str, now: datetime) -> User:
    user = _locked_user(session, User.email, normalise_email(email), role_is_senior=False)
    return _authenticate(session, user, password, now, text("error.wrong_password"))


def login_with_pin(session: Session, phone: str, pin: str, now: datetime) -> User:
    user = _locked_user(session, User.phone, phone, role_is_senior=True)
    return _authenticate(session, user, pin, now, text("error.wrong_pin"))


def set_language(session: Session, user: User, language: str) -> User:
    user.language = language
    session.commit()
    return user
