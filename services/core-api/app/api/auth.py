from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clock import Clock, get_clock
from app.config import Settings, get_settings
from app.db import get_session
from app.errors import Forbidden
from app.i18n import text
from app.models import Centre, User
from app.schemas import CentreOut, LoginIn, RegisterDonorIn, SeniorLoginIn, TokenOut, UpdateMeIn, UserOut
from app.security.deps import get_current_user
from app.security.tokens import create_access_token
from app.services import auth as auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])
centres_router = APIRouter(prefix="/api/centres", tags=["auth"])


def _token(user: User, now, settings: Settings) -> TokenOut:
    return TokenOut(access_token=create_access_token(user.id, now, settings), user=UserOut.model_validate(user))


@centres_router.get("", response_model=list[CentreOut])
def list_centres(session: Session = Depends(get_session)):
    """Public: a donor picks a centre when registering."""
    return session.scalars(select(Centre).order_by(Centre.name, Centre.id)).all()


@router.post("/register-donor", status_code=201, response_model=UserOut)
def register_donor(data: RegisterDonorIn, session: Session = Depends(get_session),
                   clock: Clock = Depends(get_clock), settings: Settings = Depends(get_settings)):
    if settings.classroom:
        raise Forbidden("classroom_only", text("error.classroom_only"))
    return auth_service.register_donor(session, data, clock.now())


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, session: Session = Depends(get_session), clock: Clock = Depends(get_clock),
          settings: Settings = Depends(get_settings)):
    now = clock.now()
    return _token(auth_service.login_with_password(session, data.email, data.password, now), now, settings)


@router.post("/senior-login", response_model=TokenOut)
def senior_login(data: SeniorLoginIn, session: Session = Depends(get_session),
                 clock: Clock = Depends(get_clock), settings: Settings = Depends(get_settings)):
    now = clock.now()
    return _token(auth_service.login_with_pin(session, data.phone, data.pin, now), now, settings)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(data: UpdateMeIn, user: User = Depends(get_current_user), session: Session = Depends(get_session)):
    """Any signed-in person sets the language they read. Not audited: a reading preference is not a care record."""
    return auth_service.set_language(session, user, data.language)
