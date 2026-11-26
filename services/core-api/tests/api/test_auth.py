from sqlalchemy import select

from app.models import AuditEntry, User
from tests.factories import TEST_PASSWORD, TEST_PIN, make_centre, make_donor, make_senior, make_staff


def test_staff_logs_in_with_email_and_token_reaches_me(client, db):
    centre = make_centre(db)
    staff, _ = make_staff(db, centre)
    r = client.post("/api/auth/login", json={"email": f" {staff.email.upper()} ", "password": TEST_PASSWORD})
    assert r.status_code == 200 and r.json()["token_type"] == "bearer"
    assert r.json()["user"] == {"id": staff.id, "name": staff.name, "role": "staff", "centre_id": centre.id}
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})
    assert me.status_code == 200 and me.json() == r.json()["user"]


def test_senior_logs_in_with_phone_and_pin(client, db):
    senior, _ = make_senior(db, make_centre(db), phone="+6591234567")
    r = client.post("/api/auth/senior-login", json={"phone": "+65 9123 4567", "pin": TEST_PIN})
    assert r.status_code == 200
    assert r.json()["user"] == {"id": senior.user_id, "name": senior.user.name, "role": "senior",
                                "centre_id": senior.user.centre_id}
    assert set(r.json()["user"]) == {"id", "name", "role", "centre_id"}  # never email, phone or secret


def test_wrong_pin_and_unknown_phone_look_the_same(client, db):
    make_senior(db, make_centre(db), phone="+6591234567")
    wrong = client.post("/api/auth/senior-login", json={"phone": "+6591234567", "pin": "000000"})
    unknown = client.post("/api/auth/senior-login", json={"phone": "+6598765432", "pin": "000000"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["error"] == unknown.json()["error"] == "invalid_credentials"


def test_malformed_phone_or_pin_is_rejected(client):
    for body in ({"phone": "91234567", "pin": "123456"}, {"phone": "+6591234567", "pin": "12345"},
                 {"phone": "+6591234567", "pin": "12345a"}):
        assert client.post("/api/auth/senior-login", json=body).status_code == 422


def test_five_wrong_pins_lock_for_fifteen_minutes(client, db, clock):
    make_senior(db, make_centre(db), phone="+6591234567")
    wrong = {"phone": "+6591234567", "pin": "000000"}
    for _ in range(5):
        assert client.post("/api/auth/senior-login", json=wrong).status_code == 401
    right = {"phone": "+6591234567", "pin": TEST_PIN}
    r = client.post("/api/auth/senior-login", json=right)
    assert r.status_code == 423 and r.json()["error"] == "account_locked"
    clock.advance(minutes=14)
    assert client.post("/api/auth/senior-login", json=right).status_code == 423
    clock.advance(minutes=1)
    assert client.post("/api/auth/senior-login", json=right).status_code == 200


def test_five_wrong_passwords_lock_staff_too(client, db, clock):
    staff, _ = make_staff(db, make_centre(db))
    for _ in range(5):
        assert client.post("/api/auth/login", json={"email": staff.email, "password": "wrong"}).status_code == 401
    ok = {"email": staff.email, "password": TEST_PASSWORD}
    assert client.post("/api/auth/login", json=ok).status_code == 423
    clock.advance(minutes=15)
    assert client.post("/api/auth/login", json=ok).status_code == 200


def test_a_senior_cannot_use_the_email_login(client, db):
    senior, _ = make_senior(db, make_centre(db))
    r = client.post("/api/auth/login", json={"email": senior.user.phone, "password": TEST_PIN})
    assert r.status_code == 401


def test_me_requires_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_centres_are_listed_without_signing_in(client, db):
    centre = make_centre(db)
    r = client.get("/api/centres")
    assert r.status_code == 200 and r.json() == [{"id": centre.id, "name": centre.name}]


def test_donor_can_register_but_no_other_role_can(client, db):
    centre = make_centre(db)
    body = {"name": "Dora", "email": " Dora@Example.com ", "password": "longenough", "centre_id": centre.id}
    r = client.post("/api/auth/register-donor", json=body)
    assert r.status_code == 201
    assert r.json() == {"id": r.json()["id"], "name": "Dora", "role": "donor", "centre_id": centre.id}
    user = db.scalars(select(User).where(User.email == "dora@example.com")).one()
    assert user.role == "donor" and user.secret_hash != "longenough"
    entry = db.scalars(select(AuditEntry)).one()
    assert (entry.action, entry.actor_id, entry.centre_id) == ("user.registered", user.id, centre.id)
    # The new donor can sign in.
    assert client.post("/api/auth/login", json={"email": "dora@example.com", "password": "longenough"}).status_code == 200
    # A role in the body is ignored: the account is still a donor, and no other registration route exists.
    other = client.post("/api/auth/register-donor", json=body | {"email": "x@example.com", "role": "staff"})
    assert other.status_code == 201 and other.json()["role"] == "donor"
    assert client.post("/api/auth/register", json=body).status_code in (404, 405)


def test_register_donor_rejects_duplicate_email_short_password_and_unknown_centre(client, db):
    centre = make_centre(db)
    donor, _ = make_donor(db, centre)
    base = {"name": "Dora", "email": "dora@example.com", "password": "longenough", "centre_id": centre.id}
    dup = client.post("/api/auth/register-donor", json=base | {"email": donor.email.upper()})
    assert dup.status_code == 409 and dup.json()["error"] == "email_taken"
    assert client.post("/api/auth/register-donor", json=base | {"password": "short"}).status_code == 422
    assert client.post("/api/auth/register-donor", json=base | {"centre_id": 9999}).status_code == 422
