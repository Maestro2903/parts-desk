"""Voice notes and photos, with stand-ins for the services that read them."""

import io
import uuid

import httpx
import pytest
from PIL import Image

from app.extract import Usage
from app.media import Listener, ReadFailed, audio_type
from tests.conftest import STAFF, Chat, settings_for

OGG = b"OggS" + b"\x00" * 60


def photo() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (300, 200), "white").save(out, "JPEG")
    return out.getvalue()


@pytest.fixture
def says(desk):
    """Choose what the next voice note or photo is read as."""
    before = desk.hear, desk.look
    calls = []

    def set_to(text):
        def read(data, mime):
            calls.append(mime)
            if text is None:
                raise ReadFailed(Usage("fake", ok=False), "down")
            return text, Usage("fake")
        desk.hear = desk.look = read
        return calls
    yield set_to
    desk.hear, desk.look = before


def upload(chat, data=OGG, mime="audio/ogg", message_id=None):
    return chat.client.post(f"/api/chat/media/{message_id or uuid.uuid4()}", content=data,
                            headers=chat.headers | {"content-type": mime})


def order_of(client, chat):
    messages = chat.client.get("/api/chat/messages", headers=chat.headers).json()["messages"]
    order_id = next(m["order_id"] for m in reversed(messages) if m["order_id"])
    return client.get(f"/api/staff/orders/{order_id}", headers=STAFF).json()


@pytest.mark.parametrize("data,mime,kind,word", [
    (OGG, "audio/ogg", "voice", "listen"), (photo(), "image/jpeg", "image", "look")])
def test_media_becomes_an_order_that_staff_must_check(client, says, data, mime, kind, word):
    says("activa horn 1")
    chat = Chat(client)
    sent, reply = upload(chat, data, mime).json()["messages"]
    assert (sent["kind"], sent["body"], sent["media"]) == (kind, "activa horn 1", True)
    assert "not confirmed" in reply["body"]
    found = order_of(client, chat)
    order = found.get("order", found)
    assert order["needs_person"] and any(word in note for note in order["notes"])
    # Staff can open it, its sender can open it, and nobody else can.
    url = f"/api/chat/media/{sent['seq']}"
    assert client.get(f"/api/staff/media/{sent['seq']}", headers=STAFF).status_code == 200
    assert client.get(f"/api/staff/media/{sent['seq']}").status_code == 401
    assert client.get(url, headers=chat.headers).content[:4] in (b"OggS", b"RIFF")
    assert client.get(url, headers=Chat(client).headers).status_code == 404


def test_sending_the_same_voice_note_twice_makes_one_order(client, says, db):
    calls, chat, same = says("activa horn 2"), Chat(client), uuid.uuid4()
    upload(chat, message_id=same)
    again = upload(chat, message_id=same).json()
    assert len(calls) == 1 and len(again["orders"]) == 1


def test_a_voice_note_can_answer_the_question(client, says):
    chat = Chat(client)
    chat.send("activa horn")
    says("ரெண்டு")
    assert "x Horn 12V" in upload(chat).json()["messages"][-1]["body"]


def test_silence_and_bad_files_make_no_order(client, says):
    says("")
    chat = Chat(client)
    found = upload(chat).json()
    assert found["orders"] == {} and "couldn't hear" in found["messages"][-1]["body"]
    assert upload(chat, b"<html>", "audio/ogg").status_code == 409
    assert upload(chat, b"<html>", "image/png").status_code == 409
    assert upload(chat, OGG + b"0" * 5_000_000).status_code == 413


def test_when_the_reader_is_down_the_same_message_can_be_sent_again(client, says):
    says(None)
    chat, same = Chat(client), uuid.uuid4()
    assert upload(chat, message_id=same).status_code == 503
    says("activa horn 1")
    assert len(upload(chat, message_id=same).json()["orders"]) == 1


def test_without_a_key_the_customer_is_asked_to_type(client, desk):
    assert desk.hear is None  # the tests have no keys
    assert "type" in upload(Chat(client)).json()["messages"][-1]["body"]
    assert client.get("/api/ready").json()["voice"] is False


def test_the_daily_limit_stops_paid_reading(client, says, desk, monkeypatch):
    calls = says("activa horn 1")
    monkeypatch.setattr(desk.settings, "media_per_day", 0)
    assert "type" in upload(Chat(client)).json()["messages"][-1]["body"] and calls == []


def test_listener_sends_the_word_list_and_counts_the_cost():
    def answer(request):
        assert request.headers["xi-api-key"] == "k"
        assert b"scribe_v3" in request.content and b"Splendor" in request.content
        return httpx.Response(200, json={"text": " horn ", "audio_duration_secs": 36})
    listener = Listener(settings_for("", elevenlabs_api_key="k"), httpx.MockTransport(answer))
    text, usage = listener(OGG, "audio/ogg")
    assert text == "horn" and usage.ok and usage.cost_usd == pytest.approx(0.0025)
    down = Listener(settings_for(""), httpx.MockTransport(lambda _: httpx.Response(401)))
    with pytest.raises(ReadFailed, match="401"):
        down(OGG, "audio/ogg")


def test_audio_types_come_from_the_file():
    assert audio_type(b"\x1aE\xdf\xa3abc") == "audio/webm"
    assert audio_type(b"\x00\x00\x00\x20ftypM4A ") == "audio/mp4"
    assert audio_type(b"<script>") is None
