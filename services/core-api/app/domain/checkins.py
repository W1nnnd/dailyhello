"""Pure check-in and escalation rules. No database access.

States are derived from time and the snapshot, so the board is right even
before the 10-minute tick has sent anything.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from enum import StrEnum
from typing import Literal

from app.errors import Invalid

FAMILY_GRACE = timedelta(minutes=60)
MAX_AWAY_DAYS = 60  # the longest away period, first and last day included
SETTLE_DAYS_BACK = 3  # how many days before today the tick looks back for a missed check-in it never reached

Outcome = Literal[
    "ok_forgot",
    "volunteer_seen_well",
    "unwell_referred",
    "away_unannounced",
    "unreachable_emergency",
    "family_confirmed_ok",
    "late_checkin",
]


class DayState(StrEnum):
    NOT_YET = "NOT_YET"
    WAITING = "WAITING"
    CHECKED_IN = "CHECKED_IN"
    AWAY = "AWAY"
    FAMILY_ALERTED = "FAMILY_ALERTED"
    CENTRE_ALERTED = "CENTRE_ALERTED"
    CLOSED = "CLOSED"


class TickAction(StrEnum):
    OPEN_NOTIFY_FAMILY = "OPEN_NOTIFY_FAMILY"
    OPEN_ALERT_CENTRE = "OPEN_ALERT_CENTRE"
    ALERT_CENTRE = "ALERT_CENTRE"


@dataclass(frozen=True)
class DaySnapshot:
    window_start: datetime
    window_end: datetime
    checked_in_at: datetime | None
    away: bool
    has_family: bool
    family_notified_at: datetime | None
    family_reply: Literal["reached_ok", "not_reached"] | None
    family_reply_at: datetime | None
    closed_at: datetime | None
    centre_alerted_at: datetime | None
    enrolled_at: datetime  # when the senior's account was created


def _centre_condition(s: DaySnapshot, now: datetime) -> bool:
    if not s.has_family or s.family_reply == "not_reached":
        return True
    return now >= (s.family_notified_at or s.window_end) + FAMILY_GRACE


def day_state(s: DaySnapshot, now: datetime) -> DayState:
    if s.checked_in_at is not None:
        return DayState.CHECKED_IN
    if s.away:
        return DayState.AWAY
    if s.enrolled_at >= s.window_end:  # enrolled after this day's window: there was nothing to miss
        return DayState.NOT_YET
    if now < s.window_start:
        return DayState.NOT_YET
    if now < s.window_end:
        return DayState.WAITING
    if s.closed_at is not None or s.family_reply == "reached_ok":
        return DayState.CLOSED
    if _centre_condition(s, now):
        return DayState.CENTRE_ALERTED
    return DayState.FAMILY_ALERTED


def tick_actions(s: DaySnapshot, now: datetime) -> list[TickAction]:
    if day_state(s, now) not in (DayState.FAMILY_ALERTED, DayState.CENTRE_ALERTED):
        return []
    if s.has_family and s.family_notified_at is None:
        return [TickAction.OPEN_NOTIFY_FAMILY]
    if not s.has_family:
        return [TickAction.OPEN_ALERT_CENTRE] if s.centre_alerted_at is None else []
    if s.centre_alerted_at is None and (
        s.family_reply == "not_reached" or now >= s.family_notified_at + FAMILY_GRACE
    ):
        return [TickAction.ALERT_CENTRE]
    return []


def earlier_day_missed(*, checked_in: bool, away: bool, has_case: bool, enrolled_at: datetime,
                       window_end: datetime) -> bool:
    """A day before today that still needs its case: no check-in, not away, no case yet, and the senior was enrolled
    before that day's window ended. The tick opens the case and alerts the centre: a family question a day late is
    stale."""
    return not (checked_in or away or has_case) and enrolled_at < window_end


def validate_absence(start_day: date, end_day: date, today: date) -> None:
    """An away period starts today or later, ends on or after its first day, and lasts at most MAX_AWAY_DAYS."""
    if start_day < today:
        raise Invalid("start_in_past", "The first day cannot be in the past")
    if end_day < start_day:
        raise Invalid("bad_range", "The last day must be on or after the first day")
    if (end_day - start_day).days + 1 > MAX_AWAY_DAYS:
        raise Invalid("too_long", f"Choose {MAX_AWAY_DAYS} days or fewer")
