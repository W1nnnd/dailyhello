import re

from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.i18n import CATALOGUE, Lang, Text, render, request_lang


class DomainError(Exception):
    """A business-rule failure. `code` is a stable machine-readable string the frontend and tests rely on; `message`
    is a catalogue `Text`, rendered in the request's language when the error is answered."""

    status_code = 400

    def __init__(self, code: str, message: str | Text = ""):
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
    return JSONResponse({"error": exc.code, "message": render(exc.message, request_lang(request))},
                        status_code=exc.status_code)


def _template_pattern(template: str) -> re.Pattern:
    """`{field} cannot be null` as a pattern that captures `field`."""
    parts = re.split(r"\{(\w+)\}", template)
    return re.compile("".join(re.escape(p) if i % 2 == 0 else f"(?P<{p}>.+?)" for i, p in enumerate(parts)) + "$")


# The custom validators' sentences in schemas.py, recognised by their English.
_VALUE_SENTENCES = [(key, _template_pattern(versions["en"])) for key, versions in CATALOGUE.items()
                    if key.startswith("validation.value.")]


def _validation_message(error: dict, lang: Lang) -> str:
    """The phrase for one pydantic error in `lang`; pydantic's English when the catalogue has none for it."""
    kind, english = error["type"], error["msg"]
    ctx = error.get("ctx") or {}
    if kind == "value_error":
        if english.startswith(CATALOGUE["validation.email"]["en"]):
            return render(Text("validation.email"), lang)
        for key, pattern in _VALUE_SENTENCES:
            found = pattern.match(str(ctx.get("error", "")))
            if found:
                return render(Text(key, found.groupdict()), lang)
        return english
    key = f"validation.type.{kind}"
    if key not in CATALOGUE:
        return english
    params = {k: v for k, v in ctx.items() if isinstance(v, (str, int, float))}
    if kind == "literal_error" and lang == "zh" and isinstance(params.get("expected"), str):
        params["expected"] = params["expected"].replace(" or ", " 或 ")  # pydantic joins the choices in English
    try:
        return render(Text(key, params), lang)
    except KeyError:  # a phrase that names something this error does not carry
        return english


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """English is FastAPI's own answer, byte for byte; Chinese replaces each `msg` and keeps everything else."""
    lang = request_lang(request)
    if lang == "en":
        return await request_validation_exception_handler(request, exc)
    errors = [{**error, "msg": _validation_message(error, lang)} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})
