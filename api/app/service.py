"""Receive a message once, process it once, and store the replies."""

import logging
from uuid import UUID

from psycopg import Connection
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from . import orders
from .config import Settings
from .extract import Extractor, Usage, rule_extract
from .graph import GRAPH, Context
from .matching import Embedder
from .replies import order_confirmed, say

log = logging.getLogger("parts_desk")
MAX_ATTEMPTS = 3


class LimitReached(Exception):
    pass


class Desk:
    def __init__(self, pool: ConnectionPool, settings: Settings, extract: Extractor,
                 embed: Embedder | None = None):
        self.pool, self.settings, self.extract, self.embed = pool, settings, extract, embed

    # Receiving

    def customer(self, channel: str, external_id: str, name: str) -> dict:
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO customers (channel, external_id, name) VALUES (%s, %s, %s) "
                "ON CONFLICT (channel, external_id) DO NOTHING", (channel, external_id, name))
            return conn.execute(
                "SELECT * FROM customers WHERE channel = %s AND external_id = %s",
                (channel, external_id)).fetchone()

    def receive(self, customer: dict, external_id: str, text: str) -> UUID:
        """Save the message, or find the one already saved under this ID, then process it."""
        with self.pool.connection() as conn:
            known = self._find(conn, customer, external_id)
            if not known:
                self._check_limits(conn, customer["id"])
                conn.execute("""
                    INSERT INTO messages (channel, external_id, customer_id, direction, kind,
                                          body, status)
                    VALUES (%s, %s, %s, 'in', 'text', %s, 'received')
                    ON CONFLICT (channel, external_id) DO NOTHING""",
                    (customer["channel"], external_id, customer["id"], text))
                known = self._find(conn, customer, external_id)
        if not known:
            raise ValueError("That message ID belongs to another customer.")
        self.process(known["id"])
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
                result = GRAPH.invoke(
                    {"message": message, "customer": customer},
                    context=Context(conn, self._extractor(conn), self.embed,
                                    lambda usage: self._record(message_id, usage)))
                order_id = result.get("order_id")
                self._send(conn, customer, f"reply:{message_id}", result.get("reply_kind", "text"),
                           result["reply"], order_id, result.get("options", []))
                conn.execute("UPDATE messages SET status = 'done', attempts = attempts + 1, "
                             "error = NULL WHERE id = %s", (message_id,))
        except Exception as error:
            log.exception("message %s failed", message_id)
            with self.pool.connection() as conn:
                conn.execute("""
                    UPDATE messages SET attempts = attempts + 1, error = %s,
                        status = CASE WHEN attempts + 1 >= %s THEN 'failed' ELSE 'received' END
                    WHERE id = %s AND status = 'received'""",
                    (type(error).__name__, MAX_ATTEMPTS, message_id))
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

    def _record(self, message_id, usage: Usage) -> None:
        # Separate connection: a call that cost money is logged even if the message fails.
        with self.pool.connection() as conn:
            conn.execute("""
                INSERT INTO model_calls (message_id, purpose, model, tokens_in, tokens_out,
                                         cost_usd, latency_ms, ok)
                VALUES (%s, 'extract', %s, %s, %s, %s, %s, %s)""",
                (message_id, usage.model, usage.tokens_in, usage.tokens_out, usage.cost_usd,
                 usage.latency_ms, usage.ok))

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
