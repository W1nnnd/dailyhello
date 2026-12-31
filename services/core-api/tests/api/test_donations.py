import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Allocation, AuditEntry, ItemCategory, ItemRequest, Pledge, StockLot, Task, User
from tests.factories import keys, make_centre, messages, make_donor, make_senior, make_staff, make_volunteer

TODAY = date(2026, 12, 1)  # the `clock` fixture reads 10:00 SGT on this day
FAR = "2027-06-01"
DONOR_KEYS = {"id", "category", "qty", "status", "received", "distributed", "remaining", "written_off"}


class World:
    """One centre with staff, a donor, a volunteer and a senior, and helpers for the donation routes."""

    def __init__(self, client, db):
        self.client, self.db = client, db
        self.centre = make_centre(db)
        self.staff, self.staff_h = make_staff(db, self.centre)
        self.donor, self.donor_h = make_donor(db, self.centre)
        self.vol, self.vol_h = make_volunteer(db, self.centre)
        self.senior, self.senior_h = make_senior(db, self.centre, name="Mdm Tan")

    def pledge(self, category="rice", qty=1, expiry=FAR, condition="new", drop_off="2026-12-01", headers=None):
        body = {"category": category, "qty": qty, "expiry_date": expiry, "condition": condition,
                "drop_off_date": drop_off}
        return self.client.post("/api/pledges", json=body, headers=headers or self.donor_h)

    def stock(self, category="rice", qty=1, expiry=FAR, receive=None):
        """A pledge that staff have counted in; returns the pledge id."""
        r = self.pledge(category, qty, expiry)
        assert r.status_code == 201, r.text
        pid = r.json()["id"]
        r = self.client.post(f"/api/pledges/{pid}/receive", json={"qty": receive or qty}, headers=self.staff_h)
        assert r.status_code == 200, r.text
        return pid

    def request(self, category="rice", qty=1, delivery="collect", headers=None):
        return self.client.post("/api/me/item-requests", json={"category": category, "qty": qty, "delivery": delivery},
                                headers=headers or self.senior_h)

    def lots(self, category="rice"):
        self.db.expire_all()
        return list(self.db.scalars(select(StockLot).where(StockLot.category == category).order_by(StockLot.id)))


@pytest.fixture
def w(client, db):
    return World(client, db)


# ---- pledges ----

def test_donor_pledges_and_gets_status_pledged(w):
    r = w.pledge("rice", 3)
    assert r.status_code == 201
    assert r.json()["status"] == "pledged" and r.json()["category"] == "rice" and r.json()["qty"] == 3
    pledge = w.db.get(Pledge, r.json()["id"])
    assert pledge.centre_id == w.centre.id and pledge.donor_id == w.donor.id


@pytest.mark.parametrize("kwargs,code", [
    (dict(drop_off="2026-11-30"), "drop_off_in_past"),
    (dict(expiry="2026-12-30"), "short_shelf_life"),  # 29 days
    (dict(expiry=None), "expiry_required"),
    (dict(category="fan", expiry=None, condition="used"), "appliance_must_be_new"),
])
def test_pledge_rules(w, kwargs, code):
    r = w.pledge(**kwargs)
    assert r.status_code == 422 and r.json()["error"] == code, r.text


def test_pledge_shelf_life_runs_from_the_drop_off_date(w):
    assert w.pledge(expiry="2027-01-04", drop_off="2026-12-06").json()["error"] == "short_shelf_life"  # 29 days
    assert w.pledge(expiry="2027-01-05", drop_off="2026-12-06").status_code == 201  # 30 days


def test_pledge_input_checks(w):
    assert w.pledge(qty=0).status_code == 422
    assert w.pledge(category="gold").json()["error"] == "unknown_category"
    assert w.pledge(headers=w.staff_h).status_code == 403
    assert w.pledge(headers=w.senior_h).status_code == 403
    assert w.client.post("/api/pledges", json={}).status_code == 401


# ---- receiving ----

def test_staff_receive_creates_a_lot_with_the_pledge_expiry(w):
    pid = w.pledge("rice", 5, expiry="2027-03-01").json()["id"]
    r = w.client.post(f"/api/pledges/{pid}/receive", json={"qty": 4}, headers=w.staff_h)
    assert r.status_code == 200 and r.json()["status"] == "received"
    [lot] = w.lots()
    assert (lot.qty_received, lot.qty_remaining, lot.expiry_date, lot.pledge_id, lot.centre_id) == (
        4, 4, date(2027, 3, 1), pid, w.centre.id)
    pledge = w.db.get(Pledge, pid)
    assert pledge.status == "received" and pledge.received_qty == 4 and pledge.received_at is not None


def test_receive_rules(w):
    pid = w.pledge("rice", 2).json()["id"]
    for bad in (0, 3):
        r = w.client.post(f"/api/pledges/{pid}/receive", json={"qty": bad}, headers=w.staff_h)
        assert r.status_code == 422 and r.json()["error"] == "bad_quantity"
    assert w.client.post(f"/api/pledges/{pid}/receive", json={"qty": 1}, headers=w.donor_h).status_code == 403
    _, outsider = make_staff(w.db, make_centre(w.db))
    assert w.client.post(f"/api/pledges/{pid}/receive", json={"qty": 1}, headers=outsider).status_code == 404
    assert w.client.post("/api/pledges/999/receive", json={"qty": 1}, headers=w.staff_h).status_code == 404
    assert w.client.post(f"/api/pledges/{pid}/receive", json={"qty": 1}, headers=w.staff_h).status_code == 200
    assert w.client.post(f"/api/pledges/{pid}/receive", json={"qty": 1}, headers=w.staff_h).status_code == 409
    assert len(w.lots()) == 1


# ---- requests and monthly limits ----

def test_request_is_allocated_at_once_when_stock_allows(w):
    w.stock("rice", 2)
    r = w.request("rice", 1)
    assert r.status_code == 201 and r.json()["status"] == "allocated" and r.json()["delivery"] == "collect"
    [lot] = w.lots()
    assert lot.qty_remaining == 1
    [a] = w.db.scalars(select(Allocation))
    assert (a.request_id, a.lot_id, a.qty) == (r.json()["id"], lot.id, 1)
    assert w.db.scalars(select(Task)).first() is None  # collect: no delivery task


def test_over_limit_refusal_names_a_category_the_catalogue_lacks_by_its_database_name(w, owner_session):
    """A category added to the database without a catalogue entry is still refused in words, never with a 500."""
    owner_session.add(ItemCategory(code="umbrella", name="Umbrella", monthly_limit=1, is_food=False,
                                   is_appliance=False))
    owner_session.commit()
    try:
        r = w.request("umbrella", 2)
        assert r.status_code == 422 and r.json() == {"error": "over_monthly_limit",
                                                     "message": "You can ask for 1 Umbrella a month"}
        r = w.request("umbrella", 2, headers=w.senior_h | {"Accept-Language": "zh"})
        assert r.status_code == 422 and r.json() == {"error": "over_monthly_limit",
                                                     "message": "您每月最多可以申请 1 件 Umbrella"}
    finally:
        owner_session.query(ItemCategory).filter_by(code="umbrella").delete()  # reference data the other tests read
        owner_session.commit()


def test_request_over_monthly_limit_is_refused(w, clock):
    w.stock("rice", 5)
    assert w.request("rice", 1).status_code == 201
    r = w.request("rice", 1)
    assert r.status_code == 422 and r.json()["error"] == "over_monthly_limit"
    assert w.request("canned", 7).json()["error"] == "over_monthly_limit"
    assert w.request("gold", 1).status_code == 422
    assert w.request("rice", 0).status_code == 422


def test_the_month_is_the_singapore_calendar_month(w, clock):
    senior = w.senior.user_id

    def add(created_at, status="queued"):
        w.db.add(ItemRequest(centre_id=w.centre.id, senior_id=senior, category="rice", qty=1, delivery="collect",
                             status=status, created_at=created_at))
        w.db.commit()

    add(datetime(2026, 11, 30, 15, 30, tzinfo=UTC))  # 23:30 on 30 Nov SGT: last month
    assert w.request("rice", 1).status_code == 201
    w.db.query(ItemRequest).delete()
    w.db.commit()
    add(datetime(2026, 11, 30, 16, 30, tzinfo=UTC))  # 00:30 on 1 Dec SGT: this month
    assert w.request("rice", 1).json()["error"] == "over_monthly_limit"
    w.db.query(ItemRequest).delete()
    w.db.commit()
    add(datetime(2026, 12, 1, 1, 0, tzinfo=UTC), status="cancelled")  # cancelled requests do not count
    assert w.request("rice", 1).status_code == 201


def test_my_items_lists_every_category_with_allowance_and_stock(w):
    w.stock("rice", 1)
    w.request("rice", 1)
    w.stock("canned", 2)
    r = w.client.get("/api/me/items", headers=w.senior_h)
    assert r.status_code == 200
    items = {i["category"]: i for i in r.json()}
    assert set(items) == {"rice", "oil", "canned", "milk_powder", "adult_diapers", "wet_wipes", "fan", "kettle"}
    assert keys(r.json()) == {"category", "name", "in_stock", "allowance_left"}
    assert items["rice"] == {"category": "rice", "name": "Rice (5 kg bag)", "in_stock": False, "allowance_left": 0}
    assert items["canned"]["in_stock"] is True and items["canned"]["allowance_left"] == 6
    assert items["fan"]["name"] == "Fan" and items["kettle"]["name"] == "Electric kettle"
    assert w.client.get("/api/me/items", headers=w.staff_h).status_code == 403


# ---- queue ----

def test_out_of_stock_request_queues_and_is_filled_on_receive_oldest_first(w, clock):
    other, other_h = make_senior(w.db, w.centre, name="Mr Lim")
    first = w.request("rice", 1)
    clock.advance(minutes=5)
    second = w.request("rice", 1, headers=other_h)
    assert first.json()["status"] == "queued" and second.json()["status"] == "queued"
    w.stock("rice", 1)
    w.db.expire_all()
    assert w.db.get(ItemRequest, first.json()["id"]).status == "allocated"
    assert w.db.get(ItemRequest, second.json()["id"]).status == "queued"
    assert w.lots()[0].qty_remaining == 0
    w.stock("rice", 5)
    w.db.expire_all()
    assert w.db.get(ItemRequest, second.json()["id"]).status == "allocated"
    assert w.lots()[1].qty_remaining == 4


def test_queue_fill_is_strict_fifo_and_stops_at_the_first_unsatisfiable_request(w, clock):
    other, other_h = make_senior(w.db, w.centre, name="Mr Lim")
    big = w.request("canned", 3).json()["id"]
    clock.advance(minutes=1)
    small = w.request("canned", 1, headers=other_h).json()["id"]
    w.stock("canned", 2)  # not enough for the oldest, so the later small one must wait too
    w.db.expire_all()
    assert [w.db.get(ItemRequest, i).status for i in (big, small)] == ["queued", "queued"]
    assert w.lots("canned")[0].qty_remaining == 2
    w.stock("canned", 2)
    w.db.expire_all()
    assert [w.db.get(ItemRequest, i).status for i in (big, small)] == ["allocated", "allocated"]
    assert [l.qty_remaining for l in w.lots("canned")] == [0, 0]  # 3 for the first request, 1 for the second


def test_stock_never_mixes_across_centres(w):
    other_centre = make_centre(w.db)
    other_senior, other_h = make_senior(w.db, other_centre)
    w.stock("rice", 3)
    r = w.request("rice", 1, headers=other_h)
    assert r.json()["status"] == "queued"
    assert w.client.get("/api/me/items", headers=other_h).json()[0]["in_stock"] is False


# ---- FEFO, expiry, write-off ----

def test_allocation_takes_the_earliest_expiry_first_and_spans_lots(w):
    late = w.stock("canned", 2, expiry="2027-09-01")
    early = w.stock("canned", 2, expiry="2027-03-01")
    r = w.request("canned", 3)
    assert r.json()["status"] == "allocated"
    by_expiry = {l.expiry_date.isoformat(): l.qty_remaining for l in w.lots("canned")}
    assert by_expiry == {"2027-03-01": 0, "2027-09-01": 1}
    assert len(list(w.db.scalars(select(Allocation)))) == 2
    assert early and late


def test_expired_lot_cannot_be_allocated_and_can_be_written_off_with_reason(w, clock):
    w.stock("canned", 3, expiry="2027-02-01")
    clock.advance(days=90)  # 2027-03-01: the lot has expired
    r = w.request("canned", 1)
    assert r.status_code == 201 and r.json()["status"] == "queued"
    stock = w.client.get("/api/stock", headers=w.staff_h).json()
    [lot] = stock["lots"]
    assert lot["expired"] is True and lot["qty_remaining"] == 3 and lot["near_expiry"] is False
    path = f"/api/lots/{lot['id']}/write-off"
    r = w.client.post(path, json={"qty": 2, "reason": " "}, headers=w.staff_h)
    assert r.status_code == 422 and r.json()["error"] == "reason_required"
    for bad in (0, 4):
        r = w.client.post(path, json={"qty": bad, "reason": "Expired"}, headers=w.staff_h)
        assert r.status_code == 422 and r.json()["error"] == "bad_quantity"
    assert w.client.post(path, json={"qty": 2, "reason": "Expired"}, headers=w.donor_h).status_code == 403
    _, outsider = make_staff(w.db, make_centre(w.db))
    assert w.client.post(path, json={"qty": 2, "reason": "Expired"}, headers=outsider).status_code == 404
    r = w.client.post(path, json={"qty": 2, "reason": "Expired"}, headers=w.staff_h)
    assert r.status_code == 200 and r.json()["qty_remaining"] == 1
    [row] = w.lots("canned")
    assert (row.qty_remaining, row.written_off_qty, row.write_off_reason) == (1, 2, "Expired")


def test_a_fresh_lot_may_also_be_written_off(w):
    w.stock("rice", 2)
    lot = w.lots()[0]
    r = w.client.post(f"/api/lots/{lot.id}/write-off", json={"qty": 2, "reason": "Damaged by water"}, headers=w.staff_h)
    assert r.status_code == 200 and r.json()["qty_remaining"] == 0


def test_stock_report_flags_near_expiry_and_totals_per_category(w):
    w.stock("wet_wipes", 2, expiry="2026-12-20")  # 19 days away: near, still usable
    w.stock("wet_wipes", 3, expiry="2027-06-01")
    w.stock("rice", 4)
    data = w.client.get("/api/stock", headers=w.staff_h).json()
    assert [l["near_expiry"] for l in data["lots"] if l["category"] == "wet_wipes"] == [True, False]
    assert {"category", "name", "qty_remaining", "expiry_date", "near_expiry", "expired", "received_at",
            "pledge_id"} <= set(data["lots"][0])
    totals = {t["category"]: t["qty_remaining"] for t in data["totals"]}
    assert totals["wet_wipes"] == 5 and totals["rice"] == 4 and totals["oil"] == 0
    other = make_staff(w.db, make_centre(w.db))[1]
    assert w.client.get("/api/stock", headers=other).json()["lots"] == []
    assert w.client.get("/api/stock", headers=w.donor_h).status_code == 403


# ---- concurrency ----

@pytest.mark.parametrize("attempt", range(3))
def test_concurrent_allocations_never_take_stock_below_zero(w, clock, app_engine, monkeypatch, attempt):
    from app.services import donations as service

    w.stock("rice", 1)
    other, _ = make_senior(w.db, w.centre, name="Mr Lim")
    real = service.allocate_fefo
    barrier = threading.Barrier(2, timeout=10)

    def slow_allocate(*args, **kwargs):
        picks = real(*args, **kwargs)
        time.sleep(0.4)  # holds the lot locks long enough for the other request to arrive
        return picks

    monkeypatch.setattr(service, "allocate_fefo", slow_allocate)

    def ask(senior_user):
        with Session(app_engine, expire_on_commit=False) as s:
            barrier.wait()
            return service.create_request(s, s.get(User, senior_user.user_id), "rice", 1, "collect",
                                          clock.now()).status

    with ThreadPoolExecutor(2) as pool:
        statuses = list(pool.map(ask, [w.senior, other]))
    assert sorted(statuses) == ["allocated", "queued"]
    [lot] = w.lots()
    assert lot.qty_remaining == 0
    assert sum(a.qty for a in w.db.scalars(select(Allocation))) == 1


# ---- donor view ----

def test_donor_view_has_no_recipient_fields(w):
    pid = w.stock("rice", 5)
    w.request("rice", 1, delivery="deliver")
    lot = w.lots()[0]
    w.client.post(f"/api/lots/{lot.id}/write-off", json={"qty": 1, "reason": "Torn bag"}, headers=w.staff_h)
    mine = w.pledge("oil", 1)  # not yet received
    other_donor, _ = make_donor(w.db, w.centre, "Other Donor")
    r = w.client.get("/api/me/pledges", headers=w.donor_h)
    assert r.status_code == 200
    assert keys(r.json()) == DONOR_KEYS
    rows = {p["id"]: p for p in r.json()}
    assert rows[pid] == {"id": pid, "category": "rice", "qty": 5, "status": "received", "received": 5,
                         "distributed": 1, "remaining": 3, "written_off": 1}
    assert rows[mine.json()["id"]]["received"] == 0 and rows[mine.json()["id"]]["status"] == "pledged"
    for private in ("Mdm Tan", "senior", "request", "task", "address", w.senior.user.phone):
        assert private not in r.text
    assert w.client.get("/api/me/pledges", headers=w.staff_h).status_code == 403


def test_donor_only_sees_own_pledges(w):
    w.stock("rice", 1)
    _, other_h = make_donor(w.db, w.centre, "Other Donor")
    assert w.client.get("/api/me/pledges", headers=other_h).json() == []


# ---- delivery ----

def test_deliver_request_creates_an_open_goods_task_and_done_marks_delivered(w, clock):
    w.stock("rice", 2)
    r = w.request("rice", 1, delivery="deliver")
    rid = r.json()["id"]
    [task] = w.db.scalars(select(Task).where(Task.kind == "goods"))
    assert (task.status, task.item_request_id, task.senior_id, task.centre_id) == (
        "open", rid, w.senior.user_id, w.centre.id)
    assert task.window_start == clock.now() and task.window_end == datetime(2026, 12, 3, 10, 0, tzinfo=UTC)  # 18:00 SGT
    assert w.client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": w.vol.id}, headers=w.staff_h).status_code == 200
    mine = w.client.get("/api/me/tasks", headers=w.vol_h).json()
    assert mine[0]["kind"] == "goods" and mine[0]["items"] == ["Rice (5 kg bag) × 1"]
    # The window ends two Singapore days later, so the notice names that day rather than saying "today".
    notice = [m.body for m in messages(w.db, w.vol, "in_app")][-1]
    assert notice == "Goods delivery for Mdm Tan by 18:00 on Thu 3 Dec. See My tasks for the address."
    r = w.client.post(f"/api/tasks/{task.id}/done", json={"seen_well": True}, headers=w.vol_h)
    assert r.status_code == 200
    w.db.expire_all()
    assert w.db.get(ItemRequest, rid).status == "delivered"


def test_failed_goods_task_leaves_the_request_allocated_for_collection(w):
    w.stock("rice", 1)
    rid = w.request("rice", 1, delivery="deliver").json()["id"]
    task = w.db.scalars(select(Task)).one()
    w.client.post(f"/api/tasks/{task.id}/assign", json={"volunteer_id": w.vol.id}, headers=w.staff_h)
    r = w.client.post(f"/api/tasks/{task.id}/failed", json={"reason": "Nobody home"}, headers=w.vol_h)
    assert r.status_code == 200
    w.db.expire_all()
    assert w.db.get(ItemRequest, rid).status == "allocated"
    assert w.client.post(f"/api/item-requests/{rid}/collected", headers=w.staff_h).status_code == 200
    assert w.client.post(f"/api/item-requests/{rid}/collected", headers=w.staff_h).status_code == 409


def test_collected_rules(w):
    w.stock("rice", 1)
    queued = w.request("canned", 1).json()["id"]
    rid = w.request("rice", 1).json()["id"]
    assert w.client.post(f"/api/item-requests/{queued}/collected", headers=w.staff_h).status_code == 409
    assert w.client.post(f"/api/item-requests/{rid}/collected", headers=w.donor_h).status_code == 403
    _, outsider = make_staff(w.db, make_centre(w.db))
    assert w.client.post(f"/api/item-requests/{rid}/collected", headers=outsider).status_code == 404
    r = w.client.post(f"/api/item-requests/{rid}/collected", headers=w.staff_h)
    assert r.status_code == 200 and r.json()["status"] == "collected"


def test_queued_deliver_request_gets_its_task_when_stock_arrives(w):
    rid = w.request("rice", 1, delivery="deliver").json()["id"]
    assert w.db.scalars(select(Task)).first() is None
    w.stock("rice", 1)
    [task] = w.db.scalars(select(Task))
    assert task.item_request_id == rid and task.status == "open"


# ---- staff list and today views ----

def test_staff_request_list_is_per_centre_with_senior_name(w, clock):
    w.stock("rice", 1)
    w.request("rice", 1)
    clock.advance(minutes=1)
    w.request("oil", 1)
    other_staff = make_staff(w.db, make_centre(w.db))[1]
    rows = w.client.get("/api/item-requests", headers=w.staff_h).json()
    assert [(r["senior_name"], r["category"], r["status"], r["delivery"]) for r in rows] == [
        ("Mdm Tan", "rice", "allocated", "collect"), ("Mdm Tan", "oil", "queued", "collect")]
    assert "created_at" in rows[0]
    assert w.client.get("/api/item-requests", headers=other_staff).json() == []
    assert w.client.get("/api/item-requests", headers=w.senior_h).status_code == 403


def test_today_views_show_goods(w):
    w.stock("rice", 1)
    w.stock("canned", 1)
    w.request("rice", 1, delivery="deliver")
    w.request("canned", 1, delivery="collect")
    row = [r for r in w.client.get("/api/today", headers=w.staff_h).json()["rows"]
           if r["senior_id"] == w.senior.user_id][0]
    assert row["goods"] == [{"category": "rice", "category_name": "Rice (5 kg bag)", "qty": 1, "status": "allocated",
                             "task_status": "open"}]
    mine = w.client.get("/api/me/today", headers=w.senior_h).json()
    assert sorted((g["category_name"], g["delivery"]) for g in mine["goods"]) == [
        ("Canned food (can)", "collect"), ("Rice (5 kg bag)", "deliver")]
    assert {"category", "category_name", "qty", "status", "delivery"} == keys(mine["goods"])
    assert sorted(g["category"] for g in mine["goods"]) == ["canned", "rice"]


def test_every_donation_write_is_audited(w):
    pid = w.stock("rice", 1)
    rid = w.request("rice", 1).json()["id"]
    w.client.post(f"/api/item-requests/{rid}/collected", headers=w.staff_h)
    w.stock("rice", 1)
    lot = w.lots()[1]
    w.client.post(f"/api/lots/{lot.id}/write-off", json={"qty": 1, "reason": "Damaged"}, headers=w.staff_h)
    actions = [a.action for a in w.db.scalars(select(AuditEntry).order_by(AuditEntry.id))]
    for expected in ("pledge.created", "pledge.received", "item_request.created", "item_request.allocated",
                     "item_request.collected", "lot.written_off"):
        assert expected in actions, expected
    assert pid


# ---- fix round 1 ----

def test_new_request_does_not_overtake_queued_ones(w, clock):
    other, other_h = make_senior(w.db, w.centre, name="Mr Lim")
    a = w.request("canned", 2).json()["id"]
    w.stock("canned", 1)  # not enough for A
    clock.advance(minutes=1)
    b = w.request("canned", 1, headers=other_h)
    assert b.status_code == 201 and b.json()["status"] == "queued"
    assert w.lots("canned")[0].qty_remaining == 1
    w.stock("canned", 1)
    w.db.expire_all()
    assert w.db.get(ItemRequest, a).status == "allocated"
    assert w.db.get(ItemRequest, b.json()["id"]).status == "queued"


def test_staff_lists_own_centre_pledges_filtered_by_status(w):
    first = w.pledge("rice", 2, drop_off="2026-12-05").json()["id"]
    second = w.pledge("oil", 1, drop_off="2026-12-02").json()["id"]
    w.client.post(f"/api/pledges/{first}/receive", json={"qty": 2}, headers=w.staff_h)
    foreign_donor = make_donor(w.db, make_centre(w.db))[1]
    w.pledge("rice", 1, headers=foreign_donor)
    r = w.client.get("/api/pledges", headers=w.staff_h)
    assert r.status_code == 200
    assert [p["id"] for p in r.json()] == [second, first]  # by drop-off date
    assert r.json()[1] == {"id": first, "donor_name": "Dan Donor", "category": "rice",
                           "category_name": "Rice (5 kg bag)", "qty": 2, "expiry_date": FAR, "condition": "new",
                           "drop_off_date": "2026-12-05", "status": "received", "received_qty": 2}
    only = w.client.get("/api/pledges?status=pledged", headers=w.staff_h).json()
    assert [p["id"] for p in only] == [second]
    assert w.client.get("/api/pledges?status=bogus", headers=w.staff_h).status_code == 422


@pytest.mark.parametrize("who", ["donor_h", "senior_h", "vol_h"])
def test_non_staff_cannot_list_pledges(w, who):
    assert w.client.get("/api/pledges", headers=getattr(w, who)).status_code == 403


# ---- the list of item categories (the donor form's select) ----

CATEGORY_KEYS = {"code", "name", "monthly_limit", "is_food", "is_appliance"}


@pytest.mark.parametrize("who", ["staff_h", "donor_h", "vol_h", "senior_h"])
def test_any_signed_in_user_lists_the_item_categories_by_name(w, who):
    r = w.client.get("/api/item-categories", headers=getattr(w, who))
    assert r.status_code == 200, r.text
    body = r.json()
    assert all(set(c) == CATEGORY_KEYS for c in body)
    names = [c["name"] for c in body]
    assert names == sorted(names) and len(body) == 8
    by_code = {c["code"]: c for c in body}
    assert by_code["rice"] == {"code": "rice", "name": "Rice (5 kg bag)", "monthly_limit": 1, "is_food": True,
                               "is_appliance": False}
    assert by_code["fan"]["is_appliance"] is True and by_code["fan"]["is_food"] is False


def test_item_categories_need_a_sign_in(client):
    assert client.get("/api/item-categories").status_code == 401
