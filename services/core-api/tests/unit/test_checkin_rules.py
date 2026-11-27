from datetime import UTC, date, datetime, time, timedelta

from app.domain.checkins import (
    FAMILY_GRACE,
    SETTLE_DAYS_BACK,
    DaySnapshot,
    DayState,
    TickAction,
    day_state,
    earlier_day_missed,
    tick_actions,
)
from app.sgt import sgt_datetime

DAY = date(2026, 12, 1)


def at(h: int, m: int = 0) -> datetime:
    return sgt_datetime(DAY, time(h, m))


def snap(**kw) -> DaySnapshot:
    base = dict(
        window_start=at(7),
        window_end=at(10),
        checked_in_at=None,
        away=False,
        has_family=True,
        family_notified_at=None,
        family_reply=None,
        family_reply_at=None,
        closed_at=None,
        centre_alerted_at=None,
        enrolled_at=at(0),  # enrolled before the day's window
    )
    base.update(kw)
    return DaySnapshot(**base)


def test_grace_is_60_minutes():
    assert FAMILY_GRACE == timedelta(minutes=60)
    assert at(10) == datetime(2026, 12, 1, 2, 0, tzinfo=UTC)


def test_before_window_not_yet():
    assert day_state(snap(), at(6, 59)) == DayState.NOT_YET
    assert tick_actions(snap(), at(6, 59)) == []


def test_inside_window_waiting():
    assert day_state(snap(), at(9, 59)) == DayState.WAITING
    assert tick_actions(snap(), at(9, 59)) == []


def test_checked_in():
    s = snap(checked_in_at=at(9, 59))
    assert day_state(s, at(10, 30)) == DayState.CHECKED_IN
    assert tick_actions(s, at(10, 30)) == []


def test_checked_in_after_escalation_stays_checked_in():
    s = snap(checked_in_at=at(11, 30), family_notified_at=at(10), centre_alerted_at=at(11))
    assert day_state(s, at(12)) == DayState.CHECKED_IN
    assert tick_actions(s, at(12)) == []


def test_closed_after_checkin_when_closed_recorded():
    s = snap(checked_in_at=at(11, 30), closed_at=at(11, 31))
    assert day_state(s, at(12)) == DayState.CHECKED_IN


def test_missed_with_family_opens_notify():
    assert tick_actions(snap(), at(10)) == [TickAction.OPEN_NOTIFY_FAMILY]
    assert day_state(snap(), at(10)) == DayState.FAMILY_ALERTED


def test_missed_without_family_opens_alert_centre():
    s = snap(has_family=False)
    assert tick_actions(s, at(10)) == [TickAction.OPEN_ALERT_CENTRE]
    assert day_state(s, at(10)) == DayState.CENTRE_ALERTED


def test_family_grace_boundary():
    s = snap(family_notified_at=at(10))
    assert day_state(s, at(10, 59)) == DayState.FAMILY_ALERTED
    assert tick_actions(s, at(10, 59)) == []
    assert tick_actions(s, at(11)) == [TickAction.ALERT_CENTRE]
    assert day_state(s, at(11)) == DayState.CENTRE_ALERTED


def test_not_reached_alerts_centre_immediately():
    s = snap(family_notified_at=at(10), family_reply="not_reached", family_reply_at=at(10, 5))
    assert tick_actions(s, at(10, 5)) == [TickAction.ALERT_CENTRE]
    assert day_state(s, at(10, 5)) == DayState.CENTRE_ALERTED


def test_reached_ok_closed():
    s = snap(family_notified_at=at(10), family_reply="reached_ok", family_reply_at=at(10, 5))
    assert day_state(s, at(10, 6)) == DayState.CLOSED
    assert tick_actions(s, at(10, 6)) == []
    assert tick_actions(s, at(23)) == []


def test_closed_at_closes():
    s = snap(family_notified_at=at(10), closed_at=at(12))
    assert day_state(s, at(13)) == DayState.CLOSED
    assert tick_actions(s, at(13)) == []


def test_away():
    s = snap(away=True)
    assert day_state(s, at(12)) == DayState.AWAY
    assert tick_actions(s, at(12)) == []
    assert day_state(s, at(6)) == DayState.AWAY


def test_centre_already_alerted_never_repeats():
    s = snap(family_notified_at=at(10), centre_alerted_at=at(11))
    assert tick_actions(s, at(11, 10)) == []
    s2 = snap(has_family=False, centre_alerted_at=at(10))
    assert tick_actions(s2, at(10, 10)) == []
    s3 = snap(family_notified_at=at(10), family_reply="not_reached", centre_alerted_at=at(10, 5))
    assert tick_actions(s3, at(10, 10)) == []


def test_late_tick_notifies_only_then_alerts_after_full_grace():
    assert tick_actions(snap(), at(10, 40)) == [TickAction.OPEN_NOTIFY_FAMILY]
    s = snap(family_notified_at=at(10, 40))
    assert tick_actions(s, at(11)) == []
    assert tick_actions(s, at(11, 39)) == []
    assert tick_actions(s, at(11, 40)) == [TickAction.ALERT_CENTRE]


def test_state_uses_window_end_when_family_not_yet_notified():
    assert day_state(snap(), at(11)) == DayState.CENTRE_ALERTED
    assert day_state(snap(), at(10, 59)) == DayState.FAMILY_ALERTED


def test_enrolled_after_the_window_is_not_a_missed_check_in():
    s = snap(enrolled_at=at(14))
    assert day_state(s, at(14, 1)) == DayState.NOT_YET
    assert day_state(s, at(23, 59)) == DayState.NOT_YET
    assert tick_actions(s, at(14, 1)) == []
    # Enrolled as the window ends: nothing was missed. A minute before it ends: that day counts.
    assert day_state(snap(enrolled_at=at(10)), at(10, 30)) == DayState.NOT_YET
    assert day_state(snap(enrolled_at=at(9, 59)), at(10, 30)) == DayState.FAMILY_ALERTED
    assert tick_actions(snap(enrolled_at=at(9, 59)), at(10, 30)) == [TickAction.OPEN_NOTIFY_FAMILY]
    # A check-in or an away day on the enrolment day still shows as itself.
    assert day_state(snap(enrolled_at=at(14), checked_in_at=at(15)), at(16)) == DayState.CHECKED_IN
    assert day_state(snap(enrolled_at=at(14), away=True), at(16)) == DayState.AWAY


def test_an_earlier_day_is_missed_only_with_no_check_in_no_absence_no_case_and_enrolment_before_its_window_ended():
    assert SETTLE_DAYS_BACK == 3
    base = dict(checked_in=False, away=False, has_case=False, enrolled_at=at(0), window_end=at(10))
    assert earlier_day_missed(**base)
    assert not earlier_day_missed(**base | {"checked_in": True})
    assert not earlier_day_missed(**base | {"away": True})
    assert not earlier_day_missed(**base | {"has_case": True})
    assert not earlier_day_missed(**base | {"enrolled_at": at(10)})  # enrolled as the window ended, or later
    assert earlier_day_missed(**base | {"enrolled_at": at(9, 59)})
