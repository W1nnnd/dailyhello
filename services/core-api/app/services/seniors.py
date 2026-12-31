from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.errors import Conflict, Invalid, NotFound
from app.i18n import Lang, Text, render, text
from app.models import (AuditEntry, Centre, Checkin, Escalation, FollowUp, ItemRequest, MealOrder,
                        Pledge, Senior, SeniorContact, StockLot, Task, User)
from app.schemas import (AuditOut, ContactIn, ContactOut, CreateSeniorIn, CreateUserIn, SeniorDetailOut, SeniorListOut,
                         SeniorOut, UpdateSeniorIn)
from app.security.access import get_senior_for_staff
from app.security.passwords import hash_password
from app.security.lockout import register_success
from app.services.donations import category_label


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
    return SeniorDetailOut(**senior_out(senior).model_dump(), contacts=_contacts(session, senior.user_id),
                           language=senior.user.language)


def _commit_or_conflict(session: Session, code: str, message: Text) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise Conflict(code, message) from exc


def create_user(session: Session, staff: User, data: CreateUserIn, now: datetime) -> User:
    if session.scalars(select(User.id).where(User.email == data.email)).first():
        raise Conflict("email_taken", text("error.email_taken"))
    user = User(centre_id=staff.centre_id, role=data.role, name=data.name, email=data.email,
                secret_hash=hash_password(data.password), language=data.language, created_at=now)
    session.add(user)
    session.flush()
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="user.created",
                 entity_type="user", entity_id=user.id, at=now, detail={"role": data.role})
    _commit_or_conflict(session, "email_taken", text("error.email_taken"))
    return user


def list_users(session: Session, staff: User, role: str) -> list[User]:
    """Volunteers or family members of the staff member's own centre, by name."""
    return list(session.scalars(select(User).where(User.centre_id == staff.centre_id, User.role == role)
                                .order_by(User.name, User.id)))


def create_senior(session: Session, staff: User, data: CreateSeniorIn, now: datetime) -> Senior:
    if not data.consent:
        raise Invalid("consent_required", text("error.consent_required"))
    if session.scalars(select(User.id).where(User.phone == data.phone)).first():
        raise Conflict("phone_taken", text("error.phone_taken"))
    user = User(centre_id=staff.centre_id, role="senior", name=data.name, phone=data.phone,
                secret_hash=hash_password(data.pin), language=data.language, created_at=now)
    session.add(user)
    session.flush()
    senior = Senior(user_id=user.id, address=data.address, x=data.x, y=data.y, checkin_start=data.checkin_start,
                    checkin_end=data.checkin_end, diet_flags=data.diet_flags, consent_at=now,
                    consent_recorded_by=staff.id)
    session.add(senior)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.created",
                 entity_type="senior", entity_id=user.id, at=now)
    _commit_or_conflict(session, "phone_taken", text("error.phone_taken"))
    senior.user = user
    return senior


def senior_list(session: Session, staff: User) -> list[SeniorListOut]:
    # Keep private record fields out of the register query, including both kinds of free-text notes.
    contacts = select(func.count(SeniorContact.id)).where(SeniorContact.senior_id == Senior.user_id)
    rows = session.execute(
        select(Senior.user_id.label("id"), User.name, User.phone, Senior.address, Senior.checkin_start,
               Senior.checkin_end, Senior.diet_flags, contacts.scalar_subquery().label("contact_count"))
        .select_from(Senior).join(User, User.id == Senior.user_id)
        .where(User.centre_id == staff.centre_id).order_by(User.name, Senior.user_id)
    ).mappings()
    return [SeniorListOut.model_validate(row) for row in rows]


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
        raise Invalid("invalid_window", text("error.invalid_window"))
    for field, value in changes.items():
        setattr(senior.user if field == "language" else senior, field, value)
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
        raise NotFound("not_found", text("error.not_found"))
    session.add(SeniorContact(senior_id=senior.user_id, family_id=family.id, priority=data.priority))
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="senior.contact_added",
                 entity_type="senior", entity_id=senior.user_id, at=now,
                 detail={"family_id": family.id, "priority": data.priority})
    _commit_or_conflict(session, "contact_conflict", text("error.contact_conflict"))
    return ContactOut(family_id=family.id, family_name=family.name, priority=data.priority)


def _name(session: Session, user_id: int | None) -> str | None:
    user = session.get(User, user_id) if user_id is not None else None
    return user.name if user else None


def _subject(session: Session, entry: AuditEntry, lang: Lang) -> str | None:
    """Whom or what an entry is about, in words staff read: a person's name, goods and their count, the centre."""
    try:
        key = int(entry.entity_id)
    except ValueError:
        return None
    kind = entry.entity_type
    if kind in ("senior", "user"):
        return _name(session, key)
    if kind in ("escalation", "checkin", "meal_order", "follow_up"):
        row = session.get({"escalation": Escalation, "checkin": Checkin, "meal_order": MealOrder,
                           "follow_up": FollowUp}[kind], key)
        return _name(session, row.senior_id) if row else None
    if kind == "task":
        task = session.get(Task, key)
        return _name(session, task.senior_id) if task else None
    if kind == "item_request":
        request = session.get(ItemRequest, key)
        if request is None:
            return None
        return render(text("subject.item_request", category=category_label(session, request.category, lang),
                           qty=request.qty, name=_name(session, request.senior_id)), lang)
    if kind == "pledge":
        pledge = session.get(Pledge, key)
        if pledge is None:
            return None
        return render(text("subject.pledge", category=category_label(session, pledge.category, lang), qty=pledge.qty,
                           name=_name(session, pledge.donor_id)), lang)
    if kind == "stock_lot":
        lot = session.get(StockLot, key)
        return category_label(session, lot.category, lang) if lot else None
    if kind == "centre":
        centre = session.get(Centre, key)
        return centre.name if centre else None
    return None


def list_audit(session: Session, staff: User, limit: int, lang: Lang) -> list[AuditOut]:
    """This centre's entries, newest first. Every name looked up here belongs to a record of the same centre."""
    entries = session.scalars(select(AuditEntry).where(AuditEntry.centre_id == staff.centre_id)
                              .order_by(AuditEntry.id.desc()).limit(limit))
    return [AuditOut(id=e.id, actor_id=e.actor_id, actor_name=_name(session, e.actor_id), action=e.action,
                     entity_type=e.entity_type, entity_id=e.entity_id, subject=_subject(session, e, lang),
                     detail=e.detail, at=e.at) for e in entries]
