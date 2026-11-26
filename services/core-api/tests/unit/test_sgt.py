from datetime import UTC, date, datetime, time

from app.sgt import sgt_datetime, sgt_day


def test_sgt_day_uses_the_singapore_calendar_date():
    assert sgt_day(datetime(2026, 11, 30, 23, 30, tzinfo=UTC)) == date(2026, 12, 1)


def test_sgt_datetime_is_utc_aware():
    assert sgt_datetime(date(2026, 12, 1), time(7, 0)) == datetime(2026, 11, 30, 23, 0, tzinfo=UTC)
