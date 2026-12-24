"""Taking money: links, cash, bills, handing over, cancelling and refunds.

Razorpay is called outside database transactions where a mistake would cost money, and every step
can be repeated safely: a link is paid once, a bill is made once, a refund is sent once.
"""

import logging
import time
from collections.abc import Callable
from datetime import datetime

from psycopg import Connection
from psycopg_pool import ConnectionPool

from . import billing, orders
from .config import Settings
from .orders import OrderError
from .pay import AlreadyPaid, Event, PayError, Razorpay, upi_link
from .replies import rupees, say

log = logging.getLogger("parts_desk")

LINK_DAYS = 7
METHODS = {"online": "online", "cash": "in cash", "upi": "by UPI", "card": "by card",
           "bank": "by bank transfer"}


def address_for(order: dict) -> dict | None:
    """What the customer's page needs to ask where to send it. None when they collect it."""
    if not order["to_send"] or order["status"] != "confirmed":
        return None
    return {"now": order["send_to"], "usual": order["usual_send_to"],
            "open": order["handed_over_at"] is None}


def parcel_for(order: dict) -> dict | None:
    parcel = order["shipment"]
    if not parcel or not parcel["sent_at"] or parcel["returned_at"]:
        return None
    return {k: parcel[k] for k in ("method", "carrier", "tracking_no", "track_link", "sent_at",
                                   "delivered_at")}


class Till:
    def __init__(self, pool: ConnectionPool, settings: Settings, razorpay: Razorpay,
                 tell: Callable[[Connection, dict, str, str], None]):
        self.pool, self.settings, self.razorpay, self.tell = pool, settings, razorpay, tell

    def link(self, order: dict) -> str:
        return f"{self.settings.chat_url}/bill/{order['token']}"

    def can_pay(self, conn: Connection) -> bool:
        return self.razorpay.ready or bool(billing.profile(conn)["upi_id"])

    # The customer's page

    def page(self, token: str) -> dict | None:
        with self.pool.connection() as conn:
            row = conn.execute("SELECT id FROM orders WHERE token = %s AND payable",
                               (token,)).fetchone()
            if not row:
                return None
            order = orders.get_order(conn, row["id"])
            shop = billing.profile(conn)
            bill, credit = (billing.find(conn, row["id"], k) for k in ("bill", "credit"))
        paid = (None if order["pay_state"] in orders.OWING else
                next((p for p in reversed(order["payments"]) if p["paid_at"]), None))
        unpaid = order["pay_state"] in orders.OWING
        upi = (upi_link(shop["upi_id"], shop["name"], order["due_paise"],
                        f"Order {order['order_no']}") if unpaid and shop["upi_id"] else None)
        return {
            "id": order["id"], "order_no": order["order_no"], "status": order["status"],
            "language": order["language"], "pay_state": order["pay_state"],
            "total_paise": order["total_paise"], "due_paise": order["due_paise"],
            "paid_paise": order["paid_paise"],
            "shop": {"name": shop["name"], "phone": shop["phone"], "logo": shop["logo"]},
            "lines": [{"name": x["part_name"], "qty": x["qty"],
                       "total_paise": x["line_total_paise"]} for x in order["lines"]],
            "discount_paise": order["discount_paise"],
            "delivery_paise": order["delivery_paise"],
            "online": unpaid and self.razorpay.ready, "test": self.razorpay.test,
            "upi": upi, "upi_id": shop["upi_id"] if upi else None,
            "says_paid": order["says_paid"],
            "ready": bool(order["ready_at"]) and not order["handed_over_at"],
            "address": address_for(order), "parcel": parcel_for(order),
            "paid": paid and {"method": paid["method"], "at": paid["paid_at"]},
            "bill": bill and bill["data"], "credit": credit and credit["data"]}

    def start(self, order_id) -> str:
        """The address of a payment link for this order, reusing one that is still open."""
        if not self.razorpay.ready:
            raise OrderError("Online payment isn't set up.")
        self.check(order_id, wait=0)  # the open link may have been paid or closed since
        with self.pool.connection() as conn:
            # Two taps wait for each other here, so an order never has two open links.
            order = orders.lock(conn, order_id)
            now = orders.get_order(conn, order_id)
            if now["pay_state"] not in orders.OWING:
                raise OrderError("This order doesn't need a payment.", "stale")
            if (to := address_for(now)) and to["open"] and not to["now"]:
                # Paying makes the bill, and its GST depends on where the parts go.
                raise OrderError("Tell the shop where to send it first.", "address")
            old = conn.execute("""
                SELECT *, created_at < now() - make_interval(days => %s) AS old
                FROM payments WHERE order_id = %s AND status = 'open'""",
                (LINK_DAYS - 1, order_id)).fetchone()
            if old and not old["old"]:
                return old["url"]
            if old:
                conn.execute("UPDATE payments SET status = 'closed' WHERE id = %s", (old["id"],))
            made = conn.execute("""
                INSERT INTO payments (order_id, method, amount_paise, status)
                VALUES (%s, 'online', %s, 'open') RETURNING id""",
                (order_id, now["due_paise"])).fetchone()["id"]
            shop = billing.profile(conn)["name"]
            link_id, url = self.razorpay.create(
                made.hex, now["due_paise"], f"Order {order['order_no']} from {shop}",
                self.link(order) + "?back=1", int(time.time()) + LINK_DAYS * 86400)
            conn.execute("UPDATE payments SET link_id = %s, url = %s WHERE id = %s",
                         (link_id, url, made))
            return url

    def says_paid(self, order_id) -> None:
        """The customer paid to the UPI ID. Staff still check that the money came."""
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            order = orders.get_order(conn, order_id)
            if order["pay_state"] not in orders.OWING or order["says_paid"]:
                return
            # If they also asked to cancel, that stays the news.
            conn.execute("""
                UPDATE orders SET says_paid = true, updated_at = now(),
                       news = CASE WHEN news = 'cancel_asked' THEN news ELSE 'says_paid' END
                WHERE id = %s""", (order_id,))
            orders.log_event(conn, order_id, "customer", "says_paid")

    # What Razorpay says

    def check(self, order_id, wait: int = 3) -> None:
        """Ask Razorpay about the open link, at most once in `wait` seconds."""
        with self.pool.connection() as conn:
            row = conn.execute("""
                UPDATE payments SET checked_at = now() WHERE order_id = %s AND status = 'open'
                AND link_id IS NOT NULL AND checked_at <= now() - make_interval(secs => %s)
                RETURNING link_id""", (order_id, wait)).fetchone()
        if row and (event := self.razorpay.look(row["link_id"])):
            self.heard(event)

    def heard(self, event: Event) -> None:
        """Act on one fact from Razorpay. Hearing it again changes nothing."""
        with self.pool.connection() as conn:
            if event.kind in ("paid", "closed"):
                self._link_news(conn, event)
                return
            row = conn.execute("SELECT order_id FROM payments WHERE provider_payment_id = %s",
                               (event.payment_id,)).fetchone()
            if not row:
                return
            orders.lock(conn, row["order_id"])
            if event.kind == "refunded":
                done = conn.execute("""
                    UPDATE payments SET status = 'refunded', refunded_at = now(),
                           refund_id = coalesce(refund_id, %s), refund_error = NULL
                    WHERE provider_payment_id = %s AND status IN ('paid', 'refunding')
                      AND amount_paise = %s RETURNING order_id""",
                    (event.refund_id, event.payment_id, event.amount_paise)).fetchone()
                if done:
                    orders.log_event(conn, done["order_id"], "agent", "refunded")
            else:
                conn.execute("""
                    UPDATE payments SET status = 'paid', refund_id = NULL,
                           refund_tries = refund_tries + 1,
                           refund_error = 'Razorpay couldn''t send the refund.'
                    WHERE provider_payment_id = %s AND status = 'refunding'
                      -- An old failure, told again, isn't about the refund sent since.
                      AND (refund_id IS NULL OR refund_id = %s)""",
                    (event.payment_id, event.refund_id))

    def _link_news(self, conn: Connection, event: Event) -> None:
        row = conn.execute("SELECT order_id FROM payments WHERE link_id = %s",
                           (event.link_id,)).fetchone()
        if not row:
            return  # a link made elsewhere in the same Razorpay account
        orders.lock(conn, row["order_id"])  # always the order first, so nothing can deadlock
        payment = conn.execute("SELECT * FROM payments WHERE link_id = %s FOR UPDATE",
                               (event.link_id,)).fetchone()
        if event.kind == "closed":
            conn.execute("UPDATE payments SET status = 'closed' WHERE id = %s AND status = 'open'",
                         (payment["id"],))
            return
        if payment["paid_at"]:
            return
        if event.amount_paise != payment["amount_paise"] or not event.payment_id:
            log.error("payment %s: Razorpay reports %s paise, expected %s", payment["id"],
                      event.amount_paise, payment["amount_paise"])
            return
        conn.execute("UPDATE payments SET status = 'paid', paid_at = now(), "
                     "provider_payment_id = %s WHERE id = %s", (event.payment_id, payment["id"]))
        self._paid(conn, row["order_id"], payment["id"], "agent", "online")

    def _paid(self, conn: Connection, order_id, payment_id, actor: str, method: str) -> None:
        order = orders.get_order(conn, order_id)
        news = None
        if order["status"] != "confirmed":
            news = "paid_late"
        elif order["paid_paise"] > order["total_paise"]:
            news = "paid_twice"
        elif method == "online":
            news = "paid"
        amount = next(p["amount_paise"] for p in order["payments"] if p["id"] == str(payment_id))
        conn.execute("UPDATE orders SET updated_at = now(), version = version + 1, "
                     "says_paid = says_paid AND %s, "
                     "news = CASE WHEN news = 'cancel_asked' AND %s = 'paid' THEN news "
                     "ELSE coalesce(%s, news) END WHERE id = %s",
                     (order["due_paise"] > 0, news or "", news, order_id))
        orders.log_event(conn, order_id, actor, "paid", after={
            "total_paise": amount, "reason": METHODS[method]})
        if order["due_paise"]:
            lines = [say("paid_part", order["language"], total=rupees(amount),
                         no=order["order_no"], left=rupees(order["due_paise"]))]
            if self.can_pay(conn):
                lines.append(say("pay", order["language"], total=rupees(order["due_paise"]),
                                 link=self.link(order)))
        else:
            lines = [say("paid", order["language"], total=rupees(amount), no=order["order_no"])]
        if news in (None, "paid") and not order["due_paise"]:
            if self._bill(conn, order_id):
                lines.append(say("bill", order["language"], link=self.link(order)))
        self.tell(conn, order, f"paid:{payment_id}", "\n".join(lines))

    @staticmethod
    def _bill(conn: Connection, order_id) -> dict | None:
        """The bill, unless something it needs is missing. Staff see what, on the order."""
        try:
            return billing.issue(conn, order_id)
        except OrderError as error:
            if error.code != "bill_details":
                raise
            return None

    def sweep(self) -> None:
        """Catch anything a missed webhook would have told us."""
        if not self.razorpay.ready:
            return
        with self.pool.connection() as conn:
            open_links = conn.execute("""
                SELECT order_id FROM payments WHERE status = 'open' AND link_id IS NOT NULL
                AND checked_at < now() - interval '4 minutes' ORDER BY checked_at LIMIT 10"""
                ).fetchall()
            stuck = conn.execute("""
                SELECT id FROM payments WHERE status = 'refunding' AND refund_id IS NULL
                AND created_at < now() - interval '1 minute' LIMIT 10""").fetchall()
        for row in open_links:
            try:
                self.check(row["order_id"])
            except PayError as error:
                log.warning("could not check a payment link: %s", error)
                if not error.sure:
                    return
        for row in stuck:
            self._send_back(row["id"])

    # Staff

    def take(self, order_id, staff_id, method: str, note: str, amount: int | None = None,
             due: int | None = None) -> None:
        """Staff have the money: cash, or a UPI, card or bank payment they checked themselves.

        Without an amount it is everything still owed. `due` is what the screen showed, so the same
        part payment sent twice is recorded once."""
        self._close_link(order_id)
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            order = orders.get_order(conn, order_id)
            self._no_open_link(conn, order_id)
            if order["pay_state"] not in orders.OWING:
                raise OrderError("This order isn't waiting for a payment.", "stale")
            if due is not None and due != order["due_paise"]:
                raise OrderError("Another payment was just recorded. Check what is left.", "stale")
            amount = amount or order["due_paise"]
            if amount > order["due_paise"]:
                raise OrderError(f"Only {rupees(order['due_paise'])} is left to pay.")
            made = conn.execute("""
                INSERT INTO payments (order_id, method, amount_paise, status, staff_id, note,
                                      paid_at)
                VALUES (%s, %s, %s, 'paid', %s, %s, now()) RETURNING id""",
                (order_id, method, amount, staff_id, note)).fetchone()["id"]
            conn.execute("UPDATE orders SET says_paid = false, news = CASE WHEN news = "
                         "'cancel_asked' THEN news END WHERE id = %s", (order_id,))
            self._paid(conn, order_id, made, f"staff:{staff_id}", method)

    def remind(self, order_id) -> None:
        """Send the payment page again."""
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            order = orders.get_order(conn, order_id)
            if order["pay_state"] not in orders.OWING:
                raise OrderError("This order isn't waiting for a payment.", "stale")
            if not self.can_pay(conn):
                raise OrderError("Add a UPI ID or Razorpay in Bill setup first.")
            if not order["can_write"]:
                raise OrderError(orders.cannot_write(order))
            self.tell(conn, order, f"pay:{order_id}:{int(time.time() // 60)}",
                      say("pay", order["language"], total=rupees(order["due_paise"]),
                          link=self.link(order)))

    def ready(self, order_id, staff_id) -> None:
        """The parts are packed, so ask the customer to come."""
        with self.pool.connection() as conn:
            order = orders.lock(conn, order_id)
            if order["status"] != "confirmed" or not order["payable"] or order["handed_over_at"]:
                raise OrderError("Only an approved order still in the shop can be ready.", "stale")
            if order["ready_at"]:
                return
            conn.execute("UPDATE orders SET ready_at = now(), updated_at = now(), "
                         "version = version + 1 WHERE id = %s", (order_id,))
            orders.log_event(conn, order_id, f"staff:{staff_id}", "ready")
            now = orders.get_order(conn, order_id)
            if now["delivery_paise"]:
                text = say("on_way", now["language"], no=now["order_no"])
            else:
                text = "\n".join(filter(None, [say("ready", now["language"], no=now["order_no"]),
                                               billing.profile(conn)["address"]]))
            self.tell(conn, now, f"ready:{order_id}", text)

    def hand_over(self, order_id, staff_id) -> None:
        """The parts leave the shop, so the bill must exist by now, paid or not."""
        with self.pool.connection() as conn:
            order = orders.lock(conn, order_id)
            if order["status"] != "confirmed" or not order["payable"]:
                raise OrderError("Only an approved order can be handed over.", "stale")
            if order["handed_over_at"]:
                return
            had = billing.find(conn, order_id)
            billing.issue(conn, order_id, at_counter=True)
            conn.execute("UPDATE orders SET handed_over_at = now(), updated_at = now(), "
                         "version = version + 1 WHERE id = %s", (order_id,))
            orders.log_event(conn, order_id, f"staff:{staff_id}", "handed_over")
            now = orders.get_order(conn, order_id)
            lines = [say("handed_over", now["language"], no=now["order_no"])]
            if not had:
                lines.append(say("bill", now["language"], link=self.link(now)))
            self.tell(conn, now, f"handed:{order_id}", "\n".join(lines))

    def make_bill(self, order_id) -> None:
        with self.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
            had = billing.find(conn, order_id)
            billing.issue(conn, order_id)
            if not had:
                self.tell(conn, order, f"bill:{order_id}",
                          say("bill", order["language"], link=self.link(order)))

    # Cancelling and giving money back

    def _close_link(self, order_id) -> None:
        """Stop the open link first. If it was just paid, record that and go no further."""
        with self.pool.connection() as conn:
            row = conn.execute("SELECT link_id FROM payments WHERE order_id = %s "
                               "AND status = 'open'", (order_id,)).fetchone()
        if not row:
            return
        try:
            self.razorpay.close(row["link_id"])
        except AlreadyPaid as error:
            if event := self.razorpay.look(row["link_id"]):
                self.heard(event)
            raise OrderError("The customer has just paid online. Check the order again.",
                             "stale") from error
        except PayError as error:
            raise OrderError(f"The payment link is still open. {error}") from error
        self.heard(Event("closed", row["link_id"]))

    @staticmethod
    def _no_open_link(conn: Connection, order_id) -> None:
        if conn.execute("SELECT 1 FROM payments WHERE order_id = %s AND status = 'open'",
                        (order_id,)).fetchone():
            raise OrderError("The customer opened the payment page just now. Try again.", "stale")

    def cancel(self, order_id, cancel: Callable[[Connection], dict]) -> dict:
        """Run a cancellation with its link closed, its credit note made and its money returned."""
        self._close_link(order_id)
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            self._no_open_link(conn, order_id)
            order = cancel(conn)
            if order["status"] == "cancelled":
                self.settle(conn, order)
        self.pay_back(order_id)
        with self.pool.connection() as conn:
            return orders.get_order(conn, order_id)

    def close_for_customer(self, order_id) -> bool:
        """False if the link couldn't be closed, so the order must stay as it is."""
        try:
            self._close_link(order_id)
        except OrderError:
            return False
        return True

    @staticmethod
    def settle(conn: Connection, order: dict) -> None:
        billing.credit(conn, order["id"])
        conn.execute("UPDATE payments SET status = 'refunding', refund_error = NULL "
                     "WHERE order_id = %s AND status = 'paid' AND method = 'online'",
                     (order["id"],))

    def pay_back(self, order_id) -> None:
        with self.pool.connection() as conn:
            rows = conn.execute("SELECT id FROM payments WHERE order_id = %s "
                                "AND status = 'refunding' AND refund_id IS NULL",
                                (order_id,)).fetchall()
        for row in rows:
            self._send_back(row["id"])

    def _send_back(self, payment_id) -> None:
        with self.pool.connection() as conn:
            payment = conn.execute("SELECT * FROM payments WHERE id = %s", (payment_id,)).fetchone()
        try:
            refund_id, done = self.razorpay.refund(
                payment["provider_payment_id"], payment["amount_paise"],
                f"{payment['id'].hex}-{payment['refund_tries']}")
        except PayError as error:
            log.warning("refund %s not sent: %s", payment_id, error)
            with self.pool.connection() as conn:
                orders.lock(conn, payment["order_id"])
                # If Razorpay may have got it, the sweep repeats it with the same key.
                conn.execute("""
                    UPDATE payments SET refund_error = %s,
                           status = CASE WHEN %s THEN 'paid' ELSE status END,
                           refund_tries = refund_tries + %s::int
                    WHERE id = %s AND status = 'refunding' AND refund_id IS NULL""",
                    (str(error), error.sure, error.sure, payment_id))
            return
        with self.pool.connection() as conn:
            orders.lock(conn, payment["order_id"])
            conn.execute("""
                UPDATE payments SET refund_id = %s, refund_error = NULL,
                       status = CASE WHEN %s THEN 'refunded' ELSE status END,
                       refunded_at = CASE WHEN %s THEN now() END
                WHERE id = %s AND status = 'refunding'""",
                (refund_id, done, done, payment_id))
            order = orders.get_order(conn, payment["order_id"])
            orders.log_event(conn, order["id"], "agent", "refund_sent",
                             after={"total_paise": payment["amount_paise"]})
            self.tell(conn, order, f"refund:{payment_id}",
                      say("refund_started", order["language"],
                          total=rupees(payment["amount_paise"])))

    def give_back(self, order_id, staff_id, payment_id) -> None:
        """Return a payment on a cancelled order, or an extra one. Cash is handed back by staff."""
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            order = orders.get_order(conn, order_id)
            paid = [p for p in order["payments"] if p["status"] == "paid"]
            payment = next((p for p in paid if p["id"] == str(payment_id)), None)
            if not payment:
                raise OrderError("That payment has already been returned.", "stale")
            if (order["status"] == "confirmed"
                    and order["paid_paise"] - payment["amount_paise"] < order["total_paise"]):
                raise OrderError("Cancel the order first. That returns the money too.")
            conn.execute("UPDATE orders SET news = NULL WHERE id = %s "
                         "AND news IN ('paid_late', 'paid_twice')", (order_id,))
            if payment["method"] == "online":
                conn.execute("UPDATE payments SET status = 'refunding', refund_error = NULL "
                             "WHERE id = %s", (payment_id,))
            else:
                conn.execute("UPDATE payments SET status = 'refunded', refunded_at = now() "
                             "WHERE id = %s", (payment_id,))
                orders.log_event(conn, order_id, f"staff:{staff_id}", "refunded",
                                 after={"total_paise": payment["amount_paise"],
                                        "reason": METHODS[payment["method"]]})
                self.tell(conn, order, f"refund:{payment_id}",
                          say("refunded", order["language"], no=order["order_no"],
                              total=rupees(payment["amount_paise"])))
        self.pay_back(order_id)

    # The list of what is owed

    def ledger(self, show: str, search: str, page: int, size: int) -> dict:
        """Orders with money to collect, collected or to return."""
        state = """CASE WHEN o.status = 'confirmed' THEN
                       CASE WHEN p.received >= o.total_paise THEN 'paid'
                            WHEN p.paid > 0 THEN 'part' ELSE 'unpaid' END
                   WHEN p.paid > 0 THEN 'refund_due' WHEN p.refunding > 0 THEN 'refunding'
                   WHEN p.refunded > 0 THEN 'refunded' END"""
        base = f"""
            SELECT o.id::text, o.order_no, c.name AS customer_name, o.total_paise, o.approved_at,
                   o.handed_over_at, p.method, p.paid_at, {state} AS state,
                   o.total_paise - p.received AS due_paise, p.ever AS returns_paise,
                   (SELECT number FROM bills b WHERE b.order_id = o.id AND kind = 'bill') AS bill_no
            FROM orders o JOIN customers c ON c.id = o.customer_id
            LEFT JOIN LATERAL (
                SELECT count(*) FILTER (WHERE status = 'paid') AS paid,
                       coalesce(sum(amount_paise) FILTER (WHERE status = 'paid'), 0)::bigint
                           AS received,
                       coalesce(sum(amount_paise) FILTER (
                           WHERE status IN ('paid', 'refunding', 'refunded')), 0)::bigint AS ever,
                       count(*) FILTER (WHERE status = 'refunding') AS refunding,
                       count(*) FILTER (WHERE status = 'refunded') AS refunded,
                       max(paid_at) AS paid_at,
                       (array_agg(method ORDER BY paid_at DESC NULLS LAST)
                            FILTER (WHERE paid_at IS NOT NULL))[1] AS method
                FROM payments WHERE order_id = o.id) p ON true
            WHERE o.payable"""  # noqa: S608
        groups = {"unpaid": list(orders.OWING), "paid": ["paid"],
                  "returns": ["refund_due", "refunding", "refunded"]}
        with self.pool.connection() as conn:
            rows = conn.execute(f"""
                SELECT *, count(*) OVER () AS found FROM ({base}) x
                WHERE state = ANY(%(s)s) AND (order_no::text LIKE %(q)s
                    OR customer_name ILIKE %(q)s OR bill_no ILIKE %(q)s)
                ORDER BY approved_at DESC LIMIT %(n)s OFFSET %(skip)s""",  # noqa: S608
                {"s": groups[show], "q": f"%{search.replace('%', '').replace('_', '')}%",
                 "n": size, "skip": (page - 1) * size}).fetchall()
            totals = conn.execute(f"""
                SELECT count(*) FILTER (WHERE state IN ('unpaid', 'part')) AS unpaid,
                       coalesce(sum(due_paise) FILTER (WHERE state IN ('unpaid', 'part')),
                                0)::bigint AS unpaid_paise,
                       (SELECT coalesce(sum(y.amount_paise), 0) FROM payments y
                        JOIN orders z ON z.id = y.order_id AND z.status = 'confirmed'
                        WHERE y.status = 'paid' AND y.paid_at >=
                            date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')
                                AT TIME ZONE 'Asia/Kolkata')::bigint AS month_paise,
                       count(*) FILTER (WHERE state = 'refund_due') AS refund_due
                FROM ({base}) x""").fetchone()  # noqa: S608
        return {"orders": rows, "total": rows[0]["found"] if rows else 0, "totals": totals}

    def paper(self, order_id, kind: str) -> tuple[bytes, str] | None:
        """The PDF and its file name."""
        from . import pdf
        with self.pool.connection() as conn:
            bill = billing.find(conn, order_id, kind)
            if not bill:
                return None
            logo = billing.logo(conn, bill["data"]["shop"]["logo"])
            order = orders.get_order(conn, order_id)
        status = ""
        if kind == "bill":
            paid = next((p for p in reversed(order["payments"]) if p["status"] == "paid"), None)
            if order["pay_state"] == "part":
                status = (f"{rupees(order['paid_paise'])} paid, "
                          f"{rupees(order['due_paise'])} due")
            elif paid:
                day: datetime = paid["paid_at"].astimezone(billing.IST)
                status = f"Paid {METHODS[paid['method']]}, {day:%d %b %Y}"
            elif order["status"] == "cancelled":
                status = "Cancelled"
            else:
                status = "Due"
        return pdf.draw(bill["data"], logo, status), bill["number"].replace("/", "-") + ".pdf"
