import hmac
import os
from collections.abc import Callable

from fastapi import Depends, FastAPI, Header, HTTPException


def service_token_check(expected: str) -> Callable[..., None]:
    """A FastAPI dependency that accepts only requests carrying the shared X-Service-Token."""

    def check(x_service_token: str = Header(default="")) -> None:
        # Fail closed: with no token configured, every protected route is refused.
        if not expected or not hmac.compare_digest(x_service_token.encode(), expected.encode()):
            raise HTTPException(status_code=401, detail="Invalid service token")

    return check


def create_app(token: str | None = None) -> FastAPI:
    """The hawker directory has no database and no user data; it trusts only core-api's service token."""
    expected = token if token is not None else os.environ.get("SERVICE_TOKEN", "")
    app = FastAPI(title="DailyHello hawker-directory")
    # Later routes are added with `dependencies=[Depends(app.state.require_token)]`.
    app.state.require_token = Depends(service_token_check(expected))

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    return app
