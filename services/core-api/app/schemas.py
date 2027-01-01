"""Request and response models of the HTTP API."""

import re
from datetime import date, datetime, time
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from pydantic.functional_validators import AfterValidator, BeforeValidator

from app.domain.checkins import DayState

Role = Literal["staff", "volunteer", "senior", "family", "donor"]
DietFlag = Literal["soft", "less_oil_salt", "no_beef", "no_pork"]
Language = Literal["en", "zh"]  # what a person reads; the server writes their messages in it

_PHONE = re.compile(r"\+65\d{8}")


def _normalise_phone(v):
    if not isinstance(v, str):
        return v
    v = re.sub(r"\s+", "", v)
    if not _PHONE.fullmatch(v):
        raise ValueError("Phone must be +65 followed by 8 digits")
    return v


def _lower_email(v):
    return v.strip().lower() if isinstance(v, str) else v


def _strip_name(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("Name is required")
    return v


Phone = Annotated[str, BeforeValidator(_normalise_phone)]
Pin = Annotated[str, Field(pattern=r"^\d{6}$")]
Email = Annotated[EmailStr, BeforeValidator(_lower_email)]
Name = Annotated[str, Field(min_length=1, max_length=100), AfterValidator(_strip_name)]
Password = Annotated[str, Field(min_length=8, max_length=128)]


class UserOut(BaseModel):
    """What any signed-in person may learn about an account: never the email, phone or secret."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    role: Role
    centre_id: int
    language: Language


class UpdateMeIn(BaseModel):
    """What a signed-in person may change about their own account: the language they read."""

    language: Language


class CentreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class LoginIn(BaseModel):
    """Length limits only (the longest an email address or a password can be): anything longer is refused here,
    before the password is hashed for comparison."""

    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class SeniorLoginIn(BaseModel):
    phone: Phone
    pin: Pin


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserOut


class RegisterDonorIn(BaseModel):
    name: Name
    email: Email
    password: Password
    centre_id: int
    language: Language = "en"


class CreateUserIn(BaseModel):
    role: Literal["volunteer", "family"]
    name: Name
    email: Email
    password: Password
    language: Language = "en"


class _SeniorFields(BaseModel):
    address: str = Field(min_length=1, max_length=255)
    x: float = Field(ge=2000, le=50000)  # SVY21 metres, Singapore's range
    y: float = Field(ge=21000, le=51000)
    diet_flags: list[DietFlag] = []

    @field_validator("diet_flags")
    @classmethod
    def _unique_flags(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))


def _check_window(start: time, end: time) -> None:
    if start >= end:
        raise ValueError("The check-in window must end after it starts")


class CreateSeniorIn(_SeniorFields):
    name: Name
    phone: Phone
    pin: Pin
    checkin_start: time = time(7, 0)
    checkin_end: time = time(10, 0)
    consent: bool
    language: Language = "en"

    @model_validator(mode="after")
    def _window(self) -> Self:
        _check_window(self.checkin_start, self.checkin_end)
        return self


class UpdateSeniorIn(BaseModel):
    """Only the fields sent are changed; `staff_notes` and `care_note` may be sent as null to clear them."""

    checkin_start: time | None = None
    checkin_end: time | None = None
    diet_flags: list[DietFlag] | None = None
    address: str | None = Field(default=None, min_length=1, max_length=255)
    x: float | None = Field(default=None, ge=2000, le=50000)
    y: float | None = Field(default=None, ge=21000, le=51000)
    staff_notes: str | None = None
    care_note: str | None = None
    language: Language | None = None  # the senior's own account

    @model_validator(mode="after")
    def _no_nulls(self) -> Self:
        for field in self.model_fields_set - {"staff_notes", "care_note"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self

    @field_validator("diet_flags")
    @classmethod
    def _unique_flags(cls, v):
        return None if v is None else list(dict.fromkeys(v))


class ResetPinIn(BaseModel):
    pin: Pin


class ContactIn(BaseModel):
    family_id: int
    priority: Literal[1, 2]


class ContactOut(BaseModel):
    family_id: int
    family_name: str
    priority: int


class SeniorOut(BaseModel):
    """Staff view of a senior."""

    id: int
    name: str
    phone: str
    address: str
    x: float
    y: float
    checkin_start: time
    checkin_end: time
    diet_flags: list[str]
    weekly_meal_credit_cents: int
    consent_at: datetime
    staff_notes: str | None
    care_note: str | None


class SeniorListOut(BaseModel):
    """The unaudited staff register only exposes the fields shown in each row."""

    id: int
    name: str
    phone: str
    address: str
    checkin_start: time
    checkin_end: time
    diet_flags: list[str]
    contact_count: int


class SeniorDetailOut(SeniorOut):
    contacts: list[ContactOut]
    language: Language


class AuditOut(BaseModel):
    """One activity row for staff of the same centre. `actor_name` is None for the scheduled check; `subject` says in
    plain words whom or what the entry is about (None when that record no longer exists)."""

    id: int
    actor_id: int | None
    actor_name: str | None
    action: str
    entity_type: str
    entity_id: str
    subject: str | None
    detail: dict
    at: datetime


# --- check-ins, escalations, messages -------------------------------------------------------------------------

Mood = Literal["good", "okay", "not_good"]


class CheckinIn(BaseModel):
    mood: Mood | None = None


class CheckinOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    senior_id: int
    day: date
    at: datetime
    source: Literal["self", "staff", "volunteer"]
    mood: Mood | None


class CheckinDayOut(BaseModel):
    """One day of a senior's check-in history, on the staff record. Staff only: it carries the mood. Nothing here
    says who the senior is or which staff member or volunteer recorded it, only how it was recorded."""

    day: date
    state: DayState  # by the same rule as the board and the family view
    at: datetime | None  # when they checked in that day
    source: Literal["self", "staff", "volunteer"] | None
    mood: Mood | None


def _blank_to_none(v):
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


class AbsenceIn(BaseModel):
    """An away period. The date rules (not in the past, in order, not too long) are checked in the service."""

    start_day: date
    end_day: date
    reason: Annotated[Annotated[str, Field(max_length=255)] | None, BeforeValidator(_blank_to_none)] = None  # trimmed


class AbsenceOut(BaseModel):
    """One away period, as the senior, their family and staff all see it: no names, no one who recorded it."""

    id: int
    start_day: date
    end_day: date
    reason: str | None
    in_progress: bool  # it has started: removing it now ends it today


class FamilyReplyIn(BaseModel):
    reply: Literal["reached_ok", "not_reached"]


class CloseEscalationIn(BaseModel):
    outcome: str | None = None  # validated in the service so a missing value gives `outcome_required`
    note: str | None = Field(default=None, max_length=1000)


class EscalationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    senior_id: int
    day: date
    opened_at: datetime
    family_notified_at: datetime | None
    family_reply: Literal["reached_ok", "not_reached"] | None
    family_reply_at: datetime | None
    centre_alerted_at: datetime | None
    closed_at: datetime | None
    outcome: str | None
    note: str | None


class EscalationVisitOut(BaseModel):
    id: int
    volunteer_name: str | None
    status: str
    window_end: datetime | None
    completed_at: datetime | None
    seen_well: bool | None
    note: str | None


class EscalationDetailOut(BaseModel):
    """The follow-up panel: one case with who was asked, when, and the visits sent. Staff of the centre only."""

    id: int
    senior_id: int
    senior_name: str
    day: date
    opened_at: datetime
    family_contact_name: str | None  # the priority-1 contact, who receives the family notice
    family_notified_at: datetime | None
    family_reply: Literal["reached_ok", "not_reached"] | None
    family_reply_at: datetime | None
    centre_alerted_at: datetime | None
    closed_at: datetime | None
    outcome: str | None
    note: str | None
    visits: list[EscalationVisitOut]


class FamilyEscalationOut(BaseModel):
    """What a family member sees of an escalation: no staff note, no closer."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    senior_id: int
    day: date
    family_reply: Literal["reached_ok", "not_reached"] | None
    closed_at: datetime | None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    channel: Literal["sms", "in_app"]
    body: str
    created_at: datetime
    read_at: datetime | None


class OutboxOut(BaseModel):
    id: int
    recipient_name: str
    body: str
    created_at: datetime


class TickReportOut(BaseModel):
    family_notified: int
    centre_alerted: int
    pledges_voided: int
    failed: int  # seniors whose turn raised an error; they are tried again by the next tick


class FamilyDayOut(BaseModel):
    day: date
    state: str
    checked_in_at: datetime | None


class FamilySeniorOut(BaseModel):
    """The family view of one senior: first name-level facts only. No mood, notes, address, phone or contacts."""

    senior_id: int
    name: str
    days: list[FamilyDayOut]
    open_escalation_id: int | None  # today's open case with a recorded family notice, in Singapore time
    family_reply: Literal["reached_ok", "not_reached"] | None  # the reply to that question, if any


# --- volunteer tasks and the today board ---------------------------------------------------------------------------

class AssignIn(BaseModel):
    volunteer_id: int


class TaskDoneIn(BaseModel):
    seen_well: bool
    note: str | None = Field(default=None, max_length=1000)


class TaskFailedIn(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)  # checked in the service: `reason_required`


class VolunteerTaskOut(BaseModel):
    """What a volunteer sees of a task they hold: no mood, staff notes, phone, contacts or anyone else's data."""

    id: int
    kind: Literal["visit", "meal", "goods"]
    senior_name: str
    address: str | None
    window_start: datetime | None
    window_end: datetime | None
    items: list[str]
    meal: str | None
    care_note: str | None
    status: str


class StaffTaskOut(BaseModel):
    """A task as staff see it on the tasks page. Staff schema: never reused for volunteers."""

    id: int
    kind: Literal["visit", "meal", "goods"]
    senior_id: int | None
    senior_name: str
    address: str | None
    window_start: datetime | None
    window_end: datetime | None
    status: str
    volunteer_id: int | None
    volunteer_name: str | None
    what: str  # one line: the meal, the items, or "Home visit"
    escalation_id: int | None
    seen_well: bool | None
    note: str | None  # the volunteer's note, or their reason when the task failed
    completed_at: datetime | None
    overdue: bool


class StaffUserOut(BaseModel):
    id: int
    name: str
    email: str | None
    role: Role


MealKind = Literal["lunch", "dinner"]
# A hawker centre's or a dish's id in the directory. It becomes a segment of the directory's URL, so only letters,
# digits, "-" and "_" pass (every real id does; the longest is 78 characters).
DIRECTORY_ID_PATTERN = r"^[A-Za-z0-9_-]{1,128}$"


class MealIn(BaseModel):
    dish_id: str = Field(pattern=DIRECTORY_ID_PATTERN)
    meal: MealKind


class MealCentreOut(BaseModel):
    id: str
    name: str
    address: str
    distance_m: int


class MealOptionsOut(BaseModel):
    centres: list[MealCentreOut]
    credit_left_cents: int
    order_closes_at: datetime


class MealOrderOut(BaseModel):
    """The senior's own order: what they chose and when it comes. No volunteer or other person's details."""

    id: int
    day: date
    meal: MealKind
    centre_id: str
    centre_name: str
    stall_name: str
    stall_name_zh: str | None
    dish_id: str
    dish_name: str
    dish_name_zh: str | None
    price_cents: int
    tags: list[str]
    status: Literal["placed", "cancelled", "delivered", "failed"]
    window_start: datetime
    window_end: datetime


class StaffMealOut(BaseModel):
    """One order on the staff list, with who is delivering it."""

    id: int
    senior_id: int
    senior_name: str
    day: date
    meal: MealKind
    dish_name: str
    dish_name_zh: str | None
    stall_name: str
    stall_name_zh: str | None
    centre_name: str
    price_cents: int
    status: str
    task_id: int | None
    task_status: str | None
    volunteer_first_name: str | None


class FollowUpOut(BaseModel):
    """A staff call-back, as the today board shows it. Staff only."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    reason: Literal["mood_not_good", "volunteer_concern"]
    created_at: datetime
    done_at: datetime | None
    note: str | None  # what the senior said on the call, as staff wrote it
    detail: str | None  # volunteer_concern: what the volunteer found, in their words


class ConcernOut(BaseModel):
    """A volunteer's "No. I did not see them, or they were not well", still to be called about. Staff only.
    `at` is when it was raised, which may be on an earlier day."""

    id: int
    words: str | None
    volunteer_name: str | None
    at: datetime


class FollowUpDoneIn(BaseModel):
    note: Annotated[Annotated[str, Field(max_length=500)] | None, BeforeValidator(_blank_to_none)] = None  # trimmed


class TodayRow(BaseModel):
    senior_id: int
    name: str
    state: DayState
    checked_in_at: datetime | None
    escalation_id: int | None
    escalation_stage: Literal["family", "centre"] | None
    unclosed_earlier: int
    meals: list[dict]
    goods: list[dict]
    overdue_deliveries: int
    family_asked_at: datetime | None  # of the row's case
    centre_alerted_at: datetime | None
    follow_up: FollowUpOut | None  # the row's call-back: an open one of any day first, else one done today
    concerns: list[ConcernOut]  # every open volunteer_concern, oldest first, shown whatever the main line says


class TodayOut(BaseModel):
    rows: list[TodayRow]


class SeniorVisitOut(BaseModel):
    kind: str
    window_start: datetime | None
    window_end: datetime | None
    volunteer_first_name: str


class SeniorMealOut(BaseModel):
    id: int
    meal: MealKind
    dish_name: str
    dish_name_zh: str | None
    stall_name: str
    stall_name_zh: str | None
    window_start: datetime
    window_end: datetime
    status: str


class SeniorGoodsOut(BaseModel):
    category: str  # the code, so a page can name it in the reader's language
    category_name: str
    qty: int
    status: str
    delivery: Literal["deliver", "collect"]  # brought by a volunteer, or collected at the centre


class SeniorTodayOut(BaseModel):
    """The senior's own home screen data: no address, notes or anyone's details beyond a visitor's first name."""

    checked_in_at: datetime | None
    mood: Mood | None  # the senior's own answer this morning
    visits: list[SeniorVisitOut]
    meals: list[SeniorMealOut]
    goods: list[SeniorGoodsOut]


class DemoClockIn(BaseModel):
    set_to: datetime


class DemoClockOut(BaseModel):
    now: datetime
    offset_minutes: int
    is_demo: bool


PledgeCondition = Literal["new", "used"]
Delivery = Literal["deliver", "collect"]


class PledgeIn(BaseModel):
    category: str = Field(min_length=1, max_length=32)
    qty: int = Field(ge=1, le=10000)
    expiry_date: date | None = None
    condition: PledgeCondition
    drop_off_date: date


class PledgeOut(BaseModel):
    id: int
    category: str
    qty: int
    status: str
    expiry_date: date | None
    condition: str
    drop_off_date: date


class ItemCategoryOut(BaseModel):
    """A kind of goods the centre takes: reference data, the same for everyone."""

    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    monthly_limit: int
    is_food: bool
    is_appliance: bool


class DonorPledgeOut(BaseModel):
    """What a donor sees of their own pledge: counts only, never who received anything."""

    id: int
    category: str
    qty: int
    status: str
    received: int
    distributed: int
    remaining: int
    written_off: int


class ReceiveIn(BaseModel):
    qty: int  # checked in the service: `bad_quantity`


class WriteOffIn(BaseModel):
    qty: int
    reason: str | None = Field(default=None, max_length=500)  # checked in the service: `reason_required`


class StockLotOut(BaseModel):
    id: int
    category: str
    name: str
    qty_remaining: int
    expiry_date: date | None
    near_expiry: bool
    expired: bool
    received_at: datetime
    pledge_id: int


class StockTotalOut(BaseModel):
    category: str
    name: str
    qty_remaining: int
    qty_available: int  # not counting expired lots


class StockOut(BaseModel):
    lots: list[StockLotOut]
    totals: list[StockTotalOut]


class ItemOut(BaseModel):
    category: str
    name: str
    in_stock: bool
    allowance_left: int


class ItemRequestIn(BaseModel):
    category: str = Field(min_length=1, max_length=32)
    qty: int = Field(ge=1, le=100)
    delivery: Delivery


class ItemRequestOut(BaseModel):
    id: int
    category: str
    name: str
    qty: int
    delivery: str
    status: str
    created_at: datetime


class StaffItemRequestOut(ItemRequestOut):
    senior_id: int
    senior_name: str
    task_id: int | None
    task_status: str | None


class StaffPledgeOut(BaseModel):
    id: int
    donor_name: str
    category: str
    category_name: str
    qty: int
    expiry_date: date | None
    condition: str
    drop_off_date: date
    status: str
    received_qty: int | None
