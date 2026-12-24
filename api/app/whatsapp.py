"""Talk to WhatsApp through Meta's Cloud API: check, read and send messages."""

import hashlib
import hmac
import logging
from dataclasses import dataclass

import httpx

from .config import Settings
from .media import MAX_BYTES
from .replies import say

log = logging.getLogger("parts_desk")

# Message types that aren't typed, and how staff see them. Only the first two can be read.
UNREAD = {"audio": ("voice", "Voice note"), "image": ("image", "Photo"),
          "video": ("image", "Video"), "document": ("image", "File"),
          "sticker": ("image", "Sticker"), "location": ("image", "Location"),
          "contacts": ("image", "Contact")}


@dataclass
class Incoming:
    id: str
    sender: str
    name: str
    kind: str
    text: str
    media_id: str | None = None


@dataclass
class Undelivered:
    provider_id: str
    reason: str


class SendFailed(Exception):
    def __init__(self, reason: str, final: bool):
        super().__init__(reason)
        self.reason, self.final = reason, final


def signed_by_meta(body: bytes, signature: str, secret: str) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return bool(secret) and hmac.compare_digest(signature.encode(), expected.encode())


def _reason(error: dict) -> str:
    if error.get("code") == 131047:
        return "The customer last wrote over 24 hours ago, so WhatsApp blocked this reply."
    return f"WhatsApp error {error.get('code', '')}: {error.get('message') or error.get('title')}"


def read(payload: dict, phone_number_id: str | None) -> tuple[list[Incoming], list[Undelivered]]:
    """Pull out the messages for our number, and any replies that never arrived.

    The test number doesn't say which number it is, so None accepts them all.
    """
    messages, undelivered = [], []
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            number = value.get("metadata", {}).get("phone_number_id")
            if phone_number_id is not None and number != phone_number_id:
                continue
            names = {}
            for contact in value.get("contacts", []):
                name = contact.get("profile", {}).get("name", "")
                names |= {contact.get("wa_id"): name, contact.get("user_id"): name}
            for m in value.get("messages", []):
                # Customers can hide their number. Meta then sends an ID to reply to instead.
                sender = m.get("from") or m.get("from_user_id")
                found = _content(m)
                if sender and found:
                    name = names.get(sender) or names.get(m.get("from_user_id")) or sender
                    name = name.replace("\x00", "")[:80]
                    media = m.get(m["type"]) if m["type"] in ("audio", "image") else None
                    messages.append(Incoming(m["id"], sender, name, *found,
                                             (media or {}).get("id")))
            for status in value.get("statuses", []):
                if status.get("status") == "failed":
                    error = (status.get("errors") or [{}])[0]
                    undelivered.append(Undelivered(status["id"], _reason(error)))
    return messages, undelivered


def _content(m: dict) -> tuple[str, str] | None:
    kind = m.get("type")
    if kind == "text":
        text = m["text"]["body"]
    elif kind == "interactive":
        # The ID is the full part name. The visible title is cut short by WhatsApp's limits.
        picked = m["interactive"].get("list_reply") or m["interactive"].get("button_reply") or {}
        text = picked.get("id", "")
    elif kind == "image" and m["image"].get("caption", "").strip():
        return "image", m["image"]["caption"].replace("\x00", "").strip()[:1000]
    else:
        return UNREAD.get(kind)  # Reactions and system notices need no answer.
    text = text.replace("\x00", "").strip()[:1000]
    return ("text", text) if text else None


def compose(message: dict, language: str) -> dict:
    """Turn a stored reply into WhatsApp's format. A question becomes a list to tap."""
    options = message["options"]
    if not 1 <= len(options) <= 10:
        return {"type": "text", "text": {"body": message["body"][:4096], "preview_url": False}}
    return {"type": "interactive", "interactive": {
        "type": "list",
        "body": {"text": message["body"].split("\n1. ")[0][:4096]},
        "action": {"button": say("pick", language)[:20], "sections": [{
            "title": say("pick", language)[:24],
            "rows": [{"id": name[:200], "title": name.split(" - ")[0][:24],
                      "description": name[:72]} for name in options]}]}}}


class WhatsApp:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.missing = [name.upper() for name in ("whatsapp_token", "whatsapp_phone_number_id",
                                                  "whatsapp_app_secret", "whatsapp_verify_token")
                        if not getattr(settings, name)]
        self.sandbox = bool(self.missing and settings.whatsapp_sandbox_key
                            and settings.proxy_secret)
        self.ready = self.sandbox or not self.missing
        if self.sandbox:
            base = "https://waba-sandbox.360dialog.io/v1/"
            headers = {"D360-API-KEY": settings.whatsapp_sandbox_key}
            self.outbox = "messages"
        else:
            base = f"https://graph.facebook.com/{settings.whatsapp_api_version}/"
            headers = {"Authorization": f"Bearer {settings.whatsapp_token}"}
            self.outbox = f"{settings.whatsapp_phone_number_id}/messages"
        self.http = httpx.Client(base_url=base, headers=headers, timeout=10, transport=transport)

    def sandbox_word(self) -> str:
        """The test number doesn't sign what it sends, so its address holds a secret instead."""
        return hmac.new(self.settings.proxy_secret.encode(), b"whatsapp-sandbox",
                        hashlib.sha256).hexdigest()

    def _call(self, method: str, path: str, **sent) -> dict:
        try:
            answer = self.http.request(method, path, **sent)
        except httpx.HTTPError as error:
            raise SendFailed(f"Couldn't reach WhatsApp ({type(error).__name__}).", False) from error
        try:
            data = answer.json()
        except ValueError:
            data = {}
        if self.sandbox and answer.is_error:
            raise SendFailed({
                401: "The test number's key isn't right.",
                403: "The test number can only write to the phone that sent START.",
                429: "The test number's 25 replies are used up.",
            }.get(answer.status_code, f"The test number answered {answer.status_code}."),
                answer.status_code < 500)
        if answer.is_error or "error" in data:
            # Too many messages, or trouble on Meta's side, is worth another try.
            again = answer.status_code == 429 or answer.status_code >= 500
            raise SendFailed(_reason(data.get("error", {"code": answer.status_code})), not again)
        return data

    def send(self, to: str, message: dict, language: str) -> str:
        address = {"to": to} if to.isdigit() else {"recipient": to}
        # The test number isn't documented to take lists. The text has the same choices, numbered.
        content = compose({**message, "options": []} if self.sandbox else message, language)
        data = self._call("POST", self.outbox, json={
            "messaging_product": "whatsapp", "recipient_type": "individual", **address, **content})
        try:
            return data["messages"][0]["id"]
        except (KeyError, IndexError) as error:
            raise SendFailed("WhatsApp sent an answer we couldn't read.", True) from error

    def seen(self, message_id: str) -> None:
        """Show blue ticks and "typing". Nothing depends on it, so a failure is only logged."""
        if self.sandbox:
            return  # It would use up one of the 25 replies.
        try:
            self._call("POST", self.outbox, json={
                "messaging_product": "whatsapp", "status": "read", "message_id": message_id,
                "typing_indicator": {"type": "text"}})
        except SendFailed as error:
            log.warning("could not mark a message as read: %s", error)

    def fetch(self, media_id: str) -> bytes | None:
        """Download a voice note or photo. None if it is gone or too large."""
        if self.sandbox:
            return None  # The test number can't hand over files.
        details = self._call("GET", media_id)
        url = httpx.URL(details.get("url", ""))
        # Our access token goes with this request, so it may only go to Meta.
        if url.scheme != "https" or not url.host.endswith((".fbsbx.com", ".facebook.com")):
            return None
        if details.get("file_size", 0) > MAX_BYTES:
            return None
        try:
            answer = self.http.get(url)
            answer.raise_for_status()
        except httpx.HTTPError as error:
            raise SendFailed(f"Couldn't download it ({type(error).__name__}).", False) from error
        return answer.content if len(answer.content) <= MAX_BYTES else None

    def number(self) -> dict:
        if self.sandbox:
            self._call("GET", "configs/webhook")  # Checks the key without using up a reply.
            return {"number": "+55 11 4673 3492", "name": "360dialog"}
        data = self._call("GET", self.settings.whatsapp_phone_number_id,
                          params={"fields": "display_phone_number,verified_name"})
        return {"number": data.get("display_phone_number"), "name": data.get("verified_name")}
