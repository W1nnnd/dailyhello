from app import geo
from tests.conftest import H

# A point 10 m east / 5 m north of Commonwealth Crescent Market in the NEA snapshot (x 24332.8, y 32135.9).
NEAR_COMMONWEALTH = {"x": 24342.8, "y": 32140.9, "date": "2026-12-01"}


def test_distance_is_euclidean_metres():
    assert geo.distance_m(0, 0, 3, 4) == 5


def test_nearest_sorts_by_straight_line_distance(client):
    r = client.get("/nearest", params=NEAR_COMMONWEALTH, headers=H)
    assert r.status_code == 200
    out = r.json()
    assert len(out) == 3
    assert out[0]["id"] == "commonwealth-crescent-market"
    assert out[0]["name"] == "Commonwealth Crescent Market"
    assert out[0]["address"] == "31, Commonwealth Crescent, Singapore 149644"
    assert out[0]["distance_m"] == 11  # sqrt(10^2 + 5^2) = 11.18
    assert set(out[0]) == {"id", "name", "address", "distance_m"}
    distances = [c["distance_m"] for c in out]
    assert distances == sorted(distances)
    assert all(isinstance(d, int) for d in distances)


def test_limit_is_respected(client):
    for limit in (1, 5, 10):
        r = client.get("/nearest", params={**NEAR_COMMONWEALTH, "limit": limit}, headers=H)
        assert len(r.json()) == limit


def test_limit_and_date_are_validated(client):
    for bad in ({"limit": 0}, {"limit": 11}, {"date": "01-12-2026"}):
        assert client.get("/nearest", params={**NEAR_COMMONWEALTH, **bad}, headers=H).status_code == 422
    missing_x = {k: v for k, v in NEAR_COMMONWEALTH.items() if k != "x"}
    assert client.get("/nearest", params=missing_x, headers=H).status_code == 422
