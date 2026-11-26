from datetime import date

import httpx
import pytest

from app.errors import BadGateway, NotFound
from app.hawker_client import HttpHawkerClient


def client_with(handler):
    return HttpHawkerClient("http://directory.test", "tok", transport=httpx.MockTransport(handler))


def test_sends_token_and_only_coordinates():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=[{"id": "c1", "name": "A", "address": "B", "distance_m": 5}])

    out = client_with(handler).nearest(30000.0, 31000.0, date(2026, 12, 1), 3)
    assert out[0]["id"] == "c1"
    request = seen[0]
    assert request.headers["X-Service-Token"] == "tok" and request.url.path == "/nearest"
    assert dict(request.url.params) == {"x": "30000.0", "y": "31000.0", "date": "2026-12-01", "limit": "3"}


def test_stalls_and_dish_paths():
    paths = []

    def handler(request):
        paths.append(request.url.path)
        return httpx.Response(200, json=[] if "stalls" in request.url.path else {"dish": {}})

    c = client_with(handler)
    c.stalls("c1")
    c.dish("d1")
    assert paths == ["/centres/c1/stalls", "/dishes/d1"]


def test_404_is_not_found_and_failures_are_bad_gateway():
    with pytest.raises(NotFound):
        client_with(lambda r: httpx.Response(404)).dish("x")
    for handler in (lambda r: httpx.Response(503), lambda r: httpx.Response(401), lambda r: httpx.Response(200, text="no")):
        with pytest.raises(BadGateway) as e:
            client_with(handler).stalls("c1")
        assert e.value.code == "hawker_directory_unavailable"

    def refused(request):
        raise httpx.ConnectError("refused")

    def slow(request):
        raise httpx.ReadTimeout("slow")

    for handler in (refused, slow):
        with pytest.raises(BadGateway):
            client_with(handler).nearest(1, 2, date(2026, 12, 1), 3)
