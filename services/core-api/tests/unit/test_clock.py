from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.clock import FixedClock


def test_fixed_clock_advances():
    c = FixedClock(datetime(2026, 12, 1, tzinfo=UTC))
    c.advance(hours=73)
    assert c.now() == datetime(2026, 12, 4, 1, tzinfo=UTC)


def test_fixed_clock_normalises_to_utc():
    sgt = timezone(timedelta(hours=8))
    assert FixedClock(datetime(2026, 12, 1, 10, tzinfo=sgt)).now().utcoffset() == timedelta(0)


def test_fixed_clock_rejects_naive_datetime():
    with pytest.raises(ValueError):
        FixedClock(datetime(2026, 12, 1))
