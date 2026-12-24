"""Payments, bills, cancelling and refunds, against a pretend Razorpay."""
import hashlib
import hmac
import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import httpx
import pytest

from app import billing, orders, pdf
from app.pay import Razorpay, upi_link
from tests.conftest import STAFF, Chat

SHOP = {"name": "Test Spares", "address": "1 Test Road", "state": "33", "tax_mode": "none",
        "gst_rate": 18, "hsn": "8714", "prefix": "PD", "upi_id": "test@upi"}
GSTIN = "33AAPFU0939F1Z2"


class Bank:
    """Razorpay's side: links, payments and refunds."""

    def __init__(self):
        self.links, self.refunds, self.down, self.refuse = {}, {}, False, ""

    def __call__(self, request):
        if self.down:
            raise httpx.ConnectError("down")
        path, body = request.url.path, json.loads(request.content or b"{}")
        if path.endswith("/payment_links"):
            made = {"id": f"plink_{uuid.uuid4().hex[:12]}", "status": "created", "payments": None,
                    "amount": body["amount"], "amount_paid": 0, "sent": body}
            self.links[made["id"]] = made | {"short_url": f"https://rzp.test/{made['id']}"}
            return httpx.Response(200, json=self.links[made["id"]])
        if "/payment_links/" in path:
            link = self.links.get(path.split("/")[3])
            if not link:
                return httpx.Response(400, json={"error": {
                    "description": "The id provided does not exist"}})
            if path.endswith("/cancel"):
                if link["status"] != "created":
                    return httpx.Response(400, json={"error": {"description": "Not created"}})
                link["status"] = "cancelled"
            return httpx.Response(200, json=link)
        if self.refuse:
            return httpx.Response(400, json={"error": {"description": self.refuse}})
        key = request.headers["X-Refund-Idempotency"]
        assert len(key) >= 10
        self.refunds.setdefault(key, {"id": f"rfnd_{uuid.uuid4().hex[:12]}", "status": "pending",
                                      "amount": body["amount"], "payment": path.split("/")[3]})
        return httpx.Response(200, json=self.refunds[key])

    def pay(self, link_id):
        link = self.links[link_id]
        link |= {"status": "paid", "amount_paid": link["amount"], "payments": [
            {"payment_id": f"pay_{uuid.uuid4().hex[:12]}", "status": "captured"}]}
        return link


@pytest.fixture
def bank(desk, monkeypatch, db):
    fake = Bank()
    monkeypatch.setattr(desk.till, "razorpay", Razorpay(
        "rzp_test_x", "secret", "hook", transport=httpx.MockTransport(fake)))
    with desk.pool.connection() as conn:
        billing.save_profile(conn, {**billing.profile(conn), **SHOP, "gstin": ""})
    db.execute("UPDATE orders SET news = NULL, reply_waiting = false")
    db.execute("UPDATE parts SET stock_qty = 100")
    return fake


@pytest.fixture
def order(client, chat, order_of, bank):
    """An approved order for two horns."""
    return approved(client, chat, order_of)


def approved(client, chat, order_of, text="activa horn 2"):
    chat.send(text)
    draft = order_of(chat)[-1]
    act(client, draft, "approve", {"version": draft["version"]})
    return order_of(chat)[-1]


def act(client, order, action, body=None, status=200):
    r = client.post(f"/api/staff/orders/{order['id']}/{action}", headers=STAFF, json=body or {})
    assert r.status_code == status, r.text
    return r.json()


def page(client, order, action="", status=200):
    path = f"/api/bill/{order['token']}{action}"
    r = client.post(path) if action else client.get(path)
    assert r.status_code == status, r.text
    return r.json()


def hook(client, event, status=200, secret="hook", **entities):
    body = json.dumps({"event": event, "payload": {
        k: {"entity": v} for k, v in entities.items()}}).encode()
    sign = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    r = client.post("/api/razorpay", content=body, headers={"X-Razorpay-Signature": sign})
    assert r.status_code == status, r.text


def pay_online(client, bank, order, tell=True):
    link_id = page(client, order, "/pay")["url"].rsplit("/", 1)[1]
    link = bank.pay(link_id)
    if tell:
        hook(client, "payment_link.paid", payment_link=link,
             payment={"id": link["payments"][0]["payment_id"]})
    return link


def stock(db, sku="HRN"):
    return db.execute("SELECT sum(stock_qty) AS n FROM parts").fetchone()["n"]


def last(chat):
    return chat.messages()[-1]["body"]


# Tax, numbers and details

@pytest.mark.parametrize("total", [1, 99, 100, 101, 24500, 64000, 99999, 12345678])
@pytest.mark.parametrize("rate", [0, 5, 18, 40])
def test_tax_parts_always_add_up_to_the_price(total, rate):
    here = billing.split_tax(total, rate, True)
    away = billing.split_tax(total, rate, False)
    assert here["cgst"] == here["sgst"] and sum(here.values()) == sum(away.values()) == total
    assert abs(away["igst"] - away["taxable"] * rate / 100) <= 1


def test_known_tax():
    assert billing.split_tax(11800, 18, True) == {
        "taxable": 10000, "cgst": 900, "sgst": 900, "igst": 0}


@pytest.mark.parametrize("number, right", [
    ("27AAPFU0939F1ZV", True), ("27AAPFU0939F1ZW", False), (GSTIN, True), ("", False),
    ("99AAPFU0939F1ZV", False), ("27aapfu0939f1zv", False)])
def test_gstin_check(number, right):
    assert billing.is_gstin(number) is right


def test_the_financial_year_starts_in_april_indian_time():
    assert billing.year_of(datetime.fromisoformat("2027-03-31T18:29:00+00:00")) == "26-27"
    assert billing.year_of(datetime.fromisoformat("2027-03-31T18:30:00+00:00")) == "27-28"


def test_bill_numbers_have_no_gaps_even_at_once(desk, db):
    now = datetime(2050, 5, 1, tzinfo=billing.IST)

    def take(i):
        with desk.pool.connection() as conn:
            number = billing._number(conn, "bill", "PD", now)
            if i % 4 == 0:
                conn.rollback()
                return None
            return number
    with ThreadPoolExecutor(6) as many:
        got = sorted(filter(None, many.map(take, range(24))))
    assert got == [f"PD/50-51/{n:04d}" for n in range(1, 19)]


def test_shop_details_are_checked(client, bank):
    def save(**change):
        return client.put("/api/staff/billing", headers=STAFF, json={**SHOP, **change})
    assert save().status_code == 200
    assert "GSTIN" in save(tax_mode="regular").json()["detail"]
    assert "Tamil Nadu" in save(tax_mode="regular", gstin=GSTIN, state="29").json()["detail"]
    assert "UPI ID" in save(upi_id="nope").json()["detail"]
    for wrong in ({"prefix": "A/B"}, {"state": "99"}, {"state": ""},
                  {"gst_rate": 17}, {"hsn": "87"}, {"name": ""}):
        assert save(**wrong).status_code == 422, wrong
    good = save(tax_mode="regular", gstin=GSTIN.lower())
    assert good.status_code == 200 and good.json()["sample"]["title"] == "Tax Invoice"
    assert client.get("/api/staff/billing").status_code == 401


# Paying

def test_approving_sends_the_payment_page(client, chat, order):
    assert f"/bill/{order['token']}" in last(chat) and order["pay_state"] == "unpaid"
    found = page(client, order)
    assert found["total_paise"] == order["total_paise"] and not found["bill"]
    assert found["upi"].startswith("upi://pay?pa=test@upi&") and "<svg" in found["upi_qr"]
    assert "id" not in found


def test_no_link_is_promised_when_there_is_no_way_to_pay(client, chat, order_of, bank, desk, db):
    db.execute("UPDATE shop_profile SET upi_id = ''")
    desk.till.razorpay.ready = False
    order = approved(client, chat, order_of)
    assert "/bill/" not in last(chat)
    act(client, order, "remind", status=409)
    page(client, order, "/pay", 409)


def test_upi_link_amounts():
    assert "&am=12.05&" in upi_link("a@b", "A & B", 1205, "Order 1")
    assert "pn=A%20%26%20B" in upi_link("a@b", "A & B", 1205, "Order 1")


def test_paying_online_bills_and_tells_the_customer_once(client, chat, order, bank, order_of):
    first = page(client, order, "/pay")["url"]
    assert page(client, order, "/pay")["url"] == first and len(bank.links) == 1
    link = pay_online(client, bank, order)
    for _ in range(2):  # Razorpay may send an event again
        hook(client, "payment_link.paid", payment_link=link,
             payment={"id": link["payments"][0]["payment_id"]})
    now = order_of(chat)[-1]
    assert now["pay_state"] == "paid" and now["bill_no"] and now["news"] == "paid"
    assert len(now["payments"]) == 1
    said = [m["body"] for m in chat.messages() if "We received" in m["body"]]
    assert len(said) == 1 and f"/bill/{order['token']}" in said[0]
    assert page(client, order)["bill"]["number"] == now["bill_no"]
    page(client, order, "/pay", 409)


def test_two_taps_at_once_make_one_link(client, order, bank):
    with ThreadPoolExecutor(4) as many:
        urls = set(many.map(lambda _: page(client, order, "/pay")["url"], range(4)))
    assert len(urls) == 1 and len(bank.links) == 1


def test_a_payment_is_found_without_the_webhook(client, chat, order, bank, order_of, desk, db):
    pay_online(client, bank, order, tell=False)
    assert page(client, order)["pay_state"] == "unpaid"  # coming back proves nothing by itself
    db.execute("UPDATE payments SET checked_at = now() - interval '5 minutes'")
    desk.till.sweep()
    assert order_of(chat)[-1]["pay_state"] == "paid"


def test_forged_and_wrong_events_change_nothing(client, chat, order, bank, order_of):
    link_id = page(client, order, "/pay")["url"].rsplit("/", 1)[1]
    link = bank.pay(link_id)
    pay = {"id": link["payments"][0]["payment_id"]}
    hook(client, "payment_link.paid", 401, secret="guess", payment_link=link, payment=pay)
    hook(client, "payment_link.paid", payment_link={**link, "amount_paid": 100}, payment=pay)
    hook(client, "payment_link.paid", payment_link={**link, "id": "plink_other"}, payment=pay)
    hook(client, "order.paid", order={"id": "x"})
    assert order_of(chat)[-1]["pay_state"] == "unpaid"


def test_a_link_from_the_test_keys_is_replaced_after_going_live(client, order, bank):
    page(client, order, "/pay")
    bank.links.clear()
    page(client, order, "/pay")
    bank.links.clear()
    act(client, order, "paid", {"method": "cash"})


def test_cash_closes_the_link_first(client, chat, order, bank, order_of):
    page(client, order, "/pay")
    act(client, order, "paid", {"method": "cash", "note": "Till 1"})
    assert [x["status"] for x in bank.links.values()] == ["cancelled"]
    now = order_of(chat)[-1]
    assert now["pay_state"] == "paid" and now["payments"][0]["method"] == "cash"
    act(client, order, "paid", {"method": "cash"}, 409)


def test_cash_is_refused_if_they_have_just_paid_online(client, chat, order, bank, order_of):
    pay_online(client, bank, order, tell=False)
    assert "just paid" in act(client, order, "paid", {"method": "cash"}, 409)["detail"]
    now = order_of(chat)[-1]
    assert [p["method"] for p in now["payments"]] == ["online"]


def test_saying_paid_by_upi_only_tells_staff(client, chat, order, order_of):
    page(client, order, "/said-paid")
    now = order_of(chat)[-1]
    assert now["pay_state"] == "unpaid" and now["news"] == "says_paid" and not now["bill_no"]
    seen = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]
    assert seen["news"] == "says_paid"  # stays until staff act
    assert act(client, order, "paid", {"method": "upi"})["news"] is None


def test_razorpay_being_down_leaves_the_order_as_it_was(client, chat, order, bank, order_of):
    bank.down = True
    page(client, order, "/pay", 503)
    bank.down = False
    page(client, order, "/pay")
    bank.down = True
    now = order_of(chat)[-1]
    act(client, order, "cancel", {"version": now["version"], "reason": "x"}, 409)
    assert order_of(chat)[-1]["status"] == "confirmed"


# Bills

def test_handing_over_makes_the_bill_and_paying_does_not_make_another(client, chat, order,
                                                                      order_of):
    first = act(client, order, "hand-over")
    assert first["bill_no"] and first["pay_state"] == "unpaid"
    act(client, order, "hand-over")
    assert act(client, order, "paid", {"method": "cash"})["bill_no"] == first["bill_no"]


def test_a_bill_never_changes(client, chat, order, bank, db):
    act(client, order, "paid", {"method": "cash"})
    before = page(client, order)["bill"]
    client.put("/api/staff/billing", headers=STAFF, json={**SHOP, "name": "New Name"})
    db.execute("UPDATE parts SET name = name || ' new' WHERE id IN "
               "(SELECT part_id FROM order_lines WHERE order_id = %s)", (order["id"],))
    assert page(client, order)["bill"] == before
    db.execute("UPDATE parts SET name = replace(name, ' new', '')")


@pytest.mark.parametrize("state, igst", [("", False), ("29", True)])
def test_a_tax_invoice_has_what_rule_46_asks(client, chat, order_of, bank, state, igst):
    client.put("/api/staff/billing", headers=STAFF,
               json={**SHOP, "tax_mode": "regular", "gstin": GSTIN})
    order = approved(client, chat, order_of)
    r = client.put(f"/api/staff/orders/{order['id']}/bill-to", headers=STAFF, json={
        "name": "குமார் ஆட்டோ", "gstin": "27AAPFU0939F1ZV", "state": state})
    assert r.status_code == 200, r.text
    act(client, order, "paid", {"method": "card"})
    bill = page(client, order)["bill"]
    assert bill["title"] == "Tax Invoice" and len(bill["number"]) <= 16
    assert bill["shop"]["gstin"] == GSTIN and bill["to"]["gstin"] == "27AAPFU0939F1ZV"
    assert (bill["igst"] > 0) is igst and (bill["cgst"] > 0) is not igst
    assert (bill["taxable"] + bill["cgst"] + bill["sgst"] + bill["igst"]
            == bill["total_paise"] == order["total_paise"])
    assert all(x["hsn"] == "8714" and x["rate"] == 18 for x in bill["lines"])
    r = client.get(f"/api/bill/{order['token']}/bill.pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert client.get(f"/api/bill/{order['token']}/credit.pdf").status_code == 404


def test_a_large_gst_bill_waits_for_an_address(client, chat, order, bank, db, order_of):
    client.put("/api/staff/billing", headers=STAFF,
               json={**SHOP, "tax_mode": "regular", "gstin": GSTIN})
    db.execute("UPDATE order_lines SET unit_price_paise = 2500000 WHERE order_id = %s",
               (order["id"],))
    db.execute("UPDATE orders SET total_paise = 5000000 WHERE id = %s", (order["id"],))
    now = act(client, order, "paid", {"method": "bank"})
    assert now["pay_state"] == "paid" and not now["bill_no"]
    assert "address" in act(client, order, "bill", status=409)["detail"]
    client.put(f"/api/staff/orders/{order['id']}/bill-to", headers=STAFF,
               json={"name": "Kumar", "address": "2 Test Road"})
    assert act(client, order, "bill")["bill_no"]


# Cancelling

def test_a_customer_cancels_an_unpaid_order(client, chat, order, bank, order_of, db):
    page(client, order, "/pay")
    before = stock(db)
    assert "cancelled" in chat.send("cancel")["body"]
    now = order_of(chat)[-1]
    assert now["status"] == "cancelled" and now["news"] == "cancelled"
    assert stock(db) == before + 2 and [x["status"] for x in bank.links.values()] == ["cancelled"]
    alerts = client.get("/api/staff/alerts", headers=STAFF).json()["now"]
    assert "A customer cancelled an order" in [a["title"] for a in alerts]


@pytest.mark.parametrize("done", ["paid", "hand-over"])
def test_after_paying_or_collecting_the_shop_decides(client, chat, order, order_of, done):
    act(client, order, done, {"method": "cash"})
    r = client.post(f"/api/chat/orders/{order['order_no']}/cancel", headers=chat.headers)
    assert r.status_code == 200 and "asked the shop" in last(chat)
    now = order_of(chat)[-1]
    assert now["status"] == "confirmed" and now["news"] == "cancel_asked"
    assert act(client, order, "keep")["news"] is None


@pytest.mark.parametrize("typed", [True, False])
def test_cancelling_just_as_the_payment_arrives(client, chat, order, bank, order_of, typed):
    pay_online(client, bank, order, tell=False)
    if typed:
        chat.send("cancel")
    else:
        client.post(f"/api/chat/orders/{order['order_no']}/cancel", headers=chat.headers)
    now = order_of(chat)[-1]
    assert now["status"] == "confirmed" and now["pay_state"] == "paid" and now["bill_no"]
    assert now["news"] == "cancel_asked" and "asked the shop" in last(chat)


def test_cancelling_a_paid_order_refunds_it_once(client, chat, order, bank, order_of, desk):
    link = pay_online(client, bank, order)
    now = order_of(chat)[-1]
    gone = act(client, order, "cancel", {"version": now["version"], "reason": "x"})
    assert gone["pay_state"] == "refunding" and gone["credit_no"].startswith("PD-C/")
    [refund] = bank.refunds.values()
    assert refund["amount"] == order["total_paise"]
    assert "being sent back" in last(chat)
    desk.till.pay_back(order["id"])
    desk.till.sweep()
    assert len(bank.refunds) == 1
    hook(client, "refund.processed", refund={
        "payment_id": link["payments"][0]["payment_id"], "id": refund["id"],
        "amount": refund["amount"]})
    assert order_of(chat)[-1]["pay_state"] == "refunded"
    papers = page(client, order)
    assert papers["credit"]["against"]["number"] == papers["bill"]["number"]
    assert client.get(f"/api/bill/{order['token']}/credit.pdf").content.startswith(b"%PDF")


def test_a_refund_that_may_have_gone_out_is_repeated_with_the_same_key(
        client, chat, order, bank, order_of, desk, monkeypatch):
    pay_online(client, bank, order)
    keys, real = [], desk.till.razorpay.refund

    def lost(payment_id, amount, once):
        keys.append(once)
        real(payment_id, amount, once)
        if len(keys) == 1:
            from app.pay import PayError
            raise PayError("Couldn't reach Razorpay.")  # it arrived, but the answer didn't
        return real(payment_id, amount, once)
    monkeypatch.setattr(desk.till.razorpay, "refund", lost)
    now = order_of(chat)[-1]
    gone = act(client, order, "cancel", {"version": now["version"], "reason": "x"})
    assert gone["pay_state"] == "refunding" and gone["payments"][0]["refund_error"]
    desk.till.pay_back(order["id"])
    assert len(set(keys)) == 1 and len(bank.refunds) == 1


def test_a_refused_refund_is_shown_and_can_be_tried_again(client, chat, order, bank, order_of):
    pay_online(client, bank, order)
    bank.refuse = "Not enough balance"
    now = order_of(chat)[-1]
    gone = act(client, order, "cancel", {"version": now["version"], "reason": "x"})
    [payment] = gone["payments"]
    assert gone["pay_state"] == "refund_due" and "Not enough balance" in payment["refund_error"]
    bank.refuse = ""
    again = act(client, order, "refund", {"payment_id": payment["id"]})
    assert again["pay_state"] == "refunding" and len(bank.refunds) == 1


def test_cash_goes_back_by_hand(client, chat, order, bank, order_of):
    act(client, order, "paid", {"method": "cash"})
    now = order_of(chat)[-1]
    act(client, order, "refund", {"payment_id": now["payments"][0]["id"]}, 409)  # not cancelled
    gone = act(client, order, "cancel", {"version": now["version"], "reason": "x"})
    assert gone["pay_state"] == "refund_due" and not bank.refunds
    assert act(client, order, "refund", {"payment_id": now["payments"][0]["id"]}
               )["pay_state"] == "refunded"
    act(client, order, "refund", {"payment_id": now["payments"][0]["id"]}, 409)


def test_paying_after_it_was_cancelled_is_flagged(client, chat, order, bank, order_of, db):
    link_id = page(client, order, "/pay")["url"].rsplit("/", 1)[1]
    chat.send("cancel")
    link = bank.pay(link_id)  # they had the bank's page open all along
    hook(client, "payment_link.paid", payment_link=link,
         payment={"id": link["payments"][0]["payment_id"]})
    now = order_of(chat)[-1]
    assert now["status"] == "cancelled" and now["pay_state"] == "refund_due"
    assert now["news"] == "paid_late" and not now["bill_no"]
    done = act(client, order, "refund", {"payment_id": now["payments"][0]["id"]})
    assert done["pay_state"] == "refunding" and done["news"] is None


def test_the_payments_list(client, chat, order_of, bank):
    def rows(show):
        r = client.get("/api/staff/payments", headers=STAFF,
                       params={"show": show, "size": 100}).json()
        return [x["id"] for x in r["orders"]], r["totals"]
    order = approved(client, chat, order_of)
    before = rows("unpaid")[1]
    assert order["id"] in rows("unpaid")[0]
    act(client, order, "paid", {"method": "cash"})
    after = rows("paid")
    assert order["id"] in after[0] and order["id"] not in rows("unpaid")[0]
    assert after[1]["unpaid_paise"] == before["unpaid_paise"] - order["total_paise"]
    assert after[1]["month_paise"] == before["month_paise"] + order["total_paise"]


def test_bills_are_private(client, chat, order):
    assert client.get("/api/bill/" + "0" * 32).status_code == 404
    chat.send("activa horn 1")
    for action in ("paid", "remind", "ready", "hand-over", "bill", "refund", "keep"):
        assert client.post(f"/api/staff/orders/{order['id']}/{action}",
                           json={}).status_code == 401
    assert client.get(f"/api/staff/orders/{order['id']}/bill.pdf").status_code == 401
    slip = client.get("/api/chat/messages", headers=chat.headers).json()["orders"]
    waiting = [s for s in slip.values() if s["status"] == "awaiting_approval"]
    assert waiting and all(s["token"] is None for s in waiting)
    r = client.post(f"/api/chat/orders/{order['order_no']}/cancel", headers=Chat(client).headers)
    assert r.status_code == 409


def test_a_logo_is_redrawn_and_kept_for_old_bills(client, bank):
    import io

    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (900, 300), "navy").save(out, "PNG")
    r = client.put("/api/staff/billing/logo", headers=STAFF, content=out.getvalue())
    version = r.json()["profile"]["logo"]
    assert client.put("/api/staff/billing/logo", headers=STAFF, content=b"no").status_code == 409
    assert client.delete("/api/staff/billing/logo", headers=STAFF).json()["profile"]["logo"] is None
    kept = client.get(f"/api/logo/{version}")
    assert kept.status_code == 200 and Image.open(io.BytesIO(kept.content)).size == (600, 200)


def test_money_never_looks_paid_without_a_payment(client, chat, order, desk):
    with desk.pool.connection() as conn:
        assert orders.get_order(conn, order["id"])["payments"] == []


# Packing, and the accountant's list

def queue(client, only):
    return client.get("/api/staff/orders", headers=STAFF, params={
        "status": "confirmed", "only": only, "size": 100}).json()


def test_an_order_moves_from_packing_to_the_customer(client, chat, order, order_of):
    def there(only):
        return [x for x in queue(client, only)["orders"] if x["id"] == order["id"]]
    [row] = there("to_give")
    assert row["unpaid"] and not row["ready"] and there("unpaid")
    for _ in range(2):
        act(client, order, "ready")
    said = [m["body"] for m in chat.messages() if "ready to collect" in m["body"]]
    assert len(said) == 1 and "1 Test Road" in said[0]
    assert there("to_give")[0]["ready"] and page(client, order)["ready"]
    act(client, order, "hand-over")
    assert not there("to_give") and there("unpaid") and not page(client, order)["ready"]
    act(client, order, "ready", status=409)
    before = queue(client, "all")["left"]["unpaid"]
    act(client, order, "paid", {"method": "cash"})
    assert not there("unpaid") and queue(client, "all")["left"]["unpaid"] == before - 1


def test_customers_show_what_they_owe(client, chat, order):
    def owes():
        found = client.get("/api/staff/customers", headers=STAFF, params={"size": 100}).json()
        return next(c for c in found["customers"] if c["id"] == order["customer_id"])["owes_paise"]
    assert owes() == order["total_paise"]
    act(client, order, "paid", {"method": "cash"})
    assert owes() == 0


def test_the_accountants_list(client, chat, order_of, bank):
    import csv
    import io
    client.put("/api/staff/billing", headers=STAFF,
               json={**SHOP, "tax_mode": "regular", "gstin": GSTIN})
    order = approved(client, chat, order_of)
    client.put(f"/api/staff/orders/{order['id']}/bill-to", headers=STAFF, json={"name": "=1+1"})
    act(client, order, "paid", {"method": "cash"})
    now = order_of(chat)[-1]
    gone = act(client, order, "cancel", {"version": now["version"], "reason": "x"})
    month = datetime.now(billing.IST).strftime("%Y-%m")
    r = client.get(f"/api/staff/bills/{month}.csv", headers=STAFF)
    rows = [x for x in csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")))
            if x["Order"] == str(order["order_no"])]
    assert [x["Number"] for x in rows] == [gone["bill_no"], gone["credit_no"]]
    assert rows[1]["Against"] == gone["bill_no"] and rows[0]["Customer"] == "'=1+1"
    for column in ("Before tax", "CGST", "SGST", "Total"):
        assert float(rows[0][column]) == -float(rows[1][column]) > 0
    assert client.get(f"/api/staff/bills/{month}.csv").status_code == 401
    assert client.get("/api/staff/bills/2026-13.csv", headers=STAFF).status_code == 422


# Discount and delivery

@pytest.mark.parametrize("amount, over", [(100, [1, 1, 1]), (0, [5]), (999, [64000, 24500, 1]),
                                          (7, [3, 0, 4])])
def test_a_discount_is_shared_to_the_last_paisa(amount, over):
    shares = billing.spread(amount, over)
    assert sum(shares) == amount and all(s >= 0 for s in shares)
    assert all(abs(s - amount * p / sum(over)) <= 1 for s, p in zip(shares, over, strict=True))


def extras(client, order, discount, delivery, status=200):
    r = client.put(f"/api/staff/orders/{order['id']}/extras", headers=STAFF, json={
        "version": order["version"], "discount_paise": discount, "delivery_paise": delivery})
    assert r.status_code == status, r.text
    return r.json()


def with_lines(client, order, lines):
    return client.put(f"/api/staff/orders/{order['id']}/lines", headers=STAFF, json={
        "version": order["version"], "lines": lines}).json()


def test_discount_and_delivery_reach_the_total_payment_and_bill(client, chat, order_of, bank):
    client.put("/api/staff/billing", headers=STAFF,
               json={**SHOP, "tax_mode": "regular", "gstin": GSTIN})
    chat.send("activa horn 2, activa air filter 1")
    draft = order_of(chat)[-1]
    parts = draft["total_paise"]
    assert "more than" in extras(client, draft, parts, 0, 409)["detail"]
    extras(client, draft, -1, 0, 422)
    draft = extras(client, draft, 3333, 5000)
    owed = parts - 3333 + 5000
    assert draft["total_paise"] == owed
    draft = with_lines(client, draft, [  # changing the parts keeps both
        {"line_id": x["id"], "part_id": x["part_id"], "qty": x["qty"]} for x in draft["lines"]])
    assert draft["total_paise"] == owed
    act(client, draft, "approve", {"version": draft["version"]})
    assert "Discount: -₹33.33" in last(chat) and "Delivery: ₹50" in last(chat)
    draft = order_of(chat)[-1]
    # It will be delivered, so the address comes before the payment.
    assert page(client, draft, "/pay", 409)["code"] == "address"
    client.put(f"/api/bill/{draft['token']}/send-to", json={
        "name": "Priya", "phone": "9876500001", "address": "12 Lake View Street",
        "place": "Madurai", "pincode": "625001", "state": "33"})
    assert pay_online(client, bank, draft)["amount"] == owed
    bill = page(client, draft)["bill"]
    assert bill["total_paise"] == sum(x["total_paise"] for x in bill["lines"]) == owed
    assert sum(x["discount_paise"] for x in bill["lines"]) == 3333
    assert bill["lines"][-1]["name"] == "Delivery" and bill["lines"][-1]["rate"] == 18
    assert bill["taxable"] + bill["cgst"] + bill["sgst"] == owed
    assert pdf.draw(bill, None).startswith(b"%PDF")
    extras(client, order_of(chat)[-1], 0, 0, 409)  # approved, so it can't change
    act(client, draft, "ready")
    assert "on the way" in last(chat)


def test_a_discount_that_became_too_large_stops_approval(client, chat, order_of, bank):
    chat.send("activa horn 2")
    draft = order_of(chat)[-1]
    draft = extras(client, draft, draft["total_paise"] - 100, 0)
    line = draft["lines"][0]
    less = with_lines(client, draft, [
        {"line_id": line["id"], "part_id": line["part_id"], "qty": 1}])
    assert less["total_paise"] == 0
    assert "discount" in act(client, less, "approve", {"version": less["version"]}, 409)["detail"]


def test_part_payments_add_up_to_the_bill(client, chat, order, bank):
    whole = order["total_paise"]
    now = act(client, order, "paid", {"method": "cash", "amount_paise": 10000, "due_paise": whole})
    assert now["pay_state"] == "part" and now["due_paise"] == whole - 10000
    assert not now["bill_no"] and "left to pay" in last(chat)
    # The same tap sent twice is recorded once.
    act(client, order, "paid", {"method": "cash", "amount_paise": 10000, "due_paise": whole}, 409)
    too_much = act(client, order, "paid", {"method": "upi", "amount_paise": whole}, 409)
    assert "is left to pay" in too_much["detail"]
    assert page(client, order)["due_paise"] == whole - 10000 and not page(client, order)["paid"]
    # The rest comes online, for exactly what is left.
    page(client, order, "/pay")
    [link] = bank.links.values()
    assert link["amount"] == whole - 10000
    pay_online(client, bank, order)
    done = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]
    assert done["pay_state"] == "paid" and done["due_paise"] == 0 and done["bill_no"]
    assert done["news"] != "paid_twice" and len(done["payments"]) == 2


def test_a_part_paid_order_shows_what_is_left_everywhere(client, chat, order, bank):
    left = order["total_paise"] - 5000
    act(client, order, "paid", {"method": "upi", "amount_paise": 5000})
    row = client.get(f"/api/staff/payments?search={order['order_no']}",
                     headers=STAFF).json()["orders"][0]
    assert row["state"] == "part" and row["due_paise"] == left
    [who] = client.get(f"/api/staff/customers?owes=true&search={order['customer_phone'][3:]}",
                       headers=STAFF).json()["customers"]
    assert who["owes_paise"] == left and who["spent_paise"] == 5000
    # One of two payments can't go back while the order stands. Cancelling returns it all.
    paid = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["order"]
    act(client, order, "refund", {"payment_id": paid["payments"][0]["id"]}, 409)
    gone = act(client, order, "cancel", {"version": paid["version"], "reason": "Changed mind"})
    assert gone["pay_state"] == "refund_due" and gone["due_paise"] == 0


def test_every_bill_is_saved_and_can_be_found(client, order, bank):
    done = act(client, order, "paid", {"method": "cash"})
    def find(**query):
        r = client.get("/api/staff/bills", headers=STAFF, params=query)
        assert r.status_code == 200, r.text
        return [b["number"] for b in r.json()["bills"]]
    month = datetime.now(billing.IST).strftime("%Y-%m")
    for query in ({"search": done["bill_no"]}, {"search": str(order["order_no"])},
                  {"search": order["customer_phone"], "month": month, "kind": "bill"}):
        assert find(**query) == [done["bill_no"]], query
    assert done["bill_no"] not in find(month="2020-01") + find(kind="credit")


def test_a_total_in_words_the_indian_way():
    for paise, words in ((0, "zero"), (1_900, "nineteen"), (8_000, "eighty"),
                         (9_900, "ninety-nine"),
                         (1_91_000, "one thousand nine hundred ten"),
                         (1_29_000_00, "one lakh twenty-nine thousand"),
                         (12_34_56_789_00, "twelve crore thirty-four lakh fifty-six thousand "
                                           "seven hundred eighty-nine")):
        assert billing.total_in_words(paise) == f"Rupees {words} only"
    assert billing.total_in_words(88_050) == "Rupees eight hundred eighty and fifty paise only"
