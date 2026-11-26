from datetime import datetime

from sqlalchemy.orm import Session

from app.models import AuditEntry


def record_audit(
    session: Session,
    *,
    actor_id: int | None,
    centre_id: int | None,
    action: str,
    entity_type: str,
    entity_id: int | str,
    at: datetime,
    detail: dict | None = None,
) -> None:
    """Append one audit entry. Only adds to the session; the caller commits with the change it records."""
    session.add(AuditEntry(actor_id=actor_id, centre_id=centre_id, action=action, entity_type=entity_type,
                           entity_id=str(entity_id), detail=detail or {}, at=at))
