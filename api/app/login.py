"""Customers sign in to the web chat with their phone number and a code sent to it.

Twilio Verify makes, sends and checks the code. Without its keys this is a demo: the code is shown
on the screen, which proves nothing. So a demo sign-in always starts empty, and only a code that
really went to the phone opens the orders already made with that number.
"""

import hashlib
import hmac
import logging
import secrets
from uuid import UUID, uuid4

import httpx
from psycopg_pool import ConnectionPool

from .config import Settings
from .orders import OrderError
from .seed import refill

log = logging.getLogger("parts_desk")
SESSION_DAYS = 30
CODE_MINUTES = 10
TRIES = 5
WAIT_SECONDS = 30
PER_PHONE_HOUR = 5
WRONG = "That code isn't right. Check it and try again."
OLD = "That code has run out. Ask for a new one."


def key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


class Login:
    def __init__(self, pool: ConnectionPool, settings: Settings,
                 transport: httpx.BaseTransport | None = None):
        self.pool, self.settings = pool, settings
        account, token, service = (settings.twilio_account_sid, settings.twilio_auth_token,
                                   settings.twilio_verify_sid)
        self.real = bool(account and token and service)
        self.http = httpx.Client(base_url=f"https://verify.twilio.com/v2/Services/{service}/",
                                 auth=(account, token), timeout=15, transport=transport)

    def _hash(self, code_id: UUID, code: str) -> str:
        secret = self.settings.proxy_secret or self.settings.staff_api_token
        return hmac.new(secret.encode(), f"{code_id}:{code}".encode(), hashlib.sha256).hexdigest()

    def send(self, phone: str, name: str) -> dict:
        if not self.real and not self.settings.show_codes:
            raise OrderError("Signing in isn't set up yet. Call the shop to order.", "no_codes")
        if self.real and not phone.startswith("+91"):
            raise OrderError("Only Indian mobile numbers can sign in here.", "phone")
        code_id = uuid4()
        code = None if self.real else f"{secrets.randbelow(10**6):06d}"
        with self.pool.connection() as conn:
            # One at a time, so two taps can't both pass the limits.
            conn.execute("SELECT pg_advisory_xact_lock(hashtext('chat codes'))")
            conn.execute("DELETE FROM chat_codes WHERE created_at < now() - interval '1 day'")
            conn.execute("DELETE FROM chat_sessions WHERE expires_at < now()")
            sent = conn.execute("""
                SELECT count(*) AS day,
                       count(*) FILTER (WHERE phone = %(p)s
                                        AND created_at > now() - interval '1 hour') AS hour,
                       count(*) FILTER (WHERE phone = %(p)s AND created_at
                                        > now() - make_interval(secs => %(w)s)) AS just
                FROM chat_codes""", {"p": phone, "w": WAIT_SECONDS}).fetchone()
            if sent["just"]:
                raise OrderError("A code was just sent. Wait 30 seconds for another.", "wait")
            if sent["hour"] >= PER_PHONE_HOUR:
                raise OrderError("Too many codes were sent. Try again in an hour.", "wait")
            if sent["day"] >= self.settings.codes_per_day:
                raise OrderError("No more codes can be sent today. Call the shop to order.",
                                 "wait")
            conn.execute("INSERT INTO chat_codes (id, phone, name, code_hash) "
                         "VALUES (%s, %s, %s, %s)",
                         (code_id, phone, name, self._hash(code_id, code) if code else None))
        if self.real:
            try:
                self._twilio("Verifications", {"To": phone, "Channel": "sms"})
            except OrderError:
                # Nothing was sent, so they can try again at once.
                with self.pool.connection() as conn:
                    conn.execute("DELETE FROM chat_codes WHERE id = %s", (code_id,))
                raise
        return {"id": str(code_id), "phone": phone, "wait": WAIT_SECONDS, "shown_code": code}

    def check(self, code_id: UUID, code: str) -> str:
        """The key for a new session, or an error that says what to do."""
        with self.pool.connection() as conn:
            # Counted before looking, so guesses sent at once can't get extra tries.
            row = conn.execute("""
                UPDATE chat_codes SET tries = tries + 1
                WHERE id = %s AND NOT used AND tries < %s
                    AND created_at > now() - make_interval(mins => %s)
                RETURNING phone, name, code_hash""", (code_id, TRIES, CODE_MINUTES)).fetchone()
        # A code from before the switch to real ones counts for nothing.
        if not row or (row["code_hash"] is None) != self.real:
            raise OrderError(OLD, "code_old")
        if self.real:
            found = self._twilio("VerificationCheck", {"To": row["phone"], "Code": code})
            good = found.get("status") == "approved"
        else:
            good = hmac.compare_digest(row["code_hash"], self._hash(code_id, code))
        if not good:
            raise OrderError(WRONG, "code_wrong")
        key = secrets.token_urlsafe(24)
        with self.pool.connection() as conn:
            if not conn.execute("UPDATE chat_codes SET used = true WHERE id = %s AND NOT used "
                                "RETURNING id", (code_id,)).fetchone():
                raise OrderError(OLD, "code_old")
            if self.settings.sample_history:  # a real shop's stock never fills itself
                refill(conn)
            customer = self._customer(conn, row["phone"], row["name"])
            conn.execute("""
                INSERT INTO chat_sessions (key_hash, customer_id, verified, expires_at)
                VALUES (%s, %s, %s, now() + make_interval(days => %s))""",
                (key_hash(key), customer, self.real, SESSION_DAYS))
        return key

    def _customer(self, conn, phone: str, name: str):
        """The same customer again for a confirmed number. The shop's own name for them stays."""
        return conn.execute("""
            INSERT INTO customers (channel, external_id, name, phone, is_fake, phone_verified_at,
                                   verified_phone)
            VALUES ('web', %(id)s, %(name)s, %(phone)s, NOT %(real)s,
                    CASE WHEN %(real)s THEN now() END, CASE WHEN %(real)s THEN %(phone)s END)
            ON CONFLICT (phone) WHERE channel = 'web' AND phone_verified_at IS NOT NULL
            DO UPDATE SET phone_verified_at = now()
            RETURNING id""",
            {"id": str(uuid4()), "name": name, "phone": phone, "real": self.real}).fetchone()["id"]

    def who(self, key: str) -> dict | None:
        with self.pool.connection() as conn:
            return conn.execute("""
                SELECT c.* FROM chat_sessions s JOIN customers c ON c.id = s.customer_id
                WHERE s.key_hash = %s AND s.expires_at > now() AND (s.verified OR NOT %s)""",
                (key_hash(key), self.real)).fetchone()

    def end(self, key: str) -> None:
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM chat_sessions WHERE key_hash = %s", (key_hash(key),))

    def _twilio(self, path: str, data: dict) -> dict:
        try:
            answer = self.http.post(path, data=data)
        except httpx.HTTPError as error:
            log.warning("twilio: %s", type(error).__name__)
            raise OrderError("The code couldn't be sent or checked. Try again.", "sms") from error
        if answer.status_code == 404 and path == "VerificationCheck":
            raise OrderError(OLD, "code_old")
        if answer.status_code == 429:
            raise OrderError("Too many tries for this number. Try again in 10 minutes.", "wait")
        if answer.is_error:
            # Twilio's text can hold the number, so only its error number is logged.
            try:
                reason = answer.json().get("code")
            except ValueError:
                reason = None
            log.warning("twilio %s: %s %s", path, answer.status_code, reason)
            raise OrderError("The code couldn't be sent or checked. Check the number and try "
                             "again, or call the shop.", "sms")
        return answer.json()
