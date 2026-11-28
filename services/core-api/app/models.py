"""Database tables. Times are stored as timestamptz in UTC; all timestamps are set by services from the Clock."""

from datetime import date, datetime, time

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    Index,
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
        CheckConstraint("language IN ('en', 'zh')", name="ck_users_language"),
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
    language: Mapped[str] = mapped_column(String(8), default="en", server_default=text("'en'"))  # en or zh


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
    care_note: Mapped[str | None] = mapped_column(Text)  # the door or visit note a volunteer sees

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


class Checkin(Base):
    __tablename__ = "checkins"
    __table_args__ = (
        CheckConstraint("source IN ('self', 'staff', 'volunteer')", name="ck_checkins_source"),
        CheckConstraint("mood IS NULL OR mood IN ('good', 'okay', 'not_good')", name="ck_checkins_mood"),
        UniqueConstraint("senior_id", "day", name="uq_checkins_senior_day"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"))
    day: Mapped[date] = mapped_column(Date)  # Singapore calendar date
    at: Mapped[datetime]
    source: Mapped[str] = mapped_column(String(16))
    mood: Mapped[str | None] = mapped_column(String(16))
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class Absence(Base):
    __tablename__ = "absences"
    __table_args__ = (CheckConstraint("end_day >= start_day", name="ck_absences_range"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"))
    start_day: Mapped[date] = mapped_column(Date)
    end_day: Mapped[date] = mapped_column(Date)
    reason: Mapped[str | None] = mapped_column(String(255))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class Escalation(Base):
    __tablename__ = "escalations"
    __table_args__ = (
        CheckConstraint("family_reply IS NULL OR family_reply IN ('reached_ok', 'not_reached')",
                        name="ck_escalations_family_reply"),
        UniqueConstraint("senior_id", "day", name="uq_escalations_senior_day"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"))
    day: Mapped[date] = mapped_column(Date)
    opened_at: Mapped[datetime]
    family_notified_at: Mapped[datetime | None]
    family_reply: Mapped[str | None] = mapped_column(String(16))
    family_reply_at: Mapped[datetime | None]
    centre_alerted_at: Mapped[datetime | None]
    closed_at: Mapped[datetime | None]
    outcome: Mapped[str | None] = mapped_column(String(32))
    closed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(Text)


class FollowUp(Base):
    """A call-back staff owe a senior, from the day it was raised until it is marked called. Staff only: never
    assigned to a volunteer, never shown to others."""

    __tablename__ = "follow_ups"
    __table_args__ = (
        CheckConstraint("reason IN ('mood_not_good', 'volunteer_concern')", name="ck_follow_ups_reason"),
        # One mood call-back per senior and day. Every volunteer "No" is its own row, so none is ever dropped.
        Index("uq_follow_ups_mood_senior_day", "senior_id", "day", unique=True,
              postgresql_where=text("reason = 'mood_not_good'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"), index=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"))
    day: Mapped[date] = mapped_column(Date)  # the Singapore calendar date it was raised on
    reason: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime]
    done_at: Mapped[datetime | None]
    done_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(Text)
    detail: Mapped[str | None] = mapped_column(Text)  # volunteer_concern: what the volunteer found, in their words
    raised_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))  # volunteer_concern: that volunteer


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (CheckConstraint("channel IN ('sms', 'in_app')", name="ck_messages_channel"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    channel: Mapped[str] = mapped_column(String(8))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime]
    read_at: Mapped[datetime | None]


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("kind IN ('visit', 'meal', 'goods')", name="ck_tasks_kind"),
        CheckConstraint("status IN ('open', 'assigned', 'done', 'failed', 'cancelled')", name="ck_tasks_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"))
    kind: Mapped[str] = mapped_column(String(8))
    senior_id: Mapped[int | None] = mapped_column(ForeignKey("seniors.user_id"))
    escalation_id: Mapped[int | None] = mapped_column(ForeignKey("escalations.id"))
    meal_order_id: Mapped[int | None] = mapped_column(ForeignKey("meal_orders.id"))
    item_request_id: Mapped[int | None] = mapped_column(ForeignKey("item_requests.id"))
    window_start: Mapped[datetime | None]
    window_end: Mapped[datetime | None]
    volunteer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(16), server_default=text("'open'"))
    seen_well: Mapped[bool | None]
    note: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[datetime | None]


class MealOrder(Base):
    """A meal ordered from a hawker stall. The dish details are copied here: the directory is not our record."""

    __tablename__ = "meal_orders"
    __table_args__ = (
        CheckConstraint("meal IN ('lunch', 'dinner')", name="ck_meal_orders_meal"),
        CheckConstraint("status IN ('placed', 'cancelled', 'delivered', 'failed')", name="ck_meal_orders_status"),
        CheckConstraint("price_cents >= 0", name="ck_meal_orders_price"),
        # One live order per senior, day and meal; a cancelled one frees the slot.
        Index("uq_meal_orders_live", "senior_id", "day", "meal", unique=True, postgresql_where=text("status <> 'cancelled'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"), index=True)
    day: Mapped[date] = mapped_column(Date)  # Singapore calendar date
    meal: Mapped[str] = mapped_column(String(8))
    centre_id: Mapped[str] = mapped_column(String(128))  # the directory's id, not a centres row
    centre_name: Mapped[str] = mapped_column(String(160))
    stall_name: Mapped[str] = mapped_column(String(160))
    stall_name_zh: Mapped[str | None] = mapped_column(String(160))  # None: an order made before names were translated
    dish_id: Mapped[str] = mapped_column(String(128))
    dish_name: Mapped[str] = mapped_column(String(160))
    dish_name_zh: Mapped[str | None] = mapped_column(String(160))
    price_cents: Mapped[int]
    tags: Mapped[list[str]] = mapped_column(ARRAY(String), server_default=text("'{}'"))
    status: Mapped[str] = mapped_column(String(16), server_default=text("'placed'"))
    created_at: Mapped[datetime]
    cancelled_at: Mapped[datetime | None]


class ItemCategory(Base):
    """A kind of donated goods. Global: the same list for every centre."""

    __tablename__ = "item_categories"

    code: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    monthly_limit: Mapped[int]
    is_food: Mapped[bool] = mapped_column(server_default=text("false"))
    is_appliance: Mapped[bool] = mapped_column(server_default=text("false"))


class Pledge(Base):
    __tablename__ = "pledges"
    __table_args__ = (
        CheckConstraint("condition IN ('new', 'used')", name="ck_pledges_condition"),
        CheckConstraint("status IN ('pledged', 'received', 'void')", name="ck_pledges_status"),
        CheckConstraint("qty >= 1", name="ck_pledges_qty"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"), index=True)
    donor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    category: Mapped[str] = mapped_column(ForeignKey("item_categories.code"))
    qty: Mapped[int]
    expiry_date: Mapped[date | None] = mapped_column(Date)
    condition: Mapped[str] = mapped_column(String(8))
    drop_off_date: Mapped[date] = mapped_column(Date)  # Singapore calendar date
    status: Mapped[str] = mapped_column(String(16), server_default=text("'pledged'"))
    received_qty: Mapped[int | None]
    created_at: Mapped[datetime]
    received_at: Mapped[datetime | None]


class StockLot(Base):
    """One counted-in batch of a pledge. Stock is taken from lots, earliest expiry first."""

    __tablename__ = "stock_lots"
    __table_args__ = (
        CheckConstraint("qty_remaining >= 0", name="ck_stock_lots_remaining"),
        CheckConstraint("written_off_qty >= 0", name="ck_stock_lots_written_off"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"), index=True)
    category: Mapped[str] = mapped_column(ForeignKey("item_categories.code"))
    pledge_id: Mapped[int] = mapped_column(ForeignKey("pledges.id"), index=True)
    qty_received: Mapped[int]
    qty_remaining: Mapped[int]
    expiry_date: Mapped[date | None] = mapped_column(Date)
    received_at: Mapped[datetime]
    written_off_qty: Mapped[int] = mapped_column(server_default=text("0"))
    write_off_reason: Mapped[str | None] = mapped_column(Text)


class ItemRequest(Base):
    __tablename__ = "item_requests"
    __table_args__ = (
        CheckConstraint("delivery IN ('deliver', 'collect')", name="ck_item_requests_delivery"),
        CheckConstraint("status IN ('queued', 'allocated', 'delivered', 'collected', 'cancelled')",
                        name="ck_item_requests_status"),
        CheckConstraint("qty >= 1", name="ck_item_requests_qty"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    centre_id: Mapped[int] = mapped_column(ForeignKey("centres.id"), index=True)
    senior_id: Mapped[int] = mapped_column(ForeignKey("seniors.user_id"), index=True)
    category: Mapped[str] = mapped_column(ForeignKey("item_categories.code"))
    qty: Mapped[int]
    delivery: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime]
    allocated_at: Mapped[datetime | None]


class Allocation(Base):
    __tablename__ = "allocations"
    __table_args__ = (CheckConstraint("qty >= 1", name="ck_allocations_qty"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("item_requests.id"), index=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("stock_lots.id"), index=True)
    qty: Mapped[int]
