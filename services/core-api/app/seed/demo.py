"""The demo centre: a lived-in Active Ageing Centre in Bukit Merah, built relative to the demo "now".

Fictional people, fictional addresses (Blk numbers and unit numbers are made up), `example.com` emails, phones in a
number range that is not issued. Demo credentials are written here and in the README only.

Today (the SGT date of `now`) is nearly empty on purpose: only Mdm Tan and Mr Lim have yet to check in, no case is
open today and no meal is ordered, so the demo script can run from the start. The 28 days before it carry the history.
"""

import os
import random
import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.i18n import render, text
from app.models import (Absence, Allocation, AuditEntry, Centre, Checkin, Escalation, FollowUp, ItemRequest, MealOrder,
                        Message, Pledge, Senior, SeniorContact, StockLot, Task, User)
from app.security.passwords import hash_password
from app.sgt import sgt_datetime, sgt_day

DEMO_CENTRE_NAME = "Demo Active Ageing Centre"
DEMO_PASSWORD = "demo-pass-2026"  # staff, volunteers, family and donors
DEMO_PIN = "246810"  # every senior
HISTORY_DAYS = 28

# People who sign in with an email and the shared password: (key, role, name, email)
STAFF = [("priya", "Priya Nair", "staff@example.com"), ("daniel", "Daniel Koh", "staff2@example.com")]
VOLUNTEERS = [("ahmad", "Ahmad Ismail", "ahmad@example.com"), ("weijie", "Ong Wei Jie", "weijie@example.com"),
              ("siti", "Siti Rahman", "siti@example.com"), ("kumar", "Kumar Raj", "kumar@example.com")]
FAMILY = [("meiling", "Lim Mei Ling", "meiling@example.com"), ("weiming", "Tan Wei Ming", "weiming@example.com"),
          ("rachel", "Rachel Wong", "rachel@example.com"), ("joseph", "Joseph Wong", "joseph@example.com"),
          ("jiahao", "Chen Jia Hao", "jiahao@example.com"), ("aisyah", "Nur Aisyah", "aisyah@example.com"),
          ("liting", "Goh Li Ting", "liting@example.com"), ("huimin", "Ng Hui Min", "huimin@example.com")]
DONORS = [("grace", "Grace Chua", "donor@example.com"), ("heng", "Heng Kah Seng", "donor2@example.com")]
# Who reads Chinese: one senior and her family contact. Everyone else, the lead demo accounts among them, reads English.
CHINESE_READERS = {"ng", "huimin"}


@dataclass(frozen=True)
class SeniorSpec:
    key: str
    name: str
    phone: str
    address: str
    x: float  # SVY21 metres, within about 500 m of (26394, 29834)
    y: float
    contacts: tuple[str, ...] = ()  # family keys, priority 1 first
    diet: tuple[str, ...] = ()
    staff_notes: str | None = None
    care_note: str | None = None


SENIORS = [
    SeniorSpec("tan", "Tan Ah Mei", "+6580000001", "Blk 120 Bukit Merah View, #05-112", 26370, 29900, ("weiming",),
               ("less_oil_salt", "no_beef"), "Prefers lunch delivered close to 12:30. Uses the tablet with one hand."),
    SeniorSpec("lim", "Lim Boon Huat", "+6580000002", "Blk 118 Bukit Merah View, #08-34", 26420, 29780, ("meiling",),
               (), "Phone battery often runs flat. Daughter works shifts and replies within the hour.",
               "Hard of hearing — ring twice and wait"),
    SeniorSpec("wong", "Wong Siew Lan", "+6580000003", "Blk 166 Bukit Merah Central, #11-205", 26250, 29700,
               ("rachel", "joseph"), ("soft", "no_beef"), None, "Door is on the latch; call out before entering"),
    SeniorSpec("rajan", "Rajan Pillai", "+6580000004", "Blk 82 Redhill Close, #03-401", 26500, 29900, (), (),
               "No family in Singapore. Neighbour at #03-403 has a spare key.", "Knock loudly; keeps a radio on"),
    SeniorSpec("chen", "Chen Mei Hua", "+6580000005", "Blk 79 Redhill Lane, #02-75", 26300, 30080, ("jiahao",), ("soft",)),
    SeniorSpec("yusof", "Mohd Yusof bin Hassan", "+6580000006", "Blk 156 Bukit Merah Central, #06-18", 26180, 29620,
               ("aisyah",), ("no_pork",), None, "Uses a walking frame; allow time to reach the door"),
    SeniorSpec("goh", "Goh Kim Seng", "+6580000007", "Blk 121 Bukit Merah View, #12-89", 26650, 29700, ("liting",), ()),
    SeniorSpec("ng", "Ng Poh Choo", "+6580000008", "Blk 88 Redhill Close, #09-146", 26590, 29980, ("huimin",),
               ("less_oil_salt",), "Visits her sister in Johor Bahru some weekends."),
]


@dataclass
class _Build:
    session: Session
    now: datetime
    today: date
    users: dict[str, User] = field(default_factory=dict)
    audit: list[tuple[datetime, int | None, str, str, str, dict]] = field(default_factory=list)

    def at(self, days_ago: int, hh: int, mm: int = 0) -> datetime:
        return sgt_datetime(self.today - timedelta(days=days_ago), time(hh, mm))

    def day(self, days_ago: int) -> date:
        return self.today - timedelta(days=days_ago)

    def log(self, at: datetime, actor: str | None, action: str, entity_type: str, entity_id: int, **detail) -> None:
        actor_id = self.users[actor].id if actor else None
        self.audit.append((at, actor_id, action, entity_type, str(entity_id), detail))

    def body(self, key: str, sentence) -> str:
        """A message for this person, in the language they read."""
        return render(sentence, self.users[key].language)

    def sms_and_app(self, family_key: str, senior: SeniorSpec, at: datetime) -> None:
        body = self.body(family_key, text("notice.family_missed", name=senior.name))
        for channel in ("sms", "in_app"):
            self.session.add(Message(user_id=self.users[family_key].id, channel=channel, body=body, created_at=at,
                                     read_at=at + timedelta(minutes=6)))

    def tell_staff(self, senior: SeniorSpec, at: datetime, family: bool) -> None:
        sentence = text("notice.centre_missed_family" if family else "notice.centre_missed_no_family", name=senior.name)
        for key, *_ in STAFF:
            self.session.add(Message(user_id=self.users[key].id, channel="in_app", body=self.body(key, sentence),
                                     created_at=at, read_at=at + timedelta(minutes=9)))


def _language(key: str) -> str:
    return "zh" if key in CHINESE_READERS else "en"


def demo_credentials() -> tuple[str, str]:
    if os.getenv("CLASSROOM", "").lower() not in ("true", "yes", "1", "on"):
        return DEMO_PASSWORD, DEMO_PIN
    password, pin = os.getenv("CLASSROOM_PASSWORD", ""), os.getenv("CLASSROOM_PIN", "")
    if not 16 <= len(password) <= 128 or not re.fullmatch("[0-9]{6}", pin) or pin == DEMO_PIN:
        raise RuntimeError("Set a private classroom password and a separate six-digit PIN.")
    return password, pin


def _add_users(b: _Build, centre: Centre) -> None:
    created = b.at(HISTORY_DAYS + 2, 9)
    password, pin = map(hash_password, demo_credentials())
    for rows, role in ((STAFF, "staff"), (VOLUNTEERS, "volunteer"), (FAMILY, "family"), (DONORS, "donor")):
        for key, name, email in rows:
            b.users[key] = User(centre_id=centre.id, role=role, name=name, email=email, secret_hash=password,
                                is_demo=True, created_at=created, language=_language(key))
    for spec in SENIORS:
        b.users[spec.key] = User(centre_id=centre.id, role="senior", name=spec.name, phone=spec.phone,
                                 secret_hash=pin, is_demo=True, created_at=created, language=_language(spec.key))
    b.session.add_all(b.users.values())
    b.session.flush()
    for spec in SENIORS:
        user = b.users[spec.key]
        b.session.add(Senior(user_id=user.id, address=spec.address, x=spec.x, y=spec.y, diet_flags=list(spec.diet),
                             consent_at=created, consent_recorded_by=b.users["priya"].id,
                             staff_notes=spec.staff_notes, care_note=spec.care_note))
        b.session.flush()
        b.log(created, "priya", "senior.created", "senior", user.id)
        for priority, family_key in enumerate(spec.contacts, start=1):
            b.session.add(SeniorContact(senior_id=user.id, family_id=b.users[family_key].id, priority=priority))
            b.log(created + timedelta(minutes=5 * priority), "priya", "senior.contact_added", "senior", user.id,
                  family_id=b.users[family_key].id, priority=priority)
    b.session.flush()


# Days (ago) that a senior has no ordinary check-in: a case, or an absence.
def _spec(key: str) -> SeniorSpec:
    return next(s for s in SENIORS if s.key == key)


def _escalation(b: _Build, key: str, days_ago: int, *, family: bool, reply_ok: bool = False, centre_alert: int | None = None,
                close: tuple[str, str, datetime] | None = None) -> Escalation:
    """One past case. `close` is (outcome, closer key, closed_at)."""
    spec = _spec(key)
    sid = b.users[key].id
    opened = b.at(days_ago, 10, 0)
    e = Escalation(senior_id=sid, day=b.day(days_ago), opened_at=opened)
    if family:
        e.family_notified_at = opened
        b.sms_and_app(spec.contacts[0], spec, opened)
    if reply_ok:
        e.family_reply, e.family_reply_at = "reached_ok", opened + timedelta(minutes=22)
    if centre_alert is not None:
        e.centre_alerted_at = opened + timedelta(minutes=centre_alert)
        b.tell_staff(spec, e.centre_alerted_at, family)
    if close is not None:
        e.outcome, closer, e.closed_at = close
        e.closed_by = b.users[closer].id
    b.session.add(e)
    b.session.flush()
    b.log(opened, None, "escalation.opened", "escalation", e.id, senior_id=sid, day=e.day.isoformat())
    if family:
        b.log(opened, None, "escalation.family_notified", "escalation", e.id)
    if reply_ok:
        b.log(e.family_reply_at, spec.contacts[0], "escalation.family_reply", "escalation", e.id, reply="reached_ok")
    if centre_alert is not None:
        b.log(e.centre_alerted_at, None, "escalation.centre_alerted", "escalation", e.id)
    if close is not None:
        b.log(e.closed_at, close[1], "escalation.closed", "escalation", e.id, outcome=e.outcome)
    return e


def _checkin(b: _Build, key: str, days_ago: int, at: datetime, source: str, mood: str | None,
             recorder: str) -> Checkin:
    c = Checkin(senior_id=b.users[key].id, day=b.day(days_ago), at=at, source=source, mood=mood,
                recorded_by=b.users[recorder].id)
    b.session.add(c)
    b.session.flush()
    if source != "self" or days_ago in ESCALATION_DAYS.get(key, ()):
        b.log(at, recorder, "checkin.recorded", "checkin", c.id, senior_id=b.users[key].id, source=source)
    return c


# Days with a case or an absence, per senior: no ordinary check-in on those days.
ESCALATION_DAYS = {"lim": (12,), "yusof": (5,), "ng": (20,), "goh": (9,), "rajan": (16, 1)}


def _history(b: _Build) -> None:
    rng = random.Random(20261)
    s = b.session
    # Absences. Chen is in hospital from yesterday, so she is away today.
    for key, start, end, reason, who in (("ng", 16, 13, "Visiting family in JB", "priya"),
                                         ("chen", 1, -4, "In hospital (knee surgery)", "daniel")):
        s.add(Absence(senior_id=b.users[key].id, start_day=b.day(start), end_day=b.day(end), reason=reason,
                      created_by=b.users[who].id))
        b.log(b.at(max(start, 1), 9, 30), who, "absence.added", "senior", b.users[key].id,
              start_day=b.day(start).isoformat(), end_day=b.day(end).isoformat(), reason=reason)
    s.flush()
    skip = {k: set(v) for k, v in ESCALATION_DAYS.items()}
    for k in ("ng",):
        skip[k] |= set(range(13, 17))
    skip.setdefault("chen", set()).add(1)
    for spec in SENIORS:
        for days_ago in range(HISTORY_DAYS, 0, -1):
            if days_ago in skip.get(spec.key, ()):
                continue
            minute = rng.randint(7 * 60 + 5, 9 * 60 + 50)
            at = b.at(days_ago, minute // 60, minute % 60)
            by_staff = spec.key == "yusof" and rng.random() < 0.25  # staff ring and check him in
            mood = rng.choices(["good", "okay", "not_good"], [0.65, 0.3, 0.05])[0]
            _checkin(b, spec.key, days_ago, at, "staff" if by_staff else "self", mood,
                     "priya" if by_staff else spec.key)
    # Today: everyone but Mdm Tan, Mr Lim and Chen (away) has already checked in, so the script has two seniors left.
    # Mr Goh said "I don't feel well", so the board opens with one call-back for staff.
    for i, key in enumerate(("wong", "rajan", "yusof", "goh", "ng")):
        at = b.at(0, 7, 5 + i * 11 + rng.randint(0, 5))
        staff_made = key in ("yusof", "ng")
        mood = rng.choice(["good", "okay"])
        c = _checkin(b, key, 0, at, "staff" if staff_made else "self", "not_good" if key == "goh" else mood,
                     "priya" if staff_made else key)
        if key == "goh":
            item = FollowUp(centre_id=b.users[key].centre_id, senior_id=c.senior_id, day=c.day,
                            reason="mood_not_good", created_at=at)
            s.add(item)
            s.flush()
            b.log(at, key, "follow_up.created", "follow_up", item.id, reason="mood_not_good")
    # Past cases, each ending a different way.
    _escalation(b, "lim", 12, family=True, reply_ok=True,
                close=("family_confirmed_ok", "meiling", b.at(12, 10, 22)))
    _escalation(b, "yusof", 5, family=True, close=("late_checkin", "yusof", b.at(5, 10, 40)))
    _checkin(b, "yusof", 5, b.at(5, 10, 40), "self", "okay", "yusof")
    _escalation(b, "ng", 20, family=True, close=("late_checkin", "daniel", b.at(20, 11, 5)))
    _checkin(b, "ng", 20, b.at(20, 11, 5), "staff", None, "daniel")
    goh = _escalation(b, "goh", 9, family=True, centre_alert=60, close=("volunteer_seen_well", "weijie", b.at(9, 12, 15)))
    visit = Task(centre_id=b.users["goh"].centre_id, kind="visit", senior_id=b.users["goh"].id, escalation_id=goh.id,
                 window_start=b.at(9, 11, 5), window_end=b.at(9, 13, 5), volunteer_id=b.users["weijie"].id, status="done",
                 seen_well=True, note="Seen well. Was at the clinic and left his phone at home.",
                 completed_at=b.at(9, 12, 15))
    s.add(visit)
    notice = text("notice.new_task_by_today", kind=text("task_what.visit"), name=_spec("goh").name, time="13:05")
    s.add(Message(user_id=b.users["weijie"].id, channel="in_app", body=b.body("weijie", notice),
                  created_at=b.at(9, 11, 5), read_at=b.at(9, 11, 20)))
    s.flush()
    b.log(b.at(9, 11, 5), "priya", "task.created", "task", visit.id, kind="visit", volunteer_id=b.users["weijie"].id)
    b.log(b.at(9, 12, 15), "weijie", "task.done", "task", visit.id, seen_well=True)
    _checkin(b, "goh", 9, b.at(9, 12, 15), "volunteer", None, "weijie")
    # Rajan has no family: a closed case, then yesterday's case which is still open.
    _escalation(b, "rajan", 16, family=False, centre_alert=0, close=("ok_forgot", "priya", b.at(16, 10, 50)))
    _escalation(b, "rajan", 1, family=False, centre_alert=0)


MEAL_STALLS = {
    "r85": ("redhill-lane-blk-85-redhill-food-centre", "Redhill Lane Blk 85 (Redhill Food Centre)"),
    "r79": ("redhill-lane-blk-79-redhill-market", "Redhill Lane Blk 79 (Redhill Market)"),
    "bmc": ("bukit-merah-central-blk-163-bukit-merah-central-food-centre",
            "Bukit Merah Central Blk 163 (Bukit Merah Central Food Centre)"),
}
# (days ago, senior, centre, stall no, stall name, stall name zh, dish no, dish name, dish name zh, cents, tags,
# volunteer): the names are those of hawker-directory's data/stalls.json
PAST_MEALS = [
    (1, "tan", "r85", 1, "Redhill Fishball Noodles", "红山鱼圆面", 1, "Fishball noodle soup", "鱼圆面汤", 400,
     ["less_oil_salt", "soft"], "ahmad"),
    (2, "tan", "r85", 3, "Teck Seng Hainanese Rice", "德成海南饭", 1, "Poached chicken rice", "白切鸡饭", 450,
     ["less_oil_salt", "soft"], "ahmad"),
    (8, "tan", "bmc", 2, "Sunrise Economy Rice", "日出经济饭", 4, "Steamed egg with vegetables rice", "蒸蛋蔬菜饭",
     450, ["soft", "less_oil_salt"], "siti"),
    (9, "tan", "bmc", 1, "Ah Lian Porridge", "阿莲粥品", 2, "Fish slice porridge", "鱼片粥", 400,
     ["soft", "less_oil_salt"], "ahmad"),
    (3, "wong", "r79", 2, "Fresh Soy Bean Corner", "鲜豆浆小站", 4, "Steamed egg custard", "蒸蛋", 330,
     ["soft", "less_oil_salt"], "kumar"),
    (10, "wong", "bmc", 1, "Ah Lian Porridge", "阿莲粥品", 5, "Chicken porridge", "鸡肉粥", 380,
     ["soft", "less_oil_salt"], "siti"),
    (2, "ng", "r79", 1, "Mdm Tan Peranakan Kitchen", "陈女士娘惹小厨", 5, "Steamed otak with rice", "蒸乌达配饭", 450,
     ["soft", "less_oil_salt"], "weijie"),
    (8, "yusof", "r85", 3, "Teck Seng Hainanese Rice", "德成海南饭", 2, "Soy sauce chicken rice", "豉油鸡饭", 450,
     ["soft"], "kumar"),
]


def _meals(b: _Build) -> None:
    for (days_ago, senior, centre, stall_no, stall, stall_zh, dish_no, dish, dish_zh, cents, tags,
         volunteer) in PAST_MEALS:
        centre_id, centre_name = MEAL_STALLS[centre]
        order = MealOrder(senior_id=b.users[senior].id, day=b.day(days_ago), meal="lunch", centre_id=centre_id,
                          centre_name=centre_name, stall_name=stall, stall_name_zh=stall_zh,
                          dish_id=f"{centre_id}-s{stall_no}-d{dish_no}", dish_name=dish, dish_name_zh=dish_zh,
                          price_cents=cents, tags=tags, status="delivered",
                          created_at=b.at(days_ago, 8, 40))
        b.session.add(order)
        b.session.flush()
        task = Task(centre_id=b.users[senior].centre_id, kind="meal", senior_id=b.users[senior].id,
                    meal_order_id=order.id, window_start=b.at(days_ago, 12), window_end=b.at(days_ago, 13),
                    volunteer_id=b.users[volunteer].id, status="done", seen_well=True,
                    completed_at=b.at(days_ago, 12, 31))
        b.session.add(task)
        b.session.flush()
        b.log(order.created_at, senior, "meal.ordered", "meal_order", order.id, dish_id=order.dish_id)
        b.log(order.created_at + timedelta(minutes=2), "priya", "task.assigned", "task", task.id,
              volunteer_id=b.users[volunteer].id)
        b.log(task.completed_at, volunteer, "task.done", "task", task.id, seen_well=True)


def _pledge(b: _Build, donor: str, category: str, qty: int, expiry: int | None, condition: str, dropped_ago: int,
            received: int | None) -> tuple[Pledge, StockLot | None]:
    drop = b.day(dropped_ago)
    pledge = Pledge(centre_id=b.users[donor].centre_id, donor_id=b.users[donor].id, category=category, qty=qty,
                    expiry_date=b.today + timedelta(days=expiry) if expiry is not None else None, condition=condition,
                    drop_off_date=drop, created_at=b.at(max(dropped_ago + 2, 1), 14))
    b.session.add(pledge)
    b.session.flush()
    b.log(pledge.created_at, donor, "pledge.created", "pledge", pledge.id, category=category, qty=qty)
    if received is None:
        return pledge, None
    pledge.status, pledge.received_qty, pledge.received_at = "received", received, b.at(dropped_ago, 11)
    lot = StockLot(centre_id=pledge.centre_id, category=category, pledge_id=pledge.id, qty_received=received,
                   qty_remaining=received, expiry_date=pledge.expiry_date, received_at=pledge.received_at)
    b.session.add(lot)
    b.session.flush()
    b.log(pledge.received_at, "priya", "pledge.received", "pledge", pledge.id, qty=received, lot_id=lot.id)
    return pledge, lot


def _request(b: _Build, senior: str, lot: StockLot | None, category: str, qty: int, delivery: str, status: str,
             created_ago: int, volunteer: str = "siti") -> ItemRequest:
    created = b.at(created_ago, 10, 15)
    r = ItemRequest(centre_id=b.users[senior].centre_id, senior_id=b.users[senior].id, category=category, qty=qty,
                    delivery=delivery, status=status, created_at=created)
    if lot is not None:
        r.allocated_at = created
    b.session.add(r)
    b.session.flush()
    b.log(created, senior, "item_request.created", "item_request", r.id, category=category, qty=qty, delivery=delivery)
    if lot is not None:
        b.session.add(Allocation(request_id=r.id, lot_id=lot.id, qty=qty))
        lot.qty_remaining -= qty
        b.log(created, senior, "item_request.allocated", "item_request", r.id, lots=[{"lot_id": lot.id, "qty": qty}])
        if delivery == "deliver":
            task = Task(centre_id=r.centre_id, kind="goods", senior_id=r.senior_id, item_request_id=r.id,
                        window_start=created, window_end=sgt_datetime(sgt_day(created) + timedelta(days=2), time(18, 0)))
            if status == "delivered":
                task.status, task.volunteer_id, task.seen_well = "done", b.users[volunteer].id, True
                task.completed_at = created + timedelta(days=1, hours=2)
            b.session.add(task)
            b.session.flush()
            b.log(created, senior, "task.created", "task", task.id, kind="goods")
            if status == "delivered":
                b.log(task.completed_at, volunteer, "task.done", "task", task.id, seen_well=True)
    return r


def _donations(b: _Build) -> None:
    # Rice is fully given out, so a rice pledge made during the demo is the stock the next request draws from
    # (first-expiry-first-out would otherwise take the old lot, and the new donor would see "distributed 0").
    _, rice1 = _pledge(b, "heng", "rice", 4, 150, "new", 26, 4)
    _, rice2 = _pledge(b, "grace", "rice", 3, 100, "new", 12, 3)
    _, oil = _pledge(b, "grace", "oil", 12, 21, "new", 14, 12)  # the lot that is close to expiry
    _, diapers = _pledge(b, "heng", "adult_diapers", 20, None, "new", 18, 20)
    _pledge(b, "heng", "canned", 12, -6, "new", 50, 12)  # expired, not yet written off
    _pledge(b, "grace", "wet_wipes", 10, None, "new", -3, None)  # promised for the day after tomorrow
    # Promised for 14 days ago and never dropped off: the first tick today (00:10) made it void.
    void, _ = _pledge(b, "grace", "milk_powder", 2, 120, "new", 14, None)
    void.status = "void"
    b.log(b.at(0, 0, 10), None, "pledge.voided", "pledge", void.id, drop_off_date=void.drop_off_date.isoformat())
    for senior, ago in (("wong", 24), ("yusof", 22), ("goh", 20), ("ng", 18)):
        _request(b, senior, rice1, "rice", 1, "collect", "collected", ago)
    for senior, ago in (("rajan", 11), ("lim", 10), ("chen", 9)):
        _request(b, senior, rice2, "rice", 1, "collect", "collected", ago)
    _request(b, "wong", oil, "oil", 1, "deliver", "delivered", 8)
    _request(b, "lim", oil, "oil", 1, "collect", "collected", 6)
    _request(b, "yusof", diapers, "adult_diapers", 2, "deliver", "delivered", 7, volunteer="kumar")
    _request(b, "goh", diapers, "adult_diapers", 2, "deliver", "allocated", 1)  # a delivery waiting for a volunteer
    _request(b, "tan", oil, "oil", 1, "collect", "allocated", 1)  # set aside: ready for Tan Ah Mei to collect
    _request(b, "wong", None, "milk_powder", 1, "deliver", "queued", 2)  # no stock yet


def _views(b: _Build) -> None:
    """Who has been reading profiles: the staff's own trail in the activity log."""
    lim = b.users["lim"].id
    for ago, hour, who, key in [(1, 9, "daniel", "lim"), (3, 14, "priya", "lim"), (6, 10, "priya", "tan"),
                                (6, 11, "daniel", "rajan"), (9, 11, "priya", "goh"), (2, 15, "daniel", "wong"),
                                (4, 9, "priya", "chen"), (7, 16, "daniel", "yusof")]:
        b.log(b.at(ago, hour, 20), who, "senior.viewed", "senior", b.users[key].id)
    b.log(b.now - timedelta(minutes=15), "daniel", "senior.viewed", "senior", lim)


def build_demo(session: Session, now: datetime, offset_minutes: int = 0) -> Centre:
    """Create the demo centre and everything in it. `now` is the demo clock's moment; commits."""
    centre = Centre(name=DEMO_CENTRE_NAME, is_demo=True, demo_offset_minutes=offset_minutes)
    session.add(centre)
    session.flush()
    b = _Build(session=session, now=now, today=sgt_day(now))
    _add_users(b, centre)
    _history(b)
    _meals(b)
    _donations(b)
    _views(b)
    for at, actor_id, action, entity_type, entity_id, detail in sorted(b.audit, key=lambda row: row[0]):
        session.add(AuditEntry(centre_id=centre.id, actor_id=actor_id, action=action, entity_type=entity_type,
                               entity_id=entity_id, detail=detail, at=at))
        session.flush()  # in time order, so the log's ids read in time order too
    session.commit()
    return centre


def demo_logins() -> list[str]:
    lines = [f"staff        {email}  /  {DEMO_PASSWORD}" for _, _, email in STAFF]
    lines += [f"volunteer    {email}  /  {DEMO_PASSWORD}" for _, _, email in VOLUNTEERS]
    lines += [f"family       {email}  /  {DEMO_PASSWORD}" for _, _, email in FAMILY[:3]]
    lines += [f"donor        {email}  /  {DEMO_PASSWORD}" for _, _, email in DONORS]
    lines += [f"senior       {s.phone}  PIN {DEMO_PIN}  ({s.name})" for s in SENIORS]
    return lines
