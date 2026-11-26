"""Account lockout: 5 wrong passwords in a row (login and signing count together) lock the account for 15 minutes."""

from datetime import datetime, timedelta

MAX_FAILURES = 5
LOCK_DURATION = timedelta(minutes=15)


def is_locked(user, now: datetime) -> bool:
    return user.locked_until is not None and now < user.locked_until


def register_failure(user, now: datetime) -> None:
    user.failed_attempts += 1
    if user.failed_attempts >= MAX_FAILURES:
        user.locked_until = now + LOCK_DURATION
        user.failed_attempts = 0


def register_success(user) -> None:
    user.failed_attempts = 0
