import pytest
from fastapi.testclient import TestClient

from app.main import create_app

TOKEN = "test-token"
H = {"X-Service-Token": TOKEN}


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app(TOKEN))
