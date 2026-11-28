"""Donation rules: what may be pledged, the monthly allowance, and which lots a request is filled from."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta

from app.errors import Invalid
from app.i18n import text

MIN_SHELF_DAYS = 30
PLEDGE_VOID_DAYS = 14  # a pledge not received this many days after its drop-off date is void


def validate_pledge(category, qty: int, expiry_date: date | None, condition: str, drop_off_date: date) -> None:
    """`category` is an ItemCategory. Shelf life is counted from the drop-off date."""
    if qty < 1:
        raise Invalid("bad_quantity", text("error.bad_quantity"))
    if category.is_food:
        if expiry_date is None:
            raise Invalid("expiry_required", text("error.expiry_required"))
        if expiry_date < drop_off_date + timedelta(days=MIN_SHELF_DAYS):
            raise Invalid("short_shelf_life", text("error.short_shelf_life", days=MIN_SHELF_DAYS))
    if category.is_appliance and condition != "new":
        raise Invalid("appliance_must_be_new", text("error.appliance_must_be_new"))


def pledge_is_stale(drop_off_date: date, today: date) -> bool:
    """Void from the Singapore date `drop_off_date + 14 days` on, if it has not been received by then."""
    return today >= drop_off_date + timedelta(days=PLEDGE_VOID_DAYS)


def allowance_left(limit: int, already_this_month: int) -> int:
    return max(0, limit - already_this_month)


@dataclass
class LotView:
    id: int
    qty_remaining: int
    expiry_date: date | None
    received_at: datetime


def allocate_fefo(lots: list[LotView], qty: int, today: date) -> list[tuple[int, int]] | None:
    """(lot id, quantity) pairs, earliest expiry first, or None when the usable stock is short.

    A lot that expired before `today` is never used. A lot with no expiry date goes last."""
    usable = [lot for lot in lots if lot.qty_remaining > 0 and (lot.expiry_date is None or lot.expiry_date >= today)]
    usable.sort(key=lambda lot: (lot.expiry_date is None, lot.expiry_date or date.max, lot.received_at, lot.id))
    picks: list[tuple[int, int]] = []
    needed = qty
    for lot in usable:
        take = min(needed, lot.qty_remaining)
        picks.append((lot.id, take))
        needed -= take
        if needed == 0:
            return picks
    return None
