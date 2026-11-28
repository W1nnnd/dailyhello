"""Every account has a language, and every sentence the server writes is in its reader's language: an error follows
the request's Accept-Language, a message follows the recipient's own language at the moment it is sent."""

from datetime import UTC, datetime

from sqlalchemy import func, select

from app.models import AuditEntry, Message, Task, User
from app.seed.demo import build_demo
from app.services.checkins import run_tick
from tests.factories import (TEST_PASSWORD, link, make_centre, make_family, make_senior, make_staff, make_volunteer,
                             messages, open_escalation, scene)

ZH = {"Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}
NOTICE = "DailyHello: Mdm Tan has not checked in today. Please reply in the app once you have reached them."


def _speak(db, user, language):
    user.language = language
    db.commit()


def _audit_count(db) -> int:
    return db.scalar(select(func.count()).select_from(AuditEntry))


def test_new_account_reads_english_and_me_says_so(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    assert client.get("/api/auth/me", headers=h).json()["language"] == "en"
    r = client.post("/api/auth/login", json={"email": staff.email, "password": TEST_PASSWORD})
    assert r.status_code == 200 and r.json()["user"]["language"] == "en"


def test_patch_me_changes_own_language_only(client, db):
    centre = make_centre(db)
    senior, senior_h = make_senior(db, centre)
    family, _ = make_family(db, centre)
    before = _audit_count(db)
    r = client.patch("/api/auth/me", json={"language": "zh"}, headers=senior_h)
    assert r.status_code == 200 and r.json()["language"] == "zh" and r.json()["id"] == senior.user_id
    assert client.get("/api/auth/me", headers=senior_h).json()["language"] == "zh"
    db.expire_all()
    assert db.get(User, family.id).language == "en"
    assert client.patch("/api/auth/me", json={"language": "fr"}, headers=senior_h).status_code == 422
    assert client.patch("/api/auth/me", json={"language": "zh"}).status_code == 401
    assert _audit_count(db) == before


def test_staff_set_a_seniors_language(client, db):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    new = {"name": "Mdm Lee", "phone": "+65 9123 4567", "pin": "135790", "address": "Blk 1 Bedok #02-03",
           "x": 38000.5, "y": 33000.25, "consent": True, "language": "zh"}
    r = client.post("/api/seniors", json=new, headers=staff_h)
    assert r.status_code == 201, r.text
    senior_id = r.json()["id"]
    login = client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": "135790"})
    senior_h = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=senior_h).json()["language"] == "zh"
    assert client.get(f"/api/seniors/{senior_id}", headers=staff_h).json()["language"] == "zh"
    r = client.patch(f"/api/seniors/{senior_id}", json={"language": "en"}, headers=staff_h)
    assert r.status_code == 200, r.text
    assert client.get("/api/auth/me", headers=senior_h).json()["language"] == "en"
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.updated")).one()
    assert "language" in entry.detail["fields"]
    assert client.patch(f"/api/seniors/{senior_id}", json={"language": None}, headers=staff_h).status_code == 422


def test_error_sentence_follows_accept_language(client, db, clock):
    centre, staff, staff_h, *_ = scene(db)
    escalation = open_escalation(db, centre, clock)
    url = f"/api/escalations/{escalation.id}/close"
    assert client.post(url, json={"outcome": "ok_forgot"}, headers=staff_h).status_code == 200
    senior, senior_h = make_senior(db, centre)
    english_headers = ({}, {"Accept-Language": "en-SG"}, {"Accept-Language": "xx;;q="})
    chinese_headers = (ZH, {"Accept-Language": "ZH"})

    def closed(extra):
        return client.post(url, json={"outcome": "ok_forgot"}, headers=staff_h | extra)

    for extra in english_headers:
        r = closed(extra)
        assert r.status_code == 409 and r.json() == {"error": "escalation_closed",
                                                     "message": "This case is already closed"}, extra
    for extra in chinese_headers:
        r = closed(extra)
        assert r.status_code == 409 and r.json()["error"] == "escalation_closed", extra
        assert "个案" in r.json()["message"], extra

    def over_limit(extra):
        return client.post("/api/me/item-requests", json={"category": "rice", "qty": 2, "delivery": "collect"},
                           headers=senior_h | extra)

    for extra in english_headers:
        r = over_limit(extra)
        assert r.status_code == 422 and r.json() == {"error": "over_monthly_limit",
                                                     "message": "You can ask for 1 Rice (5 kg bag) a month"}, extra
    for extra in chinese_headers:
        r = over_limit(extra)
        assert r.status_code == 422 and r.json()["error"] == "over_monthly_limit", extra
        assert "1" in r.json()["message"] and "白米" in r.json()["message"], extra


def test_family_notice_is_in_the_family_members_language(db, clock):
    centre, staff, _, senior, _, first, _, _ = scene(db)
    _speak(db, first, "zh")
    run_tick(db, centre, clock.now())
    for channel in ("sms", "in_app"):
        [message] = messages(db, first, channel)
        assert "未报平安" in message.body and "Mdm Tan" in message.body

    other = make_centre(db)
    other_staff, _ = make_staff(db, other)
    _speak(db, other_staff, "zh")
    other_senior, _ = make_senior(db, other, name="Mdm Tan")
    family, _ = make_family(db, other)
    link(db, other_senior, family, 1)
    run_tick(db, other, clock.now())
    assert [m.body for m in messages(db, family, "sms")] == [NOTICE]
    assert [m.body for m in messages(db, family, "in_app")] == [NOTICE]


def test_centre_notice_is_written_for_each_staff_member(db, clock):
    centre = make_centre(db)
    english, _ = make_staff(db, centre, "Eng Staff")
    chinese, _ = make_staff(db, centre, "Zhong Staff")
    _speak(db, chinese, "zh")
    make_senior(db, centre, name="Mdm Tan", enrolled_at=datetime(2026, 11, 26, 16, 0, tzinfo=UTC))  # 27 Nov SGT
    run_tick(db, centre, datetime(2026, 11, 28, 0, 5, tzinfo=UTC))  # 08:05 SGT on Sat 28 Nov: 27 Nov was missed
    [en] = messages(db, english)
    [zh] = messages(db, chinese)
    assert en.body == "Mdm Tan did not check in on Fri 27 Nov and no one was alerted that day. Please follow up."
    assert "11月27日（周五）" in zh.body and "Mdm Tan" in zh.body and "未报平安" in zh.body
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "escalation.centre_alerted")).one()
    assert entry.detail == {"day": "2026-11-27"}


def test_volunteer_notices_follow_the_volunteer(client, db, clock):
    centre, staff, staff_h, senior, _, first, first_h, _ = scene(db)
    _speak(db, staff, "zh")
    english, _ = make_staff(db, centre, "Eng Staff")
    volunteer, vol_h = make_volunteer(db, centre)
    _speak(db, volunteer, "zh")
    escalation = open_escalation(db, centre, clock)
    r = client.post(f"/api/escalations/{escalation.id}/visit", json={"volunteer_id": volunteer.id}, headers=staff_h)
    assert r.status_code == 201
    [new] = messages(db, volunteer)
    assert new.body.startswith("新探访任务") and "Mdm Tan" in new.body and senior.address in new.body
    assert "12:00" in new.body and "今天" in new.body

    # Task not completed goes to every staff member, each in their own language.
    r = client.post(f"/api/tasks/{r.json()['id']}/failed", json={"reason": "No answer at the door"}, headers=vol_h)
    assert r.status_code == 200
    assert messages(db, english)[-1].body == "Task not completed: visit for Mdm Tan: No answer at the door"
    failed = messages(db, staff)[-1].body
    assert "任务未完成" in failed and "探访" in failed and "No answer at the door" in failed

    # A cancelled visit: Chinese for this volunteer, English for an English one.
    second, _ = make_volunteer(db, centre, "Second Vol")
    db.add_all([Task(centre_id=centre.id, kind="visit", senior_id=senior.user_id, escalation_id=escalation.id,
                     volunteer_id=v.id, status="assigned") for v in (volunteer, second)])
    db.commit()
    r = client.post(f"/api/escalations/{escalation.id}/family-reply", json={"reply": "reached_ok"}, headers=first_h)
    assert r.status_code == 200
    cancelled = messages(db, volunteer)[-1].body
    assert "已取消" in cancelled and "Mdm Tan" in cancelled and "家属" in cancelled
    assert [m.body for m in messages(db, second)] == [
        "Visit to Mdm Tan is cancelled: the family has confirmed they are safe."]


def test_validation_error_in_english_is_unchanged(client):
    missing = client.post("/api/auth/register-donor", json={"name": "Dora", "password": "longenough", "centre_id": 1})
    assert missing.status_code == 422
    assert missing.text == ('{"detail":[{"type":"missing","loc":["body","email"],"msg":"Field required",'
                            '"input":{"name":"Dora","password":"longenough","centre_id":1}}]}')
    for extra in ({}, {"Accept-Language": "en-SG"}):
        phone = client.post("/api/auth/senior-login", json={"phone": "123", "pin": "123456"}, headers=extra)
        assert phone.status_code == 422
        assert phone.text == ('{"detail":[{"type":"value_error","loc":["body","phone"],'
                              '"msg":"Value error, Phone must be +65 followed by 8 digits","input":"123",'
                              '"ctx":{"error":{}}}]}')


def test_validation_error_in_chinese_says_what_is_wrong(client, db):
    r = client.post("/api/auth/register-donor", json={"name": "Dora", "email": "bad", "password": "short",
                                                      "centre_id": "x"}, headers=ZH)
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert [(e["type"], e["loc"]) for e in detail] == [
        ("value_error", ["body", "email"]), ("string_too_short", ["body", "password"]),
        ("int_parsing", ["body", "centre_id"])]
    assert "电子邮件" in detail[0]["msg"]
    assert "8" in detail[1]["msg"] and "字符" in detail[1]["msg"]
    assert "整数" in detail[2]["msg"]
    missing = client.post("/api/auth/register-donor", json={"name": "Dora", "password": "longenough",
                                                            "centre_id": 1}, headers=ZH).json()["detail"]
    assert missing[0]["type"] == "missing" and missing[0]["msg"] == "此项必填"
    phone = client.post("/api/auth/senior-login", json={"phone": "123", "pin": "123456"}, headers=ZH)
    assert phone.json()["detail"][0]["msg"] == "手机号码须为 +65 加 8 位数字"
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    language = client.patch("/api/auth/me", json={"language": "fr"}, headers=staff_h | ZH).json()["detail"]
    assert language[0]["type"] == "literal_error" and "'en'" in language[0]["msg"] and "选择" in language[0]["msg"]
    null = client.patch(f"/api/seniors/{senior.user_id}", json={"checkin_start": None}, headers=staff_h | ZH)
    assert null.json()["detail"][0]["msg"] == "checkin_start 不能为空"
    # A kind of mistake the catalogue has no phrase for keeps pydantic's English.
    odd = client.patch(f"/api/seniors/{senior.user_id}", json={"diet_flags": "soft"}, headers=staff_h | ZH)
    assert odd.json()["detail"][0]["type"] == "list_type"
    assert odd.json()["detail"][0]["msg"] == "Input should be a valid list"


def test_the_demo_has_one_chinese_senior_and_one_chinese_family_member(owner_session):
    centre = build_demo(owner_session, datetime(2026, 12, 1, 0, 0, tzinfo=UTC))
    users = owner_session.scalars(select(User).where(User.centre_id == centre.id)).all()
    chinese = sorted((u.role, u.name) for u in users if u.language == "zh")
    assert chinese == [("family", "Ng Hui Min"), ("senior", "Ng Poh Choo")]
    assert {u.name for u in users if u.language == "en"} >= {"Tan Ah Mei", "Lim Boon Huat", "Lim Mei Ling"}
    huimin = next(u for u in users if u.name == "Ng Hui Min")
    sms = owner_session.scalars(select(Message).where(Message.user_id == huimin.id, Message.channel == "sms")).all()
    assert sms and all("未报平安" in m.body and "Ng Poh Choo" in m.body for m in sms)


def test_donor_and_staff_made_accounts_may_read_chinese(client, db):
    centre = make_centre(db)
    _, staff_h = make_staff(db, centre)
    donor = client.post("/api/auth/register-donor", json={"name": "Dora", "email": "dora@example.com",
                                                          "password": "long-enough-1", "centre_id": centre.id,
                                                          "language": "zh"})
    assert donor.status_code == 201 and donor.json()["language"] == "zh"
    family = client.post("/api/users", json={"role": "family", "name": "Fay", "email": "fay@example.com",
                                             "password": "long-enough-1", "language": "zh"}, headers=staff_h)
    assert family.status_code == 201 and family.json()["language"] == "zh"
    assert client.post("/api/users", json={"role": "family", "name": "Fen", "email": "fen@example.com",
                                           "password": "long-enough-1", "language": "fr"},
                       headers=staff_h).status_code == 422
