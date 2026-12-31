from datetime import timedelta

import pytest
from sqlalchemy import func, select, text

from app.models import AuditEntry, Checkin, Escalation, Message, User
from app.seed.preflight import NotReady, check
from app.seed.reset_demo import reset_demo
from app.sgt import sgt_day


def test_check_uses_the_centre_date_and_nearest_available_menu_without_writing(owner_session, db, clock, hawker):
    reset_demo(owner_session, clock.now())
    # Cross midnight on the real clock, but the demo clock is still on the previous day.
    clock.advance(hours=15)
    hawker.closed.add("c1")
    db.execute(text("SET TRANSACTION READ ONLY"))
    result = check(db, clock, hawker)
    assert "Beta Hawker Centre" in result and "Warning" not in result
    assert hawker.calls[0]["day"] == sgt_day(clock.now()) - timedelta(days=1)
    assert [call["op"] for call in hawker.calls] == ["nearest", "stalls"]


def test_check_warns_on_an_existing_run_without_resetting_it(owner_session, db, clock, hawker):
    reset_demo(owner_session, clock.now())
    lim = db.scalar(select(User.id).where(User.name == "Lim Boon Huat"))
    db.add(Escalation(senior_id=lim, day=sgt_day(clock.now()), opened_at=clock.now()))
    db.commit()

    def counts():
        return [db.scalar(select(func.count()).select_from(model))
                for model in (Checkin, Escalation, AuditEntry, Message)]

    before = counts()
    assert "Warning" in check(db, clock, hawker)
    assert counts() == before


def test_check_reports_missing_seed_or_directory_and_empty_menus(owner_session, db, clock, hawker):
    with pytest.raises(NotReady, match="No demo centre"):
        check(db, clock, hawker)
    assert not hawker.calls
    reset_demo(owner_session, clock.now())
    hawker.down = True
    with pytest.raises(NotReady, match="hawker-directory"):
        check(db, clock, hawker)
    hawker.down = False
    hawker.closed.update(("c1", "c2", "c4"))
    with pytest.raises(NotReady, match="No lunch menu"):
        check(db, clock, hawker)


def test_preflight_cli_reports_status_without_showing_credentials(
        owner_session, clock, settings, hawker, monkeypatch, capsys):
    from app.seed import preflight

    monkeypatch.setattr(preflight, "Settings", lambda: settings)
    monkeypatch.setattr(preflight, "SystemClock", lambda: clock)
    monkeypatch.setattr(preflight, "HttpHawkerClient", lambda url, token: hawker)
    assert preflight.main() == 1
    assert "No demo centre" in capsys.readouterr().err
    reset_demo(owner_session, clock.now())
    assert preflight.main() == 0
    assert "Alpha Hawker Centre" in capsys.readouterr().out
    hawker.down = True
    assert preflight.main() == 1
    diagnostic = capsys.readouterr().err
    assert "hawker-directory" in diagnostic
    assert settings.service_token not in diagnostic and settings.database_url not in diagnostic
