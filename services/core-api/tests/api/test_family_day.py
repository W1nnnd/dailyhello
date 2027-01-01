"""UC-01. A family answer describes today. Staff can still work on older cases."""

from datetime import date

from sqlalchemy import select

from app.models import AuditEntry, Escalation
from app.services.checkins import run_tick
from tests.factories import link, messages, open_escalation, scene


def _question(client, headers):
    row, = client.get("/api/family/seniors", headers=headers).json()
    return row["open_escalation_id"], row["family_reply"]


def test_recovery_does_not_offer_yesterdays_case_at_todays_deadline(client, db, clock):
    centre, _, staff_h, _, _, family, family_h, _ = scene(db)
    clock.advance(hours=22, minutes=5)  # 08:05 SGT on 2 December, first tick since enrolment
    previous = open_escalation(db, centre, clock)
    assert previous.day == date(2026, 12, 1) and previous.family_notified_at is None

    clock.advance(hours=1, minutes=55)  # 10:00. The window ended but the tick has not run.
    assert _question(client, family_h) == (None, None)
    assert messages(db, family) == []
    clock.advance(minutes=1)
    assert run_tick(db, centre, clock.now()).family_notified == 1
    current = db.scalars(select(Escalation).where(Escalation.day == date(2026, 12, 2))).one()
    assert _question(client, family_h) == (current.id, None)
    response = client.post(f"/api/escalations/{current.id}/family-reply",
                           json={"reply": "reached_ok"}, headers=family_h)
    assert response.status_code == 200 and _question(client, family_h) == (None, None)
    row, = client.get("/api/today", headers=staff_h).json()["rows"]
    assert row["unclosed_earlier"] == 1 and row["escalation_id"] == previous.id


def test_singapore_midnight_expires_an_open_tab_without_closing_the_case(client, db, clock):
    centre, staff, _, _, _, _, family_h, _ = scene(db)
    case = open_escalation(db, centre, clock)
    url = f"/api/escalations/{case.id}/family-reply"
    clock.advance(hours=13, minutes=59)
    assert client.post(url, json={"reply": "not_reached"}, headers=family_h).status_code == 200
    assert _question(client, family_h) == (case.id, "not_reached")
    clock.advance(minutes=1)  # 00:00 SGT, still 1 December in UTC
    result = client.post(url, json={"reply": "reached_ok"}, headers={**family_h, "Accept-Language": "zh"})
    assert result.status_code == 409 and result.json()["error"] == "family_prompt_expired"
    assert "中心" in result.json()["message"]
    assert _question(client, family_h) == (None, None)
    db.refresh(case)
    assert case.closed_at is None and case.family_reply == "not_reached"
    replies = db.scalars(select(AuditEntry).where(AuditEntry.action == "escalation.family_reply")).all()
    assert len(replies) == 1 and len(messages(db, staff)) == 1


def test_a_new_family_link_does_not_turn_a_staff_only_case_into_a_question(client, db, clock):
    centre, staff, _, senior, _, family, family_h, _ = scene(db, family=False)
    case = open_escalation(db, centre, clock)
    link(db, senior, family, 1)
    assert _question(client, family_h) == (None, None)
    response = client.post(f"/api/escalations/{case.id}/family-reply",
                           json={"reply": "not_reached"}, headers=family_h)
    assert response.status_code == 409 and response.json()["error"] == "family_prompt_expired"
    db.refresh(case)
    assert case.closed_at is None and case.family_reply is None and len(messages(db, staff)) == 1
