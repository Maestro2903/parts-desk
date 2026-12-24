"""Razorpay payment links. Only what Razorpay itself says counts as paid.

Another provider can replace this class if it has the same five methods.
"""

import hashlib
import hmac
import json
import re
from dataclasses import dataclass

import httpx


class PayError(Exception):
    """Safe to show to staff. `sure` means Razorpay said no, so nothing has happened there."""

    def __init__(self, message: str, sure: bool = False):
        super().__init__(message)
        self.sure = sure


class AlreadyPaid(PayError):
    pass


@dataclass
class Event:
    kind: str  # paid, closed, refunded, refund_failed
    link_id: str = ""
    payment_id: str = ""
    amount_paise: int = 0
    refund_id: str = ""


class Razorpay:
    def __init__(self, key_id: str, key_secret: str, webhook_secret: str,
                 transport: httpx.BaseTransport | None = None):
        self.webhook_secret = webhook_secret
        self.ready = bool(key_id and key_secret)
        self.test = key_id.startswith("rzp_test_")
        self.http = httpx.Client(base_url="https://api.razorpay.com/v1", timeout=12,
                                 auth=(key_id, key_secret), transport=transport)

    def _call(self, method: str, path: str, **sent) -> dict:
        try:
            answer = self.http.request(method, path, **sent)
        except httpx.HTTPError as error:
            raise PayError("Couldn't reach Razorpay. Try again in a minute.") from error
        try:
            data = answer.json()
        except ValueError:
            data = {}
        if answer.status_code == 401:
            raise PayError("Razorpay refused the keys. Check them in Bill setup.", True)
        if answer.is_error or not isinstance(data, dict):
            reason = (data.get("error") or {}).get("description") if isinstance(data, dict) else ""
            raise PayError(f"Razorpay said: {reason or f'error {answer.status_code}'}",
                           400 <= answer.status_code < 500 and answer.status_code not in (409, 429))
        return data

    def create(self, reference: str, amount_paise: int, description: str, back_to: str,
               expires: int) -> tuple[str, str]:
        made = self._call("POST", "/payment_links", json={
            "amount": amount_paise, "currency": "INR", "reference_id": reference,
            "description": description, "expire_by": expires, "reminder_enable": False,
            "notify": {"sms": False, "email": False}, "callback_url": back_to,
            "callback_method": "get"})
        return made["id"], made["short_url"]

    def look(self, link_id: str) -> Event | None:
        """How a link stands now, or None while nobody has paid it."""
        try:
            return self._link(self._call("GET", f"/payment_links/{link_id}"))
        except PayError as error:
            # Made with other keys, such as test ones before going live. It can't be used here.
            if error.sure and "not exist" in str(error):
                return Event("closed", link_id)
            raise

    def close(self, link_id: str) -> None:
        """Stop a link from being paid. Raises AlreadyPaid if it is too late."""
        try:
            self._call("POST", f"/payment_links/{link_id}/cancel")
        except PayError as error:
            now = self.look(link_id)
            if now and now.kind == "paid":
                raise AlreadyPaid("The customer has just paid.") from error
            if not now:
                raise

    def refund(self, payment_id: str, amount_paise: int, once: str) -> tuple[str, bool]:
        """Send the money back. `once` makes a repeat return the first refund, not a second."""
        made = self._call("POST", f"/payments/{payment_id}/refund",
                          json={"amount": amount_paise, "speed": "normal"},
                          headers={"X-Refund-Idempotency": once})
        if made.get("status") == "failed":
            raise PayError("Razorpay couldn't send the refund.", True)
        return made["id"], made.get("status") == "processed"

    @staticmethod
    def _link(link: dict, payment: dict | None = None) -> Event | None:
        if link.get("status") == "paid":
            paid = [p for p in link.get("payments") or [] if p.get("status") == "captured"]
            payment_id = (payment or {}).get("id") or (paid[0]["payment_id"] if paid else "")
            return Event("paid", link["id"], payment_id, int(link.get("amount_paid") or 0))
        if link.get("status") in ("cancelled", "expired"):
            return Event("closed", link["id"])
        return None

    def genuine(self, body: bytes, signature: str) -> bool:
        if not self.webhook_secret:
            return False
        wanted = hmac.new(self.webhook_secret.encode(), body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(wanted.encode(), signature.encode())

    def read(self, body: bytes) -> Event | None:
        """What a webhook means, or None if it isn't about anything here."""
        data = json.loads(body)
        inside = data.get("payload") or {}

        def entity(name: str) -> dict:
            return (inside.get(name) or {}).get("entity") or {}

        name = data.get("event", "")
        if name.startswith("payment_link."):
            return self._link(entity("payment_link"), entity("payment"))
        if name in ("refund.processed", "refund.failed"):
            refund = entity("refund")
            return Event("refunded" if name == "refund.processed" else "refund_failed",
                         payment_id=refund.get("payment_id", ""), refund_id=refund.get("id", ""),
                         amount_paise=int(refund.get("amount") or 0))
        return None


def upi_link(upi_id: str, name: str, amount_paise: int, note: str) -> str:
    """Opens the customer's UPI app. Nothing reports back, so staff confirm the money came."""
    from urllib.parse import quote
    return (f"upi://pay?pa={quote(upi_id, safe='@.-_')}&pn={quote(name)}"
            f"&am={amount_paise // 100}.{amount_paise % 100:02d}&cu=INR&tn={quote(note)}")


def is_upi_id(text: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,64}", text))
