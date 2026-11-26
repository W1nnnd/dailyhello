import secrets

from sqlalchemy import select
from sqlalchemy.orm import InstrumentedAttribute, Session

# No 0/O or 1/I, so codes read aloud or copied by hand are not mistyped.
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_code(length: int = 8) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(length))


def normalise_code(code: str) -> str:
    return code.strip().upper()


def new_unique_code(session: Session, column: InstrumentedAttribute) -> str:
    while True:
        code = generate_code()
        if session.scalars(select(column).where(column == code)).first() is None:
            return code
