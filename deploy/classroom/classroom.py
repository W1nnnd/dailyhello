"""Serve only compiled client assets alongside the existing API, on a single origin."""

from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.main import create_app
from app.models import Centre

WEB = Path("/srv/web")
app = create_app()
if not app.state.settings.classroom:
    raise RuntimeError("Classroom mode required.")


@app.middleware("http")
async def classroom_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    if not request.url.path.startswith("/assets/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/readyz")
def ready():
    with app.state.sessionmaker() as session:
        if not session.scalar(select(Centre.id).where(Centre.is_demo).limit(1)):
            raise HTTPException(status_code=503)
    return {"status": "ready"}


app.mount("/assets", StaticFiles(directory=WEB / "assets"))


@app.api_route("/{path:path}", methods=["GET", "HEAD"])
def client(path: str):
    if path == "sunrise.svg":
        return FileResponse(WEB / "sunrise.svg")
    if path.split("/", 1)[0] not in {"", "login", "staff", "senior", "family", "volunteer", "donor"}:
        raise HTTPException(status_code=404)
    return FileResponse(WEB / "index.html")
