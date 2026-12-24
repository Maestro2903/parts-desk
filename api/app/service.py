"""Receive a message once, process it once, and store the replies."""

import hashlib
import hmac
import logging
import threading
import time
from uuid import UUID, uuid4

from psycopg import Connection
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from . import media, offers, orders, photos
from .alerts import Watch
from .config import Settings
from .extract import Extractor, Usage, rule_extract
from .graph import GRAPH, Context
from .login import Login
from .matching import Embedder
from .pay import Razorpay
from .replies import order_confirmed, order_sent, say
from .ship import Dispatch
from .shop import PartError
from .text import normalise
from .till import Till
from .whatsapp import SendFailed, WhatsApp

log = logging.getLogger("parts_desk")
MAX_ATTEMPTS = 3
# Speech and photos are misread more often than typing, so staff always check them.
HEARD = {"voice": "From a voice note, so listen to it before you approve",
         "image": "From a photo, so look at it before you approve"}


# Only a message that is nothing but this cancels an order. Anything longer goes to staff.
CANCEL = {normalise(x) for x in (
    "cancel", "cancel order", "order cancel", "cancel it", "cancel my order", "cancel the order",
    "cancel this order", "please cancel", "cancel please", "cancel pannunga", "cancel pannu",
    "order cancel pannunga", "cancel karo", "cancel kar do", "order cancel karo", "ரத்து",
    "ரத்து செய்யுங்கள்", "கேன்சல்", "கேன்சல் பண்ணுங்க", "रद्द करो", "रद्द कर दो", "कैंसल", "कैंसिल",
    "कैंसल करो", "कैंसिल करो", "ऑर्डर कैंसल करो")}


def webhook_secret(settings: Settings) -> str:
    """Made from a secret the server already has, so there is one less key to look after."""
    if not settings.proxy_secret:
        return ""
    return hmac.new(settings.proxy_secret.encode(), b"razorpay webhook",
                    hashlib.sha256).hexdigest()[:32]


AT_ONCE = 6  # messages read at the same time; the pool in db.py has room for two connections each


class LimitReached(Exception):
    pass


class Desk:
    def __init__(self, pool: ConnectionPool, settings: Settings, extract: Extractor,
                 embed: Embedder | None = None, whatsapp: WhatsApp | None = None,
                 razorpay: Razorpay | None = None):
        self.pool, self.settings, self.extract, self.embed = pool, settings, extract, embed
        self.whatsapp = whatsapp or WhatsApp(settings)
        self.hear = media.Listener(settings) if settings.elevenlabs_api_key else None
        self.look = media.Looker(settings) if settings.anthropic_api_key else None
        self.sending = threading.Lock()
        # Reading a message holds a connection and can need a second one, so only some are read at
        # once. The rest wait here without a connection, and one customer can't take every place.
        self.room = threading.BoundedSemaphore(AT_ONCE)
        self.turns = [threading.Lock() for _ in range(64)]
        self.login = Login(pool, settings)
        self.till = Till(pool, settings, razorpay or Razorpay(
            settings.razorpay_key_id, settings.razorpay_key_secret, webhook_secret(settings)),
            self._tell)
        self.dispatch = Dispatch(pool, self.till.link, self._tell)
        self.watch = Watch(pool, settings, self.whatsapp.sandbox, also=self._tidy_up)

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
                # One at a time, so messages sent at once are all counted.
                conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))",
                             (str(customer["id"]),))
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
        with self.pool.connection() as conn:
            owner = conn.execute("SELECT customer_id FROM messages WHERE id = %s",
                                 (message_id,)).fetchone()["customer_id"]
        with self.turns[hash(owner) % len(self.turns)], self.room:
            self._process(message_id, owner)

    def _process(self, message_id, owner) -> None:
        try:
            with self.pool.connection() as conn:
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
                    result = self._for_a_person(conn, message, customer) or GRAPH.invoke(
                        {"message": message, "customer": customer},
                        context=Context(conn, self._extractor(conn), self.embed,
                                        lambda usage: self._record(message_id, usage)))
                else:
                    result = {"reply": say(problem, customer["language"])}
                order_id = result.get("order_id")
                if spoken and not problem:
                    if order_id and result.get("lines_read", True):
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

    def _tidy_up(self) -> None:
        self.till.sweep()
        if self.retry_unfinished():
            self.deliver()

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

    def _withdraw(self, conn: Connection, order_id, customer_id) -> bool:
        """Cancel for the customer. False if staff have to decide."""
        closed = self.till.close_for_customer(order_id)
        orders.lock(conn, order_id)
        if not closed or conn.execute("SELECT 1 FROM payments WHERE order_id = %s "
                                      "AND status = 'open'", (order_id,)).fetchone():
            conn.execute("UPDATE orders SET news = 'cancel_asked' WHERE id = %s", (order_id,))
            orders.log_event(conn, order_id, "customer", "cancel_asked")
            return False
        return orders.withdraw(conn, order_id, customer_id)["status"] == "cancelled"

    def _for_a_person(self, conn: Connection, message: dict, customer: dict) -> dict | None:
        """Handle a plain "cancel", and an answer to something staff wrote, without the agent."""
        if normalise(message["body"]) in CANCEL:
            open_orders = conn.execute("""
                SELECT id, order_no, status FROM orders WHERE customer_id = %s
                AND (status IN ('collecting', 'awaiting_approval') OR (status = 'confirmed'
                     AND payable AND handed_over_at IS NULL
                     AND approved_at > now() - interval '7 days'))""",
                (customer["id"],)).fetchall()
            # The one they were just asked about, if there is one.
            open_orders = ([x for x in open_orders if x["status"] == "collecting"]
                           or open_orders)
            if len(open_orders) == 1:  # with more than one, staff ask which
                order = open_orders[0]
                done = self._withdraw(conn, order["id"], customer["id"])
                conn.execute("UPDATE messages SET order_id = %s WHERE id = %s",
                             (order["id"], message["id"]))
                return {"reply": say("withdrawn" if done else "cancel_asked",
                                     customer["language"], no=order["order_no"]),
                        "order_id": order["id"], "lines_read": False}
        # Staff who take over now wait until this answer is in, or it waits for them.
        conn.execute("SELECT 1 FROM orders WHERE customer_id = %s AND status = 'collecting' "
                     "FOR UPDATE", (customer["id"],))
        answered = self._to_offer(conn, message, customer)
        if answered:
            return answered
        # Only the first message after staff wrote is an answer. Later ones are new requests.
        asked = conn.execute("""
            SELECT o.id, o.status FROM messages m JOIN orders o ON o.id = m.order_id
            WHERE m.customer_id = %(c)s AND m.status <> 'failed'
              AND (m.staff_id IS NOT NULL OR (m.kind = 'question' AND EXISTS (
                  SELECT 1 FROM order_events e
                  WHERE e.order_id = o.id AND e.action = 'taken_over')))
              AND m.created_at > now() - interval '3 days' AND m.seq < %(s)s
              AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.customer_id = %(c)s
                              AND x.direction = 'in' AND x.seq > m.seq AND x.seq < %(s)s)
            ORDER BY m.seq DESC LIMIT 1""",
            {"c": customer["id"], "s": message["seq"]}).fetchone()
        if not asked:
            return None
        conn.execute("UPDATE messages SET order_id = %s WHERE id = %s",
                     (asked["id"], message["id"]))
        conn.execute("UPDATE orders SET reply_waiting = true, "
                     "person_reasons = array_remove(person_reasons, %s) WHERE id = %s",
                     (orders.UNANSWERED, asked["id"]))
        if asked["status"] == "awaiting_approval":
            orders.flag(conn, asked["id"], f'Customer replied: "{message["body"][:200]}"')
        return {"reply": say("passed_on", customer["language"]), "order_id": asked["id"],
                "lines_read": False}

    def _to_offer(self, conn: Connection, message: dict, customer: dict) -> dict | None:
        """An answer to what staff offered when stock was short. None if it isn't one."""
        language, tap = customer["language"], offers.tapped(message["body"])
        if tap:
            answer, number = tap
            order = conn.execute("""
                SELECT o.id, o.order_no, f.id AS offer FROM orders o
                LEFT JOIN offers f ON f.order_id = o.id AND f.status = 'open'
                WHERE o.order_no = %s AND o.customer_id = %s
                  AND EXISTS (SELECT 1 FROM offers WHERE order_id = o.id)""",
                (number, customer["id"])).fetchone()
            if not order:
                return None
        else:
            # Typed words count only while the offer is the last thing they read.
            order = conn.execute("""
                SELECT o.id, o.order_no, f.id AS offer, f.options FROM (
                    SELECT order_id, kind, direction FROM messages
                    WHERE customer_id = %s AND seq < %s AND status <> 'failed'
                    ORDER BY seq DESC LIMIT 1) m
                JOIN orders o ON o.id = m.order_id
                JOIN offers f ON f.order_id = o.id AND f.status = 'open'
                WHERE m.kind = 'question' AND m.direction = 'out'""",
                (customer["id"], message["seq"])).fetchone()
            answer = order and offers.understood(message["body"], order["options"])
            if not answer:
                return None
        conn.execute("UPDATE messages SET order_id = %s WHERE id = %s",
                     (order["id"], message["id"]))
        reply, done = "offer_closed", False
        if order["offer"] and answer == "cancel":
            done = self._withdraw(conn, order["id"], customer["id"])
            reply = "withdrawn" if done else "cancel_asked"
        elif order["offer"]:
            done = offers.settle(conn, order["id"], answer, "customer")
            if done:
                conn.execute("UPDATE orders SET reply_waiting = true WHERE id = %s",
                             (order["id"],))
                reply = "offer_waiting"
        text = (order_sent(orders.get_order(conn, order["id"]), language)
                if done and answer == "yes" else say(reply, language, no=order["order_no"]))
        return {"reply": text, "order_id": order["id"], "lines_read": False}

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
              order_id=None, options=(), staff_id=None) -> None:
        if customer["channel"] == "shop":
            return  # They have no chat. Staff tell them.
        # The web chat reads replies from this table. WhatsApp replies wait to be delivered.
        status = "sent" if customer["channel"] == "web" else "queued"
        conn.execute("""
            INSERT INTO messages (channel, external_id, customer_id, order_id, direction, kind,
                                  body, options, status, staff_id)
            VALUES (%s, %s, %s, %s, 'out', %s, %s, %s, %s, %s)
            ON CONFLICT (channel, external_id) DO NOTHING""",
            (customer["channel"], external_id, customer["id"], order_id, kind, body,
             Jsonb(list(options)), status, staff_id))

    def _notify(self, conn: Connection, order: dict, kind: str, body: str) -> None:
        customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                (order["customer_id"],)).fetchone()
        self._send(conn, customer, f"{order['status']}:{order['id']}", kind, body, order["id"])

    def _tell(self, conn: Connection, order: dict, external_id: str, body: str) -> None:
        customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                (order["customer_id"],)).fetchone()
        self._send(conn, customer, external_id, "text", body, order["id"])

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

    def take_order(self, staff_id, request_id, who: dict, lines: list[dict]) -> dict:
        """An order someone gave on the phone or at the counter. Staff still approve it."""
        with self.pool.connection() as conn:
            conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                         (who["phone"] or str(request_id),))
            known = conn.execute("SELECT order_id FROM messages WHERE channel = 'shop' "
                                 "AND external_id = %s", (str(request_id),)).fetchone()
            if known:  # the same form sent twice
                return orders.get_order(conn, known["order_id"])
            customer_id = who["id"]
            if customer_id:
                known = conn.execute(f"SELECT {orders.PHONE} AS phone FROM customers c "  # noqa: S608
                                     "WHERE id = %s FOR UPDATE", (customer_id,)).fetchone()
                if not known:
                    raise orders.OrderError("That customer was not found.")
                if not known["phone"]:
                    if not who["phone"]:
                        raise orders.OrderError("Enter a phone number for this customer.")
                    conn.execute("UPDATE customers SET phone = %s WHERE id = %s",
                                 (who["phone"], customer_id))
            else:
                # A number typed into the web chat proves nothing, so it never matches here.
                # Otherwise a stranger could see this order by leaving someone else's number.
                old = who["phone"] and conn.execute("""
                    SELECT id FROM customers WHERE (channel = 'shop' AND phone = %s)
                       OR (channel = 'whatsapp' AND external_id = %s)
                    ORDER BY channel DESC, created_at LIMIT 1""",
                    (who["phone"], who["phone"].lstrip("+"))).fetchone()
                customer_id = old["id"] if old else conn.execute(
                    "INSERT INTO customers (channel, external_id, name, phone, is_fake) "
                    "VALUES ('shop', %s, %s, %s, false) RETURNING id",
                    (str(uuid4()), who["name"], who["phone"])).fetchone()["id"]
            parts = {p["id"]: p["name"] for p in conn.execute(
                "SELECT id::text, name FROM parts WHERE active AND id = ANY(%s::uuid[])",
                ([x["part_id"] for x in lines],))}
            if any(x["part_id"] not in parts for x in lines):
                raise orders.OrderError("One of the chosen parts is not in the catalogue.")
            said = "\n".join(f"{x['qty']} x {parts[x['part_id']]}" for x in lines)
            message = conn.execute("""
                INSERT INTO messages (channel, external_id, customer_id, direction, kind, body,
                                      status)
                VALUES ('shop', %s, %s, 'in', 'text', %s, 'done') RETURNING id""",
                (str(request_id), customer_id, said)).fetchone()["id"]
            order_id = orders.create_order(conn, customer_id, message, [
                {"raw_text": parts[x["part_id"]], "vehicle": None, "part_id": x["part_id"],
                 "qty": x["qty"], "method": "staff", "score": 1, "candidates": []}
                for x in lines], "awaiting_approval")
            orders.recheck(conn, order_id)
            orders.log_event(conn, order_id, f"staff:{staff_id}", "taken",
                             after=orders.snapshot(conn, order_id))
            return orders.get_order(conn, order_id)

    def approve(self, order_id, staff_id, version: int) -> dict:
        with self.pool.connection() as conn:
            order = orders.approve(conn, order_id, staff_id, version)
            link = self.till.link(order) if self.till.can_pay(conn) else None
            self._notify(conn, order, "confirmation",
                         order_confirmed(order, order["language"], link))
            return order

    def reject(self, order_id, staff_id, version: int, reason: str) -> dict:
        with self.pool.connection() as conn:
            order = orders.reject(conn, order_id, staff_id, version, reason)
            self._notify(conn, order, "text",
                         say("rejected", order["language"], no=order["order_no"]))
            return order

    def cancel(self, order_id, staff_id, version: int, reason: str) -> dict:
        def undo(conn: Connection) -> dict:
            order = orders.cancel(conn, order_id, staff_id, version, reason)
            self._notify(conn, order, "text",
                         say("cancelled", order["language"], no=order["order_no"]))
            return order
        return self.till.cancel(order_id, undo)

    def write(self, order_id, staff_id, message_id, text: str) -> dict:
        """A person writes to the customer about an order."""
        self.watch.active()
        with self.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
            self._may_write(order)
            if order["status"] == "collecting":
                # The agent's question and a person's would cross, so the person takes over.
                order = orders.take_over(conn, order_id, staff_id, order["version"])
            customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                    (order["customer_id"],)).fetchone()
            self._send(conn, customer, f"staff:{message_id}", "text", text, order["id"],
                       staff_id=staff_id)
            return order

    @staticmethod
    def _may_write(order: dict) -> None:
        if not order["can_write"]:
            raise orders.OrderError(orders.cannot_write(order))

    def ask_again(self, order_id) -> dict:
        """Repeat the question the customer hasn't answered."""
        with self.pool.connection() as conn:
            conn.execute("SELECT 1 FROM orders WHERE id = %s FOR UPDATE", (order_id,))
            order = orders.get_order(conn, order_id)
            offered = order["offer"] and order["offer"]["status"] == "open"
            asked = conn.execute("""
                SELECT body, options, staff_id,
                       created_at > now() - interval '5 minutes' AS just_now
                FROM messages WHERE order_id = %s AND direction = 'out' AND kind = 'question'
                ORDER BY seq DESC LIMIT 1""", (order_id,)).fetchone()
            if not (order["status"] == "collecting" or offered) or not asked:
                raise orders.OrderError("The customer has already answered.", "stale")
            self._may_write(order)
            if asked["just_now"]:
                raise orders.OrderError("They were asked less than 5 minutes ago. Wait a little.")
            customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                    (order["customer_id"],)).fetchone()
            self._send(conn, customer, f"again:{uuid4()}", "question", asked["body"], order["id"],
                       asked["options"], asked["staff_id"])
            return order

    def offer(self, order_id, staff_id, version: int, changes: list[dict], note: str) -> dict:
        """Ask the customer if what the shop has is okay."""
        self.watch.active()
        with self.pool.connection() as conn:
            if orders.lock(conn, order_id)["version"] != version:
                raise orders.OrderError(
                    "This order changed since you opened it. Check it again.", "stale")
            order = orders.get_order(conn, order_id)
            self._may_write(order)
            made = offers.send(conn, order, staff_id, changes, note)
            customer = conn.execute("SELECT * FROM customers WHERE id = %s",
                                    (order["customer_id"],)).fetchone()
            self._send(conn, customer, f"offer:{uuid4()}", "question", made["body"], order["id"],
                       made["options"], staff_id)
            return orders.get_order(conn, order_id)

    def answer_offer(self, order_id, staff_id, answer: str) -> dict:
        """Staff heard the answer on the phone, or stop asking."""
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            if answer == "stop":
                orders.close_offers(conn, order_id)
                conn.execute("UPDATE orders SET version = version + 1 WHERE id = %s", (order_id,))
                orders.log_event(conn, order_id, f"staff:{staff_id}", "offer_stopped")
            elif not offers.settle(conn, order_id, answer, f"staff:{staff_id}"):
                raise orders.OrderError("The customer has already answered.", "stale")
            return orders.get_order(conn, order_id)

    def withdraw(self, customer: dict, order_no: int) -> None:
        with self.room, self.pool.connection() as conn:
            row = conn.execute("SELECT id FROM orders WHERE order_no = %s AND customer_id = %s",
                               (order_no, customer["id"])).fetchone()
            if not row:
                raise orders.OrderError("Order not found.")
            done = self._withdraw(conn, row["id"], customer["id"])
            order = orders.get_order(conn, row["id"])
            # Asking again after the shop said no gets a reply too. A double tap gets only one.
            times = conn.execute("SELECT count(*) AS n FROM order_events WHERE order_id = %s "
                                 "AND action = 'cancel_asked'", (row["id"],)).fetchone()["n"]
            self._tell(conn, order, f"{'cancelled' if done else f'asked{times}'}:{order['id']}",
                       say("withdrawn" if done else "cancel_asked", order["language"],
                           no=order["order_no"]))

    def take_over(self, order_id, staff_id, version: int) -> dict:
        with self.pool.connection() as conn:
            return orders.take_over(conn, order_id, staff_id, version)

    def edit(self, order_id, staff_id, version: int, lines: list[dict]) -> dict:
        with self.pool.connection() as conn:
            return orders.edit(conn, order_id, staff_id, version, lines)
