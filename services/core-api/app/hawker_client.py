"""The client for hawker-directory. It sends only coordinates, a date, a limit and centre or dish ids: never a name,
a phone number or a user id.

An id is sent as one percent-encoded path segment, so whatever it contains it cannot choose another route of the
directory. An answer that is not in the expected shape is treated like no answer (502)."""

from datetime import date
from typing import Protocol
from urllib.parse import quote

import httpx

from app.errors import BadGateway, NotFound
from app.i18n import text

TIMEOUT_SECONDS = 5.0


class HawkerClient(Protocol):
    def nearest(self, x: float, y: float, day: date, limit: int) -> list[dict]:
        """The `limit` nearest centres: `[{id, name, address, distance_m}]`."""

    def stalls(self, centre_id: str) -> list[dict]:
        """`[{id, name, name_zh, dishes: [{id, name, name_zh, price_cents, tags}]}]`; NotFound for an unknown centre."""

    def dish(self, dish_id: str) -> dict:
        """`{dish, stall_name, stall_name_zh, centre_id, centre_name}`; NotFound for an unknown dish."""


def _unavailable() -> BadGateway:
    return BadGateway("hawker_directory_unavailable", text("error.hawker_directory_unavailable"))


_DISH_KEYS = ("id", "name", "price_cents", "tags")


def _records(value, *keys: str) -> list[dict]:
    """`value` as a list of objects that each have `keys`; anything else means the directory cannot be relied on."""
    if not isinstance(value, list) or not all(isinstance(v, dict) and all(k in v for k in keys) for v in value):
        raise _unavailable()
    return value


class HttpHawkerClient:
    def __init__(self, url: str, token: str, transport: httpx.BaseTransport | None = None):
        self._http = httpx.Client(base_url=url.rstrip("/"), headers={"X-Service-Token": token},
                                  timeout=TIMEOUT_SECONDS, transport=transport)

    def _get(self, path: str, params: dict | None = None):
        try:
            response = self._http.get(path, params=params)
        except (httpx.HTTPError, httpx.InvalidURL) as exc:  # connection errors, timeouts, a URL httpx will not send
            raise _unavailable() from exc
        if response.status_code == 404:
            raise NotFound("not_found", text("error.not_found"))
        if response.status_code != 200:  # 5xx, and a refused token is our misconfiguration, not the senior's
            raise _unavailable()
        try:
            return response.json()
        except ValueError as exc:
            raise _unavailable() from exc

    def nearest(self, x: float, y: float, day: date, limit: int) -> list[dict]:
        return _records(self._get("/nearest", {"x": x, "y": y, "date": day.isoformat(), "limit": limit}),
                        "id", "name", "address", "distance_m")

    def stalls(self, centre_id: str) -> list[dict]:
        stalls = _records(self._get(f"/centres/{quote(centre_id, safe='')}/stalls"), "id", "name", "dishes")
        for stall in stalls:
            _records(stall["dishes"], *_DISH_KEYS)
        return stalls

    def dish(self, dish_id: str) -> dict:
        found = self._get(f"/dishes/{quote(dish_id, safe='')}")
        _records([found], "dish", "stall_name", "centre_id", "centre_name")
        _records([found["dish"]], *_DISH_KEYS)
        return found
