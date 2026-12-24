"""Login IDs, passwords and what each role may do."""
import uuid

import pytest
from fastapi.testclient import TestClient

from app.extract import rule_extract
from app.main import create_app
from app.team import ROLES
from tests.conftest import STAFF


def sign_in(client, login, password, status=200):
    r = client.post("/api/staff/session", json={"login": login, "password": password})
    assert r.status_code == status, r.text
    return {"Authorization": f"Bearer {r.json()['key']}"} if status == 200 else r.json()


def join(client, role="counter", name="Kumar"):
    """A new person who is signed in."""
    login = f"{name.lower()}.{uuid.uuid4().hex[:6]}"
    r = client.post("/api/staff/team", headers=STAFF,
                    json={"name": name, "login": login.upper(), "role": role})
    assert r.status_code == 201 and r.json()["login"] == login, r.text
    found = client.get("/api/staff/team", headers=STAFF).json()["people"]
    return {"id": next(p["id"] for p in found if p["login"] == login), "login": login,
            "password": r.json()["password"], "me": sign_in(client, login, r.json()["password"])}


@pytest.fixture
def person(client, db):
    db.execute("UPDATE staff SET active = false WHERE role <> 'owner'")
    return join(client)


def test_the_history_names_who_approved(client, chat, order_of, person):
    chat.send("activa horn 1")
    order = order_of(chat)[-1]
    r = client.post(f"/api/staff/orders/{order['id']}/approve", headers=person["me"],
                    json={"version": order["version"]})
    assert r.status_code == 200, r.text
    seen = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()
    assert seen["events"][-1]["actor"] == "Kumar"


def test_only_the_owner_sees_the_team_and_bill_setup(client, db):
    db.execute("UPDATE staff SET active = false WHERE role <> 'owner'")
    person = join(client, "manager")
    mine = client.get("/api/staff/me", headers=person["me"]).json()
    assert mine["name"] == "Kumar" and mine["role"] == "manager" and not mine["owner"]
    assert client.get("/api/staff/me", headers=STAFF).json()["owner"] is True
    for method, path in (("GET", "team"), ("POST", "team"), ("POST", f"team/{person['id']}"),
                         ("GET", "billing"), ("PUT", "billing"), ("PUT", "billing/logo"),
                         ("DELETE", "billing/logo"), ("PUT", "me")):
        assert client.request(method, f"/api/staff/{path}", headers=person["me"],
                              json={}).status_code == 403, path


def test_turning_someone_off_and_new_passwords_work_at_once(client, person):
    def works():
        return client.get("/api/staff/me", headers=person["me"]).status_code == 200

    def change(**body):
        return client.post(f"/api/staff/team/{person['id']}", headers=STAFF, json=body).json()
    assert works()
    change(active=False)
    assert not works()
    sign_in(client, person["login"], person["password"], 401)
    change(active=True)
    assert not works()  # turning them on again doesn't bring old sign-ins back
    new = change()["password"]
    sign_in(client, person["login"], person["password"], 401)
    person["me"] = sign_in(client, person["login"].upper(), new)
    assert works()


def test_passwords_and_session_keys_are_not_stored_or_listed(client, db, person):
    row = db.execute("SELECT * FROM staff WHERE id = %s", (person["id"],)).fetchone()
    kept = db.execute("SELECT * FROM staff_sessions").fetchall()
    assert person["password"] not in str(row)
    assert person["me"]["Authorization"].removeprefix("Bearer ") not in str(kept)
    listed = client.get("/api/staff/team", headers=STAFF).text
    assert "password" not in listed and row["password_hash"] not in listed


def test_a_password_is_not_a_key(client, person):
    r = client.get("/api/staff/me", headers={"Authorization": f"Bearer {person['password']}"})
    assert r.status_code == 401


def test_a_wrong_id_and_a_wrong_password_look_the_same(client, person):
    one = sign_in(client, "nobody.here", "whatever-it-is", 401)
    assert one == sign_in(client, person["login"], "whatever-it-is", 401)


def test_guessing_one_login_is_stopped(client, desk, monkeypatch):
    monkeypatch.setattr(desk.settings, "wrong_passwords_per_ip", 3)
    with TestClient(create_app(desk.settings, extract=rule_extract)) as fresh:
        body = {"login": "owner", "password": "guess"}
        codes = [fresh.post("/api/staff/session", json=body).status_code for _ in range(4)]
        assert codes == [401, 401, 401, 429]


def test_signing_out_ends_only_this_device(client, person):
    other = sign_in(client, person["login"], person["password"])
    client.delete("/api/staff/session", headers=person["me"])
    assert client.get("/api/staff/me", headers=person["me"]).status_code == 401
    assert client.get("/api/staff/me", headers=other).status_code == 200


def test_a_session_runs_out(client, db, person):
    db.execute("UPDATE staff_sessions SET expires_at = now() WHERE staff_id = %s", (person["id"],))
    assert client.get("/api/staff/me", headers=person["me"]).status_code == 401


def test_people_change_their_own_password(client, person):
    def change(old, new):
        return client.put("/api/staff/password", headers=person["me"],
                          json={"old": old, "new": new})
    other = sign_in(client, person["login"], person["password"])
    assert change("not-this-one", "blue-horse-77").status_code == 409
    assert change(person["password"], "short").status_code == 422
    assert change(person["password"], person["password"]).status_code == 409
    assert change(person["password"], person["login"]).status_code == 409
    assert change(person["password"], "blue-horse-77").status_code == 200
    assert client.get("/api/staff/me", headers=person["me"]).status_code == 200
    assert client.get("/api/staff/me", headers=other).status_code == 401
    sign_in(client, person["login"], person["password"], 401)
    sign_in(client, person["login"], "blue-horse-77")


def test_the_owner_sets_a_password_and_the_server_key_still_works(client, db):
    me = sign_in(client, "owner", "test-staff")
    r = client.put("/api/staff/password", headers=me,
                   json={"old": "test-staff", "new": "my-own-password"})
    assert r.status_code == 200, r.text
    sign_in(client, "Owner", "my-own-password")
    sign_in(client, "owner", "test-staff")
    assert client.put("/api/staff/me", headers=me,
                      json={"name": "Shop Owner", "login": "boss"}).status_code == 200
    sign_in(client, "boss", "my-own-password")
    db.execute("UPDATE staff SET login = 'owner', name = 'Demo Staff', password_hash = NULL "
               "WHERE role = 'owner'")


# What each role is refused. Everything else in the table must get past the role check.
ROUTES = {
    ("GET", "orders"): "", ("GET", "parts"): "", ("GET", "alerts"): "", ("GET", "me"): "",
    ("GET", "customers"): "sell", ("POST", "orders"): "sell", ("POST", "orders/O/approve"): "sell",
    ("PUT", "orders/O/lines"): "sell", ("POST", "orders/O/offer"): "sell",
    ("POST", "orders/O/message"): "sell", ("POST", "orders/O/reject"): "sell",
    ("PUT", "orders/O/bill-to"): "sell", ("PATCH", "customers/O"): "sell",
    ("POST", "orders/O/paid"): "take_money", ("GET", "payments"): "take_money",
    ("POST", "orders/O/remind"): "take_money", ("POST", "orders/O/bill"): "take_money",
    ("POST", "orders/O/ready"): "pack", ("POST", "orders/O/hand-over"): "pack",
    ("PUT", "orders/O/send-to"): "pack", ("PUT", "orders/O/shipment"): "pack",
    ("POST", "orders/O/delivered"): "pack", ("POST", "orders/O/came-back"): "pack",
    ("POST", "orders/O/eway-file"): "pack", ("GET", "orders/O/label"): "pack",
    ("POST", "orders/O/ask-address"): "sell",
    ("GET", "hsn"): "parts", ("GET", "hsn/check"): "parts", ("POST", "hsn"): "parts",
    ("GET", "bills/2026-12/hsn.csv"): "reports",
    ("POST", "orders/O/cancel"): "refund", ("POST", "orders/O/refund"): "refund",
    ("POST", "parts/P/stock"): "stock", ("PATCH", "parts/P"): "stock",
    ("POST", "parts"): "parts", ("POST", "parts/bulk"): "parts", ("POST", "parts/import"): "parts",
    ("DELETE", "parts/P/photo"): "parts", ("POST", "parts/P/names"): "parts",
    ("GET", "summary"): "reports",
    ("GET", "bills"): "take_money", ("GET", "bills/2026-12.csv"): "reports",
    ("GET", "whatsapp"): "reports", ("POST", "alerts/phone"): "reports",
    ("GET", "team"): "setup", ("GET", "billing"): "setup"}


@pytest.mark.parametrize("role", ["manager", "counter", "stock"])
def test_each_role_reaches_only_its_own_work(client, db, chat, order_of, role):
    db.execute("UPDATE staff SET active = false WHERE role <> 'owner'")
    person = join(client, role)
    chat.send("activa horn 1")
    order = order_of(chat)[-1]
    can = client.get("/api/staff/me", headers=person["me"]).json()["can"]
    assert tuple(can) == ROLES[role]
    for (method, path), needs in ROUTES.items():
        path = path.replace("O", order["id"]).replace("P", order["lines"][0]["part_id"])
        r = client.request(method, f"/api/staff/{path}", headers=person["me"], json={})
        assert (r.status_code == 403) == (needs != "" and needs not in can), (path, r.status_code)


def test_counter_staff_cannot_give_money_away_or_see_costs(client, db, chat, order_of, person):
    chat.send("activa horn 1")
    order = order_of(chat)[-1]
    part = order["lines"][0]["part_id"]
    client.patch(f"/api/staff/parts/{part}", headers=STAFF, json={"cost_paise": 12345})
    path = f"/api/staff/orders/{order['id']}/extras"
    body = {"version": order["version"], "discount_paise": 1000, "delivery_paise": 0}
    assert client.put(path, headers=person["me"], json=body).status_code == 403
    body |= {"discount_paise": 0, "delivery_paise": 3000}
    assert client.put(path, headers=person["me"], json=body).status_code == 200
    for where in ("parts", f"parts/{part}"):
        assert "12345" in client.get(f"/api/staff/{where}", headers=STAFF).text
        assert "12345" not in client.get(f"/api/staff/{where}", headers=person["me"]).text


def test_a_stock_keeper_counts_but_does_not_set_prices(client, db):
    db.execute("UPDATE staff SET active = false WHERE role <> 'owner'")
    me = join(client, "stock")["me"]
    part = client.get("/api/staff/parts", headers=me).json()["parts"][0]["id"]
    path = f"/api/staff/parts/{part}"
    assert client.patch(path, headers=me, json={"stock_qty": 44}).status_code == 200
    assert client.patch(path, headers=me, json={"stock_qty": 44, "price_paise": 100}
                        ).status_code == 403
    assert client.get("/api/staff/alerts", headers=me).json()["topic"] is None


def test_the_owner_cannot_be_changed_here(client, db, person):
    owner = db.execute("SELECT id FROM staff WHERE role = 'owner'").fetchone()["id"]
    assert client.post(f"/api/staff/team/{owner}", headers=STAFF,
                       json={"active": False}).status_code == 404


def test_a_person_can_be_changed(client):
    one, two = join(client, name="Asha"), join(client, name="Bala")

    def change(**body):
        return client.post(f"/api/staff/team/{one['id']}", headers=STAFF, json=body)
    assert change(name="BALA").status_code == 409
    assert change(login=two["login"]).status_code == 409
    assert change(role="owner").status_code == 422
    assert change(login="has space").status_code == 422
    r = change(name="Asha K", role="stock")
    assert r.json() == {"name": "Asha K", "login": one["login"], "password": None}
    # The new role counts at once, without signing in again.
    assert client.get("/api/staff/me", headers=one["me"]).json()["role"] == "stock"
