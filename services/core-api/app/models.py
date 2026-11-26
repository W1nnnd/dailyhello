"""Database tables. Times are stored as timestamptz in UTC; all timestamps are set by services from the Clock."""

from datetime import datetime, time

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    type_annotation_map = {datetime: DateTime(timezone=True), dict: JSONB}


class Centre(Base):
    __tablename__ = "centres"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    is_demo: Mapped[bool] = mapped_column(server_default=text("false"))
    demo_offset_minutes: Mapped[int] = mapped_column(server_default=text("0"))


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('staff', 'volunteer', 'senior', 'family', 'donor')", name="ck_users_role"),
        CheckConstraint("role <> 'senior' OR phone IS NOT NULL", name="ck_users_senior_has_phone"),
        CheckConstraint("role = 'senior' OR email IS NOT NULL", name="ck_users_others_have_email"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"))
    role: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(12), unique=True)  # +65 and 8 digits
    secret_hash: Mapped[str] = mapped_column(String(255))  # PIN for seniors, password for everyone else
    is_demo: Mapped[bool] = mapped_column(server_default=text("false"))
    failed_attempts: Mapped[int] = mapped_column(server_default=text("0"))
    locked_until: Mapped[datetime | None]
    created_at: Mapped[datetime]


class Senior(Base):
    __tablename__ = "seniors"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    address: Mapped[str] = mapped_column(String(255))
    x: Mapped[float]  # SVY21 metres
    y: Mapped[float]
    checkin_start: Mapped[time] = mapped_column(Time, server_default=text("'07:00'"))  # Singapore time
    checkin_end: Mapped[time] = mapped_column(Time, server_default=text("'10:00'"))
    diet_flags: Mapped[list[str]] = mapped_column(ARRAY(String), server_default=text("'{}'"))
    weekly_meal_credit_cents: Mapped[int] = mapped_column(server_default=text("3000"))
    consent_at: Mapped[datetime]
    consent_recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    staff_notes: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(foreign_keys=[user_id])


class SeniorContact(Base):
    __tablename__ = "senior_contacts"
    __table_args__ = (
        CheckConstraint("priority IN (1, 2)", name="ck_senior_contacts_priority"),
        UniqueConstraint("senior_id", "priority", name="uq_senior_contacts_senior_priority"),
        UniqueConstraint("senior_id", "family_id", name="uq_senior_contacts_senior_family"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"))
    family_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    priority: Mapped[int]


class AuditEntry(Base):
    __tablename__ = "audit_entries"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    centre_id: Mapped[int | None] = mapped_column(ForeignKey("centres.id"))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(64))
    entity_type: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[str] = mapped_column(String(64))
    detail: Mapped[dict] = mapped_column(server_default=text("'{}'::jsonb"))
    at: Mapped[datetime]
