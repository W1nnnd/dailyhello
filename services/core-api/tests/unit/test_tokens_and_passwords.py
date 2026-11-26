from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.errors import Unauthorized
from app.security.passwords import hash_password, verify_password
from app.security.tokens import create_access_token, decode_access_token

T0 = datetime(2026, 12, 1, tzinfo=UTC)
SETTINGS = SimpleNamespace(secret_key="k" * 32, token_ttl_hours=8)


def test_token_round_trip_until_expiry():
    token = create_access_token(42, T0, SETTINGS)
    assert decode_access_token(token, T0 + timedelta(hours=7, minutes=59), SETTINGS) == 42
    with pytest.raises(Unauthorized, match="invalid_token"):
        decode_access_token(token, T0 + timedelta(hours=8, seconds=1), SETTINGS)


def test_token_signed_with_another_key_is_rejected():
    token = create_access_token(42, T0, SimpleNamespace(secret_key="x" * 32, token_ttl_hours=8))
    with pytest.raises(Unauthorized, match="invalid_token"):
        decode_access_token(token, T0, SETTINGS)


def test_garbage_token_is_rejected():
    with pytest.raises(Unauthorized, match="invalid_token"):
        decode_access_token("not-a-token", T0, SETTINGS)


def test_password_hash_verifies_only_the_right_password():
    hashed = hash_password("correct-horse-1")
    assert hashed != "correct-horse-1"
    assert verify_password("correct-horse-1", hashed)
    assert not verify_password("wrong", hashed)
    assert not verify_password("anything", "not-a-hash")
