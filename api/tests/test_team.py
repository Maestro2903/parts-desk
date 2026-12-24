"""Each person's own password."""
import uuid

import pytest

from tests.conftest import STAFF


@pytest.fixture
def person(client, db):
    db.execute("UPDATE staff SET active = false WHERE role = 'staff'")
    r = client.post("/api/staff/team", headers=STAFF, json={"name": "Kumar"})
    assert r.status_code == 201, r.text
    found = client.get("/api/staff/team", headers=STAFF).json()["people"]
    return {"id": next(p["id"] for p in found if p["active"]), "password": r.json()["password"]}


def sign(password):
    return {"Authorization": f"Bearer {password}"}


def test_the_history_names_who_approved(client, chat, order_of, person):
    chat.send("activa horn 1")
    order = order_of(chat)[-1]
    r = client.post(f"/api/staff/orders/{order['id']}/approve", headers=sign(person["password"]),
                    json={"version": order["version"]})
    assert r.status_code == 200, r.text
    seen = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()
    assert seen["events"][-1]["actor"] == "Kumar"


def test_only_the_owner_sees_the_team_and_bill_setup(client, person):
    me = sign(person["password"])
    assert client.get("/api/staff/me", headers=me).json() == {"name": "Kumar", "owner": False}
    assert client.get("/api/staff/me", headers=STAFF).json()["owner"] is True
    for method, path in (("GET", "team"), ("POST", "team"), ("POST", f"team/{person['id']}"),
                         ("GET", "billing"), ("PUT", "billing"), ("PUT", "billing/logo"),
                         ("DELETE", "billing/logo")):
        assert client.request(method, f"/api/staff/{path}", headers=me,
                              json={}).status_code == 403, path


def test_turning_someone_off_and_new_passwords_work_at_once(client, person):
    def works(password):
        return client.get("/api/staff/me", headers=sign(password)).status_code == 200

    def change(**body):
        return client.post(f"/api/staff/team/{person['id']}", headers=STAFF, json=body).json()
    assert works(person["password"])
    change(active=False)
    assert not works(person["password"])
    change(active=True)
    new = change()["password"]
    assert works(new) and not works(person["password"])


def test_passwords_are_not_stored_or_listed(client, db, person):
    row = db.execute("SELECT * FROM staff WHERE id = %s", (person["id"],)).fetchone()
    assert person["password"] not in str(row)
    assert "password" not in client.get("/api/staff/team", headers=STAFF).text
    assert client.post("/api/staff/team", headers=STAFF,
                       json={"name": "kumar"}).status_code == 409


def test_the_owner_cannot_be_changed_here(client, db, person):
    owner = db.execute("SELECT id FROM staff WHERE role = 'owner'").fetchone()["id"]
    assert client.post(f"/api/staff/team/{owner}", headers=STAFF,
                       json={"active": False}).status_code == 404


def test_a_person_can_be_renamed(client):
    one, two = (f"{n} {uuid.uuid4().hex[:6]}" for n in ("Asha", "Bala"))
    for name in (one, two):
        client.post("/api/staff/team", headers=STAFF, json={"name": name})
    people = client.get("/api/staff/team", headers=STAFF).json()["people"]
    path = f"/api/staff/team/{next(p['id'] for p in people if p['name'] == one)}"
    assert client.post(path, headers=STAFF, json={"name": two.upper()}).status_code == 409
    r = client.post(path, headers=STAFF, json={"name": f"{one} K"})
    assert r.json() == {"name": f"{one} K", "password": None}
