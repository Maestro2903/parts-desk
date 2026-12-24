"""HSN codes, addresses, parcels, e-way bills and labels."""
import csv
import io
import json
from datetime import datetime, timedelta

import pytest

from app import billing, hsn, transit
from app.alerts import find
from app.ship import is_post_number
from tests.conftest import STAFF
from tests.test_billing import GSTIN, act, approved, bank, last, order, page  # noqa: F401

HOME = {"name": "Priya Kumar", "phone": "98765 00001", "address": "12 Lake View Street",
        "place": "Madurai", "pincode": "625001", "state": "33"}
KERALA = {**HOME, "place": "Kochi", "pincode": "682001", "state": "32"}
POST = {"method": "post", "tracking_no": "ee 1234 5678 5 in"}


@pytest.fixture
def gst(desk, bank, db):  # noqa: F811
    """A registered shop in Chennai, with every part on the usual code."""
    with desk.pool.connection() as conn:
        billing.save_profile(conn, {**billing.profile(conn), "tax_mode": "regular",
                                    "gstin": GSTIN, "place": "Chennai", "pincode": "600001",
                                    "eway_limit_paise": 100_000_00})
    db.execute("UPDATE parts SET hsn = NULL, gst_rate = NULL")
    yield
    db.execute("UPDATE shop_profile SET tax_mode = 'none', eway_limit_paise = 5000000")


def put(client, order, path, body, status=200):  # noqa: F811
    r = client.put(f"/api/staff/orders/{order['id']}/{path}", headers=STAFF, json=body)
    assert r.status_code == status, r.text
    return r.json()


def worth(db, order, paise):  # noqa: F811
    """Make the order worth this much, without thousands of horns."""
    db.execute("UPDATE order_lines SET unit_price_paise = %s / qty WHERE order_id = %s",
               (paise, order["id"]))
    db.execute("UPDATE orders SET total_paise = %s WHERE id = %s", (paise, order["id"]))


# HSN codes

def test_every_suggested_code_is_on_the_official_list():
    assert len(hsn.codes()) > 20_000
    assert [code for _, code in hsn.USUAL if code not in hsn.codes()] == []


@pytest.mark.parametrize("code, says", [
    ("8714", None), ("87141090", None), ("9999", "Not on the GST list"), ("", "No code"),
    (None, "No code")])
def test_what_is_wrong_with_a_code(code, says):
    assert hsn.problem(code) == says


@pytest.mark.parametrize("code, rate", [
    ("8714", 18), ("87141090", 18), ("87142020", 5), ("87149910", 5), ("85111000", 18),
    ("40114010", 18), ("8708", None), ("", None), (None, None)])
def test_the_usual_rate_of_a_code(code, rate):
    assert hsn.rate(code) == rate


def test_every_rate_and_suggestion_belongs_to_a_real_code():
    assert [r for r in hsn.RATES if not any(c.startswith(r) for c in hsn.codes())] == []
    assert [code for _, code in hsn.USUAL if hsn.rate(code) is None] == []


@pytest.mark.parametrize("text, first", [
    ("air filter", "84213100"), ("spark plug", "85111000"), ("Horn 12V", "85123010"),
    ("87141090", "87141090"), ("sparking plugs", "85111000")])
def test_search_puts_the_right_code_first(client, text, first):
    found = client.get("/api/staff/hsn", headers=STAFF, params={"q": text}).json()["codes"]
    assert found[0]["code"] == first and found[0]["text"]


def test_a_code_that_does_not_exist_is_not_saved(client, db):
    part = db.execute("SELECT id FROM parts WHERE sku = 'HRN-12-L'").fetchone()["id"]
    r = client.patch(f"/api/staff/parts/{part}", headers=STAFF, json={"hsn": "87149999"})
    assert r.status_code == 409 and "GST list" in r.json()["detail"]


def test_the_check_finds_odd_codes_and_fixes_them_together(client, db, gst):
    def look():
        found = client.get("/api/staff/hsn/check", headers=STAFF).json()["parts"]
        return {x["sku"]: x for x in found}
    before = look()
    assert before["HRN-12-L"]["suggestion"]["code"] == "85123010"
    assert before["HRN-12-L"]["todo"] == "code" and before["HRN-12-L"]["problem"] is None
    # 8714 is the short form of 87141090, so a clutch cable is fine.
    assert before["CLC-PULSAR150"]["todo"] is None
    filters = [x["id"] for sku, x in before.items() if sku.startswith("AIF")]
    done = use(client, {"ids": filters, "hsn": "84213100"})
    assert done["changed"] == len(filters)
    assert look()["AIF-ACTIVA6G"]["todo"] is None
    # Undo puts back the usual code.
    for old in done["before"]:
        use(client, old)
    assert look() == before


def use(client, body, status=200):
    r = client.post("/api/staff/hsn", headers=STAFF, json=body)
    assert r.status_code == status, r.text
    return r.json()


def test_keeping_the_usual_code_stops_the_question(client, db, gst):
    part = db.execute("SELECT id::text FROM parts WHERE sku = 'HRN-12-L'").fetchone()["id"]
    use(client, {"ids": [part], "hsn": "8714"})
    rows = client.get("/api/staff/hsn/check", headers=STAFF).json()["parts"]
    assert next(x for x in rows if x["id"] == part)["todo"] is None


def test_a_rate_that_does_not_fit_the_code_is_found(client, db, gst):
    part = db.execute("SELECT id::text FROM parts WHERE sku = 'CLC-PULSAR150'").fetchone()["id"]
    done = use(client, {"ids": [part], "gst_rate": 5})
    assert done["before"] == [{"ids": [part], "gst_rate": None}]
    rows = client.get("/api/staff/hsn/check", headers=STAFF).json()["parts"]
    row = next(x for x in rows if x["id"] == part)
    assert (row["todo"], row["rate"], row["usual_rate"]) == ("rate", 5, 18)
    use(client, {"ids": [part]}, 422)
    use(client, {"ids": [part], "hsn": "9999"}, 409)
    use(client, {"ids": ["00000000-0000-0000-0000-000000000000"], "hsn": "8714"}, 404)


def test_the_monthly_hsn_summary_adds_up(client, chat, order_of, gst, db):
    one = approved(client, chat, order_of, "activa horn 2, activa air filter 1")
    act(client, one, "paid", {"method": "cash"})
    month = datetime.now(billing.IST).strftime("%Y-%m")
    text = client.get(f"/api/staff/bills/{month}/hsn.csv", headers=STAFF).text
    rows = list(csv.DictReader(io.StringIO(text.lstrip("\ufeff"))))
    bills = db.execute("SELECT kind, total_paise FROM bills WHERE data ->> 'tax_mode' = 'regular'")
    total = sum(b["total_paise"] * (-1 if b["kind"] == "credit" else 1) for b in bills)
    assert round(sum(float(r["Total Value"]) for r in rows) * 100) == total
    for r in rows:
        parts = sum(float(r[k]) for k in ("Taxable Value", "Integrated Tax Amount",
                                          "Central Tax Amount", "State/UT Tax Amount"))
        assert parts == pytest.approx(float(r["Total Value"]))


# Addresses

def test_the_customer_gives_the_address_before_paying(client, chat, order_of, order, gst):  # noqa: F811
    assert page(client, order)["address"] is None
    r = client.put(f"/api/bill/{order['token']}/send-to", json=HOME)
    assert r.status_code == 409  # they collect this one
    act(client, order, "ask-address")
    assert "Where should we send" in last(chat) and order["token"] in last(chat)
    assert page(client, order, "/pay", 409)["code"] == "address"
    seen = client.put(f"/api/bill/{order['token']}/send-to", json=KERALA).json()
    assert seen["address"]["now"]["phone"] == "+919876500001"
    page(client, order, "/pay")
    # The parts arrive in Kerala, so the tax is IGST.
    act(client, order, "paid", {"method": "cash"})
    bill = page(client, order)["bill"]
    assert bill["to"]["state_code"] == "32" and bill["igst"] > 0 and bill["cgst"] == 0
    assert "Kochi 682001" in bill["to"]["address"]
    # The bill is made for Kerala, so only the shop can change it now.
    assert client.put(f"/api/bill/{order['token']}/send-to", json=HOME).status_code == 409


@pytest.mark.parametrize("wrong", [
    {"pincode": "682001"}, {"pincode": "12"}, {"pincode": ""}, {"phone": "12"}, {"state": "99"},
    {"address": ""}, {"name": ""}])
def test_wrong_addresses_are_refused(client, order, wrong):  # noqa: F811
    r = client.put(f"/api/staff/orders/{order['id']}/send-to", headers=STAFF,
                   json={**HOME, **wrong})
    assert r.status_code in (409, 422), r.text


def test_the_address_is_kept_for_next_time_and_from_other_customers(client, chat, order_of,
                                                                    order):  # noqa: F811
    put(client, order, "send-to", HOME)
    again = approved(client, chat, order_of, "activa horn 1")
    assert again["send_to"] is None and again["usual_send_to"]["place"] == "Madurai"
    assert "Lake View" not in client.get("/api/parts").text
    assert client.get("/api/bill/" + "0" * 32).status_code == 404


# Parcels

def test_sent_by_post_and_delivered(client, chat, order):  # noqa: F811
    assert put(client, order, "shipment", {**POST, "send": True}, 409)["code"] == "address"
    put(client, order, "send-to", HOME)
    now = put(client, order, "shipment", {**POST, "send": True})
    assert now["shipment"]["tracking_no"] == "EE123456785IN" and now["handed_over_at"]
    assert now["bill_no"]
    assert "India Post" in last(chat) and "EE123456785IN" in last(chat) and "/bill/" in last(chat)
    assert page(client, order)["parcel"]["carrier"] == "India Post"
    listed = client.get("/api/staff/orders?status=confirmed&only=on_way", headers=STAFF).json()
    assert order["id"] in [o["id"] for o in listed["orders"]]
    # Pressing again doesn't send it twice, and the address is closed.
    count = len(chat.messages())
    put(client, order, "shipment", {**POST, "send": True})
    put(client, order, "send-to", KERALA, 409)
    assert len(chat.messages()) == count
    assert act(client, order, "delivered")["shipment"]["delivered_at"]
    act(client, order, "delivered")
    assert "were delivered" in last(chat) and len(chat.messages()) == count + 1


def test_the_tracking_number_can_come_later(client, chat, order):  # noqa: F811
    put(client, order, "send-to", HOME)
    parcel = {"method": "courier", "carrier": "Blue Dart", "send": True}
    put(client, order, "shipment", parcel)
    assert "Blue Dart" in last(chat) and "Tracking" not in last(chat)
    put(client, order, "shipment", {**parcel, "tracking_no": "123 456"})
    assert "Tracking number: 123456" in last(chat) and "trackNo=123456" in last(chat)
    put(client, order, "shipment", {**parcel, "method": "own"}, 409)


def test_a_parcel_that_came_back_can_go_again_or_be_cancelled(client, chat, order_of, order,  # noqa: F811
                                                              db):
    before = db.execute("SELECT sum(stock_qty) AS n FROM parts").fetchone()["n"]
    put(client, order, "send-to", HOME)
    put(client, order, "shipment", {**POST, "send": True})
    back = act(client, order, "came-back")
    assert back["handed_over_at"] is None and back["shipment"]["returned_at"]
    assert page(client, order)["parcel"] is None
    act(client, order, "came-back", status=409)
    again = put(client, order, "shipment", {"method": "courier", "carrier": "DTDC", "send": True})
    assert again["shipment"]["carrier"] == "DTDC" and again["handed_over_at"]
    now = act(client, order, "came-back")
    done = act(client, order, "cancel", {"version": now["version"], "reason": "Came back"})
    assert done["credit_no"]
    assert db.execute("SELECT sum(stock_qty) AS n FROM parts").fetchone()["n"] == before + 2


@pytest.mark.parametrize("wrong", [
    {"method": "courier"}, {"method": "own", "vehicle_no": "hello"},
    {"method": "courier", "carrier": "DTDC", "eway_no": "123"},
    {"method": "courier", "carrier": "DTDC", "tracking_url": "javascript:alert(1)"},
    {"method": "transport", "carrier": "KPN", "transporter_id": "12"}])
def test_wrong_parcels_are_refused(client, order, wrong):  # noqa: F811
    r = client.put(f"/api/staff/orders/{order['id']}/shipment", headers=STAFF, json=wrong)
    assert r.status_code in (409, 422), r.text


def test_post_numbers():
    assert is_post_number("RR287043775IN") and is_post_number("EE123456785IN")
    assert not is_post_number("EE123456789IN") and not is_post_number("123")


# E-way bills

@pytest.mark.parametrize("paise, state, method, mode, needed", [
    (100_000_00, "33", "courier", "regular", False),  # exactly the limit is still fine
    (100_000_01, "33", "courier", "regular", True),
    (50_000_01, "32", "courier", "regular", True),    # another state: always 50,000
    (50_000_00, "32", "courier", "regular", False),
    (900_000_00, "32", "post", "regular", False),     # the post is exempt
    (900_000_00, "32", "own", "none", False),
    (900_000_00, "32", "own", "composition", True)])
def test_when_an_eway_bill_is_needed(paise, state, method, mode, needed):
    shop = {"state": "33", "tax_mode": mode, "eway_limit_paise": 100_000_00}
    assert transit.rule(shop, state, paise, method)["needed"] is needed


@pytest.mark.parametrize("km, days", [(1, 1), (200, 1), (201, 2), (1000, 5)])
def test_how_long_an_eway_bill_lasts(km, days):
    made = datetime(2026, 12, 24, 15, 0, tzinfo=billing.IST)
    end = transit.ends(made, km)
    assert end.date() == (made + timedelta(days=days)).date() and end.hour == 23


def test_a_big_order_waits_for_its_eway_bill(client, chat, order, gst, db):  # noqa: F811
    worth(db, order, 60_000_00)
    put(client, order, "send-to", KERALA)
    van = {"method": "own", "vehicle_no": "tn 09 ab 1234", "distance_km": 690}
    saved = put(client, order, "shipment", van)
    assert saved["eway"]["needed"] and saved["handed_over_at"] is None
    assert put(client, order, "shipment", {**van, "send": True}, 409)["code"] == "eway"
    made = act(client, order, "eway-file")
    data = made["file"]
    entry = data["billLists"][0]
    assert data["version"] == "1.0.0621" and made["name"].startswith("eway-PD-")
    assert entry["vehicleNo"] == "TN09AB1234" and entry["toGstin"] == "URP"
    assert (entry["fromPincode"], entry["toPincode"]) == (600001, 682001)
    assert (entry["toStateCode"], entry["actualToStateCode"], entry["transType"]) == (32, 32, 1)
    assert entry["totInvValue"] == 60000 and entry["igstValue"] > 0 == entry["cgstValue"]
    assert round(entry["totalValue"] + entry["igstValue"], 2) == 60000
    assert round(sum(i["taxableAmount"] for i in entry["itemList"]), 2) == entry["totalValue"]
    assert entry["itemList"][0]["hsnCode"] == "8714" and json.dumps(data).isascii()
    sent = put(client, order, "shipment", {**van, "eway_no": "3810 0929 0312", "send": True})
    assert sent["shipment"]["eway_no"] == "381009290312" and sent["shipment"]["eway_until"]
    assert "on the way" in last(chat) and "381009290312" not in last(chat)


def test_the_carrier_can_make_it_and_14_digits_are_fine(client, order, gst, db):  # noqa: F811
    worth(db, order, 200_000_00)
    put(client, order, "send-to", HOME)
    lorry = {"method": "transport", "carrier": "KPN", "send": True}
    put(client, order, "shipment", lorry, 409)
    now = put(client, order, "shipment", {**lorry, "eway_by_carrier": True})
    assert now["shipment"]["sent_at"]
    now = put(client, order, "shipment", {**lorry, "eway_no": "38100929031234"})
    assert now["shipment"]["eway_no"] == "38100929031234"


def test_the_file_says_everything_that_is_missing(client, order, gst, db):  # noqa: F811
    act(client, order, "eway-file", status=409)
    put(client, order, "send-to", {**HOME, "name": "பிரியா"})
    db.execute("UPDATE shop_profile SET pincode = ''")
    problem = act(client, order, "eway-file", status=409)["detail"]
    for words in ("PIN code, in Bill setup", "vehicle number", "the customer's name in English"):
        assert words in problem


def test_delivery_is_part_of_the_goods_in_the_file(client, chat, order_of, gst):
    chat.send("activa horn 2, activa air filter 1")
    draft = order_of(chat)[-1]
    draft = put(client, draft, "extras", {"version": draft["version"], "discount_paise": 1000,
                                          "delivery_paise": 8000})
    act(client, draft, "approve", {"version": draft["version"]})
    put(client, draft, "send-to", HOME)
    put(client, draft, "shipment", {"method": "own", "vehicle_no": "TN09AB1234"})
    entry = act(client, draft, "eway-file")["file"]["billLists"][0]
    assert len(entry["itemList"]) == 2
    assert round(sum(i["taxableAmount"] for i in entry["itemList"]), 2) == entry["totalValue"]
    assert round(entry["totalValue"] + entry["cgstValue"] + entry["sgstValue"], 2) \
        == entry["totInvValue"] == draft["total_paise"] / 100


def test_alerts_for_parcels(client, desk, order, gst, db):  # noqa: F811
    put(client, order, "send-to", HOME)
    put(client, order, "shipment", {"method": "own", "vehicle_no": "TN09AB1234",
                                    "distance_km": 50, "eway_no": "381009290312", "send": True})
    db.execute("UPDATE shipments SET eway_at = now() - interval '1 day', "
               "sent_at = now() - interval '8 days' WHERE order_id = %s", (order["id"],))
    kinds = {a["kind"] for a in find(db, desk.settings)}
    no = order["order_no"]
    if datetime.now(billing.IST).hour >= 12:
        assert f"eway:{no}" in kinds
    assert f"parcel:{no}" in kinds
    act(client, order, "delivered")
    assert not {f"eway:{no}", f"parcel:{no}"} & {a["kind"] for a in find(db, desk.settings)}


def test_a_warning_when_the_bill_is_for_another_state(client, order, gst):  # noqa: F811
    act(client, order, "paid", {"method": "cash"})
    now = put(client, order, "send-to", KERALA)
    assert any("another state" in w for w in now["warnings"])


def test_oil_and_batteries_get_a_warning(client, chat, order_of, bank):  # noqa: F811
    one = approved(client, chat, order_of, "battery 1")
    assert any("Battery 12V" in w for w in one["warnings"])


@pytest.mark.parametrize("name, address", [
    ("Priya", "12 Lake View Street"), ("பிரியா குமார்", "ஏரிக்கரை தெரு " * 12),
    ("W" * 60, "M" * 200)])
def test_the_label_opens(client, order, name, address):  # noqa: F811
    client.get(f"/api/staff/orders/{order['id']}/label", headers=STAFF)
    put(client, order, "send-to", {**HOME, "name": name, "address": address.strip()})
    r = client.get(f"/api/staff/orders/{order['id']}/label", headers=STAFF)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert r.content.count(b"/Type /Page\n") == 1
