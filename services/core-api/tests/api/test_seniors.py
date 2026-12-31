from datetime import time

from sqlalchemy import select

from app.audit import record_audit
from app.models import AuditEntry, Centre, Pledge, SeniorContact, StockLot, User
from tests.factories import FACTORY_NOW, TEST_PIN, link, make_centre, make_donor, make_family, make_senior, make_staff

SENIOR_KEYS = {"id", "name", "phone", "address", "x", "y", "checkin_start", "checkin_end", "diet_flags",
               "weekly_meal_credit_cents", "consent_at", "staff_notes", "care_note"}

NEW_SENIOR = {"name": "Mdm Tan", "phone": "+65 9123 4567", "pin": "135790", "address": "Blk 1 Bedok #02-03",
              "x": 38000.5, "y": 33000.25, "consent": True}


def test_staff_creates_senior_only_with_consent(client, db, clock):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    refused = client.post("/api/seniors", json=NEW_SENIOR | {"consent": False}, headers=h)
    assert refused.status_code == 422 and refused.json()["error"] == "consent_required"
    assert db.scalars(select(User).where(User.role == "senior")).first() is None

    r = client.post("/api/seniors", json=NEW_SENIOR, headers=h)
    assert r.status_code == 201
    body = r.json()
    assert body["consent_at"].startswith("2026-12-01T02:00:00")
    assert body["phone"] == "+6591234567" and body["checkin_start"] == "07:00:00" and body["checkin_end"] == "10:00:00"
    assert body["weekly_meal_credit_cents"] == 3000 and body["diet_flags"] == []
    assert "pin" not in body and "secret_hash" not in body
    user = db.get(User, body["id"])
    assert user.role == "senior" and user.centre_id == centre.id and user.email is None
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.created")).one().actor_id == staff.id
    # The new senior can sign in with the PIN set by staff.
    assert client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": "135790"}).status_code == 200


def test_senior_input_is_validated(client, db):
    _, h = make_staff(db, make_centre(db))
    bad = [
        {"phone": "9123 4567"}, {"phone": "+6512345"}, {"pin": "12345"}, {"pin": "abcdef"},
        {"diet_flags": ["vegan"]}, {"x": 1999.0}, {"x": 50001.0}, {"y": 20999.0}, {"y": 51001.0},
        {"checkin_start": "10:00", "checkin_end": "07:00"},
    ]
    for override in bad:
        r = client.post("/api/seniors", json=NEW_SENIOR | override, headers=h)
        assert r.status_code == 422, override
    ok = client.post("/api/seniors", json=NEW_SENIOR | {"diet_flags": ["soft", "no_pork"], "x": 2000, "y": 51000,
                                                         "checkin_start": "06:30", "checkin_end": "09:30"}, headers=h)
    assert ok.status_code == 201
    assert ok.json()["diet_flags"] == ["soft", "no_pork"] and ok.json()["checkin_start"] == "06:30:00"


def test_phone_must_be_unique(client, db):
    _, h = make_staff(db, make_centre(db))
    assert client.post("/api/seniors", json=NEW_SENIOR, headers=h).status_code == 201
    r = client.post("/api/seniors", json=NEW_SENIOR, headers=h)
    assert r.status_code == 409 and r.json()["error"] == "phone_taken"


def test_staff_creates_volunteer_and_family_but_not_other_roles(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    body = {"role": "volunteer", "name": "Vic", "email": "Vic@Example.com", "password": "longenough"}
    r = client.post("/api/users", json=body, headers=h)
    assert r.status_code == 201
    assert r.json() == {"id": r.json()["id"], "name": "Vic", "role": "volunteer", "centre_id": centre.id,
                        "language": "en"}
    assert db.get(User, r.json()["id"]).email == "vic@example.com"
    assert client.post("/api/users", json=body | {"email": "f@example.com", "role": "family"}, headers=h).status_code == 201
    for role in ("staff", "donor", "senior"):
        assert client.post("/api/users", json=body | {"email": "z@example.com", "role": role}, headers=h).status_code == 422
    dup = client.post("/api/users", json=body, headers=h)
    assert dup.status_code == 409 and dup.json()["error"] == "email_taken"
    actions = db.scalars(select(AuditEntry.action).where(AuditEntry.action == "user.created")).all()
    assert len(actions) == 2


def test_viewing_a_senior_is_audited(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    senior, _ = make_senior(db, centre, staff_notes="Hard of hearing")
    r = client.get(f"/api/seniors/{senior.user_id}", headers=h)
    assert r.status_code == 200 and r.json()["staff_notes"] == "Hard of hearing" and r.json()["contacts"] == []
    entry = db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.viewed")).one()
    assert (entry.actor_id, entry.entity_type, entry.entity_id, entry.centre_id) == (
        staff.id, "senior", str(senior.user_id), centre.id)


def test_listing_shows_only_own_centre_seniors(client, db):
    centre, other = make_centre(db), make_centre(db)
    _, h = make_staff(db, centre)
    mine, _ = make_senior(db, centre)
    make_senior(db, other)
    r = client.get("/api/seniors", headers=h)
    assert [s["id"] for s in r.json()] == [mine.user_id]


def test_family_contacts_have_priorities(client, db):
    centre = make_centre(db)
    _, h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    f1, _ = make_family(db, centre, "Fiona")
    f2, _ = make_family(db, centre, "Fred")
    url = f"/api/seniors/{senior.user_id}/contacts"
    assert client.post(url, json={"family_id": f1.id, "priority": 1}, headers=h).status_code == 201
    assert client.post(url, json={"family_id": f2.id, "priority": 2}, headers=h).status_code == 201
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.contact_added")).all().__len__() == 2
    # Priority taken, person already a contact, priority out of range, not a family account.
    assert client.post(url, json={"family_id": f2.id, "priority": 1}, headers=h).status_code == 409
    assert client.post(url, json={"family_id": f1.id, "priority": 2}, headers=h).status_code == 409
    assert client.post(url, json={"family_id": f1.id, "priority": 3}, headers=h).status_code == 422
    staff_id = db.scalars(select(User.id).where(User.role == "staff")).one()
    assert client.post(url, json={"family_id": staff_id, "priority": 2}, headers=h).status_code == 404
    detail = client.get(f"/api/seniors/{senior.user_id}", headers=h).json()
    assert [(c["priority"], c["family_id"], c["family_name"]) for c in detail["contacts"]] == [
        (1, f1.id, "Fiona"), (2, f2.id, "Fred")]
    assert len(db.scalars(select(SeniorContact)).all()) == 2


def test_family_of_another_centre_cannot_be_a_contact(client, db):
    centre, other = make_centre(db), make_centre(db)
    _, h = make_staff(db, centre)
    senior, _ = make_senior(db, centre)
    outsider, _ = make_family(db, other)
    r = client.post(f"/api/seniors/{senior.user_id}/contacts", json={"family_id": outsider.id, "priority": 1}, headers=h)
    assert r.status_code == 404


def test_staff_can_change_the_checkin_window_and_reset_a_pin(client, db, clock):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    senior, _ = make_senior(db, centre, phone="+6591234567")
    r = client.patch(f"/api/seniors/{senior.user_id}", json={
        "checkin_start": "08:00", "checkin_end": "11:00", "diet_flags": ["soft"], "address": "New address",
        "x": 31000, "y": 32000, "staff_notes": "Prefers calls", "care_note": "Ring twice and wait"}, headers=h)
    assert r.status_code == 200
    assert (r.json()["checkin_start"], r.json()["checkin_end"]) == ("08:00:00", "11:00:00")
    db.refresh(senior)
    assert senior.checkin_start == time(8, 0) and senior.diet_flags == ["soft"] and senior.x == 31000
    assert senior.staff_notes == "Prefers calls" and senior.care_note == "Ring twice and wait"
    assert r.json()["care_note"] == "Ring twice and wait"
    cleared = client.patch(f"/api/seniors/{senior.user_id}", json={"care_note": None}, headers=h)
    assert cleared.status_code == 200 and cleared.json()["care_note"] is None
    # A window that ends before it starts is refused, also against the stored other end.
    assert client.patch(f"/api/seniors/{senior.user_id}", json={"checkin_end": "07:30"}, headers=h).status_code == 422
    assert client.patch(f"/api/seniors/{senior.user_id}", json={"diet_flags": ["vegan"]}, headers=h).status_code == 422
    assert client.patch(f"/api/seniors/{senior.user_id}", json={"x": 1.0}, headers=h).status_code == 422
    assert client.patch(f"/api/seniors/{senior.user_id}", json={"address": None}, headers=h).status_code == 422

    # Lock the account, then reset the PIN: the new PIN works at once and the lock is gone.
    for _ in range(5):
        client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": "000000"})
    assert client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": TEST_PIN}).status_code == 423
    assert client.post(f"/api/seniors/{senior.user_id}/reset-pin", json={"pin": "13579"}, headers=h).status_code == 422
    assert client.post(f"/api/seniors/{senior.user_id}/reset-pin", json={"pin": "135790"}, headers=h).status_code == 204
    assert client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": "135790"}).status_code == 200
    assert client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": TEST_PIN}).status_code == 401
    actions = set(db.scalars(select(AuditEntry.action)).all())
    assert {"senior.updated", "senior.pin_reset"} <= actions


def test_audit_log_lists_own_centre_newest_first(client, db):
    centre, other = make_centre(db), make_centre(db)
    _, h = make_staff(db, centre)
    _, other_h = make_staff(db, other)
    s1 = client.post("/api/seniors", json=NEW_SENIOR, headers=h).json()["id"]
    client.get(f"/api/seniors/{s1}", headers=h)
    client.post("/api/seniors", json=NEW_SENIOR | {"phone": "+6590000001"}, headers=other_h)
    rows = client.get("/api/audit", headers=h).json()
    assert [r["action"] for r in rows] == ["senior.viewed", "senior.created"]
    assert set(rows[0]) == {"id", "actor_id", "actor_name", "action", "entity_type", "entity_id", "subject", "detail",
                            "at"}
    assert len(client.get("/api/audit?limit=1", headers=h).json()) == 1
    assert client.get("/api/audit?limit=0", headers=h).status_code == 422


def test_listing_counts_family_contacts_without_opening_any_record(client, db):
    centre = make_centre(db)
    _, h = make_staff(db, centre)
    alone, _ = make_senior(db, centre, name="A Alone")
    linked, _ = make_senior(db, centre, name="B Linked")
    link(db, linked, make_family(db, centre, "Fiona")[0], 1)
    link(db, linked, make_family(db, centre, "Fred")[0], 2)
    rows = client.get("/api/seniors", headers=h).json()
    assert [(r["id"], r["contact_count"]) for r in rows] == [(alone.user_id, 0), (linked.user_id, 2)]
    # The register is not a record view: listing writes no `senior.viewed` entry.
    assert db.scalars(select(AuditEntry).where(AuditEntry.action == "senior.viewed")).first() is None


def test_register_limits_fields_but_audited_detail_keeps_the_full_record(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    senior, _ = make_senior(db, centre, name="Mdm Tan", diet_flags=["soft"], staff_notes="Prefers calls",
                            care_note="Ring twice", checkin_end=time(9, 30))
    link(db, senior, make_family(db, centre)[0], 1)
    assert client.get("/api/seniors", headers=h).json() == [{
        "id": senior.user_id, "name": "Mdm Tan", "phone": senior.user.phone, "address": senior.address,
        "checkin_start": "07:00:00", "checkin_end": "09:30:00", "diet_flags": ["soft"], "contact_count": 1,
    }]
    views = select(AuditEntry).where(AuditEntry.action == "senior.viewed")
    assert db.scalars(views).first() is None

    detail = client.get(f"/api/seniors/{senior.user_id}", headers=h).json()
    assert set(detail) == SENIOR_KEYS | {"contacts", "language"}
    assert (detail["staff_notes"], detail["care_note"]) == ("Prefers calls", "Ring twice")
    assert db.scalars(views).one().actor_id == staff.id


def _log(db, centre, actor, action, entity_type, entity_id, **detail):
    record_audit(db, actor_id=actor.id if actor else None, centre_id=centre.id, action=action,
                 entity_type=entity_type, entity_id=entity_id, at=FACTORY_NOW, detail=detail)
    db.commit()


def test_audit_rows_name_who_did_it_and_what_it_was_about(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre, "Priya Nair")
    senior, _ = make_senior(db, centre, name="Lim Boon Huat")
    donor, _ = make_donor(db, centre, "Dora Tan")
    family, _ = make_family(db, centre, "Lim Mei Ling")
    pledge = Pledge(centre_id=centre.id, donor_id=donor.id, category="rice", qty=10, condition="new",
                    drop_off_date=FACTORY_NOW.date(), status="received", created_at=FACTORY_NOW)
    db.add(pledge)
    db.commit()
    lot = StockLot(centre_id=centre.id, category="rice", pledge_id=pledge.id, qty_received=10, qty_remaining=10,
                   received_at=FACTORY_NOW)
    db.add(lot)
    db.commit()
    _log(db, centre, staff, "senior.viewed", "senior", senior.user_id)
    _log(db, centre, staff, "user.created", "user", family.id, role="family")
    _log(db, centre, staff, "pledge.received", "pledge", pledge.id, qty=10)
    _log(db, centre, staff, "lot.written_off", "stock_lot", lot.id, qty=1, reason="Torn bag")
    _log(db, centre, staff, "demo_clock.set", "centre", centre.id)
    _log(db, centre, None, "escalation.centre_alerted", "escalation", 999_999)  # a case since removed
    rows = client.get("/api/audit", headers=h).json()
    got = [(r["action"], r["actor_name"], r["subject"]) for r in rows]
    assert got == [
        ("escalation.centre_alerted", None, None),
        ("demo_clock.set", "Priya Nair", db.get(Centre, centre.id).name),
        ("lot.written_off", "Priya Nair", "Rice (5 kg bag)"),
        ("pledge.received", "Priya Nair", "Rice (5 kg bag) × 10 from Dora Tan"),
        ("user.created", "Priya Nair", "Lim Mei Ling"),
        ("senior.viewed", "Priya Nair", "Lim Boon Huat"),
    ]
