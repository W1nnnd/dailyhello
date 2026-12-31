"""Check the opt-in classroom deployment independently of the regular rehearsal."""

import secrets

import pytest

from app.seed.demo import DEMO_PASSWORD, DEMO_PIN, demo_credentials
from app.seed.reset_demo import reset_demo


def test_classroom_refuses_missing_or_local_secrets(monkeypatch):
    monkeypatch.setenv("CLASSROOM", "true")
    monkeypatch.delenv("CLASSROOM_PASSWORD", raising=False)
    with pytest.raises(RuntimeError):
        demo_credentials()
    monkeypatch.setenv("CLASSROOM_PASSWORD", secrets.token_urlsafe(24))
    for pin in (DEMO_PIN, "short", "１２３４５６"):
        monkeypatch.setenv("CLASSROOM_PIN", pin)
        with pytest.raises(RuntimeError):
            demo_credentials()


def test_classroom_reset_keeps_assigned_logins(client, clock, owner_session, monkeypatch):
    password = secrets.token_urlsafe(24)
    pin = "901725" if DEMO_PIN != "901725" else "903627"
    monkeypatch.setenv("CLASSROOM", "true")
    monkeypatch.setenv("CLASSROOM_PASSWORD", password)
    monkeypatch.setenv("CLASSROOM_PIN", pin)
    for _ in range(2):
        reset_demo(owner_session, clock.now())
        for route, field, secret, other, key in [
            ("login", "password", password, DEMO_PASSWORD, {"email": "staff@example.com"}),
            ("senior-login", "pin", pin, DEMO_PIN, {"phone": "+6580000001"}),
        ]:
            assert client.post(f"/api/auth/{route}", json={field: other, **key}).status_code == 401
            assert client.post(f"/api/auth/{route}", json={field: secret, **key}).status_code == 200


def test_classroom_does_not_register_donors(client, settings, owner_session, clock):
    settings.classroom = True
    centre = reset_demo(owner_session, clock.now())
    response = client.post("/api/auth/register-donor", json={
        "name": "Class visitor", "email": "visitor@example.com",
        "password": secrets.token_urlsafe(16), "centre_id": centre.id,
    })
    assert response.status_code == 403
    assert response.json()["error"] == "classroom_only"
