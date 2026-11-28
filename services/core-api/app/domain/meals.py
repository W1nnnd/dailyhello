"""Meal ordering rules. Pure functions: cutoffs, delivery windows, weeks and the credit check. All times are SGT."""

from datetime import date, datetime, time, timedelta

from app.errors import Invalid
from app.i18n import text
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
        raise Invalid("order_closed", text("error.order_closed", meal=text(f"meal.{meal}")))
    if spent_cents + price_cents > credit_cents:
        raise Invalid("credit_exceeded", text("error.credit_exceeded"))


# (diet note, dish tag, tag present?, warning): "no beef" warns when the dish has beef; "soft" warns when it is not
# tagged soft. In this order, always.
_DIET_RULES = (
    ("no_beef", "beef", True, "has_beef"),
    ("no_pork", "pork", True, "has_pork"),
    ("soft", "soft", False, "not_soft"),
    ("less_oil_salt", "less_oil_salt", False, "not_less_oil_salt"),
)


def diet_warnings(diet_flags: list[str], tags: list[str]) -> list[str]:
    """What clashes between a senior's diet notes and a dish's tags. A warning never blocks an order."""
    return [code for flag, tag, present, code in _DIET_RULES if flag in diet_flags and (tag in tags) == present]
