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


DISH = {"dish": {"id": "d1", "name": "Rice", "price_cents": 400, "tags": []}, "stall_name": "S", "centre_id": "c1",
        "centre_name": "C"}
STALLS = [{"id": "s1", "name": "S", "dishes": [DISH["dish"]]}]
CENTRES = [{"id": "c1", "name": "A", "address": "B", "distance_m": 5}]


def answers(request):
    """A well-formed directory: the right shape for whichever route is asked."""
    path = request.url.raw_path.decode()
    return httpx.Response(200, json=CENTRES if path.startswith("/nearest") else STALLS if "stalls" in path else DISH)


def test_stalls_and_dish_paths():
    paths = []

    def handler(request):
        paths.append(request.url.path)
        return answers(request)

    c = client_with(handler)
    assert c.stalls("c1") == STALLS
    assert c.dish("d1") == DISH
    assert paths == ["/centres/c1/stalls", "/dishes/d1"]


def test_an_id_is_one_path_segment_whatever_it_contains():
    """An id can never choose another route of the directory: it is percent-encoded as a single segment."""
    seen = []

    def handler(request):
        seen.append(request.url.raw_path.decode())
        return answers(request)

    c = client_with(handler)
    c.dish("../health")
    c.dish("../nearest?x=1&y=2&date=2026-12-01")
    c.dish("a b#c")
    c.dish("a\x00b")
    c.stalls("../../dishes/d1")
    assert seen == ["/dishes/..%2Fhealth", "/dishes/..%2Fnearest%3Fx%3D1%26y%3D2%26date%3D2026-12-01",
                    "/dishes/a%20b%23c", "/dishes/a%00b", "/centres/..%2F..%2Fdishes%2Fd1/stalls"]


def test_a_url_httpx_refuses_is_bad_gateway():
    with pytest.raises(BadGateway) as e:
        client_with(answers).dish("x" * 70000)  # httpx.InvalidURL ("URL too long"), which is not an HTTPError
    assert e.value.code == "hawker_directory_unavailable"


@pytest.mark.parametrize("body", [
    {}, [], "text", None, {"dish": {}}, {**DISH, "dish": {"id": "d1", "name": "Rice", "tags": []}},
    {k: v for k, v in DISH.items() if k != "centre_id"}, {**DISH, "dish": "d1"}])
def test_a_dish_answer_without_the_expected_keys_is_bad_gateway(body):
    with pytest.raises(BadGateway) as e:
        client_with(lambda r: httpx.Response(200, json=body)).dish("d1")
    assert e.value.code == "hawker_directory_unavailable"


@pytest.mark.parametrize("body", [{}, "text", [{"id": "c1"}], [{"id": "c1", "name": "A", "address": "B"}], ["c1"]])
def test_a_nearest_answer_without_the_expected_keys_is_bad_gateway(body):
    with pytest.raises(BadGateway):
        client_with(lambda r: httpx.Response(200, json=body)).nearest(1, 2, date(2026, 12, 1), 3)


@pytest.mark.parametrize("body", [{}, [{"id": "s1", "name": "S"}], [{"id": "s1", "name": "S", "dishes": [{"id": "d1"}]}],
                                  [{"id": "s1", "name": "S", "dishes": "none"}], ["s1"]])
def test_a_stalls_answer_without_the_expected_keys_is_bad_gateway(body):
    with pytest.raises(BadGateway):
        client_with(lambda r: httpx.Response(200, json=body)).stalls("c1")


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
