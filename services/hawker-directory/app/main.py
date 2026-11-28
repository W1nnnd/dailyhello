import hmac
import os
from collections.abc import Callable

from datetime import date

from fastapi import Depends, FastAPI, Header, HTTPException, Query

from app.data import closed_on, load_directory
from app.geo import distance_m
from app.schemas import CentreOut, DishWithPlace, StallOut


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

    directory = load_directory()
    guard = [app.state.require_token]

    @app.get("/nearest", dependencies=guard)
    def nearest(x: float, y: float, date: date, limit: int = Query(3, ge=1, le=10)) -> list[CentreOut]:
        # A centre closed that day (cleaning or works) is skipped; the next nearest takes its place.
        closed = closed_on(directory, date)
        open_centres = [c for c in directory.centres.values() if c["id"] not in closed]
        ranked = sorted(open_centres, key=lambda c: distance_m(x, y, c["x"], c["y"]))
        return [
            CentreOut(id=c["id"], name=c["name"], address=c["address"], distance_m=round(distance_m(x, y, c["x"], c["y"])))
            for c in ranked[:limit]
        ]

    @app.get("/centres/{centre_id}/stalls", dependencies=guard)
    def centre_stalls(centre_id: str) -> list[StallOut]:
        if centre_id not in directory.centres:
            raise HTTPException(status_code=404, detail="Unknown centre")
        return [StallOut(**s) for s in directory.stalls.get(centre_id, [])]

    @app.get("/dishes/{dish_id}", dependencies=guard)
    def dish(dish_id: str) -> DishWithPlace:
        if dish_id not in directory.dishes:
            raise HTTPException(status_code=404, detail="Unknown dish")
        d, stall, centre = directory.dishes[dish_id]
        return DishWithPlace(dish=d, stall_name=stall["name"], stall_name_zh=stall["name_zh"],
                             centre_id=centre["id"], centre_name=centre["name"])

    return app
