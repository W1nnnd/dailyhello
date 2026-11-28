from datetime import datetime

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.centre_clock import get_now
from app.db import get_session
from app.i18n import Lang, request_lang
from app.models import User
from app.schemas import (AssignIn, EscalationDetailOut, StaffTaskOut, TaskDoneIn, TaskFailedIn,
                         VolunteerTaskOut)
from app.security.deps import require_role, require_staff
from app.services import tasks as service

router = APIRouter(prefix="/api", tags=["tasks"])
require_volunteer = require_role("volunteer")


@router.get("/tasks", response_model=list[StaffTaskOut])
def staff_tasks(scope: Literal["todo", "today"] = Query("todo"), staff: User = Depends(require_staff),
                session: Session = Depends(get_session), now: datetime = Depends(get_now),
                lang: Lang = Depends(request_lang)):
    return service.staff_tasks(session, staff, scope, now, lang)


@router.get("/escalations/{escalation_id}", response_model=EscalationDetailOut)
def escalation_detail(escalation_id: int, staff: User = Depends(require_staff),
                      session: Session = Depends(get_session)):
    return service.escalation_detail(session, staff, escalation_id)


@router.post("/escalations/{escalation_id}/visit", status_code=201, response_model=VolunteerTaskOut)
def create_visit(escalation_id: int, data: AssignIn, staff: User = Depends(require_staff),
                 session: Session = Depends(get_session), now: datetime = Depends(get_now),
                 lang: Lang = Depends(request_lang)):
    task = service.create_visit(session, staff, escalation_id, data.volunteer_id, now)
    return service.task_out(session, task, lang)


@router.post("/tasks/{task_id}/assign", response_model=VolunteerTaskOut)
def assign(task_id: int, data: AssignIn, staff: User = Depends(require_staff),
           session: Session = Depends(get_session), now: datetime = Depends(get_now),
           lang: Lang = Depends(request_lang)):
    task = service.assign_task(session, staff, task_id, data.volunteer_id, now)
    return service.task_out(session, task, lang)


@router.get("/me/tasks", response_model=list[VolunteerTaskOut])
def my_tasks(volunteer: User = Depends(require_volunteer), session: Session = Depends(get_session),
             lang: Lang = Depends(request_lang)):
    return service.my_tasks(session, volunteer, lang)


@router.post("/tasks/{task_id}/done", response_model=VolunteerTaskOut)
def done(task_id: int, data: TaskDoneIn, volunteer: User = Depends(require_volunteer),
         session: Session = Depends(get_session), now: datetime = Depends(get_now),
         lang: Lang = Depends(request_lang)):
    task = service.complete_task(session, volunteer, task_id, data.seen_well, data.note, now)
    return service.task_out(session, task, lang)


@router.post("/tasks/{task_id}/failed", response_model=VolunteerTaskOut)
def failed(task_id: int, data: TaskFailedIn, volunteer: User = Depends(require_volunteer),
           session: Session = Depends(get_session), now: datetime = Depends(get_now),
           lang: Lang = Depends(request_lang)):
    task = service.fail_task(session, volunteer, task_id, data.reason, now)
    return service.task_out(session, task, lang)
