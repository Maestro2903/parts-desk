import os
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.extract import rule_extract
from app.main import create_app

ADMIN_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://parts:parts@localhost:5433/parts")
STAFF = {"Authorization": "Bearer test-staff"}


@pytest.fixture(scope="session")
def database_url():
    """A throwaway database, so tests never touch local data."""
    name = f"parts_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    yield ADMIN_URL.rsplit("/", 1)[0] + f"/{name}"
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE "{name}" WITH (FORCE)')


def settings_for(url, **extra):
    return Settings(_env_file=None, database_url=url, staff_api_token="test-staff",
                    sample_history=False,
                    **{"messages_per_minute": 1000, "messages_per_day": 1000,
                       "sessions_per_hour_per_ip": 1000, "codes_per_day": 100000,
                       "wrong_passwords_per_ip": 1000, "all_messages_per_day": 100000, **extra})


@pytest.fixture(scope="session")
def client(database_url):
    with TestClient(create_app(settings_for(database_url), extract=rule_extract)) as c:
        yield c


@pytest.fixture
def desk(client):
    return client.app.state.desk


@pytest.fixture
def db(client):
    with client.app.state.desk.pool.connection() as conn:
        conn.autocommit = True
        yield conn
        conn.autocommit = False


@pytest.fixture(autouse=True)
def nothing_kept(db):
    """Parts offered in one test are not kept from the next."""
    db.execute("UPDATE offers SET held_until = NULL")


def sign_in(client, phone, name="Test"):
    code = client.post("/api/chat/code", json={"phone": phone, "name": name})
    assert code.status_code == 201, code.text
    r = client.post("/api/chat/session", json={"id": code.json()["id"],
                                               "code": code.json()["shown_code"]})
    assert r.status_code == 201, r.text
    return {"X-Chat-Session": r.json()["session"]}


class Chat:
    def __init__(self, client):
        self.client = client
        self.phone = f"9{uuid.uuid4().int % 10**9:09d}"
        self.headers = sign_in(client, self.phone, "Test")

    def send(self, text, message_id=None):
        message_id = message_id or str(uuid.uuid4())
        r = self.client.post("/api/chat/messages", json={"id": message_id, "text": text},
                             headers=self.headers)
        assert r.status_code == 200, r.text
        return r.json()["messages"][-1]

    def messages(self):
        return self.client.get("/api/chat/messages", headers=self.headers).json()["messages"]


@pytest.fixture
def chat(client):
    return Chat(client)


@pytest.fixture
def order_of(db, client):
    def find(chat):
        import hashlib

        key = hashlib.sha256(chat.headers["X-Chat-Session"].encode()).hexdigest()
        from app.orders import get_order

        return [get_order(db, r["id"]) for r in db.execute(
            "SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id "
            "JOIN chat_sessions s ON s.customer_id = c.id "
            "WHERE s.key_hash = %s ORDER BY o.order_no", (key,)).fetchall()]
    return find
