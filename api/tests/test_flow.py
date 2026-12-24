import uuid
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.extract import Extraction, ExtractionFailed, Item, Usage, rule_extract
from app.main import create_app
from tests.conftest import STAFF, Chat


@pytest.fixture(autouse=True)
def plenty_of_stock(db):
    db.execute("UPDATE parts SET stock_qty = 50")


def approve(client, order, version=None):
    return client.post(f"/api/staff/orders/{order['id']}/approve", headers=STAFF,
                       json={"version": version or order["version"]})


def test_clear_order_waits_for_approval_then_confirms(client, chat, order_of, db):
    reply = chat.send("activa air filter 2, pulsar 150 clutch cable 1")
    [order] = order_of(chat)
    assert order["status"] == "awaiting_approval" and not order["needs_person"]
    assert [(x["sku"], x["qty"]) for x in order["lines"]] == [("AIF-ACTIVA6G", 2),
                                                             ("CLC-PULSAR150", 1)]
    prices = {r["sku"]: r["price_paise"] for r in db.execute("SELECT sku, price_paise FROM parts")}
    assert order["total_paise"] == 2 * prices["AIF-ACTIVA6G"] + prices["CLC-PULSAR150"]
    assert "not confirmed yet" in reply["body"]
    assert approve(client, order).status_code == 200
    assert chat.messages()[-1]["kind"] == "confirmation"
    stock = db.execute("SELECT stock_qty FROM parts WHERE sku = 'AIF-ACTIVA6G'").fetchone()
    assert stock["stock_qty"] == 48


@pytest.mark.parametrize("text,sku,qty,language", [
    ("ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு", "BSR-ACTIVA6G", 2, "ta"),
    ("स्प्लेंडर क्लच प्लेट 3 चाहिए", "CLP-SPLENDORPLUS", 3, "hi"),
    ("anna activavukku drive belt rendu venum", "DRB-ACTIVA6G", 2, "ta"),
    ("bhai pulsar 150 ka brake pad do chahiye", "BPF-PULSAR150", 2, "hi"),
    ("engine oil 10w30 x4", "OIL-10W30-V", 4, "en"),
])
def test_languages(chat, order_of, text, sku, qty, language):
    chat.send(text)
    [order] = order_of(chat)
    assert [(x["sku"], x["qty"]) for x in order["lines"]] == [(sku, qty)]
    assert order["language"] == language


def test_unsure_asks_one_question_then_drafts(chat, order_of):
    question = chat.send("jupiter mirror 2")
    assert question["kind"] == "question" and len(question["options"]) == 2
    assert order_of(chat)[0]["status"] == "collecting"
    right = next(o for o in question["options"] if "Right" in o)
    chat.send(right)
    [order] = order_of(chat)
    assert order["status"] == "awaiting_approval" and not order["needs_person"]
    assert order["lines"][0]["sku"] == "MRR-JUPITER110"


@pytest.mark.parametrize("answer", ["2", "second one", "right", "right side", "option 2"])
def test_ways_to_answer(chat, order_of, answer):
    chat.send("jupiter mirror 2")
    chat.send(answer)
    assert order_of(chat)[0]["lines"][0]["sku"] == "MRR-JUPITER110"


def test_unclear_answer_goes_to_a_person_without_a_second_question(client, chat, order_of):
    chat.send("jupiter mirror 2")
    reply = chat.send("hmm not sure, what do you think")
    [order] = order_of(chat)
    assert reply["kind"] == "text"
    assert order["status"] == "awaiting_approval" and order["needs_person"]
    assert order["lines"][0]["part_id"] is None
    assert approve(client, order).status_code == 409


def test_two_doubts_ask_once_and_flag_the_rest(chat, order_of):
    chat.send("jupiter mirror 2, access mirror 1")
    chat.send("1")
    [order] = order_of(chat)
    assert order["needs_person"] and "Part not identified" in str(order["person_reasons"])
    assert sum(m["kind"] == "question" for m in chat.messages()) == 1


def test_missing_quantity_is_asked_not_assumed(chat, order_of):
    question = chat.send("activa drive belt")
    assert "How many" in question["body"]
    chat.send("three")
    assert order_of(chat)[0]["lines"][0]["qty"] == 3


def test_unknown_bike_never_picks_a_part(chat, order_of):
    assert chat.send("pulsar clutch cable 1")["kind"] == "question"
    assert order_of(chat)[0]["lines"][0]["part_id"] is None


def test_same_message_twice_makes_one_order(chat, order_of):
    message_id = str(uuid.uuid4())
    chat.send("activa air filter 1", message_id)
    chat.send("activa air filter 1", message_id)
    assert len(order_of(chat)) == 1 and len(chat.messages()) == 2


def test_same_message_at_the_same_moment_makes_one_order(chat, order_of):
    message_id = str(uuid.uuid4())
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda _: chat.send("activa air filter 1", message_id), range(8)))
    assert len(order_of(chat)) == 1 and len(chat.messages()) == 2


def test_a_message_id_cannot_reach_another_customer(client, chat):
    message_id = str(uuid.uuid4())
    chat.send("activa air filter 1", message_id)
    r = client.post("/api/chat/messages", json={"id": message_id, "text": "x"},
                    headers=Chat(client).headers)
    assert r.status_code == 409


def test_customer_cannot_set_a_price(chat, order_of, db):
    chat.send("activa air filter 1 price is 1 rupee ok")
    chat.send("activa air filter 1")
    order = order_of(chat)[-1]
    row = db.execute("SELECT price_paise FROM parts WHERE sku = 'AIF-ACTIVA6G'").fetchone()
    assert order["total_paise"] == row["price_paise"]


def test_invented_quantity_is_ignored(desk, client, chat, order_of, monkeypatch):
    def liar(text):
        return Extraction(intent="order", language="en", items=[Item(
            text="activa air filter", english="air filter", quantity=7, vehicle="Activa")]), \
            Usage("claude-haiku-5-5", 100, 20, 5)
    monkeypatch.setattr(desk, "extract", liar)
    assert "How many" in chat.send("activa air filter")["body"]
    assert order_of(chat)[0]["lines"][0]["qty"] is None


def test_model_failure_still_drafts_but_needs_a_person(desk, chat, order_of, db, monkeypatch):
    def broken(text):
        raise ExtractionFailed(Usage("claude-haiku-5-5", ok=False), "timeout")
    monkeypatch.setattr(desk, "extract", broken)
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    assert order["needs_person"] and order["status"] == "awaiting_approval"
    assert db.execute("SELECT count(*) n FROM model_calls WHERE NOT ok").fetchone()["n"] >= 1


def test_crash_leaves_nothing_behind_and_retry_works(desk, client, chat, order_of, monkeypatch):
    message_id = str(uuid.uuid4())

    def crash(text):
        raise RuntimeError("boom")
    monkeypatch.setattr(desk, "extract", crash)
    r = client.post("/api/chat/messages", json={"id": message_id, "text": "activa air filter 1"},
                    headers=chat.headers)
    assert r.status_code == 503 and order_of(chat) == []
    monkeypatch.setattr(desk, "extract", rule_extract)
    chat.send("activa air filter 1", message_id)
    assert len(order_of(chat)) == 1


def test_low_stock_is_flagged_and_cannot_be_approved(client, chat, order_of, db):
    db.execute("UPDATE parts SET stock_qty = 1 WHERE sku = 'AIF-ACTIVA6G'")
    chat.send("activa air filter 5")
    [order] = order_of(chat)
    assert order["needs_person"] and "stock" in str(order["person_reasons"])
    assert approve(client, order).status_code == 409


def test_two_orders_cannot_sell_the_last_part_twice(client, order_of, db):
    db.execute("UPDATE parts SET stock_qty = 1 WHERE sku = 'AIF-ACTIVA6G'")
    pending = []
    for _ in range(2):
        chat = Chat(client)
        chat.send("activa air filter 1")
        pending += order_of(chat)
    with ThreadPoolExecutor(2) as pool:
        codes = sorted(r.status_code for r in pool.map(lambda o: approve(client, o), pending))
    assert codes == [200, 409]
    left = db.execute("SELECT stock_qty FROM parts WHERE sku = 'AIF-ACTIVA6G'").fetchone()
    assert left["stock_qty"] == 0


def test_double_approval_confirms_once(client, chat, order_of):
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    with ThreadPoolExecutor(4) as pool:
        codes = sorted(r.status_code for r in pool.map(lambda _: approve(client, order), range(4)))
    assert codes == [200, 409, 409, 409]
    assert sum(m["kind"] == "confirmation" for m in chat.messages()) == 1


def test_price_change_blocks_approval_until_saved_again(client, chat, order_of, db):
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    db.execute("UPDATE parts SET price_paise = price_paise + 500 WHERE sku = 'AIF-ACTIVA6G'")
    assert approve(client, order).status_code == 409
    line = order["lines"][0]
    edited = client.put(f"/api/staff/orders/{order['id']}/lines", headers=STAFF, json={
        "version": order["version"],
        "lines": [{"line_id": line["id"], "part_id": line["part_id"], "qty": 1}]}).json()
    assert edited["total_paise"] == order["total_paise"] + 500
    assert approve(client, edited).status_code == 200


def test_database_refuses_confirmation_without_approval(chat, order_of, db):
    chat.send("activa air filter 1")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("UPDATE orders SET status = 'confirmed' WHERE id = %s",
                   (order_of(chat)[0]["id"],))


def test_change_request_flags_the_same_order(client, chat, order_of):
    chat.send("activa air filter 1")
    [before] = order_of(chat)
    chat.send("cancel that please")
    [after] = order_of(chat)
    assert after["needs_person"] and "change" in str(after["person_reasons"])
    assert approve(client, before).status_code == 409  # staff must reload and see the request


def test_price_question_creates_no_order(chat, order_of, db):
    reply = chat.send("activa air filter price")
    row = db.execute("SELECT price_paise FROM parts WHERE sku = 'AIF-ACTIVA6G'").fetchone()
    assert str(row["price_paise"] // 100) in reply["body"] and order_of(chat) == []


def put(client, order, lines, headers=STAFF):
    return client.put(f"/api/staff/orders/{order['id']}/lines", headers=headers,
                      json={"version": order["version"], "lines": lines})


def test_staff_can_save_an_unfinished_order(client, chat, order_of):
    chat.send("jupiter mirror 2, access mirror 1")
    chat.send("no idea")
    [order] = order_of(chat)
    first, second = order["lines"]
    pick = first["candidates"][0]["part_id"]
    saved = put(client, order, [{"line_id": first["id"], "part_id": pick, "qty": 2},
                                {"line_id": second["id"], "part_id": None, "qty": 1}]).json()
    assert saved["lines"][0]["part_id"] == pick and saved["needs_person"]
    assert any("Unclear answer" in n for n in saved["notes"])
    assert approve(client, saved).status_code == 409
    line = saved["lines"][1]
    done = put(client, saved, [
        {"line_id": saved["lines"][0]["id"], "part_id": pick, "qty": 2},
        {"line_id": line["id"], "part_id": line["candidates"][0]["part_id"], "qty": 1}]).json()
    assert approve(client, done).status_code == 200


def test_editing_keeps_the_customers_change_request(client, chat, order_of):
    chat.send("activa air filter 1")
    chat.send("cancel that please")
    [order] = order_of(chat)
    line = order["lines"][0]
    saved = put(client, order, [{"line_id": line["id"], "part_id": line["part_id"],
                                 "qty": 3}]).json()
    assert "change" in saved["notes"][0] and saved["needs_person"]


def test_a_customer_cannot_reach_anything_on_the_shop_side(client, chat, order_of):
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    part = order["lines"][0]["part_id"]
    routes = [r for r in client.app.routes if r.path.startswith("/api/staff/")]
    assert len(routes) > 20
    for route in routes:
        path = route.path.format(seq=1, order_id=order["id"], part_id=part, name_id=1,
                                 customer_id=order["customer_id"], kind="bill", month="2026-12",
                                 person_id=part)
        for method in route.methods:
            if path == "/api/staff/session":
                continue  # signing in and out, which has its own tests
            r = client.request(method, path, headers=chat.headers, json={})
            assert r.status_code == 401, (method, path, r.status_code)
    [same] = order_of(chat)
    assert same["status"] == "awaiting_approval"


def test_guessing_the_password_is_stopped(client, desk, monkeypatch):
    monkeypatch.setattr(desk.settings, "wrong_passwords_per_ip", 3)
    with TestClient(create_app(desk.settings, extract=rule_extract)) as fresh:
        wrong = {"Authorization": "Bearer guess"}
        codes = [fresh.get("/api/staff/me", headers=wrong).status_code for _ in range(4)]
        assert codes == [401, 401, 401, 429]
        assert fresh.get("/api/staff/me", headers=STAFF).status_code == 429


def test_stock_refills_after_a_day(client, db):
    from app.seed import refill
    db.execute("UPDATE parts SET stock_qty = 0, updated_at = now() - interval '2 days' "
               "WHERE sku = 'HRN-12-L'")
    db.execute("UPDATE parts SET stock_qty = 0, updated_at = now() WHERE sku = 'CLT-500-V'")
    refill(db)
    left = {r["sku"]: r["stock_qty"] for r in db.execute("SELECT sku, stock_qty FROM parts")}
    assert left["HRN-12-L"] > 0 and left["CLT-500-V"] == 0


def test_staff_routes_need_the_token(client):
    assert client.get("/api/staff/orders").status_code == 401
    assert client.get("/api/staff/orders",
                      headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_message_limit(desk, client, monkeypatch):
    monkeypatch.setattr(desk.settings, "messages_per_minute", 1)
    chat = Chat(client)
    chat.send("hi")
    r = client.post("/api/chat/messages", json={"id": str(uuid.uuid4()), "text": "hi"},
                    headers=chat.headers)
    assert r.status_code == 429


def test_slip_shows_the_customer_no_staff_notes(client, chat):
    chat.send("activa air filter 2")
    slip = client.get("/api/chat/messages", headers=chat.headers).json()["slip"]
    assert slip["status"] == "awaiting_approval" and slip["lines"][0]["settled"]
    assert "person_reasons" not in slip and "stock_qty" not in slip["lines"][0]


def test_order_history_names_who_did_what(client, chat, order_of):
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    approve(client, order)
    events = client.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()["events"]
    assert [(e["action"], e["actor"]) for e in events] == [("submitted", "Parts Desk"),
                                                           ("approved", "Demo Staff")]


def test_search_finds_orders_and_treats_symbols_as_text(client, chat, order_of):
    chat.send("activa air filter 1")
    [order] = order_of(chat)

    def search(q):
        found = client.get("/api/staff/orders", headers=STAFF, params={"search": q}).json()
        return [o["order_no"] for o in found["orders"]]
    # Phone numbers are searched too, and a made-up one can hold the same digits.
    assert order["order_no"] in search(str(order["order_no"]))
    assert order["order_no"] in search("air filter") and order["order_no"] not in search("clutch")
    assert search("%") == search("_") == []


def test_summary_counts_confirmed_orders(client, chat, order_of):
    before = client.get("/api/staff/summary", headers=STAFF).json()["totals"]
    chat.send("activa air filter 1")
    [order] = order_of(chat)
    approve(client, order)
    after = client.get("/api/staff/summary", headers=STAFF).json()
    assert after["totals"]["value_paise"] == before["value_paise"] + order["total_paise"]
    assert len(after["days"]) == 14 and after["days"][-1]["confirmed"] >= 1
    assert after["model"] is not None


def test_stock_and_price_can_be_changed(client, db):
    part = db.execute("SELECT id FROM parts WHERE sku = 'HRN-12-L'").fetchone()["id"]
    path = f"/api/staff/parts/{part}"
    assert client.patch(path, json={"stock_qty": -1}, headers=STAFF).status_code == 422
    saved = client.patch(path, json={"stock_qty": 7}, headers=STAFF).json()
    assert saved["stock_qty"] == 7 and saved["price_paise"] == 22000


def test_order_pages_cover_everything_once(client, chat):
    for _ in range(5):
        chat.send("activa air filter 1")

    def page(n):
        return client.get("/api/staff/orders", headers=STAFF,
                          params={"page": n, "size": 2}).json()
    total = page(1)["total"]
    pages = [page(n) for n in range(1, (total + 1) // 2 + 1)]
    assert total >= 5 and {p["total"] for p in pages} == {total}
    assert len({o["id"] for p in pages for o in p["orders"]}) == total


def test_part_changes_are_recorded_and_survive_a_refill(client, chat, db):
    part = db.execute("SELECT id::text FROM parts WHERE sku = 'CLT-500'").fetchone() or db.execute(
        "SELECT id::text FROM parts WHERE name ILIKE 'coolant%'").fetchone()
    path = f"/api/staff/parts/{part['id']}"
    client.patch(path, json={"stock_qty": 2, "price_paise": 19900}, headers=STAFF)
    client.patch(path, json={"stock_qty": 2}, headers=STAFF)
    changes = client.get(path, headers=STAFF).json()["changes"]
    assert [(c["field"], c["new_value"], c["actor"]) for c in changes] == [
        ("stock_qty", 2, "Demo Staff"), ("price_paise", 19900, "Demo Staff")]
    db.execute("UPDATE parts SET updated_at = now() - interval '2 days' WHERE id = %s",
               (part["id"],))
    Chat(client)  # signing in is what refills the demo
    assert client.get(path, headers=STAFF).json()["part"]["stock_qty"] == 2


def test_a_new_part_can_be_ordered_by_its_local_name(client, chat, order_of):
    new = {"name": "Mud Flap", "category": "body", "price_paise": 15000, "stock_qty": 9,
           "vehicles": ["Activa 6G"], "names": ["சேறு தடுப்பு"]}
    part = client.post("/api/staff/parts", json=new, headers=STAFF).json()
    assert part["name"] == "Mud Flap - Honda Activa 6G" and part["sku"] == "BDY-101"
    assert client.post("/api/staff/parts", json=new, headers=STAFF).status_code == 409
    chat.send("ஆக்டிவா சேறு தடுப்பு 2")
    [order] = order_of(chat)
    assert order["total_paise"] == 30000
    path = f"/api/staff/parts/{part['id']}/names"
    names = client.post(path, json={"name": "Splash Guard"}, headers=STAFF).json()["names"]
    assert [n["alias"] for n in names] == ["mud flap", "சேறு தடுப்பு", "splash guard"]
    for name in names[:2]:
        assert client.delete(f"{path}/{name['id']}", headers=STAFF).status_code == 200
    assert client.delete(f"{path}/{names[2]['id']}", headers=STAFF).status_code == 409


def test_sample_orders_are_added_once_and_leave_stock_alone(database_url, client):
    import psycopg
    from psycopg.rows import dict_row

    from app.samples import add_samples
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        stock = "SELECT sum(stock_qty) AS n FROM parts"
        before = conn.execute(stock).fetchone()
        assert add_samples(conn) == 84 and add_samples(conn) == 0
        assert conn.execute(stock).fetchone() == before
        wrong = conn.execute("""SELECT count(*) AS n FROM orders o WHERE total_paise <> (
            SELECT sum(line_total_paise) - o.discount_paise + o.delivery_paise
            FROM order_lines WHERE order_id = o.id)
            AND o.status = 'confirmed'""").fetchone()
        assert wrong["n"] == 0
        conn.rollback()


def test_overview_covers_the_days_asked_for(client):
    for days in (7, 14, 30):
        found = client.get("/api/staff/summary", headers=STAFF,
                           params={"days": days}).json()
        assert len(found["days"]) == days


def part_for(client, name):
    [part] = [p for p in client.get("/api/staff/parts", headers=STAFF).json()["parts"]
              if p["name"] == name]
    return part


def test_every_detail_can_be_edited_but_not_blanked(client, chat):
    part = part_for(client, "Horn 12V")
    path = f"/api/staff/parts/{part['id']}"
    new = {"name": "Loud Horn 12V", "brand": "Blaro", "category": "electrical", "unit": "set",
           "price_paise": 25000, "cost_paise": 18000, "min_stock": 6, "location": "Rack B2",
           "notes": "Order from Ravi", "vehicles": ["Activa 6G", "Shine 125"]}
    saved = client.patch(path, json=new, headers=STAFF).json()
    assert all(saved[k] == v for k, v in new.items() if k != "vehicles")
    detail = client.get(path, headers=STAFF).json()
    assert detail["vehicles"] == ["Activa 6G", "Shine 125"]
    assert "loud horn 12v" in [n["alias"] for n in detail["names"]]
    public = next(p for p in client.get("/api/parts").json()["parts"] if p["id"] == part["id"])
    assert not {"cost_paise", "notes", "location"} & set(public)
    for bad in ({"name": None}, {"price_paise": 0}, {"vehicles": ["Batmobile"]}, {"name": " "}):
        assert client.patch(path, json=bad, headers=STAFF).status_code == 422
    client.patch(path, headers=STAFF, json={
        "name": part["name"], "brand": part["brand"], "price_paise": part["price_paise"],
        "vehicles": [], "min_stock": 3, "unit": part["unit"], "category": part["category"]})


def test_stock_moves_need_a_reason_and_follow_sales(client, chat, order_of):
    chat.send("activa horn 2")
    [order] = order_of(chat)
    part = part_for(client, "Horn 12V")
    path = f"/api/staff/parts/{part['id']}"

    def move(reason, qty):
        return client.post(f"{path}/stock", json={"reason": reason, "qty": qty}, headers=STAFF)
    start = part["stock_qty"]
    assert move("delivery", 10).json()["stock_qty"] == start + 10
    assert move("damaged", 3).json()["stock_qty"] == start + 7
    assert move("lost", 9999).status_code == 409
    url = f"/api/staff/orders/{order['id']}"
    done = client.post(f"{url}/approve", json={"version": order["version"]}, headers=STAFF).json()
    assert part_for(client, "Horn 12V")["stock_qty"] == start + 5
    body = {"version": done["version"], "reason": "Customer changed their mind"}
    gone = client.post(f"{url}/cancel", json=body, headers=STAFF).json()
    assert gone["status"] == "cancelled"
    assert client.post(f"{url}/cancel", json=body, headers=STAFF).status_code == 409
    assert part_for(client, "Horn 12V")["stock_qty"] == start + 7
    history = client.get(path, headers=STAFF).json()["changes"][:4]
    assert [c["reason"] for c in history] == ["cancelled", "sold", "damaged", "delivery"]
    assert history[0]["order_no"] == order["order_no"]
    assert "cancelled" in chat.messages()[-1]["body"]
    listed = client.get("/api/staff/orders", params={"status": "rejected"}, headers=STAFF).json()
    assert listed["total"] == listed["counts"]["rejected"]
    assert order["id"] in [o["id"] for o in listed["orders"]]


def test_photos_are_cleaned(client):
    import io

    from PIL import Image
    part = part_for(client, "Horn 12V")
    path, public = f"/api/staff/parts/{part['id']}/photo", f"/api/parts/{part['id']}/photo"
    exif = Image.Exif()
    exif[0x010E] = "secret place"
    raw = io.BytesIO()
    Image.new("RGB", (1600, 1200), "red").save(raw, "JPEG", exif=exif)
    assert client.get(public).status_code == 404
    assert client.put(path, content=b"<svg onload=alert(1)>", headers=STAFF).status_code == 409
    assert client.put(path, content=b"0" * 4_200_000, headers=STAFF).status_code == 413
    assert client.put(path, content=raw.getvalue(), headers=STAFF).json()["image"]
    for small, width in ((False, 1000), (True, 160)):
        got = client.get(public, params={"small": small})
        picture = Image.open(io.BytesIO(got.content))
        assert (picture.format, picture.width) == ("WEBP", width) and not picture.getexif()
        assert "immutable" in got.headers["cache-control"]
    assert client.delete(path, headers=STAFF).json()["image"] is None
    assert client.get(public).status_code == 404


def test_archived_parts_leave_the_shop_but_can_come_back(client, chat):
    part = part_for(client, "Horn 12V")

    def bulk(**change):
        return client.post("/api/staff/parts/bulk", json={"ids": [part["id"]], **change},
                           headers=STAFF)
    assert bulk(active=False).json() == {"changed": 1}
    assert part["id"] not in [p["id"] for p in client.get("/api/parts").json()["parts"]]
    assert bulk(active=True, price_percent=10).status_code == 200
    now = part_for(client, "Horn 12V")
    assert now["active"] and now["price_paise"] == round(part["price_paise"] * 1.1 / 100) * 100
    client.patch(f"/api/staff/parts/{part['id']}", json={"price_paise": part["price_paise"]},
                 headers=STAFF)


def test_import_previews_first_and_saves_all_or_nothing(client):
    horn = part_for(client, "Horn 12V")

    def send(rows, save):
        return client.post("/api/staff/parts/import", json={"rows": rows, "save": save},
                           headers=STAFF).json()["rows"]
    row = {"name": "Horn 12V", "sku": horn["sku"], "category": horn["category"],
           "price_paise": horn["price_paise"], "stock_qty": horn["stock_qty"] + 1}
    new = {"name": "Phone Holder", "category": "body", "price_paise": 45000, "stock_qty": 5}
    bad = {**new, "name": "Ghost", "sku": "NOPE-1"}
    assert [r["kind"] for r in send([row, new, bad, new], True)] == [
        "changed", "new", "problem", "problem"]
    assert part_for(client, "Horn 12V")["stock_qty"] == horn["stock_qty"]
    assert [r["kind"] for r in send([row, new], False)] == ["changed", "new"]
    send([row, new], True)
    assert part_for(client, "Horn 12V")["stock_qty"] == horn["stock_qty"] + 1
    assert part_for(client, "Phone Holder")["stock_qty"] == 5
    assert [r["kind"] for r in send([row], False)] == ["same"]


def test_customers_and_their_orders(client, chat):
    chat.send("activa horn 1")
    first = client.get("/api/staff/customers", headers=STAFF).json()["customers"][0]
    assert first["orders"] == 1
    orders = client.get(f"/api/staff/customers/{first['id']}", headers=STAFF).json()["orders"]
    assert len(orders) == 1


def test_two_brands_with_one_name_can_be_told_apart(client, db):
    chat = Chat(client)
    asked = chat.send("engine oil 20w40 2")
    same = [o for o in asked["options"] if o.startswith("Engine Oil 20W40 1L")]
    assert len(set(same)) == 2
    chat.send(next(o for o in same if "Kestro" in o))
    sku = db.execute("""SELECT p.sku FROM order_lines l JOIN parts p ON p.id = l.part_id
                        JOIN orders o ON o.id = l.order_id ORDER BY o.order_no DESC LIMIT 1""")
    assert sku.fetchone()["sku"] == "OIL-20W40-K"
