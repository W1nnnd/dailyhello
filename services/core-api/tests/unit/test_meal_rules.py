from datetime import UTC, date, datetime

import pytest

from app.domain import meals
from app.errors import Invalid
from app.sgt import SGT

DAY = date(2026, 12, 1)  # a Tuesday


def sgt(h, m, day=DAY):
    return datetime(day.year, day.month, day.day, h, m, tzinfo=SGT).astimezone(UTC)


def test_cutoffs_and_windows_are_sgt():
    assert meals.cutoff(DAY, "lunch") == sgt(10, 30)
    assert meals.cutoff(DAY, "dinner") == sgt(15, 30)
    assert meals.delivery_window(DAY, "lunch") == (sgt(12, 0), sgt(13, 0))
    assert meals.delivery_window(DAY, "dinner") == (sgt(18, 0), sgt(19, 0))


def test_order_at_1029_is_accepted_and_at_1030_is_refused():
    meals.check_order(sgt(10, 29), DAY, "lunch", 500, 0, 3000)
    with pytest.raises(Invalid) as e:
        meals.check_order(sgt(10, 30), DAY, "lunch", 500, 0, 3000)
    assert e.value.code == "order_closed"
    meals.check_order(sgt(10, 30), DAY, "dinner", 500, 0, 3000)  # dinner closes later
    with pytest.raises(Invalid):
        meals.check_order(sgt(15, 30), DAY, "dinner", 500, 0, 3000)


def test_week_runs_monday_to_sunday_by_sgt_date():
    assert meals.week_of(date(2026, 12, 1)) == (date(2026, 11, 30), date(2026, 12, 6))
    assert meals.week_of(date(2026, 11, 30)) == (date(2026, 11, 30), date(2026, 12, 6))
    assert meals.week_of(date(2026, 12, 6)) == (date(2026, 11, 30), date(2026, 12, 6))
    # Sunday 23:30 SGT is 15:30 UTC the same day and belongs to that week; Monday 00:30 SGT is Sunday UTC.
    sunday_late = datetime(2026, 12, 6, 15, 30, tzinfo=UTC).astimezone(SGT).date()
    monday_early = datetime(2026, 12, 6, 16, 30, tzinfo=UTC).astimezone(SGT).date()
    assert meals.week_of(sunday_late)[1] == date(2026, 12, 6)
    assert meals.week_of(monday_early) == (date(2026, 12, 7), date(2026, 12, 13))


def test_credit_cannot_be_exceeded():
    with pytest.raises(Invalid) as e:
        meals.check_order(sgt(9, 0), DAY, "lunch", 300, 2900, 3000)
    assert e.value.code == "credit_exceeded"
    meals.check_order(sgt(9, 0), DAY, "lunch", 100, 2900, 3000)  # exactly the credit is fine


def test_cancel_only_before_cutoff():
    assert meals.can_cancel(sgt(10, 29), DAY, "lunch")
    assert not meals.can_cancel(sgt(10, 30), DAY, "lunch")
    assert meals.can_cancel(sgt(10, 30), DAY, "dinner")
    assert not meals.can_cancel(sgt(16, 0), DAY, "dinner")


def test_diet_warnings_follow_the_senior_notes_in_a_fixed_order():
    w = meals.diet_warnings
    assert w([], ["beef", "pork"]) == []
    assert w(["no_beef"], ["beef"]) == ["has_beef"]
    assert w(["no_beef"], ["pork"]) == []
    assert w(["no_pork"], ["pork", "soft"]) == ["has_pork"]
    assert w(["soft"], ["soft"]) == [] and w(["soft"], []) == ["not_soft"]
    assert w(["less_oil_salt"], ["less_oil_salt"]) == [] and w(["less_oil_salt"], ["soft"]) == ["not_less_oil_salt"]
    # Always the same order, whatever order the notes and tags come in.
    assert w(["less_oil_salt", "soft", "no_pork", "no_beef"], ["pork", "beef"]) == [
        "has_beef", "has_pork", "not_soft", "not_less_oil_salt"]
    assert w(["no_beef", "soft"], ["soft", "beef", "less_oil_salt"]) == ["has_beef"]
