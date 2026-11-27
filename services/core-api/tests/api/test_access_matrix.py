import pytest

from tests.factories import (make_centre, make_donor, make_family, make_senior, make_staff,
                             make_volunteer)

# (method, path template, json body); {sid} is the senior's id.
ROUTES = [
    ("GET", "/api/seniors", None),
    ("POST", "/api/seniors", {"name": "N", "phone": "+6591111111", "pin": "123456", "address": "a", "x": 30000,
                              "y": 30000, "consent": True}),
    ("GET", "/api/seniors/{sid}", None),
    ("GET", "/api/seniors/{sid}/checkins", None),
    ("PATCH", "/api/seniors/{sid}", {"staff_notes": "x"}),
    ("POST", "/api/seniors/{sid}/contacts", {"family_id": 1, "priority": 1}),
    ("POST", "/api/seniors/{sid}/reset-pin", {"pin": "123456"}),
    ("POST", "/api/users", {"role": "family", "name": "F", "email": "f@example.com", "password": "longenough"}),
    ("GET", "/api/audit", None),
]
MAKERS = {"volunteer": make_volunteer, "family": make_family, "donor": make_donor}


def _call(client, method, path, body, headers, sid):
    return client.request(method, path.format(sid=sid), json=body, headers=headers)


@pytest.mark.parametrize("role", ["volunteer", "family", "donor", "senior"])
@pytest.mark.parametrize("method,path,body", ROUTES)
def test_access_matrix_non_staff_get_403(client, db, role, method, path, body):
    centre = make_centre(db)
    senior, senior_headers = make_senior(db, centre)
    headers = senior_headers if role == "senior" else MAKERS[role](db, centre)[1]
    r = _call(client, method, path, body, headers, senior.user_id)
    assert r.status_code == 403, r.text


@pytest.mark.parametrize("method,path,body", ROUTES)
def test_access_matrix_anonymous_gets_401(client, db, method, path, body):
    senior, _ = make_senior(db, make_centre(db))
    assert _call(client, method, path, body, None, senior.user_id).status_code == 401


@pytest.mark.parametrize("method,path,body", [r for r in ROUTES if "{sid}" in r[1]])
def test_access_matrix_staff_of_another_centre_gets_404(client, db, method, path, body):
    senior, _ = make_senior(db, make_centre(db))
    _, outsider = make_staff(db, make_centre(db))
    assert _call(client, method, path, body, outsider, senior.user_id).status_code == 404
    assert client.get("/api/seniors", headers=outsider).json() == []


@pytest.mark.parametrize("method,path,body", [r for r in ROUTES if "{sid}" in r[1]])
def test_unknown_senior_id_is_404_for_staff(client, db, method, path, body):
    _, h = make_staff(db, make_centre(db))
    assert _call(client, method, path, body, h, 99999).status_code == 404


def test_a_staff_account_id_is_not_a_senior(client, db):
    centre = make_centre(db)
    staff, h = make_staff(db, centre)
    assert client.get(f"/api/seniors/{staff.id}", headers=h).status_code == 404
