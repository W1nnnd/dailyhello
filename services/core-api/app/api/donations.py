from datetime import datetime

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.models import User
from app.schemas import (DonorPledgeOut, ItemOut, ItemRequestIn, ItemRequestOut, PledgeIn, PledgeOut, ReceiveIn,
                         StaffItemRequestOut, StaffPledgeOut, StockLotOut, StockOut, WriteOffIn)
from app.security.deps import require_role, require_staff
from app.services import donations as service
from app.sgt import sgt_day

router = APIRouter(prefix="/api", tags=["donations"])
require_donor = require_role("donor")
require_senior = require_role("senior")


@router.post("/pledges", status_code=201, response_model=PledgeOut)
def pledge(data: PledgeIn, donor: User = Depends(require_donor), session: Session = Depends(get_session),
           now: datetime = Depends(get_now)):
    return service.pledge_out(service.create_pledge(session, donor, data, now))


@router.get("/pledges", response_model=list[StaffPledgeOut])
def list_pledges(status: Literal["pledged", "received", "void"] | None = Query(default=None),
                 staff: User = Depends(require_staff), session: Session = Depends(get_session)):
    return service.staff_pledges(session, staff, status)


@router.get("/me/pledges", response_model=list[DonorPledgeOut])
def my_pledges(donor: User = Depends(require_donor), session: Session = Depends(get_session)):
    return service.donor_pledges(session, donor)


@router.post("/pledges/{pledge_id}/receive", response_model=PledgeOut)
def receive(pledge_id: int, data: ReceiveIn, staff: User = Depends(require_staff),
            session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    return service.pledge_out(service.receive_pledge(session, staff, pledge_id, data.qty, now))


@router.get("/stock", response_model=StockOut)
def stock(staff: User = Depends(require_staff), session: Session = Depends(get_session),
          now: datetime = Depends(get_now)):
    return service.stock_report(session, staff, now)


@router.post("/lots/{lot_id}/write-off", response_model=StockLotOut)
def write_off(lot_id: int, data: WriteOffIn, staff: User = Depends(require_staff),
              session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    lot = service.write_off(session, staff, lot_id, data.qty, data.reason, now)
    return service.lot_out(lot, service.category_name(session, lot.category), sgt_day(now))


@router.get("/item-requests", response_model=list[StaffItemRequestOut])
def item_requests(staff: User = Depends(require_staff), session: Session = Depends(get_session)):
    return service.staff_requests(session, staff)


@router.post("/item-requests/{request_id}/collected", response_model=StaffItemRequestOut)
def collected(request_id: int, staff: User = Depends(require_staff), session: Session = Depends(get_session),
              now: datetime = Depends(get_now)):
    return service.mark_collected(session, staff, request_id, now)


@router.get("/me/items", response_model=list[ItemOut])
def my_items(senior: User = Depends(require_senior), session: Session = Depends(get_session),
             now: datetime = Depends(get_now)):
    return service.my_items(session, senior, now)


@router.post("/me/item-requests", status_code=201, response_model=ItemRequestOut)
def request_item(data: ItemRequestIn, senior: User = Depends(require_senior), session: Session = Depends(get_session),
                 now: datetime = Depends(get_now)):
    request = service.create_request(session, senior, data.category, data.qty, data.delivery, now)
    return service.request_out(session, request)
