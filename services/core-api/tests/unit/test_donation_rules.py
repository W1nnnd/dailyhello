from datetime import UTC, date, datetime, timedelta

import pytest

from app.domain import donations as rules
from app.errors import Invalid
from app.models import ItemCategory

DROP = date(2026, 12, 1)
RICE = ItemCategory(code="rice", name="Rice (5 kg bag)", monthly_limit=1, is_food=True, is_appliance=False)
FAN = ItemCategory(code="fan", name="Fan", monthly_limit=1, is_food=False, is_appliance=True)
WIPES = ItemCategory(code="wet_wipes", name="Wet wipes (pack)", monthly_limit=4, is_food=False, is_appliance=False)


def code_of(call):
    with pytest.raises(Invalid) as e:
        call()
    return e.value.code


def test_food_needs_thirty_days_from_drop_off():
    assert code_of(lambda: rules.validate_pledge(RICE, 1, DROP + timedelta(days=29), "new", DROP)) == "short_shelf_life"
    rules.validate_pledge(RICE, 1, DROP + timedelta(days=30), "new", DROP)


def test_food_needs_an_expiry_date():
    assert code_of(lambda: rules.validate_pledge(RICE, 1, None, "new", DROP)) == "expiry_required"


def test_used_appliance_is_refused_and_new_one_accepted():
    assert code_of(lambda: rules.validate_pledge(FAN, 1, None, "used", DROP)) == "appliance_must_be_new"
    rules.validate_pledge(FAN, 1, None, "new", DROP)


def test_non_food_needs_no_expiry_and_may_be_used():
    rules.validate_pledge(WIPES, 2, None, "used", DROP)


def test_quantity_must_be_positive():
    assert code_of(lambda: rules.validate_pledge(WIPES, 0, None, "new", DROP)) == "bad_quantity"


def test_allowance_left_never_goes_below_zero():
    assert rules.allowance_left(1, 1) == 0
    assert rules.allowance_left(4, 1) == 3
    assert rules.allowance_left(1, 3) == 0


def lot(id, qty, expiry, hour=0):
    return rules.LotView(id=id, qty_remaining=qty, expiry_date=expiry, received_at=datetime(2026, 12, 1, hour, tzinfo=UTC))


TODAY = date(2026, 12, 1)


def test_fefo_takes_earliest_expiry_first_and_spans_lots():
    lots = [lot(1, 2, date(2027, 3, 1)), lot(2, 2, date(2027, 1, 1))]
    assert rules.allocate_fefo(lots, 3, TODAY) == [(2, 2), (1, 1)]


def test_fefo_skips_expired_lots_and_returns_none_when_short():
    lots = [lot(1, 5, date(2026, 11, 30)), lot(2, 1, date(2027, 1, 1))]
    assert rules.allocate_fefo(lots, 1, TODAY) == [(2, 1)]
    assert rules.allocate_fefo(lots, 2, TODAY) is None


def test_fefo_lot_expiring_today_is_still_usable_and_no_expiry_goes_last():
    lots = [lot(1, 1, None), lot(2, 1, TODAY)]
    assert rules.allocate_fefo(lots, 2, TODAY) == [(2, 1), (1, 1)]


def test_fefo_ties_go_by_received_at_and_empty_lots_are_ignored():
    lots = [lot(1, 1, date(2027, 1, 1), hour=5), lot(2, 1, date(2027, 1, 1), hour=3), lot(3, 0, date(2026, 12, 5))]
    assert rules.allocate_fefo(lots, 1, TODAY) == [(2, 1)]
