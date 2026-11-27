from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.models import User
from app.schemas import (AuditOut, ContactIn, ContactOut, CreateSeniorIn, CreateUserIn, ResetPinIn,
                         SeniorDetailOut, SeniorListOut, SeniorOut, StaffUserOut, UpdateSeniorIn, UserOut)
from app.security.deps import require_staff
from app.services import seniors as service

router = APIRouter(prefix="/api", tags=["seniors"], dependencies=[Depends(require_staff)])


@router.post("/users", status_code=201, response_model=UserOut)
def create_user(data: CreateUserIn, staff: User = Depends(require_staff), session: Session = Depends(get_session),
now: datetime = Depends(get_now)):
    return service.create_user(session, staff, data, now)


@router.get("/users", response_model=list[StaffUserOut])
def list_users(role: Literal["volunteer", "family"] = Query(), staff: User = Depends(require_staff),
               session: Session = Depends(get_session)):
    return service.list_users(session, staff, role)


@router.post("/seniors", status_code=201, response_model=SeniorOut)
def create_senior(data: CreateSeniorIn, staff: User = Depends(require_staff),
                  session: Session = Depends(get_session),
                  now: datetime = Depends(get_now)):
    return service.senior_out(service.create_senior(session, staff, data, now))


@router.get("/seniors", response_model=list[SeniorListOut])
def list_seniors(staff: User = Depends(require_staff), session: Session = Depends(get_session)):
    """The register. Not a record view, so it is not audited; it carries no contacts' names."""
    return service.senior_list(session, staff)


@router.get("/seniors/{senior_id}", response_model=SeniorDetailOut)
def get_senior(senior_id: int, staff: User = Depends(require_staff), session: Session = Depends(get_session),
now: datetime = Depends(get_now)):
    senior = service.view_senior(session, staff, senior_id, now)
    return service.senior_detail_out(session, senior)


@router.patch("/seniors/{senior_id}", response_model=SeniorOut)
def update_senior(senior_id: int, data: UpdateSeniorIn, staff: User = Depends(require_staff),
                  session: Session = Depends(get_session),
                  now: datetime = Depends(get_now)):
    return service.senior_out(service.update_senior(session, staff, senior_id, data, now))


@router.post("/seniors/{senior_id}/reset-pin", status_code=204)
def reset_pin(senior_id: int, data: ResetPinIn, staff: User = Depends(require_staff),
              session: Session = Depends(get_session),
              now: datetime = Depends(get_now)):
    service.reset_pin(session, staff, senior_id, data.pin, now)
    return Response(status_code=204)


@router.post("/seniors/{senior_id}/contacts", status_code=201, response_model=ContactOut)
def add_contact(senior_id: int, data: ContactIn, staff: User = Depends(require_staff),
                session: Session = Depends(get_session),
                now: datetime = Depends(get_now)):
    return service.add_contact(session, staff, senior_id, data, now)


@router.get("/audit", response_model=list[AuditOut])
def list_audit(limit: int = Query(50, ge=1, le=200), staff: User = Depends(require_staff),
               session: Session = Depends(get_session)):
    return service.list_audit(session, staff, limit)
