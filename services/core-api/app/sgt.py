"""Singapore calendar helpers. The database stores UTC, but a senior's "day" is the Singapore date."""

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

SGT = ZoneInfo("Asia/Singapore")  # UTC+8, no daylight saving


def sgt_day(dt: datetime) -> date:
    """The Singapore calendar date of a timezone-aware moment."""
    return dt.astimezone(SGT).date()


def sgt_datetime(day: date, t: time) -> datetime:
    """The UTC moment at which the Singapore wall clock reads `t` on `day`."""
    return datetime.combine(day, t, tzinfo=SGT).astimezone(UTC)
