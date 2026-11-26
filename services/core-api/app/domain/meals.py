"""Meal ordering rules. Pure functions: cutoffs, delivery windows, weeks and the credit check. All times are SGT."""

from datetime import date, datetime, time, timedelta

from app.errors import Invalid
from app.sgt import sgt_datetime

MEALS = ("lunch", "dinner")
_CUTOFF = {"lunch": time(10, 30), "dinner": time(15, 30)}
_WINDOW = {"lunch": (time(12, 0), time(13, 0)), "dinner": (time(18, 0), time(19, 0))}


def cutoff(day: date, meal: str) -> datetime:
    """The moment orders for this meal close: from then on it can neither be placed nor cancelled."""
    return sgt_datetime(day, _CUTOFF[meal])


def delivery_window(day: date, meal: str) -> tuple[datetime, datetime]:
    start, end = _WINDOW[meal]
    return sgt_datetime(day, start), sgt_datetime(day, end)


def week_of(day: date) -> tuple[date, date]:
    """Monday and Sunday of the week that holds this Singapore date."""
    monday = day - timedelta(days=day.weekday())
    return monday, monday + timedelta(days=6)


def can_cancel(now: datetime, day: date, meal: str) -> bool:
    return now < cutoff(day, meal)


def check_order(now: datetime, day: date, meal: str, price_cents: int, spent_cents: int, credit_cents: int) -> None:
    if not can_cancel(now, day, meal):  # the same moment closes ordering and cancelling
        raise Invalid("order_closed", f"Orders for {meal} have closed")
    if spent_cents + price_cents > credit_cents:
        raise Invalid("credit_exceeded", "This is more than the meal credit left this week")
