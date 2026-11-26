from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.db import get_session
from app.models import User
from app.schemas import AssignIn, TaskDoneIn, TaskFailedIn, VolunteerTaskOut
from app.security.deps import require_role, require_staff
from app.services import tasks as service

router = APIRouter(prefix="/api", tags=["tasks"])
require_volunteer = require_role("volunteer")


@router.post("/escalations/{escalation_id}/visit", status_code=201, response_model=VolunteerTaskOut)
def create_visit(escalation_id: int, data: AssignIn, staff: User = Depends(require_staff),
                 session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    task = service.create_visit(session, staff, escalation_id, data.volunteer_id, clock.now())
    return service.task_out(session, task)


@router.post("/tasks/{task_id}/assign", response_model=VolunteerTaskOut)
def assign(task_id: int, data: AssignIn, staff: User = Depends(require_staff),
           session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    task = service.assign_task(session, staff, task_id, data.volunteer_id, clock.now())
    return service.task_out(session, task)


@router.get("/me/tasks", response_model=list[VolunteerTaskOut])
def my_tasks(volunteer: User = Depends(require_volunteer), session: Session = Depends(get_session)):
    return service.my_tasks(session, volunteer)


@router.post("/tasks/{task_id}/done", response_model=VolunteerTaskOut)
def done(task_id: int, data: TaskDoneIn, volunteer: User = Depends(require_volunteer),
         session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    task = service.complete_task(session, volunteer, task_id, data.seen_well, data.note, clock.now())
    return service.task_out(session, task)


@router.post("/tasks/{task_id}/failed", response_model=VolunteerTaskOut)
def failed(task_id: int, data: TaskFailedIn, volunteer: User = Depends(require_volunteer),
           session: Session = Depends(get_session), clock: Clock = Depends(get_clock)):
    task = service.fail_task(session, volunteer, task_id, data.reason, clock.now())
    return service.task_out(session, task)
