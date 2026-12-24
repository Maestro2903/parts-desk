import hashlib
import hmac
import json
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.extract import Usage, rule_extract
from app.main import create_app
from app.whatsapp import WhatsApp
from tests.conftest import STAFF, settings_for

KEYS = {"whatsapp_token": "token", "whatsapp_phone_number_id": "111",
        "whatsapp_app_secret": "secret", "whatsapp_verify_token": "hello"}


class Meta:
    """A stand-in for Meta's server. It never leaves this process."""

    def __init__(self):
        self.sent, self.fail, self.downloads = [], [], []
        self.media_host = "lookaside.fbsbx.com"

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer token"
        if request.url.path.endswith("/voice1"):
            return httpx.Response(200, json={"url": f"https://{self.media_host}/file"})
        if request.url.path == "/file":
            self.downloads.append(str(request.url))
            return httpx.Response(200, content=b"OggS" + b"0" * 60)
        if request.method == "GET":
            return httpx.Response(200, json={"display_phone_number": "+91 1", "verified_name": "S"})
        body = json.loads(request.content)
        if body.get("status") == "read":
            return httpx.Response(200, json={"success": True})
        if self.fail:
            status, code = self.fail.pop(0)
            return httpx.Response(status, json={"error": {"code": code, "message": "no"}})
        self.sent.append(body)
        return httpx.Response(200, json={"messages": [{"id": f"wamid.{uuid.uuid4()}"}]})


@pytest.fixture(scope="module")
def shop(database_url):
    with TestClient(create_app(settings_for(database_url, **KEYS), extract=rule_extract)) as c:
        yield c


@pytest.fixture
def meta(shop, monkeypatch):
    fake, desk = Meta(), shop.app.state.desk
    desk.whatsapp = WhatsApp(desk.settings, httpx.MockTransport(fake))
    monkeypatch.setattr("app.service.time.sleep", lambda _: None)
    with desk.pool.connection() as conn:
        conn.execute("UPDATE parts SET stock_qty = 50")
    return fake


class Phone:
    def __init__(self, shop, number=None):
        self.shop = shop
        self.number = number or str(uuid.uuid4().int)[:12]

    def post(self, value, secret="secret"):
        body = json.dumps({"object": "whatsapp_business_account", "entry": [{"changes": [
            {"field": "messages", "value": {"metadata": {"phone_number_id": "111"}, **value}}]}]})
        sign = hmac.new(secret.encode(), body.encode(), hashlib.sha256).hexdigest()
        return self.shop.post("/api/whatsapp", content=body,
                              headers={"X-Hub-Signature-256": f"sha256={sign}"})

    def send(self, text=None, message_id=None, **message):
        message = message or {"type": "text", "text": {"body": text}}
        sender = "from" if self.number.isdigit() else "from_user_id"
        r = self.post({"contacts": [{"profile": {"name": "Kumar"}, "wa_id": self.number}],
                       "messages": [{sender: self.number, "id": message_id or str(uuid.uuid4()),
                                     **message}]})
        assert r.status_code == 200, r.text

    def orders(self):
        with self.shop.app.state.desk.pool.connection() as conn:
            return conn.execute("""SELECT o.id::text, o.status, o.version FROM orders o
                JOIN customers c ON c.id = o.customer_id WHERE c.external_id = %s""",
                (self.number,)).fetchall()

    def approve(self):
        [order] = self.orders()
        r = self.shop.post(f"/api/staff/orders/{order['id']}/approve", headers=STAFF,
                           json={"version": order["version"]})
        assert r.status_code == 200, r.text
        return self.shop.get(f"/api/staff/orders/{order['id']}", headers=STAFF).json()


def test_meta_can_confirm_the_address(shop):
    def ask(token):
        return shop.get("/api/whatsapp", params={
            "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "1158"})
    assert ask("hello").text == "1158"
    assert ask("wrong").status_code == 403


def test_off_until_the_keys_are_set(client):
    assert client.get("/api/whatsapp", params={"hub.mode": "subscribe"}).status_code == 403
    assert client.post("/api/whatsapp", content="{}").status_code == 401
    state = client.get("/api/staff/whatsapp", headers=STAFF).json()
    assert len(state["missing"]) == 4 and "WHATSAPP_TOKEN" in state["missing"]


def test_only_events_signed_by_meta_count(shop, meta):
    phone = Phone(shop)
    value = {"messages": [{"from": phone.number, "id": "x", "type": "text",
                           "text": {"body": "activa horn 1"}}]}
    assert phone.post(value, secret="guess").status_code == 401
    assert phone.orders() == [] and meta.sent == []


def test_order_from_message_to_confirmation(shop, meta):
    phone = Phone(shop)
    phone.send("activa air filter 2")
    [reply] = meta.sent
    assert reply["to"] == phone.number and reply["type"] == "text"
    assert "not confirmed" in reply["text"]["body"]
    phone.approve()
    assert len(meta.sent) == 2 and "is confirmed" in meta.sent[1]["text"]["body"]


def test_the_same_event_twice_makes_one_order_and_one_reply(shop, meta):
    phone = Phone(shop)
    for _ in range(3):
        phone.send("activa air filter 2", message_id=f"wamid.{phone.number}")
    assert len(phone.orders()) == 1 and len(meta.sent) == 1


def test_a_question_is_a_list_and_a_tap_answers_it(shop, meta):
    phone = Phone(shop)
    phone.send("Jupiter side mirror 2")
    asked = meta.sent[0]["interactive"]
    rows = asked["action"]["sections"][0]["rows"]
    assert asked["type"] == "list" and len(rows) >= 2
    assert all(len(r["title"]) <= 24 and len(r["description"]) <= 72 for r in rows)
    phone.send(type="interactive", interactive={
        "type": "list_reply", "list_reply": {"id": rows[0]["id"], "title": rows[0]["title"]}})
    assert [o["status"] for o in phone.orders()] == ["awaiting_approval"]


def test_without_speech_reading_a_voice_note_gets_a_plain_answer(shop, meta):
    phone = Phone(shop)
    phone.send(type="audio", audio={"id": "1"})
    phone.send(type="reaction", reaction={"emoji": "👍"})
    assert len(meta.sent) == 1 and "Please type" in meta.sent[0]["text"]["body"]
    assert phone.orders() == []


def test_a_voice_note_is_downloaded_read_and_quoted_back(shop, meta, monkeypatch):
    monkeypatch.setattr(shop.app.state.desk, "hear", lambda data, mime: (
        "Jupiter side mirror 2", Usage("fake")))
    phone = Phone(shop)
    phone.send(type="audio", audio={"id": "voice1"})
    question = meta.sent[0]["interactive"]["body"]["text"]
    assert 'I read this as: "Jupiter side mirror 2"' in question and "Which one" in question
    [order] = phone.orders()
    assert order["status"] == "collecting"


def test_our_token_never_goes_to_another_site(shop, meta, monkeypatch):
    monkeypatch.setattr(shop.app.state.desk, "hear", lambda data, mime: ("horn", Usage("fake")))
    meta.media_host = "evil.example"
    Phone(shop).send(type="audio", audio={"id": "voice1"})
    assert meta.downloads == [] and "Please type" in meta.sent[0]["text"]["body"]


def test_a_hidden_number_is_answered_by_its_id(shop, meta):
    Phone(shop, f"IN.{uuid.uuid4().hex}").send("activa horn 1")
    assert "to" not in meta.sent[0] and meta.sent[0]["recipient"].startswith("IN.")


def test_a_short_outage_is_retried_in_order(shop, meta):
    meta.fail = [(503, 2)]
    phone = Phone(shop)
    phone.send("activa horn 1")
    assert len(meta.sent) == 1


def test_staff_see_a_reply_that_whatsapp_refused(shop, meta):
    phone = Phone(shop)
    phone.send("activa horn 1")
    meta.fail = [(400, 131047)]
    seen = phone.approve()
    assert seen["order"]["status"] == "confirmed"
    assert "24 hours" in seen["messages"][-1]["problem"]
    assert seen["messages"][-1]["status"] == "failed"


def test_a_late_failure_notice_reaches_staff(shop, meta):
    phone = Phone(shop)
    phone.send("activa horn 1")
    with shop.app.state.desk.pool.connection() as conn:
        sent = conn.execute("SELECT provider_id FROM messages m JOIN customers c "
                            "ON c.id = m.customer_id WHERE c.external_id = %s "
                            "AND direction = 'out'", (phone.number,)).fetchone()
    phone.post({"statuses": [{"id": sent["provider_id"], "status": "failed",
                              "errors": [{"code": 131026, "title": "Undeliverable"}]}]})
    assert "Undeliverable" in phone.approve()["messages"][1]["problem"]


def test_a_message_that_cannot_be_read_still_gets_an_answer(shop, meta, monkeypatch):
    def crash(_):
        raise RuntimeError("boom")
    monkeypatch.setattr(shop.app.state.desk, "extract", crash)
    Phone(shop).send("activa horn 1")
    assert len(meta.sent) == 1 and "send it again" in meta.sent[0]["text"]["body"]


def test_connection_check_names_the_number(shop, meta):
    state = shop.get("/api/staff/whatsapp", headers=STAFF).json()
    assert state["missing"] == [] and state["number"] == "+91 1" and state["problem"] is None


class TestNumber:
    """A stand-in for 360dialog, which sends no signature and allows 25 replies."""
    __test__ = False

    def __init__(self):
        self.sent, self.status = [], 201

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["d360-api-key"] == "key"
        assert request.url.host == "waba-sandbox.360dialog.io"
        if request.method == "GET":
            return httpx.Response(200, json={"url": "x"})
        self.sent.append(json.loads(request.content))
        return httpx.Response(self.status, json={"messages": [{"id": str(uuid.uuid4())}]})


@pytest.fixture
def sandbox(database_url, monkeypatch):
    monkeypatch.setattr("app.service.time.sleep", lambda _: None)
    settings = settings_for(database_url, whatsapp_sandbox_key="key", proxy_secret="p")
    with TestClient(create_app(settings, extract=rule_extract),
                    headers={"x-proxy-secret": "p"}) as c:
        fake, desk = TestNumber(), c.app.state.desk
        desk.whatsapp = WhatsApp(settings, httpx.MockTransport(fake))
        with desk.pool.connection() as conn:
            conn.execute("UPDATE parts SET stock_qty = 50")

        def send(text, word=None):
            return c.post(f"/api/whatsapp/sandbox/{word or desk.whatsapp.sandbox_word()}", json={
                "entry": [{"changes": [{"field": "messages", "value": {
                    "contacts": [{"profile": {"name": "Me"}, "wa_id": "910000000001"}],
                    "messages": [{"from": "910000000001", "id": str(uuid.uuid4()),
                                  "type": "text", "text": {"body": text}}]}}]}]})
        yield c, fake, send


def test_the_test_number_takes_an_order_with_a_question(sandbox):
    client, fake, send = sandbox
    assert send("Jupiter side mirror 2").status_code == 200
    [asked] = fake.sent
    assert asked["type"] == "text" and "\n1. " in asked["text"]["body"]
    send("1")
    assert len(fake.sent) == 2 and "not confirmed" in fake.sent[1]["text"]["body"]
    state = client.get("/api/staff/whatsapp", headers=STAFF).json()
    assert state["sandbox"] and state["problem"] is None and state["number"]


def test_the_test_number_needs_its_secret_address(sandbox, shop):
    _, fake, send = sandbox
    assert send("activa horn 1", "guess").status_code == 404 and fake.sent == []
    # With Meta's own keys in place the test address is closed.
    word = shop.app.state.desk.whatsapp.sandbox_word()
    assert shop.post(f"/api/whatsapp/sandbox/{word}", json={}).status_code == 404


def test_using_up_the_test_replies_is_not_retried(sandbox):
    client, fake, send = sandbox
    fake.status = 429
    send("activa horn 1")
    assert len(fake.sent) == 1
    with client.app.state.desk.pool.connection() as conn:
        last = conn.execute("SELECT status, error FROM messages WHERE channel = 'whatsapp' "
                            "ORDER BY seq DESC LIMIT 1").fetchone()
    assert last["status"] == "failed" and "used up" in last["error"]
