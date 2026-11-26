import pytest
from pydantic import ValidationError

from app.config import Settings

BASE = dict(database_url="postgresql+psycopg://x", database_owner_url="postgresql+psycopg://x",
            hawker_directory_url="http://h", service_token="t" * 32)


def test_short_secret_key_is_refused():
    with pytest.raises(ValidationError):
        Settings(secret_key="too-short", **BASE)
    assert Settings(secret_key="s" * 32, **BASE).secret_key == "s" * 32
