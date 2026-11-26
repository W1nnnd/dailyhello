from fastapi.testclient import TestClient

from app.main import create_app


def test_health_returns_ok():
    r = TestClient(create_app()).get("/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}


def _client_with_protected_route(token: str) -> TestClient:
    app = create_app(token)

    @app.get("/protected", dependencies=[app.state.require_token])
    def protected() -> dict:
        return {"ok": True}

    return TestClient(app)


def test_token_check_accepts_only_the_shared_token():
    c = _client_with_protected_route("secret-token")
    assert c.get("/protected").status_code == 401
    assert c.get("/protected", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert c.get("/protected", headers={"X-Service-Token": "secret-token"}).json() == {"ok": True}


def test_token_check_fails_closed_without_a_configured_token(monkeypatch):
    monkeypatch.delenv("SERVICE_TOKEN", raising=False)
    c = _client_with_protected_route("")
    assert c.get("/protected", headers={"X-Service-Token": ""}).status_code == 401
