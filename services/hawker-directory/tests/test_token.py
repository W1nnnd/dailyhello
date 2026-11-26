from tests.conftest import H


def test_every_route_but_health_needs_the_token(client):
    routes = [
        "/nearest?x=24342.8&y=32140.9&date=2026-12-01",
        "/centres/commonwealth-crescent-market/stalls",
        "/dishes/anything",
    ]
    assert client.get("/health").status_code == 200
    for path in routes:
        assert client.get(path).status_code == 401, path
        assert client.get(path, headers={"X-Service-Token": "wrong"}).status_code == 401, path
    assert client.get(routes[0], headers=H).status_code == 200
