import pytest
import sqlalchemy.exc
from sqlalchemy import func, select, text

from app.models import AuditEntry
from tests.factories import make_centre, make_staff


def test_app_role_cannot_update_or_delete_audit_entries(db):
    db.execute(text("INSERT INTO audit_entries (actor_id, action, entity_type, entity_id, detail, at) "
                    "VALUES (NULL, 'x', 'y', '1', '{}', now())"))
    db.commit()
    for sql in ("UPDATE audit_entries SET action = 'z'", "DELETE FROM audit_entries"):
        with pytest.raises(sqlalchemy.exc.ProgrammingError, match="permission denied"):
            db.execute(text(sql))
        db.rollback()


@pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE"])
def test_the_api_has_no_way_to_change_or_delete_an_audit_entry(client, db, method):
    """Spec test 18, the API half: the log can be read, and that is all. Not even staff can alter it."""
    centre = make_centre(db)
    staff, staff_h = make_staff(db, centre)
    assert client.get(f"/api/seniors/{staff.id}", headers=staff_h).status_code == 404  # any request; the log has rows
    db.add(AuditEntry(centre_id=centre.id, actor_id=staff.id, action="senior.viewed", entity_type="senior",
                      entity_id="1", detail={}, at=db.scalar(select(func.now()))))
    db.commit()
    entry = db.scalars(select(AuditEntry)).one()
    before = (entry.id, entry.action, entry.entity_id)
    for path in ("/api/audit", f"/api/audit/{entry.id}"):
        for headers in (staff_h, None):
            r = client.request(method, path, json={"action": "changed"}, headers=headers)
            assert r.status_code in (404, 405), (method, path, r.status_code)
    assert client.post("/api/audit", json={"action": "x"}, headers=staff_h).status_code == 405  # nor add one by hand
    db.expire_all()
    entry = db.scalars(select(AuditEntry)).one()
    assert (entry.id, entry.action, entry.entity_id) == before
    assert len(client.get("/api/audit", headers=staff_h).json()) == 1
