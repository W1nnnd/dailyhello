from threading import BoundedSemaphore

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()
# Argon2 allocates a substantial working set per verification. Bound concurrent allocations on the
# small classroom host without changing the hash parameters or the account lockout policy.
_memory_slots = BoundedSemaphore(2)


def hash_password(plain: str) -> str:
    with _memory_slots:
        return _hasher.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        with _memory_slots:
            return _hasher.verify(hashed, plain)
    except (VerificationError, InvalidHashError):
        return False
