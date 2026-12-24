"""Reaching the customer: their number, questions from staff, no reply, and cancelling."""
import uuid

import pytest

from tests.conftest import STAFF

ASK = "jupiter side mirror 2"  # left or right?


def staff(client, order, action, body=None, status=200):
    r = client.post(f"/api/staff/orders/{order['id']}/{action}", headers=STAFF, json=body or {})
    assert r.status_code == status, r.text
    return r.json()


def write(client, order, text="Is another brand fine?", message_id=None, status=200):
    return staff(client, order, "message", {"id": message_id or str(uuid.uuid4()), "text": text},
                 status)


def seen(client, order):
    return client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()


def queue(client, status, search=""):
    return client.get("/api/staff/orders", headers=STAFF,
                      params={"status": status, "search": search, "size": 100}).json()["orders"]


@pytest.mark.parametrize("typed, kept", [
    ("98765 43210", "+919876543210"), ("098765-43210", "+919876543210"),
    ("+91 98765 43210", "+919876543210"), ("+971501234567", "+971501234567")])
def test_a_web_customer_can_leave_a_number(client, chat, order_of, typed, kept):
    chat.send("activa horn 1")
    r = client.post("/api/chat/phone", json={"phone": typed}, headers=chat.headers)
    assert r.status_code == 200 and r.json()["phone"] == kept
    assert order_of(chat)[0]["customer_phone"] == kept


@pytest.mark.parametrize("typed", [" ", "12345", "call me", "+0123456789", "98765432101"])
def test_a_wrong_number_is_refused(client, chat, typed):
    r = client.post("/api/chat/phone", json={"phone": typed}, headers=chat.headers)
    assert r.status_code == 409


def test_nobody_orders_without_a_number(client, order_of):
    headers = {"X-Chat-Session": client.post("/api/chat/session").json()["session"]}
    body = {"id": str(uuid.uuid4()), "text": "activa horn 1"}
    r = client.post("/api/chat/messages", json=body, headers=headers)
    assert r.status_code == 409 and r.json()["code"] == "phone_needed"
    assert client.post(f"/api/chat/media/{uuid.uuid4()}", content=b"x", headers=headers
                       ).json()["code"] == "phone_needed"
    client.post("/api/chat/phone", json={"phone": "98765 43210", "name": "Ravi"}, headers=headers)
    slip = client.post("/api/chat/messages", json=body, headers=headers).json()["slip"]
    [row] = queue(client, "awaiting_approval", str(slip["order_no"]))
    assert row["customer_name"] == "Ravi"


def test_a_whatsapp_customer_is_reached_on_their_own_number(client, desk):
    customer = desk.customer("whatsapp", "919812345678", "Asha")
    desk.receive(customer, "wamid.phone", "activa horn 1")
    [row] = queue(client, "awaiting_approval", "9812345678")
    assert seen(client, row)["order"]["customer_phone"] == "+919812345678"
    found = client.get("/api/staff/customers", headers=STAFF, params={"search": "98123456"}).json()
    assert [c["phone"] for c in found["customers"]] == ["+919812345678"]


def test_whatsapp_stops_staff_writing_a_day_later(client, desk, db):
    customer = desk.customer("whatsapp", "919812345679", "Asha")
    desk.receive(customer, "wamid.day", "activa horn 1")
    [order] = queue(client, "awaiting_approval", "919812345679")
    db.execute("UPDATE messages SET created_at = now() - interval '25 hours' "
               "WHERE customer_id = %s", (customer["id"],))
    assert not seen(client, order)["order"]["can_write"]
    assert "24 hours" in write(client, order, status=409)["detail"]


def test_an_answer_to_staff_goes_to_staff_and_the_next_message_is_an_order(client, chat, order_of):
    chat.send("activa horn 1")
    [order] = order_of(chat)
    message_id = str(uuid.uuid4())
    write(client, order, message_id=message_id)
    write(client, order, message_id=message_id)  # a double click
    assert [m["body"] for m in chat.messages() if m["staff"]] == ["Is another brand fine?"]
    assert "passed" in chat.send("activa horn 5 is fine")["body"]
    [row] = [o for o in queue(client, "awaiting_approval") if o["id"] == order["id"]]
    assert row["reply_waiting"] and row["needs_person"]
    [now] = order_of(chat)
    assert [x["qty"] for x in now["lines"]] == [1]  # an answer never changes the order itself
    assert 'Customer replied: "activa horn 5 is fine"' in seen(client, order)["order"]["notes"]
    [row] = [o for o in queue(client, "awaiting_approval") if o["id"] == order["id"]]
    assert not row["reply_waiting"]
    chat.send("activa horn 2")
    assert len(order_of(chat)) == 2


def test_staff_can_ask_again_but_not_straight_away(client, chat, order_of, db):
    chat.send(ASK)
    [order] = order_of(chat)
    assert order["status"] == "collecting" and order["question"]
    assert order["id"] in [o["id"] for o in queue(client, "collecting")]
    assert "5 minutes" in staff(client, order, "ask-again", status=409)["detail"]
    db.execute("UPDATE messages SET created_at = now() - interval '1 hour' WHERE order_id = %s",
               (order["id"],))
    staff(client, order, "ask-again")
    first, again = [m for m in chat.messages() if m["kind"] == "question"]
    assert (first["body"], first["options"]) == (again["body"], again["options"])
    chat.send(again["options"][0])
    assert order_of(chat)[0]["status"] == "awaiting_approval"


def test_staff_can_finish_an_order_nobody_answered(client, chat, order_of):
    question = chat.send(ASK)
    [order] = order_of(chat)
    taken = staff(client, order, "take-over", {"version": order["version"]})
    assert taken["status"] == "awaiting_approval" and taken["needs_person"]
    staff(client, order, "approve", {"version": taken["version"]}, 409)  # no part chosen yet
    # A late tap on the old question reaches staff instead of starting another order.
    chat.send(question["options"][0])
    [now] = order_of(chat)
    assert now["notes"] == [f'Customer replied: "{question["options"][0]}"']


def test_writing_to_a_silent_customer_takes_the_order_over(client, chat, order_of):
    chat.send(ASK)
    [order] = order_of(chat)
    assert write(client, order)["status"] == "awaiting_approval"


def test_a_customer_can_cancel_before_the_shop_approves(client, chat, order_of):
    for text in ("activa horn 1", ASK):
        chat.send(text)
        order = order_of(chat)[-1]
        r = client.post(f"/api/chat/orders/{order['order_no']}/cancel", headers=chat.headers)
        assert r.status_code == 200, r.text
        assert order_of(chat)[-1]["status"] == "cancelled"


def test_nobody_can_cancel_someone_elses_order(client, chat, order_of):
    from tests.conftest import Chat
    chat.send("activa horn 1")
    [order] = order_of(chat)
    r = client.post(f"/api/chat/orders/{order['order_no']}/cancel", headers=Chat(client).headers)
    assert r.status_code == 409 and order_of(chat)[0]["status"] == "awaiting_approval"


def test_typing_cancel_cancels_the_only_open_order(client, chat, order_of):
    chat.send("activa horn 1")
    assert "cancelled" in chat.send("Cancel order")["body"]
    chat.send("activa horn 1")
    chat.send("pulsar 150 horn 1")
    chat.send("cancel")  # which one?
    states = [o["status"] for o in order_of(chat)]
    assert states[0] == "cancelled" and "cancelled" not in states[1:]


def test_silence_and_replies_are_alerts(client, chat, order_of, db):
    db.execute("UPDATE orders SET reply_waiting = false")
    chat.send(ASK)
    [order] = order_of(chat)
    db.execute("UPDATE messages SET created_at = now() - interval '31 minutes' "
               "WHERE order_id = %s", (order["id"],))

    def titles():
        now = client.get("/api/staff/alerts", headers=STAFF).json()["now"]
        return " ".join(a["title"] for a in now)

    assert "not answered" in titles()
    write(client, order)
    chat.send("yes")
    assert "replied to you" in titles()
    seen(client, order)
    assert "replied to you" not in titles()


def test_only_staff_can_use_the_new_staff_routes(client, chat, order_of):
    chat.send("activa horn 1")
    [order] = order_of(chat)
    for action in ("message", "ask-again", "take-over"):
        assert client.post(f"/api/staff/orders/{order['id']}/{action}",
                           json={}).status_code == 401


def test_a_reply_is_listed_in_every_tab_until_it_is_opened(client, chat, order_of):
    chat.send("activa horn 1")
    [order] = order_of(chat)
    write(client, order)
    chat.send("yes")

    def replied():
        r = client.get("/api/staff/orders", headers=STAFF, params={"status": "confirmed"})
        return order["id"] in [o["id"] for o in r.json()["replied"]]

    assert replied()
    seen(client, order)
    assert not replied()
