"""The demo centre seed and reset_demo. Everything is built relative to the demo "now" (08:00 SGT today)."""

import json
import math
import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, select

from app.centre_clock import centre_now
from app.clock import FixedClock
from app.models import (Absence, Allocation, AuditEntry, Centre, Checkin, Escalation, FollowUp, ItemRequest, MealOrder,
                        Message, Pledge, Senior, SeniorContact, StockLot, Task, User)
from app.security.passwords import verify_password
from app.seed.demo import DEMO_PASSWORD, DEMO_PIN, build_demo
from app.seed.reset_demo import reset_demo
from app.services.checkins import check_in, run_tick
from app.services.donations import donor_pledges
from app.services.today import today_board
from app.sgt import sgt_day
from tests.factories import make_centre, make_senior, make_staff

DEMO_NOW = datetime(2026, 12, 1, 0, 0, tzinfo=UTC)  # 08:00 SGT on 1 Dec 2026
HAWKER_DATA = Path("/hawker-data")


def _demo(session):
    return build_demo(session, DEMO_NOW)


def _seniors(session, centre):
    return list(session.scalars(select(Senior).join(User, User.id == Senior.user_id)
                                .where(User.centre_id == centre.id).order_by(Senior.user_id)))


def _by_name(session, name):
    return session.scalars(select(User).where(User.name == name, User.is_demo)).one()


def test_five_roles_can_rehearse_the_demo_after_reset(client, owner_session, clock):
    """Run the seeded morning through the public API with real logins and the test hawker directory."""
    reset_demo(owner_session, clock.now())
    today = sgt_day(clock.now())

    def get(path, headers):
        response = client.get(f"/api/{path}", headers=headers)
        assert response.status_code == 200, (path, response.text)
        return response.json()

    def post(path, headers, **body):
        response = client.post(f"/api/{path}", headers=headers, json=body)
        assert response.is_success, (path, response.text)
        return response.json()

    def login(account):
        if account.startswith("+"):
            result = post("auth/senior-login", {}, phone=account, pin=DEMO_PIN)
        else:
            result = post("auth/login", {}, email=f"{account}@example.com", password=DEMO_PASSWORD)
        return {"Authorization": "Bearer " + result["access_token"]}

    staff, tan, daughter, ahmad, donor = map(login, ("staff", "+6580000001", "meiling", "ahmad", "donor"))

    def at(time):
        post("demo-clock", staff, set_to=f"{today}T{time}:00+08:00")

    at("08:30")
    post("me/checkin", tan, mood="good")
    nearby = get("me/meal-options?meal=lunch", tan)["centres"][0]["id"]
    dish = get(f"me/meal-options/{nearby}/stalls", tan)[0]["dishes"][0]
    order = post("me/meals", tan, meal="lunch", dish_id=dish["id"])
    [meal] = get("meals", staff)
    assert meal["id"] == order["id"] and meal["senior_name"] == "Tan Ah Mei"
    volunteer_id = get("auth/me", ahmad)["id"]
    post(f"tasks/{meal['task_id']}/assign", staff, volunteer_id=volunteer_id)

    at("10:00")
    [lim] = get("family/seniors", daughter)
    assert lim["name"] == "Lim Boon Huat" and lim["days"][-1]["state"] == "FAMILY_ALERTED"
    case = lim["open_escalation_id"]
    assert get("outbox", staff)[0]["recipient_name"] == "Lim Mei Ling"
    at("11:00")
    first = get("today", staff)["rows"][0]
    assert first["escalation_id"] == case and first["state"] == "CENTRE_ALERTED"
    post(f"escalations/{case}/visit", staff, volunteer_id=volunteer_id)

    at("12:00")
    tasks = get("me/tasks", ahmad)
    assert sorted(t["kind"] for t in tasks) == ["meal", "visit"]
    for task in tasks:
        assert task["address"]
        post(f"tasks/{task['id']}/done", ahmad, seen_well=True)
    assert get("me/tasks", ahmad) == []
    inbox = " ".join(m["body"] for m in get("me/messages", ahmad))
    assert all(t["address"] not in inbox for t in tasks)
    assert get(f"escalations/{case}", staff)["outcome"] == "volunteer_seen_well"
    assert get("me/today", tan)["meals"][0]["status"] == "delivered"

    [queued] = [r for r in get("item-requests", staff) if r["category"] == "milk_powder" and r["status"] == "queued"]
    pledge = post("pledges", donor, category="milk_powder", qty=2, condition="new", drop_off_date=str(today),
                  expiry_date=str(today + timedelta(days=90)))
    post(f"pledges/{pledge['id']}/receive", staff, qty=2)
    [allocation] = [p for p in get("me/pledges", donor) if p["id"] == pledge["id"]]
    assert allocation == {"id": pledge["id"], "category": "milk_powder", "qty": 2, "status": "received",
                          "received": 2, "distributed": 1, "remaining": 1, "written_off": 0}
    audit = {(e["action"], e["entity_id"]) for e in get("audit", staff)}
    assert {("escalation.closed", str(case)), ("pledge.received", str(pledge["id"])),
            ("item_request.allocated", str(queued["id"]))} <= audit


def test_seed_has_every_case_the_demo_needs(owner_session):
    s = owner_session
    centre = _demo(s)
    today = sgt_day(DEMO_NOW)
    assert centre.is_demo
    seniors = _seniors(s, centre)
    assert len(seniors) >= 8
    contact_counts = {sr.user_id: s.scalar(select(func.count(SeniorContact.id)).where(SeniorContact.senior_id == sr.user_id))
                      for sr in seniors}
    assert 2 in contact_counts.values() and 0 in contact_counts.values()
    assert s.scalars(select(Absence).where(Absence.start_day <= today, Absence.end_day >= today)).first()
    # Each away period is logged the way the app logs one, with its days and reason.
    logged = {e.detail["reason"]: e for e in s.scalars(select(AuditEntry).where(AuditEntry.action == "absence.added"))}
    for absence in s.scalars(select(Absence)):
        entry = logged[absence.reason]
        assert (entry.entity_type, entry.entity_id) == ("senior", str(absence.senior_id))
        assert (entry.detail["start_day"], entry.detail["end_day"]) == (absence.start_day.isoformat(),
                                                                        absence.end_day.isoformat())
    assert any(sr.diet_flags for sr in seniors)
    outcomes = set(s.scalars(select(Escalation.outcome).where(Escalation.closed_at.is_not(None))))
    assert {"family_confirmed_ok", "volunteer_seen_well", "late_checkin"} <= outcomes
    unclosed = list(s.scalars(select(Escalation).where(Escalation.closed_at.is_(None))))
    assert [e.day for e in unclosed] == [today - timedelta(days=1)]
    lim = _by_name(s, "Lim Boon Huat")
    assert unclosed[0].senior_id != lim.id
    stock = list(s.scalars(select(StockLot)))
    assert any(l.expiry_date and today < l.expiry_date <= today + timedelta(days=30) and l.qty_remaining > 0 for l in stock)
    assert any(l.expiry_date and l.expiry_date < today and l.qty_remaining > 0 and l.written_off_qty == 0 for l in stock)
    assert {l.category for l in stock} >= {"rice", "oil", "adult_diapers"}
    queued = list(s.scalars(select(ItemRequest).where(ItemRequest.status == "queued")))
    assert queued and queued[0].category == "milk_powder"
    # One collection is ready and waiting at the centre, so staff can mark it collected in the demo; it is Tan Ah
    # Mei's, the senior the demo signs in as, so her page shows it too.
    ready = list(s.scalars(select(ItemRequest).where(ItemRequest.status == "allocated",
                                                     ItemRequest.delivery == "collect")))
    assert [(r.senior_id, r.category) for r in ready] == [(_by_name(s, "Tan Ah Mei").id, "oil")]
    assert s.scalars(select(Pledge).where(Pledge.status == "pledged")).first()
    assert s.scalar(select(func.count(AuditEntry.id))) >= 10
    assert s.scalars(select(Message).where(Message.channel == "sms")).first()


def test_seed_cast_and_logins(owner_session):
    s = owner_session
    centre = _demo(s)
    tan, lim = _by_name(s, "Tan Ah Mei"), _by_name(s, "Lim Boon Huat")
    assert tan.phone == "+6580000001" and lim.phone == "+6580000002"
    # The demo secrets are written in the seed file and the README only: tests import them, never repeat them.
    assert verify_password(DEMO_PIN, tan.secret_hash) and re.fullmatch(r"\d{6}", DEMO_PIN)
    assert len(DEMO_PASSWORD) >= 8
    contacts = list(s.scalars(select(SeniorContact).where(SeniorContact.senior_id == lim.id)))
    assert [(c.priority, s.get(User, c.family_id).name, s.get(User, c.family_id).role) for c in contacts] \
        == [(1, "Lim Mei Ling", "family")]
    assert s.get(Senior, lim.id).care_note
    assert s.get(Senior, tan.id).diet_flags
    users = {u.email: u for u in s.scalars(select(User).where(User.centre_id == centre.id, User.role != "senior"))}
    for email, role in [("staff@example.com", "staff"), ("staff2@example.com", "staff"), ("ahmad@example.com", "volunteer"),
                        ("meiling@example.com", "family"), ("donor@example.com", "donor"), ("donor2@example.com", "donor")]:
        assert users[email].role == role and verify_password(DEMO_PASSWORD, users[email].secret_hash)
    assert users["ahmad@example.com"].name == "Ahmad Ismail"
    assert sum(u.role == "volunteer" for u in users.values()) == 4
    assert all(u.is_demo for u in s.scalars(select(User).where(User.centre_id == centre.id)))
    assert sum(1 for sr in _seniors(s, centre) if sr.staff_notes) >= 2


def test_seed_today_only_tan_and_lim_are_still_to_check_in(owner_session):
    s = owner_session
    centre = _demo(s)
    today = sgt_day(DEMO_NOW)
    staff = s.scalars(select(User).where(User.email == "staff@example.com")).one()
    assert s.scalar(select(func.count(Escalation.id)).where(Escalation.day == today)) == 0
    assert s.scalar(select(func.count(MealOrder.id)).where(MealOrder.day == today)) == 0
    board = today_board(s, staff, DEMO_NOW)
    assert len(board.rows) == 8
    assert sum(1 for r in board.rows if r.unclosed_earlier > 0) == 1
    states = {r.name: r.state.value for r in board.rows}
    assert {n for n, st in states.items() if st == "WAITING"} == {"Tan Ah Mei", "Lim Boon Huat"}
    assert [n for n, st in states.items() if st == "AWAY"] == ["Chen Mei Hua"]
    assert sum(st == "CHECKED_IN" for st in states.values()) == 5
    todays = list(s.scalars(select(Checkin).where(Checkin.day == today)))
    assert all(datetime(2026, 12, 1, 7, 5) <= (c.at + timedelta(hours=8)).replace(tzinfo=None) <= datetime(2026, 12, 1, 7, 55)
               for c in todays)
    assert any(c.source == "staff" for c in todays)
    # One senior said "not good" at their own check-in: one open call-back on the board, and nothing else changes.
    [unwell] = [c for c in todays if c.mood == "not_good"]
    assert unwell.source == "self"
    [item] = s.scalars(select(FollowUp)).all()
    assert (item.senior_id, item.day, item.reason, item.done_at) == (unwell.senior_id, today, "mood_not_good", None)
    assert item.created_at == unwell.at and item.centre_id == centre.id
    [row] = [r for r in board.rows if r.follow_up is not None]
    assert row.senior_id == unwell.senior_id and row.state.value == "CHECKED_IN"
    entry = s.scalars(select(AuditEntry).where(AuditEntry.action == "follow_up.created")).one()
    assert (entry.actor_id, entry.entity_id, entry.at) == (unwell.senior_id, str(item.id), unwell.at)
    # Mdm Tan checks in at 08:30 as in the script; at 10:00 only Mr Lim escalates, and his daughter gets one SMS.
    tan = _by_name(s, "Tan Ah Mei")
    check_in(s, s.get(Senior, tan.id), source="self", mood="good", actor=tan, now=DEMO_NOW + timedelta(minutes=30))
    lim, daughter = _by_name(s, "Lim Boon Huat"), _by_name(s, "Lim Mei Ling")
    sms = lambda: s.scalar(select(func.count(Message.id)).where(Message.user_id == daughter.id, Message.channel == "sms"))
    before = sms()
    run_tick(s, centre, DEMO_NOW + timedelta(hours=2, minutes=1))
    assert sms() == before + 1
    assert [e.senior_id for e in s.scalars(select(Escalation).where(Escalation.day == today))] == [lim.id]


def test_seed_first_tick_of_the_morning_opens_no_case_and_sends_no_message(owner_session):
    """The tick also settles earlier days it never reached: the seeded history must leave it nothing to settle."""
    s = owner_session
    centre = _demo(s)
    count = lambda model: s.scalar(select(func.count(model.id)))
    before = {model: count(model) for model in (Escalation, Message, AuditEntry, FollowUp)}
    report = run_tick(s, centre, DEMO_NOW + timedelta(minutes=5))  # 08:05
    assert (report.family_notified, report.centre_alerted, report.pledges_voided, report.failed) == (0, 0, 0, 0)
    assert {model: count(model) for model in before} == before
    board = today_board(s, s.scalars(select(User).where(User.email == "staff@example.com")).one(),
                        DEMO_NOW + timedelta(minutes=5))
    assert sum(1 for r in board.rows if r.unclosed_earlier > 0) == 1  # Rajan's, as seeded


def test_seed_history_covers_four_weeks_and_is_consistent(owner_session):
    s = owner_session
    centre = _demo(s)
    today = sgt_day(DEMO_NOW)
    ids = [sr.user_id for sr in _seniors(s, centre)]
    days = {c.day for c in s.scalars(select(Checkin).where(Checkin.senior_id.in_(ids)))}
    assert min(days) <= today - timedelta(days=27)
    for e in s.scalars(select(Escalation)):
        if e.closed_at is None:
            assert e.outcome is None and e.closed_by is None
        else:
            assert e.outcome and e.closed_by is not None and e.closed_at >= e.opened_at
        if e.outcome == "family_confirmed_ok":
            assert e.family_reply == "reached_ok" and e.family_reply_at
        # A day with an escalation has no check-in before it was opened.
        if e.outcome == "late_checkin" or e.outcome == "volunteer_seen_well":
            assert s.scalars(select(Checkin).where(Checkin.senior_id == e.senior_id, Checkin.day == e.day)).one()
    # Stock matches its allocations.
    for lot in s.scalars(select(StockLot)):
        given = s.scalar(select(func.coalesce(func.sum(Allocation.qty), 0)).where(Allocation.lot_id == lot.id))
        assert lot.qty_remaining == lot.qty_received - given - lot.written_off_qty
    for r in s.scalars(select(ItemRequest)):
        given = s.scalar(select(func.coalesce(func.sum(Allocation.qty), 0)).where(Allocation.request_id == r.id))
        assert given == (r.qty if r.status != "queued" else 0)
    # Past meals were delivered through finished tasks.
    orders = list(s.scalars(select(MealOrder)))
    assert len(orders) >= 3 and all(o.status == "delivered" and o.day < today for o in orders)
    for o in orders:
        assert s.scalars(select(Task).where(Task.meal_order_id == o.id, Task.status == "done")).one().volunteer_id
    assert len({o.day for o in orders if o.day >= today - timedelta(days=today.weekday())}) >= 1  # this week
    assert any(o.day < today - timedelta(days=today.weekday()) for o in orders)  # last week
    # A donor sees a non-zero "distributed" without any recipient detail.
    donor = s.scalars(select(User).where(User.email == "donor@example.com")).one()
    views = donor_pledges(s, donor)
    assert any(v.distributed > 0 for v in views) and any(v.status == "pledged" for v in views)
    # One of her pledges was never dropped off and is void, logged as the tick logs it.
    [void] = [p for p in s.scalars(select(Pledge).where(Pledge.donor_id == donor.id, Pledge.status == "void"))]
    assert void.received_qty is None and void.drop_off_date <= today - timedelta(days=14)
    entry = s.scalars(select(AuditEntry).where(AuditEntry.action == "pledge.voided")).one()
    assert (entry.actor_id, entry.entity_id, entry.centre_id) == (None, str(void.id), centre.id)
    assert sgt_day(entry.at) == void.drop_off_date + timedelta(days=14)
    # Nothing else is overdue: the first tick of the demo voids nothing.
    assert run_tick(s, centre, DEMO_NOW).pledges_voided == 0


def test_demo_seniors_sit_near_seeded_stalls(owner_session):
    centres = json.loads((HAWKER_DATA / "hawker_centres.json").read_text())
    stalls = json.loads((HAWKER_DATA / "stalls.json").read_text())
    s = owner_session
    seniors = _seniors(s, _demo(s))
    assert len(seniors) >= 8
    for senior in seniors:
        nearest = min(centres, key=lambda c: math.dist((c["x"], c["y"]), (senior.x, senior.y)))
        assert stalls.get(nearest["id"]), f"{senior.user_id}: nearest centre {nearest['id']} has no stalls"
        assert math.dist((26394, 29834), (senior.x, senior.y)) < 520


def test_reset_demo_sets_the_clock_to_eight_oclock_sgt_today(owner_session):
    real = datetime(2026, 12, 1, 14, 37, 20, tzinfo=UTC)  # 22:37 SGT: the offset is negative
    reset_demo(owner_session, real)
    centre = owner_session.scalars(select(Centre).where(Centre.is_demo)).one()
    assert centre.demo_offset_minutes < 0
    now = centre_now(centre, FixedClock(real))
    assert abs(now - datetime(2026, 12, 1, 0, 0, tzinfo=UTC)) <= timedelta(seconds=30)  # 08:00 SGT on 1 Dec
    assert sgt_day(now) == sgt_day(real)


def test_reset_demo_leaves_non_demo_data_untouched(owner_session):
    s = owner_session
    other = make_centre(s)
    staff, _ = make_staff(s, other)
    staff.email = "other.staff@example.com"  # the factory's staffN@ addresses can collide with the demo logins
    senior, _ = make_senior(s, other)
    s.add(AuditEntry(centre_id=other.id, actor_id=staff.id, action="senior.viewed", entity_type="senior",
                     entity_id=str(senior.user_id), at=DEMO_NOW))
    s.add(Message(user_id=staff.id, channel="in_app", body="keep me", created_at=DEMO_NOW))
    s.commit()
    real = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)

    def counts():
        return {
            "demo_users": s.scalar(select(func.count(User.id)).where(User.is_demo)),
            "demo_centres": s.scalar(select(func.count(Centre.id)).where(Centre.is_demo)),
            "demo_audit": s.scalar(select(func.count(AuditEntry.id)).where(AuditEntry.centre_id != other.id)),
            "demo_messages": s.scalar(select(func.count(Message.id)).where(Message.user_id != staff.id)),
            "checkins": s.scalar(select(func.count(Checkin.id))), "escalations": s.scalar(select(func.count(Escalation.id))),
            "lots": s.scalar(select(func.count(StockLot.id))), "pledges": s.scalar(select(func.count(Pledge.id))),
            "follow_ups": s.scalar(select(func.count(FollowUp.id))),
        }

    reset_demo(s, real)
    first = counts()
    reset_demo(s, real)
    assert counts() == first  # idempotent: a second run leaves the same amount of demo data
    assert first["demo_centres"] == 1 and first["demo_users"] > 20 and first["demo_audit"] > 10
    assert first["follow_ups"] == 1
    assert s.get(Centre, other.id) is not None and not s.get(Centre, other.id).is_demo
    assert s.get(User, staff.id) and s.get(Senior, senior.user_id)
    assert s.scalar(select(func.count(AuditEntry.id)).where(AuditEntry.centre_id == other.id)) == 1
    assert s.scalars(select(Message).where(Message.user_id == staff.id)).one().body == "keep me"


def test_meal_order_columns_fit_the_real_directory_ids(owner_session):
    """The directory's real ids reach 78 characters; an order for any seeded stall must be storable."""
    stalls = json.loads((HAWKER_DATA / "stalls.json").read_text())
    longest_centre = max(stalls, key=len)
    longest_dish = max((d["id"] for v in stalls.values() for st in v for d in st["dishes"]), key=len)
    s = owner_session
    senior = _seniors(s, _demo(s))[0]
    s.add(MealOrder(senior_id=senior.user_id, day=date(2026, 12, 1), meal="dinner", centre_id=longest_centre,
                    centre_name="x", stall_name="x", dish_id=longest_dish, dish_name="x", price_cents=300,
                    status="placed", created_at=DEMO_NOW))
    s.commit()


def test_meal_request_accepts_the_longest_real_dish_id():
    from app.schemas import MealIn
    stalls = json.loads((HAWKER_DATA / "stalls.json").read_text())
    longest = max((d["id"] for v in stalls.values() for st in v for d in st["dishes"]), key=len)
    assert MealIn(dish_id=longest, meal="lunch").dish_id == longest


def test_every_real_directory_id_passes_the_id_pattern():
    """The pattern that keeps path characters out of the directory's URL must not refuse a real centre or dish."""
    from app.schemas import DIRECTORY_ID_PATTERN
    centres = json.loads((HAWKER_DATA / "hawker_centres.json").read_text())
    stalls = json.loads((HAWKER_DATA / "stalls.json").read_text())
    ids = [c["id"] for c in centres] + [d["id"] for v in stalls.values() for st in v for d in st["dishes"]]
    assert len(ids) > 100 and all(re.fullmatch(DIRECTORY_ID_PATTERN, i) for i in ids)


def test_seed_meal_names_match_the_directory_in_both_languages(owner_session):
    """The seeded past orders read like the orders the real directory would produce."""
    stalls = json.loads((HAWKER_DATA / "stalls.json").read_text())
    dishes = {d["id"]: (st, d) for v in stalls.values() for st in v for d in st["dishes"]}
    _demo(owner_session)
    orders = list(owner_session.scalars(select(MealOrder)))
    assert orders
    for o in orders:
        stall, dish = dishes[o.dish_id]
        assert (o.stall_name, o.stall_name_zh) == (stall["name"], stall["name_zh"]), o.dish_id
        assert (o.dish_name, o.dish_name_zh) == (dish["name"], dish["name_zh"]), o.dish_id
