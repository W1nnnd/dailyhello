import pytest
import sqlalchemy.exc
from sqlalchemy import text


def test_app_role_cannot_update_or_delete_audit_entries(db):
    db.execute(text("INSERT INTO audit_entries (actor_id, action, entity_type, entity_id, detail, at) "
                    "VALUES (NULL, 'x', 'y', '1', '{}', now())"))
    db.commit()
    for sql in ("UPDATE audit_entries SET action = 'z'", "DELETE FROM audit_entries"):
        with pytest.raises(sqlalchemy.exc.ProgrammingError, match="permission denied"):
            db.execute(text(sql))
        db.rollback()
