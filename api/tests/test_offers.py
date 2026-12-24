"""When stock is short: the offer, every kind of answer, and what can change in between."""
import pytest

from app import offers
from app.alerts import find
from app.replies import T
from tests.conftest import STAFF, Chat


@pytest.fixture
def short(client, chat, order_of, db):
    """A draft for 3 horns and 1 air filter, with 1 horn on the shelf."""
    db.execute("UPDATE parts SET stock_qty = 50, active = true")
    chat.send("activa horn 3, activa air filter 1")
    draft = order_of(chat)[-1]
    assert len(draft["lines"]) == 2, draft
    set_stock(db, draft["lines"][0], 1)
    return read(client, draft)


def set_stock(db, line, qty):
    db.execute("UPDATE parts SET stock_qty = %s WHERE id = %s", (qty, line["part_id"]))


def read(client, order):
    return client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]


def post(client, order, path, status=200, **body):
    r = client.post(f"/api/staff/orders/{order['id']}/{path}", headers=STAFF,
                    json={"version": order["version"], **body})
    assert r.status_code == status, r.text
    return r.json()


def listed(client, order):
    rows = client.get(f"/api/staff/orders?search={order['order_no']}", headers=STAFF).json()
    return next(o for o in rows["orders"] if o["id"] == order["id"])


def shelf(db, line):
    return db.execute("SELECT stock_qty FROM parts WHERE id = %s",
                      (line["part_id"],)).fetchone()["stock_qty"]


def test_stock_is_checked_again_when_the_order_is_opened(client, short):
    assert [x["stock_ok"] for x in short["lines"]] == [False, True]
    assert listed(client, short)["stock"] == "short"


def test_the_draft_says_what_is_there_and_sends_nothing(client, chat, short):
    before = len(chat.messages())
    made = post(client, short, "offer/draft")
    horn, air = short["lines"]
    total = horn["unit_price_paise"] + air["unit_price_paise"]
    assert [x["qty"] for x in made["lines"]] == [1, 1] and made["total_paise"] == total
    assert "you asked for 3, we have 1" in made["body"] and "Is this okay?" in made["body"]
    assert len(chat.messages()) == before and not read(client, short)["offer"]


def test_yes_changes_the_draft_but_staff_still_approve(client, chat, short, db):
    sent = post(client, short, "offer")
    asked = chat.messages()[-1]
    assert asked["kind"] == "question" and len(asked["options"]) == 3 and asked["staff"]
    assert sent["offer"]["status"] == "open" and listed(client, short)["stock"] == "asked"
    reply = chat.send(asked["options"][0])
    assert "not confirmed yet" in reply["body"]
    now = read(client, short)
    assert [x["qty"] for x in now["lines"]] == [1, 1] and now["status"] == "awaiting_approval"
    assert now["total_paise"] == sent["offer"]["total_paise"] and not now["offer"]
    assert not now["notes"] and not now["needs_person"]
    post(client, now, "approve")
    assert shelf(db, short["lines"][0]) == 0


@pytest.mark.parametrize("text", ["ok", "Yes!", "sari", "1", "👍", "ठीक है", "சரி", "haan ji"])
def test_typed_yes(client, chat, short, text):
    post(client, short, "offer")
    chat.send(text)
    assert read(client, short)["lines"][0]["qty"] == 1


@pytest.mark.parametrize("text", ["no", "what about the blue one", "ok but send 2 also mirror",
                                  "9", "how much is one"])
def test_anything_unclear_goes_to_staff_and_the_offer_stays_open(client, chat, short, text):
    post(client, short, "offer")
    reply = chat.send(text)
    assert "passed that to the shop" in reply["body"]
    now = read(client, short)
    assert now["lines"][0]["qty"] == 3 and now["offer"]["status"] == "open"
    assert any(text in note for note in now["notes"])
    # They can still tap the choice after that.
    chat.send(f"Yes, change #{short['order_no']}")
    assert read(client, short)["lines"][0]["qty"] == 1


def test_a_typed_ok_after_other_talk_is_not_a_yes(client, chat, short):
    post(client, short, "offer")
    chat.send("how much is one")
    chat.send("ok")
    assert read(client, short)["lines"][0]["qty"] == 3


def test_waiting_and_the_stock_coming_back(client, chat, short, db, desk):
    def alerts():
        return {a["kind"] for a in find(db, desk.settings)}
    post(client, short, "offer")
    assert "will wait" in chat.send(f"I'll wait, #{short['order_no']}")["body"]
    now = read(client, short)
    assert now["lines"][0]["qty"] == 3 and now["offer"]["status"] == "waiting"
    assert listed(client, short)["stock"] == "waiting" and "restocked" not in alerts()
    set_stock(db, short["lines"][0], 5)
    assert listed(client, short)["stock"] == "back" and "restocked" in alerts()
    post(client, read(client, short), "approve")
    assert shelf(db, short["lines"][0]) == 2 and "restocked" not in alerts()


def test_cancel_choice(client, chat, short):
    post(client, short, "offer")
    assert "cancelled" in chat.send(f"Cancel #{short['order_no']}")["body"]
    assert read(client, short)["status"] == "cancelled"


def test_nothing_left_only_asks_whether_to_wait(client, chat, order_of, short, db):
    chat.send("activa horn 2")
    alone = order_of(chat)[-1]
    set_stock(db, alone["lines"][0], 0)
    alone = read(client, alone)
    made = post(client, alone, "offer")
    assert "out of stock" in made["offer"]["body"] and "wait until it is back" in made["offer"][
        "body"]
    assert len(chat.messages()[-1]["options"]) == 2
    post(client, alone, "offer/answer", 409, answer="yes")
    chat.send("yes")
    assert read(client, alone)["offer"]["status"] == "waiting"


def test_the_last_one_sells_while_they_think(client, chat, short, db):
    post(client, short, "offer")
    set_stock(db, short["lines"][0], 0)
    chat.send("yes")
    now = read(client, short)
    assert "Stock changed again after they were asked" in now["notes"]
    assert "stock" in post(client, now, "approve", 409)["detail"]
    assert "out of stock" in post(client, now, "offer")["offer"]["body"]  # ask again, honestly


def test_a_price_change_while_they_think_is_shown_to_staff(client, chat, short, db):
    post(client, short, "offer")
    part = short["lines"][0]["part_id"]
    db.execute("UPDATE parts SET price_paise = price_paise + 500 WHERE id = %s", (part,))
    try:
        chat.send("yes")
        assert any("They agreed to" in n for n in read(client, short)["notes"])
    finally:
        db.execute("UPDATE parts SET price_paise = price_paise - 500 WHERE id = %s", (part,))


def test_stock_comes_back_before_they_say_yes(client, chat, short, db):
    post(client, short, "offer")
    set_stock(db, short["lines"][0], 9)
    chat.send("yes")
    assert any("enough for the full order" in n for n in read(client, short)["notes"])


@pytest.mark.parametrize("move", ["lines", "reject", "stop"])
def test_an_old_choice_changes_nothing_once_staff_moved_on(client, chat, short, move):
    sent = post(client, short, "offer")
    if move == "lines":
        client.put(f"/api/staff/orders/{short['id']}/lines", headers=STAFF, json={
            "version": sent["version"], "lines": [
                {"line_id": x["id"], "part_id": x["part_id"], "qty": 2} for x in sent["lines"]]})
    elif move == "reject":
        post(client, sent, "reject", reason="Out of stock")
    else:
        post(client, sent, "offer/answer", answer="stop")
    before = read(client, short)
    assert "already closed" in chat.send(f"Yes, change #{short['order_no']}")["body"]
    after = read(client, short)
    assert [x["qty"] for x in after["lines"]] == [x["qty"] for x in before["lines"]]
    assert after["status"] == before["status"]


def test_two_taps_and_two_sends(client, chat, short):
    post(client, short, "offer")
    post(client, short, "offer", 409)  # the second click has an old copy
    choice = f"Yes, change #{short['order_no']}"
    chat.send(choice)
    assert "already closed" in chat.send(choice)["body"]
    assert read(client, short)["lines"][0]["qty"] == 1


def test_someone_else_cannot_answer(client, short):
    post(client, short, "offer")
    Chat(client).send(f"Yes, change #{short['order_no']}")
    assert read(client, short)["offer"]["status"] == "open"


def test_another_part_instead(client, chat, short, db):
    horn = short["lines"][0]
    other = db.execute("SELECT id::text, name, price_paise FROM parts WHERE id <> ALL(%s::uuid[]) "
                       "AND active ORDER BY sku LIMIT 1",
                       ([x["part_id"] for x in short["lines"]],)).fetchone()
    swap = [{"line_id": horn["id"], "part_id": other["id"], "qty": 3}]
    assert "Only" in post(client, short, "offer/draft", 409, lines=[{**swap[0], "qty": 51}])[
        "detail"]
    sent = post(client, short, "offer", lines=swap, note="Same size, other maker.")
    assert f"{other['name']} instead" in sent["offer"]["body"]
    assert "Same size, other maker." in sent["offer"]["body"]
    chat.send("yes")
    now = read(client, short)
    assert now["lines"][0]["part_id"] == other["id"]
    assert now["lines"][0]["line_total_paise"] == 3 * other["price_paise"]


def test_the_same_part_on_two_lines_is_offered_once(client, short, db):
    line = short["lines"][0]
    both = client.put(f"/api/staff/orders/{short['id']}/lines", headers=STAFF, json={
        "version": short["version"], "lines": [
            {"line_id": line["id"], "part_id": line["part_id"], "qty": 1},
            {"line_id": None, "part_id": line["part_id"], "qty": 1}]}).json()
    assert [x["qty"] for x in post(client, both, "offer/draft")["lines"]] == [1, 0]


def test_no_offer_without_a_shortage_or_with_a_discount_too_big(client, short, db):
    big = client.put(f"/api/staff/orders/{short['id']}/extras", headers=STAFF, json={
        "version": short["version"], "delivery_paise": 0,
        "discount_paise": short["total_paise"] - 100}).json()
    assert "discount" in post(client, big, "offer/draft", 409)["detail"]
    set_stock(db, short["lines"][0], 50)
    assert "enough stock" in post(client, big, "offer/draft", 409)["detail"]


def test_answers_heard_on_the_phone(client, short):
    post(client, short, "offer")
    now = post(client, short, "offer/answer", answer="yes")
    assert now["lines"][0]["qty"] == 1
    assert "already answered" in post(client, short, "offer/answer", 409, answer="yes")["detail"]


def test_the_silent_alert_covers_offers_and_asking_again_waits(client, short, db, desk):
    post(client, short, "offer")
    post(client, short, "ask-again", 409)
    db.execute("UPDATE messages SET created_at = created_at - interval '1 hour' "
               "WHERE order_id = %s", (short["id"],))
    assert "silent" in {a["kind"] for a in find(db, desk.settings)}
    post(client, short, "ask-again")


def test_whatsapp_closes_after_a_day(client, short, db):
    who = db.execute("SELECT customer_id, external_id FROM orders o JOIN customers c "
                     "ON c.id = o.customer_id WHERE o.id = %s", (short["id"],)).fetchone()
    db.execute("UPDATE customers SET channel = 'whatsapp', external_id = '919000000099' "
               "WHERE id = %s", (who["customer_id"],))
    db.execute("UPDATE messages SET created_at = created_at - interval '2 days' "
               "WHERE customer_id = %s", (who["customer_id"],))
    assert "24 hours" in post(client, short, "offer", 409)["detail"]
    db.execute("UPDATE customers SET channel = 'web', external_id = %s WHERE id = %s",
               (who["external_id"], who["customer_id"]))


@pytest.mark.parametrize("key", ["offer_yes", "offer_wait", "offer_cancel"])
@pytest.mark.parametrize("language", ["en", "ta", "hi"])
def test_choices_fit_whatsapp_and_can_be_read_back(key, language):
    text = T[key][language].format(no=123456)
    assert len(text) <= 24
    assert offers.tapped(text) == (key.removeprefix("offer_"), 123456)


def draft_for(client, order_of, text):
    other = Chat(client)
    other.send(text)
    return read(client, order_of(other)[-1])


def test_offered_parts_are_kept_for_that_customer(client, chat, short, db, order_of):
    horn = short["lines"][0]
    sent = post(client, short, "offer")
    assert sent["held_until"] and "keeping these for you for 24 hours" in sent["offer"]["body"]
    other = draft_for(client, order_of, "activa horn 1")
    assert other["lines"][0]["held"] == 1 and not other["lines"][0]["stock_ok"]
    assert "enough stock" in post(client, other, "approve", 409)["detail"]
    parts = client.get("/api/parts").json()["parts"]
    assert next(p for p in parts if p["id"] == horn["part_id"])["stock_qty"] == 0
    # Saying yes keeps them until staff approve.
    chat.send("yes")
    assert "enough stock" in post(client, other, "approve", 409)["detail"]
    now = read(client, short)
    assert now["held_until"]
    post(client, now, "approve")
    assert shelf(db, horn) == 0


@pytest.mark.parametrize("end", ["wait", "reject", "stop", "time", "edit"])
def test_kept_parts_are_let_go(client, chat, short, db, order_of, end):
    post(client, short, "offer")
    now = read(client, short)
    if end == "wait":
        chat.send(chat.messages()[-1]["options"][1])
    elif end == "reject":
        post(client, now, "reject", reason="No")
    elif end == "stop":
        post(client, now, "offer/answer", answer="stop")
    elif end == "time":
        db.execute("UPDATE offers SET held_until = now() WHERE order_id = %s", (short["id"],))
    else:
        client.put(f"/api/staff/orders/{now['id']}/lines", headers=STAFF, json={
            "version": now["version"], "lines": [
                {"line_id": x["id"], "part_id": x["part_id"], "qty": x["qty"]}
                for x in now["lines"]]})
    post(client, draft_for(client, order_of, "activa horn 1"), "approve")


def test_a_late_yes_does_not_take_parts_kept_for_someone_else(client, chat, short, db, order_of):
    post(client, short, "offer")
    db.execute("UPDATE offers SET held_until = now() WHERE order_id = %s", (short["id"],))
    other = draft_for(client, order_of, "activa horn 2")
    post(client, other, "offer")  # the only horn is now kept for them
    chat.send("yes")
    late = read(client, short)
    assert not late["held_until"] and any("Stock changed" in n for n in late["notes"])
    assert read(client, other)["held_until"]
