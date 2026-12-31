from fastapi import Request
from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Configuration read from environment variables (names are the upper-case field names)."""

    database_url: str  # runtime role dailyhello_app
    database_owner_url: str  # owner role: migrations and reset_demo
    secret_key: str = Field(min_length=32)  # signs login tokens; HS256 needs at least 32 bytes
    hawker_directory_url: str
    service_token: str  # sent to hawker-directory as X-Service-Token
    frontend_origin: str = "http://localhost:5174"
    token_ttl_hours: int = 8
    demo_mode: bool = False  # true on the deployed demo: seed at start-up if missing, allow /api/internal/reset-demo
    classroom: bool = False  # shared, temporary teaching instance with preassigned accounts only


def get_settings(request: Request) -> Settings:
    return request.app.state.settings
