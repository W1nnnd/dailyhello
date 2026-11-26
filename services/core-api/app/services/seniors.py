from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, Invalid, NotFound
from app.models import AuditEntry, Senior, SeniorContact, User
from app.schemas import (ContactIn, ContactOut, CreateSeniorIn, CreateUserIn, SeniorDetailOut, SeniorOut,
                         UpdateSeniorIn)
from app.security.access import get_senior_for_staff
from app.security.passwords import hash_password
from app.security.lockout import register_success


def senior_out(senior: Senior) -> SeniorOut:
    return SeniorOut(id=senior.user_id, name=senior.user.name, phone=senior.user.phone, address=senior.address,
                     x=senior.x, y=senior.y, checkin_start=senior.checkin_start, checkin_end=senior.checkin_end,
                     diet_flags=senior.diet_flags, weekly_meal_credit_cents=senior.weekly_meal_credit_cents,
                     consent_at=senior.consent_at, staff_notes=senior.staff_notes,
                     care_note=senior.care_note)


def _contacts(session: Session, senior_id: int) -> list[ContactOut]:
    rows = session.execute(
        select(SeniorContact.family_id, User.name, SeniorContact.priority)
        .join(User, User.id == SeniorContact.family_id)
        .where(SeniorContact.senior_id == senior_id).order_by(SeniorContact.priority)
    ).all()
    return [ContactOut(family_id=r[0], family_name=r[1], priority=r[2]) for r in rows]


def senior_detail_out(session: Session, senior: Senior) -> SeniorDetailOut:
    return SeniorDetailOut(**senior_out(senior).model_dump(), contacts=_contacts(session, senior.user_id))


def _commit_or_conflict(session: Session, code: str, message: str) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise Conflict(code, message) from exc


def create_user(session: Session, staff: User, data: CreateUserIn, now: datetime) -> User:
    if session.scalars(select(User.id).where(User.email == data.email)).first():
        raise Conflict("email_taken", "An account with this email already exists")
    user = User(centre_id=staff.centre_id, role=data.role, name=data.name, email=data.email,
                secret_hash=hash_password(data.password), created_at=now)
    session.add(user)
    session.flush()
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="user.created",
                 entity_type="user", entity_id=user.id, at=now, detail={"role": data.role})
    _commit_or_conflict(session, "email_taken", "An account with this email already exists")
    return user


def list_users(session: Session, staff: User, role: str) -> list[User]:
    """Volunteers or family members of the staff member's own centre, by name."""
    return list(session.scalars(select(User).where(User.centre_id == staff.centre_id, User.role == role)
                                .order_by(User.name, User.id)))


def create_senior(session: Session, staff: User, data: CreateSeniorIn, now: datetime) -> Senior:
    if not data.consent:
        raise Invalid("consent_required", "The senior's consent must be recorded before enrolment")
    if session.scalars(select(User.id).where(User.phone == data.phone)).first():
        raise Conflict("phone_taken", "An account with this phone number already exists")
    user = User(centre_id=staff.centre_id, role="senior", name=data.name, phone=data.phone,
                secret_hash=hash_password(data.pin), created_at=now)
    session.add(user)
    session.flush()
    senior = Senior(user_id=user.id, address=data.address, x=data.x, y=data.y, checkin_start=data.checkin_start,
                    checkin_end=data.checkin_end, diet_flags=data.diet_flags, consent_at=now,
                    consent_recorded_by=staff.id)
    session.add(senior)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.created",
                 entity_type="senior", entity_id=user.id, at=now)
    _commit_or_conflict(session, "phone_taken", "An account with this phone number already exists")
    senior.user = user
    return senior


def list_seniors(session: Session, staff: User) -> list[Senior]:
    return list(session.scalars(
        select(Senior).join(User, User.id == Senior.user_id)
        .where(User.centre_id == staff.centre_id).order_by(User.name, Senior.user_id)))


def view_senior(session: Session, staff: User, senior_id: int, now: datetime) -> Senior:
    senior = get_senior_for_staff(session, senior_id, staff)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.viewed",
                 entity_type="senior", entity_id=senior.user_id, at=now)
    session.commit()
    return senior


def update_senior(session: Session, staff: User, senior_id: int, data: UpdateSeniorIn, now: datetime) -> Senior:
    senior = get_senior_for_staff(session, senior_id, staff)
    changes = data.model_dump(exclude_unset=True)
    start = changes.get("checkin_start", senior.checkin_start)
    end = changes.get("checkin_end", senior.checkin_end)
    if start >= end:
        raise Invalid("invalid_window", "The check-in window must end after it starts")
    for field, value in changes.items():
        setattr(senior, field, value)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.updated",
                 entity_type="senior", entity_id=senior.user_id, at=now, detail={"fields": sorted(changes)})
    session.commit()
    return senior


def reset_pin(session: Session, staff: User, senior_id: int, pin: str, now: datetime) -> None:
    senior = get_senior_for_staff(session, senior_id, staff)
    senior.user.secret_hash = hash_password(pin)
    senior.user.locked_until = None
    register_success(senior.user)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.pin_reset",
                 entity_type="senior", entity_id=senior.user_id, at=now)
    session.commit()


def add_contact(session: Session, staff: User, senior_id: int, data: ContactIn, now: datetime) -> ContactOut:
    senior = get_senior_for_staff(session, senior_id, staff)
    family = session.get(User, data.family_id)
    if family is None or family.role != "family" or family.centre_id != staff.centre_id:
        raise NotFound("not_found", "Not found")
    session.add(SeniorContact(senior_id=senior.user_id, family_id=family.id, priority=data.priority))
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.contact_added",
                 entity_type="senior", entity_id=senior.user_id, at=now,
                 detail={"family_id": family.id, "priority": data.priority})
    _commit_or_conflict(session, "contact_conflict",
                        "This priority is taken, or this person is already a contact")
    return ContactOut(family_id=family.id, family_name=family.name, priority=data.priority)


def list_audit(session: Session, staff: User, limit: int) -> list[AuditEntry]:
    return list(session.scalars(select(AuditEntry).where(AuditEntry.centre_id == staff.centre_id)
                                .order_by(AuditEntry.id.desc()).limit(limit)))
