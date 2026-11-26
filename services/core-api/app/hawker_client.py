"""The client for hawker-directory. It sends only coordinates, a date, a limit and centre or dish ids: never a name,
a phone number or a user id."""

from datetime import date
from typing import Protocol

import httpx

from app.errors import BadGateway, NotFound

TIMEOUT_SECONDS = 5.0


class HawkerClient(Protocol):
    def nearest(self, x: float, y: float, day: date, limit: int) -> list[dict]:
        """The `limit` nearest centres: `[{id, name, address, distance_m}]`."""

    def stalls(self, centre_id: str) -> list[dict]:
        """`[{id, name, dishes: [{id, name, price_cents, tags}]}]`; NotFound for an unknown centre."""

    def dish(self, dish_id: str) -> dict:
        """`{dish, stall_name, centre_id, centre_name}`; NotFound for an unknown dish."""


def _unavailable() -> BadGateway:
    return BadGateway("hawker_directory_unavailable", "The hawker directory is not available right now")


class HttpHawkerClient:
    def __init__(self, url: str, token: str, transport: httpx.BaseTransport | None = None):
        self._http = httpx.Client(base_url=url.rstrip("/"), headers={"X-Service-Token": token},
                                  timeout=TIMEOUT_SECONDS, transport=transport)

    def _get(self, path: str, params: dict | None = None):
        try:
            response = self._http.get(path, params=params)
        except httpx.HTTPError as exc:  # connection errors and timeouts
            raise _unavailable() from exc
        if response.status_code == 404:
            raise NotFound("not_found", "Not found")
        if response.status_code != 200:  # 5xx, and a refused token is our misconfiguration, not the senior's
            raise _unavailable()
        try:
            return response.json()
        except ValueError as exc:
            raise _unavailable() from exc

    def nearest(self, x: float, y: float, day: date, limit: int) -> list[dict]:
        return self._get("/nearest", {"x": x, "y": y, "date": day.isoformat(), "limit": limit})

    def stalls(self, centre_id: str) -> list[dict]:
        return self._get(f"/centres/{centre_id}/stalls")

    def dish(self, dish_id: str) -> dict:
        return self._get(f"/dishes/{dish_id}")
