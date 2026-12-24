"""Orders staff take themselves, and what they keep about a customer."""
import uuid

import pytest

from tests.conftest import STAFF, Chat


@pytest.fixture
def part(db):
    db.execute("UPDATE parts SET stock_qty = 50")
    return db.execute("SELECT id::text, name, price_paise FROM parts WHERE active "
                      "ORDER BY sku LIMIT 1").fetchone()


def phone():
    return f"9{uuid.uuid4().int % 10**9:09d}"


def take(client, part, status=201, qty=2, **who):
    if "customer_id" not in who:
        who = {"phone": phone(), **who}
    body = {"id": str(uuid.uuid4()), "lines": [{"part_id": part["id"], "qty": qty}], **who}
    r = client.post("/api/staff/orders", headers=STAFF, json=body)
    assert r.status_code == status, r.text
    return r.json()


def step(client, order, path, status=200, **body):
    r = client.post(f"/api/staff/orders/{order['id']}/{path}", headers=STAFF, json=body)
    assert r.status_code == status, r.text
    return r.json()


def test_a_counter_order_goes_all_the_way(client, part, db):
    order = take(client, part, name="Selvam", phone="98765 43210")
    assert order["status"] == "awaiting_approval" and order["customer_phone"] == "+919876543210"
    assert order["total_paise"] == 2 * part["price_paise"] and not order["can_write"]
    done = step(client, order, "approve", version=order["version"])
    assert client.get(f"/api/bill/{done['token']}").json()["total_paise"] == order["total_paise"]
    assert "taken in person" in step(client, order, "message", 409, id=str(uuid.uuid4()),
                                     text="hello")["detail"]
    step(client, order, "ready")
    step(client, order, "paid", method="cash")
    assert step(client, order, "hand-over")["bill_no"]
    seen = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()
    assert [m["direction"] for m in seen["messages"]] == ["in"]  # nothing pretends to be sent
    assert seen["events"][0]["action"] == "taken"


def test_the_same_form_twice_makes_one_order(client, part):
    form = {"id": str(uuid.uuid4()), "name": "Devi", "phone": phone(),
            "lines": [{"part_id": part["id"], "qty": 1}]}
    first, second = (client.post("/api/staff/orders", headers=STAFF, json=form).json()
                     for _ in range(2))
    assert first["id"] == second["id"]


def test_a_known_number_is_the_same_customer(client, part):
    number = phone()
    first = take(client, part, name="Mani", phone=number)
    assert take(client, part, name="M. Mani", phone=f"+91 {number}")["customer_id"] == first[
        "customer_id"]


def test_a_number_left_in_the_web_chat_never_claims_the_order(client, part):
    number, stranger = phone(), Chat(client)
    client.post("/api/chat/phone", headers=stranger.headers, json={"phone": number})
    take(client, part, name="Real owner", phone=number)
    seen = client.get("/api/chat/messages", headers=stranger.headers).json()
    assert not seen["orders"]


def test_an_order_for_someone_with_an_open_question(client, part, db):
    chat = Chat(client)
    chat.send("mirror")  # the agent asks which one
    who = db.execute("SELECT customer_id::text AS id FROM orders WHERE status = 'collecting' "
                     "ORDER BY created_at DESC LIMIT 1").fetchone()["id"]
    order = take(client, part, customer_id=who)
    assert order["status"] == "awaiting_approval" and order["can_write"]


def test_bad_counter_orders_are_refused(client, part):
    take(client, part, 409, name="")
    take(client, part, 409, name="Ravi", phone="12")
    take(client, part, 409, name="Ravi", phone="")
    take(client, part, 409, customer_id=str(uuid.uuid4()))
    take(client, {"id": str(uuid.uuid4())}, 409, name="Ravi")
    take(client, part, 422, name="Ravi", qty=0)


def test_a_short_counter_order_loses_its_mark_when_stock_comes(client, part, db):
    order = take(client, part, name="Babu", qty=51)
    def look():
        rows = client.get(f"/api/staff/orders?search={order['order_no']}", headers=STAFF).json()
        one = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]
        return rows["orders"][0]["needs_person"], one["needs_person"]
    assert look() == (True, True)
    db.execute("UPDATE parts SET stock_qty = 60")
    assert look() == (False, False)


def test_name_and_note_are_kept_and_the_note_stays_private(client, chat, order_of):
    chat.send("activa horn 1")
    order = order_of(chat)[-1]
    path = f"/api/staff/customers/{order['customer_id']}"
    r = client.patch(path, headers=STAFF,
                     json={"name": "Anand Garage", "phone": phone(), "note": "Pays on Fridays"})
    assert r.status_code == 200, r.text
    now = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]
    assert now["customer_name"] == "Anand Garage" and now["customer_note"] == "Pays on Fridays"
    assert "Fridays" not in client.get("/api/chat/messages", headers=chat.headers).text
    assert client.patch(path, headers=STAFF, json={"name": "", "note": ""}).status_code == 422
    assert client.patch(path, headers=STAFF, json={"name": "A", "phone": "1"}).status_code == 409


def test_filters_show_only_what_needs_work(client, part, db):
    short = take(client, part, name="Short stock", qty=51)
    fine = take(client, part, name="All fine", qty=1)
    db.execute("""INSERT INTO offers (order_id, staff_id, status, lines, total_paise, options, body)
                  SELECT %s, id, 'waiting', '[]', 0, '[]', '' FROM staff LIMIT 1""", (short["id"],))
    def shown(only):
        r = client.get(f"/api/staff/orders?only={only}&size=100", headers=STAFF).json()
        assert r["total"] == r["left"][only]
        return {o["id"] for o in r["orders"]}
    assert short["id"] in shown("look") and fine["id"] not in shown("look")
    assert short["id"] not in shown("back")
    db.execute("UPDATE parts SET stock_qty = 60")
    assert short["id"] in shown("back") and short["id"] not in shown("look")


def test_who_owes_and_how_much(client, part):
    name = f"Owes {uuid.uuid4().hex[:6]}"
    order = take(client, part, name=name)
    def owing():
        r = client.get(f"/api/staff/customers?owes=true&search={name}", headers=STAFF).json()
        return [(c["owes_paise"], c["spent_paise"]) for c in r["customers"]]
    def collect():
        return client.get("/api/staff/summary", headers=STAFF).json()["totals"]["unpaid_paise"]
    assert owing() == []
    before = collect()
    step(client, order, "approve", version=order["version"])
    assert owing() == [(order["total_paise"], 0)] and collect() == before + order["total_paise"]
    step(client, order, "paid", method="cash")
    assert owing() == [] and collect() == before


def test_a_known_customer_without_a_number_needs_one(client, part, db):
    order = take(client, part, name="Old Customer")
    who = order["customer_id"]
    db.execute("UPDATE customers SET phone = NULL WHERE id = %s", (who,))
    take(client, part, 409, customer_id=who)
    assert take(client, part, customer_id=who, phone="98765 43211")["customer_phone"] == (
        "+919876543211")
    assert take(client, part, customer_id=who)["customer_phone"] == "+919876543211"
