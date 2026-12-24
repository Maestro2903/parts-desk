import json

import httpx
import pytest

from app.alerts import Watch
from tests.conftest import STAFF, Chat


class Ntfy:
    def __init__(self):
        self.sent, self.down = [], False

    def __call__(self, request):
        if self.down:
            return httpx.Response(500)
        self.sent.append(json.loads(request.content))
        return httpx.Response(200, json={})


@pytest.fixture
def ntfy(desk, db, monkeypatch):
    """A quiet shop with phone alerts on."""
    db.execute("UPDATE messages SET status = 'done' WHERE status = 'failed'")
    db.execute("UPDATE orders SET created_at = now() WHERE status = 'awaiting_approval'")
    db.execute("DELETE FROM model_calls")
    db.execute("DELETE FROM alerts")
    fake = Ntfy()
    monkeypatch.setattr(desk, "watch", Watch(desk.pool, desk.settings,
                                             transport=httpx.MockTransport(fake)))
    desk.watch.start_pushing()
    yield fake
    db.execute("DELETE FROM shop_settings")
    db.execute("DELETE FROM model_calls")


def now(client):
    return [a["title"] for a in client.get("/api/staff/alerts", headers=STAFF).json()["now"]]


def late(db):
    db.execute("""UPDATE orders SET created_at = now() - interval '31 minutes'
                  WHERE id = (SELECT id FROM orders ORDER BY order_no DESC LIMIT 1)""")


def test_a_late_order_is_pushed_once_and_ends_when_answered(client, db, ntfy):
    Chat(client).send("activa horn 1")
    assert now(client) == [] and ntfy.sent == []
    late(db)
    assert now(client) == now(client) == ["1 order is waiting"]
    [push] = ntfy.sent
    assert push["click"].endswith("/shop") and "Visitor" not in json.dumps(push)
    db.execute("UPDATE orders SET created_at = now()")
    state = client.get("/api/staff/alerts", headers=STAFF).json()
    assert state["now"] == [] and state["over"][0]["title"] == "1 order is waiting"


def test_another_late_order_is_pushed_again_but_not_within_the_hour(client, db, ntfy):
    for _ in range(2):
        Chat(client).send("activa horn 1")
        late(db)
        now(client)
    assert len(ntfy.sent) == 1
    db.execute("UPDATE alerts SET pushed_at = now() - interval '61 minutes'")
    now(client)
    now(client)
    assert [p["title"] for p in ntfy.sent] == ["1 order is waiting", "2 orders are waiting"]


def test_a_push_that_fails_is_tried_again(client, db, ntfy):
    Chat(client).send("activa horn 1")
    late(db)
    ntfy.down = True
    assert now(client) == ["1 order is waiting"]
    ntfy.down = False
    now(client)
    assert len(ntfy.sent) == 1


def test_broken_readers_failed_messages_and_limits_are_noticed(client, db, ntfy, desk,
                                                               monkeypatch):
    def tried(ok, purpose="hear"):
        db.execute("INSERT INTO model_calls (purpose, model, latency_ms, ok) "
                   "VALUES (%s, 'x', 1, %s)", (purpose, ok))
    tried(False)
    tried(False)
    assert now(client) == []
    tried(False)
    assert now(client) == ["Voice notes can't be read"]
    tried(True)
    assert now(client) == []
    monkeypatch.setattr(desk.settings, "media_per_day", 5)
    assert now(client) == ["Close to today's limit for voice notes and photos"]
    monkeypatch.setattr(desk.settings, "media_per_day", 100)
    Chat(client).send("hello")
    db.execute("UPDATE messages SET status = 'failed' WHERE seq = "
               "(SELECT max(seq) FROM messages WHERE direction = 'in')")
    assert now(client) == ["1 customer message not answered"]


def test_phone_setup(client, db, ntfy):
    first = client.post("/api/staff/alerts/phone", headers=STAFF).json()["topic"]
    assert first == client.post("/api/staff/alerts/phone", headers=STAFF).json()["topic"]
    assert len(first) > 30
    assert client.post("/api/staff/alerts/test", headers=STAFF).status_code == 200
    assert ntfy.sent[-1]["topic"] == first
    ntfy.down = True
    assert client.post("/api/staff/alerts/test", headers=STAFF).status_code == 503
    db.execute("DELETE FROM shop_settings")
    assert client.post("/api/staff/alerts/test", headers=STAFF).status_code == 409
