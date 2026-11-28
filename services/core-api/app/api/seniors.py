from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.i18n import Lang, request_lang
from app.models import User
from app.schemas import (AbsenceIn, AbsenceOut, AuditOut, ContactIn, ContactOut, CreateSeniorIn, CreateUserIn,
                         ResetPinIn, SeniorDetailOut, SeniorListOut, SeniorOut, StaffUserOut, UpdateSeniorIn, UserOut)
from app.security.access import get_senior_for_carer
from app.security.deps import get_current_user, require_staff
from app.services import absences
from app.services import seniors as service

router = APIRouter(prefix="/api", tags=["seniors"], dependencies=[Depends(require_staff)])
# Away periods: staff of the senior's centre, a family member linked to them, or the senior. Anyone else gets 404.
absences_router = APIRouter(prefix="/api/seniors/{senior_id}/absences", tags=["seniors"])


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
               session: Session = Depends(get_session), lang: Lang = Depends(request_lang)):
    return service.list_audit(session, staff, limit, lang)


@absences_router.post("", status_code=201, response_model=AbsenceOut)
def add_absence(senior_id: int, data: AbsenceIn, user: User = Depends(get_current_user),
                session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    return absences.add_absence(session, user, get_senior_for_carer(session, senior_id, user), data, now)


@absences_router.get("", response_model=list[AbsenceOut])
def list_absences(senior_id: int, user: User = Depends(get_current_user), session: Session = Depends(get_session),
                  now: datetime = Depends(get_now)):
    return absences.list_absences(session, get_senior_for_carer(session, senior_id, user), now)


@absences_router.delete("/{absence_id}", status_code=204)
def remove_absence(senior_id: int, absence_id: int, user: User = Depends(get_current_user),
                   session: Session = Depends(get_session), now: datetime = Depends(get_now)):
    absences.remove_absence(session, user, get_senior_for_carer(session, senior_id, user), absence_id, now)
    return Response(status_code=204)
