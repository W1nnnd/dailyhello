"""Pledges, stock lots, item requests and allocation. Every write is audited and saved in one transaction."""

from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.domain.donations import PLEDGE_VOID_DAYS, LotView, allocate_fefo, allowance_left, validate_pledge
from app.errors import Conflict, Invalid, NotFound
from app.i18n import CATALOGUE, Lang, render, text
from app.models import Allocation, ItemCategory, ItemRequest, Pledge, Senior, StockLot, Task, User
from app.schemas import (DonorPledgeOut, ItemOut, ItemRequestOut, PledgeIn, PledgeOut,
                         StaffItemRequestOut, StaffPledgeOut, StockLotOut, StockOut, StockTotalOut)
from app.sgt import sgt_datetime, sgt_day

NEAR_EXPIRY_DAYS = 30
GOODS_TASK_DAYS = 2  # a delivery is due by 18:00 SGT this many days after it is allocated
COUNTED_AS_GIVEN = ("allocated", "delivered", "collected")


def _category(session: Session, code: str) -> ItemCategory:
    category = session.get(ItemCategory, code)
    if category is None:
        raise Invalid("unknown_category", text("error.unknown_category"))
    return category


def category_name(session: Session, code: str) -> str:
    return session.get(ItemCategory, code).name


def category_label(session: Session, code: str, lang: Lang) -> str:
    """A category as its reader names it: the catalogue's `category.<code>`, else the database's name, else the code."""
    if f"category.{code}" in CATALOGUE:
        return render(text(f"category.{code}"), lang)
    category = session.get(ItemCategory, code)
    return category.name if category else code


def _names(session: Session) -> dict[str, str]:
    return {c.code: c.name for c in session.scalars(select(ItemCategory))}


# ---- pledges ----

def create_pledge(session: Session, donor: User, data: PledgeIn, now: datetime) -> Pledge:
    category = _category(session, data.category)
    if data.drop_off_date < sgt_day(now):
        raise Invalid("drop_off_in_past", text("error.drop_off_in_past"))
    validate_pledge(category, data.qty, data.expiry_date, data.condition, data.drop_off_date)
    pledge = Pledge(centre_id=donor.centre_id, donor_id=donor.id, category=category.code, qty=data.qty,
                    expiry_date=data.expiry_date, condition=data.condition, drop_off_date=data.drop_off_date,
                    status="pledged", created_at=now)
    session.add(pledge)
    session.flush()
    record_audit(session, actor_id=donor.id, centre_id=donor.centre_id, action="pledge.created",
                 entity_type="pledge", entity_id=pledge.id, at=now,
                 detail={"category": pledge.category, "qty": pledge.qty})
    session.commit()
    return pledge


def pledge_out(pledge: Pledge) -> PledgeOut:
    return PledgeOut(id=pledge.id, category=pledge.category, qty=pledge.qty, status=pledge.status,
                     expiry_date=pledge.expiry_date, condition=pledge.condition, drop_off_date=pledge.drop_off_date)


def receive_pledge(session: Session, staff: User, pledge_id: int, qty: int, now: datetime) -> Pledge:
    pledge = session.get(Pledge, pledge_id)
    if pledge is None or pledge.centre_id != staff.centre_id:
        raise NotFound("not_found", text("error.not_found"))
    session.refresh(pledge, with_for_update=True)
    if pledge.status != "pledged":
        session.rollback()
        raise Conflict("pledge_not_pending", text("error.pledge_not_pending"))
    if not 1 <= qty <= pledge.qty:
        session.rollback()
        raise Invalid("bad_quantity", text("error.receive_quantity", qty=pledge.qty))
    lot = StockLot(centre_id=pledge.centre_id, category=pledge.category, pledge_id=pledge.id, qty_received=qty,
                   qty_remaining=qty, expiry_date=pledge.expiry_date, received_at=now)
    session.add(lot)
    pledge.status = "received"
    pledge.received_qty = qty
    pledge.received_at = now
    session.flush()
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="pledge.received",
                 entity_type="pledge", entity_id=pledge.id, at=now, detail={"qty": qty, "lot_id": lot.id})
    _fill_queue(session, pledge.centre_id, pledge.category, staff.id, now)
    session.commit()
    return pledge


def void_stale_pledges(session: Session, centre_id: int, now: datetime) -> int:
    """Void this centre's pledges still not received PLEDGE_VOID_DAYS after their drop-off date; commits.

    One UPDATE that re-checks `status = 'pledged'` row by row, so a receive or a second tick running at the same time
    never makes a pledge both received and void, nor voids (and logs) it twice."""
    last_drop_off = sgt_day(now) - timedelta(days=PLEDGE_VOID_DAYS)  # pledge_is_stale, as a query
    voided = session.execute(update(Pledge).where(Pledge.centre_id == centre_id, Pledge.status == "pledged",
                                                  Pledge.drop_off_date <= last_drop_off)
                             .values(status="void").returning(Pledge.id, Pledge.drop_off_date)).all()
    for pledge_id, drop_off in voided:
        record_audit(session, actor_id=None, centre_id=centre_id, action="pledge.voided", entity_type="pledge",
                     entity_id=pledge_id, at=now, detail={"drop_off_date": drop_off.isoformat()})
    session.commit()
    return len(voided)


# ---- allocation ----

def _lock_lots(session: Session, centre_id: int, category: str) -> list[StockLot]:
    """The category's lots with stock, locked in id order so concurrent allocations take turns."""
    return list(session.scalars(
        select(StockLot).where(StockLot.centre_id == centre_id, StockLot.category == category,
                               StockLot.qty_remaining > 0)
        .order_by(StockLot.id).with_for_update().execution_options(populate_existing=True)))


def _try_allocate(session: Session, request: ItemRequest, actor_id: int | None, now: datetime) -> bool:
    """Fill a request whole from the earliest-expiring lots, or leave it untouched."""
    lots = _lock_lots(session, request.centre_id, request.category)
    views = [LotView(id=l.id, qty_remaining=l.qty_remaining, expiry_date=l.expiry_date, received_at=l.received_at)
             for l in lots]
    picks = allocate_fefo(views, request.qty, sgt_day(now))
    if picks is None:
        return False
    by_id = {l.id: l for l in lots}
    for lot_id, taken in picks:
        by_id[lot_id].qty_remaining -= taken
        session.add(Allocation(request_id=request.id, lot_id=lot_id, qty=taken))
    request.status = "allocated"
    request.allocated_at = now
    if request.delivery == "deliver":
        due = sgt_datetime(sgt_day(now) + timedelta(days=GOODS_TASK_DAYS), time(18, 0))
        session.add(Task(centre_id=request.centre_id, kind="goods", senior_id=request.senior_id,
                         item_request_id=request.id, window_start=now, window_end=due, status="open"))
    record_audit(session, actor_id=actor_id, centre_id=request.centre_id, action="item_request.allocated",
                 entity_type="item_request", entity_id=request.id, at=now,
                 detail={"lots": [{"lot_id": l, "qty": q} for l, q in picks]})
    return True


def _fill_queue(session: Session, centre_id: int, category: str, actor_id: int | None, now: datetime) -> None:
    """Strict first come, first served: stop at the first request the stock cannot cover."""
    queued = list(session.scalars(
        select(ItemRequest).where(ItemRequest.centre_id == centre_id, ItemRequest.category == category,
                                  ItemRequest.status == "queued")
        .order_by(ItemRequest.created_at, ItemRequest.id).with_for_update()
        .execution_options(populate_existing=True)))
    for request in queued:
        if not _try_allocate(session, request, actor_id, now):
            break


# ---- requests ----

def _month_bounds(now: datetime) -> tuple[datetime, datetime]:
    first = sgt_day(now).replace(day=1)
    following = (first + timedelta(days=32)).replace(day=1)
    return sgt_datetime(first, time(0, 0)), sgt_datetime(following, time(0, 0))


def _used_this_month(session: Session, senior_id: int, now: datetime) -> dict[str, int]:
    start, end = _month_bounds(now)
    rows = session.execute(
        select(ItemRequest.category, func.sum(ItemRequest.qty))
        .where(ItemRequest.senior_id == senior_id, ItemRequest.status != "cancelled",
               ItemRequest.created_at >= start, ItemRequest.created_at < end)
        .group_by(ItemRequest.category))
    return {category: int(total) for category, total in rows}


def _available(session: Session, centre_id: int, today: date) -> dict[str, int]:
    rows = session.execute(
        select(StockLot.category, func.sum(StockLot.qty_remaining))
        .where(StockLot.centre_id == centre_id, StockLot.qty_remaining > 0,
               (StockLot.expiry_date.is_(None)) | (StockLot.expiry_date >= today))
        .group_by(StockLot.category))
    return {category: int(total) for category, total in rows}


def request_out(session: Session, request: ItemRequest) -> ItemRequestOut:
    return ItemRequestOut(id=request.id, category=request.category, name=session.get(ItemCategory, request.category).name,
                          qty=request.qty, delivery=request.delivery, status=request.status,
                          created_at=request.created_at)


def create_request(session: Session, user: User, category_code: str, qty: int, delivery: str,
                   now: datetime) -> ItemRequest:
    category = _category(session, category_code)
    # One request at a time per senior, so two taps cannot both pass the allowance check.
    session.scalars(select(Senior.user_id).where(Senior.user_id == user.id).with_for_update()).first()
    used = _used_this_month(session, user.id, now).get(category.code, 0)
    if qty > allowance_left(category.monthly_limit, used):
        session.rollback()
        # The catalogue's name in the reader's language; a category it lacks keeps the database's name.
        key = f"category.{category.code}"
        raise Invalid("over_monthly_limit", text("error.over_monthly_limit", limit=category.monthly_limit,
                                                  category=text(key) if key in CATALOGUE else category.name))
    request = ItemRequest(centre_id=user.centre_id, senior_id=user.id, category=category.code, qty=qty,
                          delivery=delivery, status="queued", created_at=now)
    session.add(request)
    session.flush()
    record_audit(session, actor_id=user.id, centre_id=user.centre_id, action="item_request.created",
                 entity_type="item_request", entity_id=request.id, at=now,
                 detail={"category": category.code, "qty": qty, "delivery": delivery})
    # Behind any older queued request: the same strict first-come fill as on receive decides.
    _fill_queue(session, user.centre_id, category.code, user.id, now)
    session.commit()
    return request


def my_items(session: Session, user: User, now: datetime) -> list[ItemOut]:
    used = _used_this_month(session, user.id, now)
    available = _available(session, user.centre_id, sgt_day(now))
    return [ItemOut(category=c.code, name=c.name, in_stock=available.get(c.code, 0) > 0,
                    allowance_left=allowance_left(c.monthly_limit, used.get(c.code, 0)))
            for c in session.scalars(select(ItemCategory).order_by(ItemCategory.code))]


def mark_collected(session: Session, staff: User, request_id: int, now: datetime) -> StaffItemRequestOut:
    request = session.get(ItemRequest, request_id)
    if request is None or request.centre_id != staff.centre_id:
        raise NotFound("not_found", text("error.not_found"))
    # The senior's row first, then the request (the lock order in checkins.py): a volunteer finishing this delivery
    # at the same moment is waited for, and then found already delivered.
    session.scalars(select(Senior.user_id).where(Senior.user_id == request.senior_id).with_for_update()).first()
    session.refresh(request, with_for_update=True)
    if request.status != "allocated":
        session.rollback()
        raise Conflict("not_allocated", text("error.not_allocated"))
    request.status = "collected"
    # A delivery that nobody has finished is no longer needed.
    for task in session.scalars(select(Task).where(Task.item_request_id == request.id,
                                                   Task.status.in_(("open", "assigned")))):
        task.status = "cancelled"
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="item_request.collected",
                 entity_type="item_request", entity_id=request.id, at=now)
    session.commit()
    return staff_requests(session, staff, request_id=request.id)[0]


# ---- write-off ----

def write_off(session: Session, staff: User, lot_id: int, qty: int, reason: str | None, now: datetime) -> StockLot:
    lot = session.get(StockLot, lot_id)
    if lot is None or lot.centre_id != staff.centre_id:
        raise NotFound("not_found", text("error.not_found"))
    reason = (reason or "").strip()
    if not reason:
        raise Invalid("reason_required", text("error.write_off_reason_required"))
    session.refresh(lot, with_for_update=True)
    if not 1 <= qty <= lot.qty_remaining:
        session.rollback()
        raise Invalid("bad_quantity", text("error.write_off_quantity", qty=lot.qty_remaining))
    lot.qty_remaining -= qty
    lot.written_off_qty += qty
    lot.write_off_reason = reason
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="lot.written_off",
                 entity_type="stock_lot", entity_id=lot.id, at=now, detail={"qty": qty, "reason": reason})
    session.commit()
    return lot


# ---- reads ----

def staff_pledges(session: Session, staff: User, status: str | None) -> list[StaffPledgeOut]:
    names = _names(session)
    query = (select(Pledge, User.name).join(User, User.id == Pledge.donor_id)
             .where(Pledge.centre_id == staff.centre_id).order_by(Pledge.drop_off_date, Pledge.id))
    if status is not None:
        query = query.where(Pledge.status == status)
    return [StaffPledgeOut(id=p.id, donor_name=name, category=p.category, category_name=names[p.category], qty=p.qty,
                           expiry_date=p.expiry_date, condition=p.condition, drop_off_date=p.drop_off_date,
                           status=p.status, received_qty=p.received_qty)
            for p, name in session.execute(query)]


def lot_out(lot: StockLot, name: str, today: date) -> StockLotOut:
    expired = lot.expiry_date is not None and lot.expiry_date < today
    near = lot.expiry_date is not None and not expired and lot.expiry_date <= today + timedelta(days=NEAR_EXPIRY_DAYS)
    return StockLotOut(id=lot.id, category=lot.category, name=name, qty_remaining=lot.qty_remaining,
                       expiry_date=lot.expiry_date, near_expiry=near, expired=expired, received_at=lot.received_at,
                       pledge_id=lot.pledge_id)


def stock_report(session: Session, staff: User, now: datetime) -> StockOut:
    today = sgt_day(now)
    names = _names(session)
    lots = list(session.scalars(select(StockLot).where(StockLot.centre_id == staff.centre_id,
                                                       StockLot.qty_remaining > 0)
                                .order_by(StockLot.category, StockLot.expiry_date.nulls_last(), StockLot.id)))
    out = [lot_out(l, names[l.category], today) for l in lots]
    totals = [StockTotalOut(category=code, name=name,
                            qty_remaining=sum(l.qty_remaining for l in out if l.category == code),
                            qty_available=sum(l.qty_remaining for l in out if l.category == code and not l.expired))
              for code, name in sorted(names.items())]
    return StockOut(lots=out, totals=totals)


def staff_requests(session: Session, staff: User, request_id: int | None = None) -> list[StaffItemRequestOut]:
    names = _names(session)
    query = (select(ItemRequest, User.name).join(User, User.id == ItemRequest.senior_id)
             .where(ItemRequest.centre_id == staff.centre_id).order_by(ItemRequest.created_at, ItemRequest.id))
    if request_id is not None:
        query = query.where(ItemRequest.id == request_id)
    rows = list(session.execute(query))
    tasks = {}
    for t in session.scalars(select(Task).where(Task.item_request_id.in_([r.id for r, _ in rows])).order_by(Task.id)):
        tasks[t.item_request_id] = t
    return [StaffItemRequestOut(id=r.id, category=r.category, name=names[r.category], qty=r.qty, delivery=r.delivery,
                                status=r.status, created_at=r.created_at, senior_id=r.senior_id, senior_name=name,
                                task_id=tasks[r.id].id if r.id in tasks else None,
                                task_status=tasks[r.id].status if r.id in tasks else None)
            for r, name in rows]


def donor_pledges(session: Session, donor: User) -> list[DonorPledgeOut]:
    """Counts per pledge. Nothing here is joined to a senior, a request's owner or a task."""
    pledges = list(session.scalars(select(Pledge).where(Pledge.donor_id == donor.id).order_by(Pledge.id)))
    ids = [p.id for p in pledges]
    lots = {pid: (int(rem), int(off)) for pid, rem, off in session.execute(
        select(StockLot.pledge_id, func.sum(StockLot.qty_remaining), func.sum(StockLot.written_off_qty))
        .where(StockLot.pledge_id.in_(ids)).group_by(StockLot.pledge_id))}
    given = {pid: int(total) for pid, total in session.execute(
        select(StockLot.pledge_id, func.sum(Allocation.qty))
        .join(Allocation, Allocation.lot_id == StockLot.id)
        .join(ItemRequest, ItemRequest.id == Allocation.request_id)
        .where(StockLot.pledge_id.in_(ids), ItemRequest.status.in_(COUNTED_AS_GIVEN))
        .group_by(StockLot.pledge_id))}
    return [DonorPledgeOut(id=p.id, category=p.category, qty=p.qty, status=p.status, received=p.received_qty or 0,
                           distributed=given.get(p.id, 0), remaining=lots.get(p.id, (0, 0))[0],
                           written_off=lots.get(p.id, (0, 0))[1])
            for p in pledges]


# ---- goods in the task and today views ----

def goods_items(session: Session, task: Task, lang: Lang) -> list[str]:
    request = session.get(ItemRequest, task.item_request_id) if task.item_request_id else None
    if request is None:
        return []
    return [f"{category_label(session, request.category, lang)} × {request.qty}"]


def todays_goods(session: Session, senior_ids: list[int], today: date) -> dict[int, list[dict]]:
    """Goods tasks whose delivery window includes today, for the staff board."""
    out: dict[int, list[dict]] = {}
    names = _names(session)
    rows = session.execute(select(Task, ItemRequest).join(ItemRequest, ItemRequest.id == Task.item_request_id)
                           .where(Task.senior_id.in_(senior_ids), Task.kind == "goods", Task.status != "cancelled")
                           .order_by(Task.id))
    for task, request in rows:
        if sgt_day(task.window_start) <= today <= sgt_day(task.window_end):
            out.setdefault(task.senior_id, []).append({"category": request.category, "category_name": names[request.category],
                                                       "qty": request.qty, "status": request.status,
                                                       "task_status": task.status})
    return out


def senior_goods(session: Session, senior_id: int) -> list[dict]:
    """The senior's own requests that are ready but not yet in their hands."""
    names = _names(session)
    return [{"category": r.category, "category_name": names[r.category], "qty": r.qty, "status": r.status,
             "delivery": r.delivery}
            for r in session.scalars(select(ItemRequest).where(ItemRequest.senior_id == senior_id,
                                                               ItemRequest.status == "allocated")
                                     .order_by(ItemRequest.id))]
