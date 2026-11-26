from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.security.lockout import is_locked, register_failure, register_success

T0 = datetime(2026, 12, 1, tzinfo=UTC)


def test_five_failures_lock_for_15_minutes():
    u = SimpleNamespace(failed_attempts=0, locked_until=None)
    for _ in range(4):
        register_failure(u, T0)
    assert not is_locked(u, T0)
    register_failure(u, T0)
    assert is_locked(u, T0 + timedelta(minutes=14, seconds=59))
    assert not is_locked(u, T0 + timedelta(minutes=15))


def test_success_resets_the_count():
    u = SimpleNamespace(failed_attempts=0, locked_until=None)
    for _ in range(4):
        register_failure(u, T0)
    register_success(u)
    register_failure(u, T0)
    assert u.failed_attempts == 1 and not is_locked(u, T0)


def test_count_starts_fresh_after_a_lock():
    u = SimpleNamespace(failed_attempts=0, locked_until=None)
    for _ in range(5):
        register_failure(u, T0)
    after_lock = T0 + timedelta(minutes=15)
    register_failure(u, after_lock)
    assert not is_locked(u, after_lock)
