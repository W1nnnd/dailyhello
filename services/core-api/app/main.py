from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api import (auth, checkins, demo, donations, follow_ups, health, internal, meals, messages, seniors, tasks,
                     today)
from app.clock import Clock, SystemClock
from app.config import Settings
from app.db import make_engine, make_sessionmaker
from app.errors import DomainError, domain_error_handler, validation_error_handler
from app.hawker_client import HawkerClient, HttpHawkerClient


def create_app(settings: Settings | None = None, clock: Clock | None = None,
               hawker_client: HawkerClient | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(title="DailyHello core-api", openapi_url=None if settings.classroom else "/openapi.json")
    app.state.settings = settings
    app.state.clock = clock or SystemClock()
    app.state.hawker_client = hawker_client or HttpHawkerClient(settings.hawker_directory_url, settings.service_token)
    app.state.engine = make_engine(settings.database_url)
    app.state.sessionmaker = make_sessionmaker(app.state.engine)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Accept-Language"],
    )
    app.add_exception_handler(DomainError, domain_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(auth.centres_router)
    app.include_router(seniors.router)
    app.include_router(seniors.absences_router)
    app.include_router(checkins.router)
    app.include_router(tasks.router)
    app.include_router(today.router)
    app.include_router(follow_ups.router)
    app.include_router(meals.router)
    app.include_router(messages.router)
    app.include_router(donations.router)
    app.include_router(demo.router)
    app.include_router(internal.router)
    return app
