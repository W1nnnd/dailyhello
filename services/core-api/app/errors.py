from fastapi import Request
from fastapi.responses import JSONResponse


class DomainError(Exception):
    """A business-rule failure. `code` is a stable machine-readable string the frontend and tests rely on."""

    status_code = 400

    def __init__(self, code: str, message: str = ""):
        super().__init__(code)
        self.code = code
        self.message = message


class Unauthorized(DomainError):
    status_code = 401


class Forbidden(DomainError):
    status_code = 403


class NotFound(DomainError):
    status_code = 404


class Conflict(DomainError):
    status_code = 409


class Invalid(DomainError):
    status_code = 422


class Locked(DomainError):
    status_code = 423


class BadGateway(DomainError):
    status_code = 502


async def domain_error_handler(request: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse({"error": exc.code, "message": exc.message}, status_code=exc.status_code)
