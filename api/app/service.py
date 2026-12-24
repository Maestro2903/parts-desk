"""Receive a message once, process it once, and store the replies."""

import logging
import threading
import time
from uuid import UUID

from psycopg import Connection
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from . import media, orders, photos
from .alerts import Watch
from .config import Settings
from .extract import Extractor, Usage, rule_extract
from .graph import GRAPH, Context
from .matching import Embedder
from .replies import order_confirmed, say
from .shop import PartError
from .whatsapp import SendFailed, WhatsApp

log = logging.getLogger("parts_desk")
MAX_ATTEMPTS = 3
# Speech and photos are misread more often than typing, so staff always check them.
HEARD = {"voice": "From a voice note, so listen to it before you approve",
         "image": "From a photo, so look at it before you approve"}


class LimitReached(Exception):
    pass


class Desk:
    def __init__(self, pool: ConnectionPool, settings: Settings, extract: Extractor,
                 embed: Embedder | None = None, whatsapp: WhatsApp | None = None):
        self.pool, self.settings, self.extract, self.embed = pool, settings, extract, embed
        self.whatsapp = whatsapp or WhatsApp(settings)
        self.hear = media.Listener(settings) if settings.elevenlabs_api_key else None
        self.look = media.Looker(settings) if settings.anthropic_api_key else None
        self.sending = threading.Lock()
        self.watch = Watch(pool, settings, self.whatsapp.sandbox)

    # Receiving

    def customer(self, channel: str, external_id: str, name: str) -> dict:
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO customers (channel, external_id, name, is_fake) "
                "VALUES (%s, %s, %s, %s) "
                "ON CONFLICT (channel, external_id) DO NOTHING",
                (channel, external_id, name, channel == "web"))
            return conn.execute(
                "SELECT * FROM customers WHERE channel = %s AND external_id = %s",
                (channel, external_id)).fetchone()

    def receive(self, customer: dict, external_id: str, text: str, kind: str = "text",
                file: tuple[str, bytes] | None = None) -> UUID:
        message_id = self.save(customer, external_id, text, kind, file=file)
        self.process(message_id)
        return message_id

    def save(self, customer: dict, external_id: str, text: str, kind: str = "text",
             media_id: str | None = None, file: tuple[str, bytes] | None = None) -> UUID:
        """Save the message, or find the one already saved under this ID."""
        self.watch.active()
        with self.pool.connection() as conn:
            known = self._find(conn, customer, external_id)
            if not known:
                self._check_limits(conn, customer["id"])
                conn.execute("""
                    INSERT INTO messages (channel, external_id, customer_id, direction, kind,
                                          body, media_key, status)
                    VALUES (%s, %s, %s, 'in', %s, %s, %s, 'received')
                    ON CONFLICT (channel, external_id) DO NOTHING""",
                    (customer["channel"], external_id, customer["id"], kind, text, media_id))
                known = self._find(conn, customer, external_id)
                if known and file:
                    media.save(conn, known["id"], *file)
        if not known:
            raise ValueError("That message ID belongs to another customer.")
        return known["id"]

    @staticmethod
    def _find(conn: Connection, customer: dict, external_id: str) -> dict | None:
        return conn.execute(
            "SELECT id FROM messages WHERE channel = %s AND external_id = %s AND customer_id = %s",
            (customer["channel"], external_id, customer["id"])).fetchone()

    def _check_limits(self, conn: Connection, customer_id) -> None:
        used = conn.execute("""
            SELECT count(*) FILTER (WHERE customer_id = %(c)s
                                    AND created_at > now() - interval '1 minute') AS minute,
                   count(*) FILTER (WHERE customer_id = %(c)s) AS day, count(*) AS everyone
            FROM messages WHERE direction = 'in' AND created_at > now() - interval '1 day'""",
            {"c": customer_id}).fetchone()
        if used["minute"] >= self.settings.messages_per_minute:
            raise LimitReached("You're sending messages too quickly. Wait a minute and try again.")
        if (used["day"] >= self.settings.messages_per_day
                or used["everyone"] >= self.settings.all_messages_per_day):
            raise LimitReached("This demo has reached its message limit for today.")

    # Processing

    def process(self, message_id) -> None:
        """Handle one message in a single transaction, so a crash leaves nothing half done."""
        try:
            with self.pool.connection() as conn:
                owner = conn.execute("SELECT customer_id FROM messages WHERE id = %s",
                                     (message_id,)).fetchone()["customer_id"]
                # One message at a time per customer. A repeat waits here, then sees it is done.
                conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                             (str(owner),))
                message = conn.execute("SELECT * FROM messages WHERE id = %s",
                                       (message_id,)).fetchone()
                if message["status"] != "received":
                    return
                customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                        (owner,)).fetchone()
                spoken = message["kind"] != "text"
                problem = self._open(conn, message) if spoken else None
                if not problem:
                    result = GRAPH.invoke(
                        {"message": message, "customer": customer},
                        context=Context(conn, self._extractor(conn), self.embed,
                                        lambda usage: self._record(message_id, usage)))
                else:
                    result = {"reply": say(problem, customer["language"])}
                order_id = result.get("order_id")
                if spoken and not problem:
                    if order_id:
                        orders.flag(conn, order_id, HEARD[message["kind"]])
                    # The web chat shows this under the voice note or photo itself.
                    if customer["channel"] == "whatsapp":
                        read = say("understood", result.get("language", customer["language"]),
                                   text=message["body"][:300])
                        result["reply"] = f"{read}\n\n{result['reply']}"
                self._send(conn, customer, f"reply:{message_id}", result.get("reply_kind", "text"),
                           result["reply"], order_id, result.get("options", []))
                conn.execute("UPDATE messages SET status = 'done', attempts = attempts + 1, "
                             "error = NULL WHERE id = %s", (message_id,))
        except Exception as error:
            log.exception("message %s failed", message_id)
            with self.pool.connection() as conn:
                row = conn.execute("""
                    UPDATE messages SET attempts = attempts + 1, error = %s,
                        status = CASE WHEN attempts + 1 >= %s THEN 'failed' ELSE 'received' END
                    WHERE id = %s AND status = 'received' RETURNING status, channel, customer_id""",
                    (type(error).__name__, MAX_ATTEMPTS, message_id)).fetchone()
                # The web chat shows the failure itself. On WhatsApp, silence looks like an answer.
                if row and row["status"] == "failed" and row["channel"] == "whatsapp":
                    customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                            (row["customer_id"],)).fetchone()
                    self._send(conn, customer, f"reply:{message_id}", "text",
                               say("trouble", customer["language"]))
            raise

    def retry_unfinished(self) -> int:
        """Pick up messages left behind by a restart."""
        with self.pool.connection() as conn:
            rows = conn.execute("""SELECT id FROM messages WHERE status = 'received'
                                   AND direction = 'in' AND created_at < now() - interval '1 minute'
                                   ORDER BY seq LIMIT 50""").fetchall()
        for row in rows:
            try:
                self.process(row["id"])
            except Exception:  # already logged and counted on the message
                continue
        return len(rows)

    def _extractor(self, conn: Connection) -> Extractor:
        if self.extract is rule_extract:
            return self.extract
        calls = conn.execute("SELECT count(*) AS n FROM model_calls "
                             "WHERE created_at > now() - interval '1 day'").fetchone()["n"]
        return self.extract if calls < self.settings.model_calls_per_day else rule_extract

    def _open(self, conn: Connection, message: dict) -> str | None:
        """Turn a voice note or photo into the message's text. Returns the reply if it can't."""
        voice = message["kind"] == "voice"
        read, nothing = (self.hear, "not_heard") if voice else (self.look, "not_seen")
        used = conn.execute("SELECT count(*) AS n FROM model_calls WHERE purpose IN ('hear', "
                            "'look') AND created_at > now() - interval '1 day'").fetchone()["n"]
        if not read or used >= self.settings.media_per_day:
            return "text_only"
        file = media.load(conn, message["id"])
        if not file and message["media_key"]:
            data = self.whatsapp.fetch(message["media_key"])
            try:
                file = self.checked(message["kind"], data) if data else None
            except PartError:
                return nothing
            if file:
                media.save(conn, message["id"], *file)
                file = file[1], file[0]
        if not file:
            return "text_only"
        try:
            text, usage = read(*file)
        except media.ReadFailed as error:
            self._record(message["id"], error.usage, "hear" if voice else "look")
            raise
        self._record(message["id"], usage, "hear" if voice else "look")
        if not text:
            return nothing
        caption = "" if voice or message["body"] == "Photo" else message["body"] + "\n"
        message["body"] = (caption + text).replace("\x00", "")[:1000]
        conn.execute("UPDATE messages SET body = %s WHERE id = %s",
                     (message["body"], message["id"]))
        return None

    @staticmethod
    def checked(kind: str, data: bytes) -> tuple[str, bytes]:
        """The file's type and content, or a PartError saying what is wrong with it."""
        if len(data) > media.MAX_BYTES:
            raise PartError("That file is over 4 MB. Send a shorter or smaller one.")
        if kind == "image":
            return "image/webp", photos.from_customer(data)
        mime = media.audio_type(data)
        if not mime:
            raise PartError("That recording can't be opened. Try again or type it.")
        return mime, data

    def _record(self, message_id, usage: Usage, purpose: str = "extract") -> None:
        # Separate connection: a call that cost money is logged even if the message fails.
        with self.pool.connection() as conn:
            conn.execute("""
                INSERT INTO model_calls (message_id, purpose, model, tokens_in, tokens_out,
                                         cost_usd, latency_ms, ok)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                (message_id, purpose, usage.model, usage.tokens_in, usage.tokens_out,
                 usage.cost_usd, usage.latency_ms, usage.ok))

    # Replying

    @staticmethod
    def _send(conn: Connection, customer: dict, external_id: str, kind: str, body: str,
              order_id=None, options=()) -> None:
        # The web chat reads replies from this table. WhatsApp replies wait to be delivered.
        status = "sent" if customer["channel"] == "web" else "queued"
        conn.execute("""
            INSERT INTO messages (channel, external_id, customer_id, order_id, direction, kind,
                                  body, options, status)
            VALUES (%s, %s, %s, %s, 'out', %s, %s, %s, %s)""",
            (customer["channel"], external_id, customer["id"], order_id, kind, body,
             Jsonb(list(options)), status))

    def _notify(self, conn: Connection, order: dict, kind: str, body: str) -> None:
        customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                (order["customer_id"],)).fetchone()
        self._send(conn, customer, f"{order['status']}:{order['id']}", kind, body, order["id"])

    # WhatsApp

    def answer(self, message_ids: list) -> None:
        """Runs after Meta has its reply. Everything is already saved, so it can safely retry."""
        for wait in (0, 3, 15):
            time.sleep(wait)
            left = []
            for message_id in message_ids:
                try:
                    self.process(message_id)
                except Exception:  # already logged and counted on the message
                    left.append(message_id)
            message_ids = left
            if self.deliver() and not left:
                return

    def deliver(self) -> bool:
        """Send waiting WhatsApp replies in order. False if some should be tried again."""
        if not self.whatsapp.ready:
            return True
        held: list = []  # customers whose earlier reply is stuck, so later ones must wait
        with self.sending:
            while True:
                with self.pool.connection() as conn:
                    row = conn.execute("""
                        SELECT m.id, m.body, m.options, m.attempts, m.customer_id,
                               c.external_id AS sender, c.language
                        FROM messages m JOIN customers c ON c.id = m.customer_id
                        WHERE m.status = 'queued' AND m.channel = 'whatsapp'
                          AND NOT m.customer_id = ANY(%s)
                        ORDER BY m.seq LIMIT 1 FOR UPDATE OF m SKIP LOCKED""", (held,)).fetchone()
                    if not row:
                        return not held
                    try:
                        sent = self.whatsapp.send(row["sender"], row, row["language"])
                    except SendFailed as error:
                        final = error.final or row["attempts"] + 1 >= MAX_ATTEMPTS
                        log.warning("reply %s not sent: %s", row["id"], error)
                        conn.execute("UPDATE messages SET status = %s, attempts = attempts + 1, "
                                     "error = %s WHERE id = %s",
                                     ("failed" if final else "queued", error.reason, row["id"]))
                        if not final:
                            held.append(row["customer_id"])
                    else:
                        conn.execute("UPDATE messages SET status = 'sent', provider_id = %s, "
                                     "error = NULL WHERE id = %s", (sent, row["id"]))

    def not_delivered(self, provider_id: str, reason: str) -> None:
        with self.pool.connection() as conn:
            conn.execute("UPDATE messages SET status = 'failed', error = %s "
                         "WHERE provider_id = %s AND direction = 'out'", (reason, provider_id))

    # Staff

    def approve(self, order_id, staff_id, version: int) -> dict:
        with self.pool.connection() as conn:
            order = orders.approve(conn, order_id, staff_id, version)
            self._notify(conn, order, "confirmation", order_confirmed(order, order["language"]))
            return order

    def reject(self, order_id, staff_id, version: int, reason: str) -> dict:
        with self.pool.connection() as conn:
            order = orders.reject(conn, order_id, staff_id, version, reason)
            self._notify(conn, order, "text",
                         say("rejected", order["language"], no=order["order_no"]))
            return order

    def cancel(self, order_id, staff_id, version: int, reason: str) -> dict:
        with self.pool.connection() as conn:
            order = orders.cancel(conn, order_id, staff_id, version, reason)
            self._notify(conn, order, "text",
                         say("cancelled", order["language"], no=order["order_no"]))
            return order

    def edit(self, order_id, staff_id, version: int, lines: list[dict]) -> dict:
        with self.pool.connection() as conn:
            return orders.edit(conn, order_id, staff_id, version, lines)
