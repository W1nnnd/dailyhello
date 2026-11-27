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


# Beside Bukit Merah Central Food Centre (x 26192.0, y 29566.3). The NEA snapshot closes it for cleaning on
# 26 and 27 Dec 2026 (data/hawker_closures.json).
BMC = "bukit-merah-central-blk-163-bukit-merah-central-food-centre"
NEAR_BMC = {"x": 26200.0, "y": 29570.0}


def test_nearest_skips_a_centre_closed_for_cleaning(client):
    def nearest(day, limit=3):
        r = client.get("/nearest", params={**NEAR_BMC, "date": day, "limit": limit}, headers=H)
        assert r.status_code == 200
        return [c["id"] for c in r.json()]

    assert nearest("2026-12-25")[0] == BMC  # the day before: open, and the nearest
    for closed_day in ("2026-12-26", "2026-12-27"):
        ids = nearest(closed_day)
        assert BMC not in ids and len(ids) == 3  # the next nearest fills its place
        assert ids == nearest("2026-12-25", limit=4)[1:]  # the same neighbours, open on both days
    assert nearest("2026-12-28")[0] == BMC  # the day after the closure ends


def test_limit_is_still_honoured_on_a_closed_day(client):
    for limit in (1, 5, 10):
        ids = [c["id"] for c in client.get("/nearest", params={**NEAR_BMC, "date": "2026-12-26", "limit": limit},
                                           headers=H).json()]
        assert len(ids) == limit and BMC not in ids
