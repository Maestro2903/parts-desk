"""Notice problems, show them to staff, and push them to a phone through ntfy.sh.

A push is readable by anyone who knows the topic name, so it never holds a customer's name, number
or message.
"""

import logging
import secrets
import threading
import time
from collections.abc import Callable
from datetime import datetime, timedelta

import httpx
from psycopg import Connection
from psycopg_pool import ConnectionPool

from . import transit
from .config import Settings
from .orders import SHORT

log = logging.getLogger("parts_desk")
EVERY_SECONDS = 300
# With no new messages for this long, checks stop so the free database can sleep.
QUIET_SECONDS = 2 * 3600
READERS = {
    "extract": ("Messages are being read without AI",
                "The last 3 tries failed, so a simpler reader is used. Check every line of new "
                "orders."),
    "hear": ("Voice notes can't be read", "The last 3 tries failed. Check the ElevenLabs key and "
                                          "plan."),
    "look": ("Photos can't be read", "The last 3 tries failed. Check the Anthropic key."),
}


# The order's news, what to say about it, and what to do.
NEWS = [
    ("cancelled", "cancelled an order", "Any stock it held is back on the shelf count."),
    ("cancel_asked", "asked to cancel", "They have paid, been billed or have the parts, so you "
                                        "decide."),
    ("says_paid", "said they paid by UPI", "Check your UPI app, then mark the order as paid."),
    ("paid_late", "paid for a cancelled order", "Open the order to send the money back."),
    ("paid_twice", "paid twice", "Open the order to send one payment back."),
]


class PushFailed(Exception):
    pass


def find(conn: Connection, settings: Settings, sandbox: bool = False) -> list[dict]:
    """Everything that is wrong right now."""
    found = []

    def add(kind: str, title: str, detail: str, link: str = "/shop", mark: int = 0) -> None:
        found.append({"kind": kind, "title": title, "detail": detail, "link": link, "mark": mark})

    late = conn.execute("""
        SELECT count(*) AS n, max(order_no) AS newest, min(order_no) AS oldest FROM orders
        WHERE status = 'awaiting_approval'
          AND NOT EXISTS (SELECT 1 FROM offers f WHERE f.order_id = orders.id
                          AND f.status IN ('open', 'waiting'))
          AND created_at < now() - make_interval(mins => %s)""",
        (settings.alert_order_minutes,)).fetchone()
    if late["n"]:
        add("waiting", f"{late['n']} {'order is' if late['n'] == 1 else 'orders are'} waiting",
            f"Not answered for over {settings.alert_order_minutes} minutes. "
            f"The oldest is order {late['oldest']}.", mark=late["newest"])

    silent = conn.execute("""
        SELECT count(*) AS n, max(o.order_no) AS newest,
               (array_agg(o.id::text ORDER BY o.order_no DESC))[1] AS id
        FROM orders o WHERE (o.status = 'collecting' OR EXISTS (
            SELECT 1 FROM offers f WHERE f.order_id = o.id AND f.status = 'open'))
          AND o.created_at > now() - interval '2 days' AND NOT EXISTS (
            SELECT 1 FROM messages m WHERE m.order_id = o.id
            AND m.created_at > now() - make_interval(mins => %s))""",
        (settings.alert_order_minutes,)).fetchone()
    if silent["n"]:
        one = silent["n"] == 1
        add("silent", f"{silent['n']} {'customer has' if one else 'customers have'} not answered",
            "They were asked about their order over "
            f"{settings.alert_order_minutes} minutes ago. Ask again or call them.",
            f"/shop?order={silent['id']}", silent["newest"])
    back = conn.execute(f"""
        SELECT count(*) AS n, max(o.order_no) AS newest,
               (array_agg(o.id::text ORDER BY o.order_no DESC))[1] AS id
        FROM orders o JOIN offers f ON f.order_id = o.id AND f.status = 'waiting'
        WHERE o.status = 'awaiting_approval' AND NOT {SHORT}""").fetchone()  # noqa: S608
    if back["n"]:
        add("restocked", "Stock is back for "
            f"{'an order' if back['n'] == 1 else str(back['n']) + ' orders'} that waited",
            "The customer chose to wait. You can approve it now." if back["n"] == 1
            else "The customers chose to wait. You can approve them now.",
            f"/shop?order={back['id']}", back["newest"])
    replied = conn.execute("""
        SELECT count(*) AS n, max(m.seq) AS newest,
               (array_agg(o.id::text ORDER BY m.seq DESC))[1] AS id
        FROM orders o CROSS JOIN LATERAL (
            SELECT max(seq) AS seq FROM messages WHERE order_id = o.id AND direction = 'in') m
        WHERE o.reply_waiting""").fetchone()
    if replied["n"]:
        add("replied", f"{replied['n']} {'customer' if replied['n'] == 1 else 'customers'} "
            "replied to you", "Open the order to read it.", f"/shop?order={replied['id']}",
            replied["newest"])

    for news, title, detail in NEWS:
        row = conn.execute("""
            SELECT count(*) AS n, max(order_no) AS newest,
                   (array_agg(id::text ORDER BY updated_at DESC))[1] AS id
            FROM orders WHERE news = %s""", (news,)).fetchone()
        if row["n"]:
            count = "A customer" if row["n"] == 1 else f"{row['n']} customers"
            add(news, f"{count} {title}", detail, f"/shop?order={row['id']}", row["newest"])
    for parcel in conn.execute("""
            SELECT s.order_id::text AS id, o.order_no, s.eway_no, s.eway_at, s.distance_km,
                   s.sent_at < now() - interval '7 days' AS late
            FROM shipments s JOIN orders o ON o.id = s.order_id
            WHERE o.status = 'confirmed' AND s.sent_at IS NOT NULL AND s.delivered_at IS NULL
              AND s.returned_at IS NULL AND s.sent_at > now() - interval '60 days'
            ORDER BY s.sent_at""").fetchall():
        link, no = f"/shop?order={parcel['id']}", parcel["order_no"]
        if parcel["eway_no"] and parcel["distance_km"]:
            end = transit.ends(parcel["eway_at"].astimezone(transit.IST), parcel["distance_km"])
            left = end - datetime.now(transit.IST)
            if timedelta(hours=-24) < left < timedelta(hours=12):
                add(f"eway:{no}", f"The e-way bill for order {no} "
                    f"{'has run out' if left < timedelta() else 'runs out tonight'}",
                    "If the parcel is still on the road, ask the carrier to extend it. That is "
                    "only possible within 8 hours of the end.", link)
        if parcel["late"]:
            add(f"parcel:{no}", f"Order {no} was sent over 7 days ago",
                "Check with the carrier, then mark it as delivered or returned.", link)
    failed = conn.execute("""
        SELECT count(*) AS n, (array_agg(order_id::text))[1] AS id FROM payments
        WHERE status IN ('paid', 'refunding') AND refund_error IS NOT NULL""").fetchone()
    if failed["n"]:
        add("refund", "A refund wasn't sent" if failed["n"] == 1
            else f"{failed['n']} refunds weren't sent",
            "The order shows the reason. Try it again there.", f"/shop?order={failed['id']}")

    lost = conn.execute("""
        SELECT count(*) FILTER (WHERE direction = 'in') AS unread,
               max(seq) FILTER (WHERE direction = 'in') AS unread_mark,
               count(*) FILTER (WHERE direction = 'out') AS unsent,
               max(seq) FILTER (WHERE direction = 'out') AS unsent_mark
        FROM messages WHERE status = 'failed'
          AND created_at > now() - interval '1 day'""").fetchone()
    if lost["unread"]:
        add("unread", f"{lost['unread']} customer {_s('message', lost['unread'])} not answered",
            "Something went wrong three times, in the last 24 hours. "
            "The server's log has the reason.", mark=lost["unread_mark"])
    if lost["unsent"]:
        add("unsent", f"{lost['unsent']} WhatsApp {_s('reply', lost['unsent'])} not delivered",
            "In the last 24 hours. The reason is shown in the order's messages.",
            "/shop/whatsapp", lost["unsent_mark"])

    for purpose, (title, detail) in READERS.items():
        tries = conn.execute("""
            SELECT ok FROM model_calls WHERE purpose = %s
            AND created_at > now() - interval '1 hour' ORDER BY id DESC LIMIT 3""",
            (purpose,)).fetchall()
        if len(tries) == 3 and not any(t["ok"] for t in tries):
            add(f"reader:{purpose}", title, detail)

    used = conn.execute("""
        SELECT (SELECT count(*) FROM messages WHERE direction = 'in'
                AND created_at > now() - interval '1 day') AS messages,
               count(*) AS calls,
               count(*) FILTER (WHERE purpose IN ('hear', 'look')) AS files
        FROM model_calls WHERE created_at > now() - interval '1 day'""").fetchone()
    for kind, name, now, most in (
            ("messages", "messages", used["messages"], settings.all_messages_per_day),
            ("calls", "AI reads", used["calls"], settings.model_calls_per_day),
            ("files", "voice notes and photos", used["files"], settings.media_per_day)):
        if now >= most * 0.8:
            add(f"limit:{kind}", f"Close to today's limit for {name}",
                f"{now} of {most} used in the last 24 hours.", "/shop/overview")
    if sandbox:
        sent = conn.execute("SELECT count(*) AS n FROM messages WHERE channel = 'whatsapp' AND "
                            "direction = 'out' AND status <> 'queued'").fetchone()["n"]
        if sent >= 20:
            add("test-number", "The WhatsApp test number is nearly used up",
                f"{min(sent, 25)} of 25 test replies used.", "/shop/whatsapp")
    return found


def _s(word: str, n: int) -> str:
    many = {"message": "messages", "reply": "replies"}
    return word if n == 1 else many[word]


class Watch:
    def __init__(self, pool: ConnectionPool, settings: Settings, sandbox: bool = False,
                 transport: httpx.BaseTransport | None = None,
                 also: Callable[[], None] | None = None):
        self.pool, self.settings, self.sandbox = pool, settings, sandbox
        self.http = httpx.Client(base_url="https://ntfy.sh", timeout=10, transport=transport)
        self.also = also
        self.stop = threading.Event()
        self.active_until = 0.0
        self.active()

    def active(self) -> None:
        self.active_until = time.monotonic() + QUIET_SECONDS

    def run(self) -> None:
        while not self.stop.wait(EVERY_SECONDS):
            if time.monotonic() < self.active_until:
                try:
                    if self.also:
                        self.also()
                    self.check()
                except Exception:
                    log.exception("could not check for problems")

    def check(self) -> None:
        """Open new alerts, close the ones that are over, then push what is new."""
        with self.pool.connection() as conn:
            # Two checks at once would push the same alert twice.
            conn.execute("SELECT pg_advisory_xact_lock(727002)")
            now = find(conn, self.settings, self.sandbox)
            conn.execute("UPDATE alerts SET ended_at = now() WHERE ended_at IS NULL "
                         "AND NOT kind = ANY(%s)", ([a["kind"] for a in now],))
            for alert in now:
                conn.execute("""
                    INSERT INTO alerts (kind, title, detail, link, mark)
                    VALUES (%(kind)s, %(title)s, %(detail)s, %(link)s, %(mark)s)
                    ON CONFLICT (kind) WHERE ended_at IS NULL DO UPDATE SET
                        title = excluded.title, detail = excluded.detail, link = excluded.link,
                        mark = excluded.mark""",
                    alert)
            conn.execute("DELETE FROM alerts WHERE ended_at < now() - interval '30 days'")
            topic = self.topic(conn)
            if not topic:
                return
            # A problem that goes on is pushed again only if it happens again, at most hourly.
            due = conn.execute("""
                SELECT * FROM alerts WHERE ended_at IS NULL AND (pushed_at IS NULL OR
                    (mark > pushed_mark AND pushed_at < now() - interval '1 hour'))
                ORDER BY id""").fetchall()
            for alert in due:
                try:
                    self.push(topic, alert["title"], alert["detail"], alert["link"])
                except PushFailed as error:
                    log.warning("alert not pushed, will try again: %s", error)
                    return
                conn.execute("UPDATE alerts SET pushed_at = now(), pushed_mark = mark "
                             "WHERE id = %s", (alert["id"],))

    def push(self, topic: str, title: str, detail: str, link: str) -> None:
        try:
            self.http.post("/", json={"topic": topic, "title": title, "message": detail,
                                      "click": self.settings.staff_url + link}).raise_for_status()
        except httpx.HTTPStatusError as error:
            raise PushFailed(f"ntfy.sh answered {error.response.status_code}") from error
        except httpx.HTTPError as error:
            raise PushFailed(f"couldn't reach ntfy.sh ({type(error).__name__})") from error

    @staticmethod
    def topic(conn: Connection) -> str | None:
        row = conn.execute("SELECT value FROM shop_settings WHERE name = 'push_topic'").fetchone()
        return row["value"] if row else None

    def start_pushing(self) -> str:
        """The topic name works like a password, so it is long and random."""
        with self.pool.connection() as conn:
            conn.execute("INSERT INTO shop_settings (name, value) VALUES ('push_topic', %s) "
                         "ON CONFLICT DO NOTHING", (f"parts-desk-{secrets.token_hex(12)}",))
            return self.topic(conn)

    def state(self) -> dict:
        with self.pool.connection() as conn:
            rows = conn.execute("""
                SELECT id, title, detail, link, started_at, ended_at FROM alerts
                WHERE ended_at IS NULL OR ended_at > now() - interval '7 days'
                ORDER BY ended_at IS NOT NULL, coalesce(ended_at, started_at) DESC
                LIMIT 50""").fetchall()
            return {"now": [r for r in rows if not r["ended_at"]],
                    "over": [r for r in rows if r["ended_at"]], "topic": self.topic(conn)}
