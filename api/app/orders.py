"""Order rules. Every price, stock check and total comes from the parts table in this file."""

import re

from psycopg import Connection
from psycopg.types.json import Jsonb

from . import transit

MAX_QTY = 100
UNANSWERED = "The customer hasn't answered the question"

# A number staff can call: the WhatsApp number itself, or one a web customer left.
PHONE = """CASE WHEN c.channel = 'whatsapp' AND c.external_id ~ '^[0-9]{8,15}$'
                THEN '+' || c.external_id ELSE c.phone END"""


# Reasons that describe one line. They are worked out again whenever the lines change.
LINE_REASONS = ("Part not identified:", "Not enough stock:", "Quantity missing:", "Large quantity:")


class OrderError(Exception):
    """A staff action that cannot go ahead. The message is safe to show to staff."""

    def __init__(self, message: str, code: str = "refused"):
        super().__init__(message)
        self.code = code


def log_event(conn: Connection, order_id, actor: str, action: str, before=None, after=None) -> None:
    conn.execute(
        "INSERT INTO order_events (order_id, actor, action, before, after) "
        "VALUES (%s, %s, %s, %s, %s)",
        (order_id, actor, action, Jsonb(before) if before is not None else None,
         Jsonb(after) if after is not None else None))


def create_order(conn: Connection, customer_id, message_id, lines: list[dict],
                 status: str = "collecting") -> str:
    order_id = conn.execute(
        "INSERT INTO orders (customer_id, source_message_id, status) VALUES (%s, %s, %s) "
        "RETURNING id", (customer_id, message_id, status)).fetchone()["id"]
    for position, line in enumerate(lines, 1):
        conn.execute("""
            INSERT INTO order_lines (order_id, position, raw_text, vehicle, part_id, qty,
                                     match_method, match_score, candidates)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (order_id, position, line["raw_text"], line["vehicle"], line["part_id"], line["qty"],
             line["method"], line["score"], Jsonb(line["candidates"])))
    conn.execute("UPDATE messages SET order_id = %s WHERE id = %s", (order_id, message_id))
    reprice(conn, order_id)
    return str(order_id)


def reprice(conn: Connection, order_id) -> int:
    """Copy current prices and stock onto the lines, then add up the total."""
    conn.execute("""
        UPDATE order_lines l SET
            unit_price_paise = p.price_paise,
            stock_ok = p.active AND l.qty IS NOT NULL AND free_stock(p.id, l.order_id) >= (
                SELECT coalesce(sum(qty), 0) FROM order_lines
                WHERE order_id = l.order_id AND part_id = l.part_id)
        FROM parts p WHERE p.id = l.part_id AND l.order_id = %s""", (order_id,))
    conn.execute(
        "UPDATE order_lines SET unit_price_paise = NULL, stock_ok = NULL "
        "WHERE order_id = %s AND part_id IS NULL", (order_id,))
    return conn.execute("""
        UPDATE orders SET updated_at = now(), total_paise = delivery_paise + greatest(0, (
            SELECT coalesce(sum(line_total_paise), 0) FROM order_lines WHERE order_id = %s)
            - discount_paise)
        WHERE id = %s RETURNING total_paise""", (order_id, order_id)).fetchone()["total_paise"]


def line_reasons(lines: list[dict]) -> list[str]:
    reasons = []
    for line in lines:
        label = line["raw_text"]
        if not line["part_id"]:
            reasons.append(f'Part not identified: "{label}"')
        elif line["stock_ok"] is False and line["qty"]:
            reasons.append(f'Not enough stock: "{line["part_name"]}"')
        if not line["qty"]:
            reasons.append(f'Quantity missing: "{label}"')
        elif line["qty"] > MAX_QTY:
            reasons.append(f'Large quantity: {line["qty"]} of "{label}"')
    return reasons


def submit(conn: Connection, order_id, reasons: list[str]) -> None:
    """Hand a draft to staff. Anything unresolved is listed as a reason for a person to look."""
    reprice(conn, order_id)
    reasons = list(dict.fromkeys([*reasons, *line_reasons(get_lines(conn, order_id))]))
    conn.execute("""
        UPDATE orders SET status = 'awaiting_approval', needs_person = %s, person_reasons = %s,
                          updated_at = now() WHERE id = %s AND status = 'collecting'""",
        (bool(reasons), reasons, order_id))
    log_event(conn, order_id, "agent", "submitted", after=snapshot(conn, order_id))


def flag(conn: Connection, order_id, reason: str) -> None:
    conn.execute("""
        UPDATE orders SET needs_person = true, version = version + 1, updated_at = now(),
               person_reasons = array_append(person_reasons, %s) WHERE id = %s""",
        (reason, order_id))
    log_event(conn, order_id, "agent", "flagged", after={"reason": reason})


def get_lines(conn: Connection, order_id) -> list[dict]:
    return conn.execute("""
        SELECT l.id::text, l.position, l.raw_text, l.vehicle, l.part_id::text, p.sku,
               p.name AS part_name, p.unit, l.qty, l.unit_price_paise,
               -- What this order can use, and what is kept for others.
               free_stock(p.id, o.id) AS stock_qty,
               greatest(0, p.stock_qty - free_stock(p.id, o.id)) AS held,
               l.line_total_paise, l.match_method, l.match_score, l.candidates,
               -- Stock moves while an order waits, so look again until it is settled.
               CASE WHEN l.part_id IS NOT NULL AND o.status IN ('collecting', 'awaiting_approval')
                    THEN p.active AND l.qty IS NOT NULL AND free_stock(p.id, o.id) >= (
                        SELECT coalesce(sum(x.qty), 0) FROM order_lines x
                        WHERE x.order_id = l.order_id AND x.part_id = l.part_id)
                    ELSE l.stock_ok END AS stock_ok
        FROM order_lines l JOIN orders o ON o.id = l.order_id LEFT JOIN parts p ON p.id = l.part_id
        WHERE l.order_id = %s ORDER BY l.position""", (order_id,)).fetchall()


def get_order(conn: Connection, order_id) -> dict | None:
    # PHONE is fixed text from this file.
    order = conn.execute(f"""
        SELECT o.id::text, o.order_no, o.customer_id::text, c.name AS customer_name, c.channel,
               {PHONE} AS customer_phone, c.language, o.status, o.needs_person,
               o.person_reasons, o.total_paise, o.version,
               o.discount_paise, o.delivery_paise,
               -- WhatsApp only lets a shop write within a day of the customer's last message.
               c.channel <> 'shop' AND (c.channel = 'web' OR EXISTS (
                   SELECT 1 FROM messages m WHERE m.customer_id = c.id AND m.direction = 'in'
                   AND m.created_at > now() - interval '24 hours')) AS can_write,
               c.note AS customer_note,
               o.approved_at, o.created_at, o.updated_at, o.token, o.payable, o.ready_at,
               o.handed_over_at,
               o.news, o.says_paid, c.bill_to, o.send_to, c.send_to AS usual_send_to,
               o.to_send OR o.delivery_paise > 0 AS to_send,
               (SELECT question FROM clarifications q WHERE q.order_id = o.id
                AND q.answer_message_id IS NULL AND o.status = 'collecting') AS question,
               (SELECT to_jsonb(f) FROM (
                    SELECT status, body, lines, total_paise, created_at FROM offers
                    WHERE order_id = o.id AND status IN ('open', 'waiting')) f) AS offer,
               (SELECT max(held_until) FROM offers WHERE order_id = o.id
                AND o.status = 'awaiting_approval' AND status IN ('open', 'accepted')
                AND held_until > now()) AS held_until
        FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = %s""",  # noqa: S608
        (order_id,)).fetchone()
    if not order:
        return None
    notes = [r for r in order["person_reasons"] if not r.startswith(LINE_REASONS)]
    lines = get_lines(conn, order_id)
    # The other reasons about a line show on the line itself.
    notes += [r for r in line_reasons(lines) if r.startswith("Large quantity:")]
    # Stock may have come since the reasons were written.
    look = order["needs_person"] and bool(notes or line_reasons(lines))
    whole = {**order, "notes": notes, "needs_person": look, "lines": lines,
             **money(conn, order)}
    from .billing import missing  # local import: billing needs this module
    unbilled = whole["status"] == "confirmed" and whole["payable"] and not whole["bill_no"]
    return {**whole, **transport(conn, whole),
            "bill_missing": missing(conn, whole) if unbilled else None}


def transport(conn: Connection, order: dict) -> dict:
    """The parcel, the e-way bill rule for it, and what staff should know before it goes."""
    parcel = conn.execute("""
        SELECT method, carrier, tracking_no, tracking_url, vehicle_no, transporter_id, distance_km,
               eway_no, eway_at, eway_by_carrier, sent_at, delivered_at, returned_at
        FROM shipments WHERE order_id = %s ORDER BY returned_at DESC NULLS FIRST LIMIT 1""",
        (order["id"],)).fetchone()
    if parcel:
        parcel["track_link"] = transit.track_link(parcel["carrier"], parcel["tracking_no"],
                                                  parcel["tracking_url"])
        parcel["eway_until"] = (transit.ends(parcel["eway_at"].astimezone(transit.IST),
                                             parcel["distance_km"])
                                if parcel["eway_no"] and parcel["distance_km"] else None)
    if not order["payable"]:
        return {"shipment": parcel, "eway": None, "warnings": []}
    shop = conn.execute("SELECT state, tax_mode, gst_rate, eway_limit_paise "
                        "FROM shop_profile").fetchone()
    lines = conn.execute("""
        SELECT l.line_total_paise AS paise, p.name, coalesce(p.gst_rate, %s) = 0 AS exempt
        FROM order_lines l JOIN parts p ON p.id = l.part_id WHERE l.order_id = %s""",
        (shop["gst_rate"], order["id"])).fetchall()
    # Goods without GST don't count towards the limit, after their share of the discount.
    exempt = 0
    if shop["tax_mode"] == "regular" and any(x["exempt"] for x in lines):
        from .billing import spread  # local import: billing needs this module
        prices = [x["paise"] for x in lines]
        off = spread(order["discount_paise"], prices)
        exempt = sum(p - o for x, p, o in zip(lines, prices, off, strict=True) if x["exempt"])
    to = order["send_to"] or {}
    warnings = []
    billed = conn.execute("SELECT data -> 'to' ->> 'state_code' AS state, data ->> 'tax_mode' "
                          "AS mode, data -> 'to' ->> 'gstin' AS gstin FROM bills "
                          "WHERE order_id = %s AND kind = 'bill'", (order["id"],)).fetchone()
    counter = order["handed_over_at"] and not parcel  # they collected it, so it never travelled
    if (billed and to and not counter and billed["mode"] == "regular" and not billed["gstin"]
            and billed["state"] != to["state"]):
        warnings.append("The bill was made for another state than this address, so it shows the "
                        "wrong kind of GST. Ask your accountant how to correct it.")
    risky = [x["name"] for x in lines if re.search(transit.RISKY, x["name"].lower())]
    if risky:
        warnings.append(f"Post and couriers often refuse oils, sprays and batteries. Ask before "
                        f"you pack {risky[0]}{' and others' if len(risky) > 1 else ''}.")
    return {"shipment": parcel, "warnings": warnings,
            "eway": transit.rule(shop, to.get("state", ""), order["total_paise"] - exempt,
                                 parcel and parcel["method"])}


# Some line asks for more than the shelf has. `o` is the order.
SHORT = """EXISTS (
    SELECT 1 FROM order_lines l JOIN parts p ON p.id = l.part_id WHERE l.order_id = o.id
    GROUP BY p.id HAVING sum(l.qty) > free_stock(p.id, o.id))"""


# Staff have something to sort out. Stock may have come since the reasons were written.
LOOK = f"""(o.status = 'awaiting_approval' AND ({SHORT} OR (o.needs_person AND EXISTS (
    SELECT 1 FROM unnest(o.person_reasons) r WHERE r NOT LIKE 'Not enough stock:%%'))))"""  # noqa: S608
# The customer chose to wait, and the parts are here now.
BACK = f"""(o.status = 'awaiting_approval' AND NOT {SHORT} AND EXISTS (
    SELECT 1 FROM offers w WHERE w.order_id = o.id AND w.status = 'waiting'))"""  # noqa: S608

# Money received for the order and not returned. `o` is the order.
RECEIVED = """(SELECT coalesce(sum(y.amount_paise), 0) FROM payments y
    WHERE y.order_id = o.id AND y.status = 'paid')"""
# Approved, with some or all of the money still to come.
UNPAID = f"(o.status = 'confirmed' AND o.payable AND {RECEIVED} < o.total_paise)"
# How much is still to come.
DUE = f"(CASE WHEN {UNPAID} THEN o.total_paise - {RECEIVED} ELSE 0 END)"


OWING = ("unpaid", "part")


def money(conn: Connection, order: dict) -> dict:
    """What has been paid, what is owed, and the papers for it."""
    payments = conn.execute("""
        SELECT id::text, method, amount_paise, status, url, note, refund_error, created_at,
               paid_at, refunded_at FROM payments
        WHERE order_id = %s AND status <> 'closed' ORDER BY created_at""",
        (order["id"],)).fetchall()
    papers = {r["kind"]: r["number"] for r in conn.execute(
        "SELECT kind, number FROM bills WHERE order_id = %s", (order["id"],))}
    by = {s: [p for p in payments if p["status"] == s] for s in ("paid", "refunding", "refunded")}
    state = None
    received = sum(p["amount_paise"] for p in by["paid"])
    if order["status"] == "confirmed" and order["payable"]:
        state = ("paid" if received >= order["total_paise"] else "part" if received
                 else "unpaid")
    elif order["status"] == "cancelled":
        state = ("refund_due" if by["paid"] else "refunding" if by["refunding"]
                 else "refunded" if by["refunded"] else None)
    return {"payments": [p for p in payments if p["status"] != "open"], "pay_state": state,
            "paid_paise": received,
            "due_paise": order["total_paise"] - received if state in OWING else 0,
            "bill_no": papers.get("bill"), "credit_no": papers.get("credit")}


def lock(conn: Connection, order_id) -> dict:
    order = conn.execute("SELECT * FROM orders WHERE id = %s FOR UPDATE", (order_id,)).fetchone()
    if not order:
        raise OrderError("Order not found.")
    return order


def snapshot(conn: Connection, order_id) -> dict:
    order = get_order(conn, order_id)
    return {"status": order["status"], "total_paise": order["total_paise"],
            "lines": [{"sku": x["sku"], "qty": x["qty"], "unit_price_paise": x["unit_price_paise"]}
                      for x in order["lines"]]}


def close_offers(conn: Connection, order_id, *status: str) -> None:
    """The order moved on, so a late answer to an old offer must not change it."""
    conn.execute("UPDATE offers SET status = 'closed' WHERE order_id = %s AND status = ANY(%s)",
                 (order_id, list(status or ("open", "waiting", "accepted"))))


def recheck(conn: Connection, order_id, more: list[str] | None = None) -> None:
    """Work out again what staff should look at, after the lines changed."""
    kept = [r for r in conn.execute("SELECT person_reasons FROM orders WHERE id = %s",
                                    (order_id,)).fetchone()["person_reasons"]
            if not r.startswith(LINE_REASONS)]
    reasons = [*kept, *(more or []), *line_reasons(get_lines(conn, order_id))]
    conn.execute("""
        UPDATE orders SET version = version + 1, needs_person = %s, person_reasons = %s,
               updated_at = now() WHERE id = %s""", (bool(reasons), reasons, order_id))


def cannot_write(order: dict) -> str:
    if order["channel"] == "shop":
        return "This order was taken in person, so there is no chat. Call them instead."
    return ("They last wrote over 24 hours ago, so WhatsApp won't deliver a message. "
            "Call them instead.")


def _lock_for_staff(conn: Connection, order_id, version: int,
                    *status: str) -> dict:
    order = conn.execute("SELECT * FROM orders WHERE id = %s FOR UPDATE", (order_id,)).fetchone()
    if not order:
        raise OrderError("Order not found.")
    if order["status"] not in (status or ("awaiting_approval",)):
        raise OrderError(f"This order is {order['status'].replace('_', ' ')}, so it can't change.")
    if order["version"] != version:
        raise OrderError("This order changed since you opened it. Check it again.", "stale")
    return order


def _move_stock(conn: Connection, order_id, staff_id, sign: int, reason: str) -> None:
    """Take or return an order's parts, and write it in each part's history."""
    conn.execute("""
        WITH moved AS (
            UPDATE parts p SET stock_qty = p.stock_qty + %(sign)s * need.qty, updated_at = now()
            FROM (SELECT part_id, sum(qty)::int AS qty FROM order_lines
                  WHERE order_id = %(o)s GROUP BY part_id) AS need
            WHERE p.id = need.part_id
            RETURNING p.id, p.stock_qty AS after, p.stock_qty - %(sign)s * need.qty AS before)
        INSERT INTO part_changes (part_id, staff_id, field, old_value, new_value, reason, order_id)
        SELECT id, %(s)s, 'stock_qty', before, after, %(r)s, %(o)s FROM moved""",
        {"o": order_id, "s": staff_id, "sign": sign, "r": reason})


def approve(conn: Connection, order_id, staff_id, version: int) -> dict:
    """Confirm an order and take its stock, all or nothing."""
    order = _lock_for_staff(conn, order_id, version)
    # Lock parts in a fixed order so two approvals can never block each other.
    conn.execute("""
        SELECT id FROM parts WHERE id IN (SELECT part_id FROM order_lines WHERE order_id = %s)
        ORDER BY id FOR NO KEY UPDATE""", (order_id,))
    lines = get_lines(conn, order_id)
    if not lines or any(not x["part_id"] or not x["qty"] for x in lines):
        raise OrderError("Choose a part and a quantity for every line first.")
    before = snapshot(conn, order_id)
    total = reprice(conn, order_id)
    if total != order["total_paise"]:
        raise OrderError("A price changed since this draft. Check the new total, then approve.",
                         "price_changed")
    _check_discount(order["discount_paise"], lines)
    if any(not x["stock_ok"] for x in get_lines(conn, order_id)):
        raise OrderError("There isn't enough stock for this order.", "stock")
    close_offers(conn, order_id)
    _move_stock(conn, order_id, staff_id, -1, "sold")
    conn.execute("""
        UPDATE orders SET status = 'confirmed', payable = true, approved_by = %s,
               approved_at = now(),
               version = version + 1, needs_person = false, updated_at = now() WHERE id = %s""",
        (staff_id, order_id))
    log_event(conn, order_id, f"staff:{staff_id}", "approved", before, snapshot(conn, order_id))
    return get_order(conn, order_id)


def cancel(conn: Connection, order_id, staff_id, version: int, reason: str) -> dict:
    """Undo a confirmed order and put its parts back in stock."""
    _lock_for_staff(conn, order_id, version, "confirmed")
    conn.execute("UPDATE orders SET news = NULL WHERE id = %s", (order_id,))
    return undo(conn, order_id, staff_id, f"staff:{staff_id}", reason)


def undo(conn: Connection, order_id, staff_id, actor: str, reason: str) -> dict:
    conn.execute("""
        SELECT id FROM parts WHERE id IN (SELECT part_id FROM order_lines WHERE order_id = %s)
        ORDER BY id FOR NO KEY UPDATE""", (order_id,))
    before = snapshot(conn, order_id)
    _move_stock(conn, order_id, staff_id, 1, "cancelled")
    conn.execute("""
        UPDATE orders SET status = 'cancelled', person_reasons = ARRAY[%s::text],
               version = version + 1, updated_at = now() WHERE id = %s""", (reason, order_id))
    log_event(conn, order_id, actor, "cancelled", before, {"reason": reason})
    return get_order(conn, order_id)


def take_over(conn: Connection, order_id, staff_id, version: int) -> dict:
    """Stop waiting for the customer's answer, so staff can finish the order themselves."""
    order = _lock_for_staff(conn, order_id, version, "collecting")
    submit(conn, order_id, [*order["person_reasons"], UNANSWERED])
    conn.execute("UPDATE orders SET version = version + 1 WHERE id = %s", (order_id,))
    log_event(conn, order_id, f"staff:{staff_id}", "taken_over")
    return get_order(conn, order_id)


def withdraw(conn: Connection, order_id, customer_id) -> dict:
    """The customer cancels their own order.

    It is free until they have paid, been billed or taken the parts. After that staff are asked,
    and the order comes back unchanged.
    """
    order = conn.execute("SELECT * FROM orders WHERE id = %s AND customer_id = %s FOR UPDATE",
                         (order_id, customer_id)).fetchone()
    if not order:
        raise OrderError("Order not found.")
    if order["status"] == "confirmed":
        now = get_order(conn, order_id)
        if (now["pay_state"] != "unpaid" or now["says_paid"] or now["bill_no"]
                or now["handed_over_at"]):
            if order["news"] != "cancel_asked":
                log_event(conn, order_id, "customer", "cancel_asked")
            conn.execute("UPDATE orders SET news = 'cancel_asked', updated_at = now() "
                         "WHERE id = %s", (order_id,))
            return now
        conn.execute("UPDATE orders SET news = 'cancelled' WHERE id = %s", (order_id,))
        return undo(conn, order_id, None, "customer", "Cancelled by the customer")
    if order["status"] not in ("collecting", "awaiting_approval"):
        raise OrderError("This order is already closed.")
    close_offers(conn, order_id)
    before = snapshot(conn, order_id)
    conn.execute("""
        UPDATE orders SET status = 'cancelled', needs_person = false,
               person_reasons = ARRAY['Cancelled by the customer'], news = 'cancelled',
               version = version + 1, updated_at = now() WHERE id = %s""", (order_id,))
    log_event(conn, order_id, "customer", "cancelled", before,
              {"reason": "Cancelled by the customer"})
    return get_order(conn, order_id)


def reject(conn: Connection, order_id, staff_id, version: int, reason: str) -> dict:
    _lock_for_staff(conn, order_id, version, "awaiting_approval", "collecting")
    close_offers(conn, order_id)
    before = snapshot(conn, order_id)
    conn.execute("""
        UPDATE orders SET status = 'rejected', person_reasons = ARRAY[%s::text],
               version = version + 1, updated_at = now() WHERE id = %s""", (reason, order_id))
    log_event(conn, order_id, f"staff:{staff_id}", "rejected", before, {"reason": reason})
    return get_order(conn, order_id)


def _check_discount(discount: int, lines: list[dict]) -> None:
    parts = sum(x["line_total_paise"] or 0 for x in lines)
    if discount and discount > parts - 100:
        raise OrderError("The discount is more than the parts cost. Make it smaller.")


def set_extras(conn: Connection, order_id, staff_id, version: int, discount: int,
               delivery: int) -> dict:
    """Take something off the parts, or charge for delivery."""
    _lock_for_staff(conn, order_id, version)
    _check_discount(discount, get_lines(conn, order_id))
    before = snapshot(conn, order_id)
    conn.execute("UPDATE orders SET discount_paise = %s, delivery_paise = %s, "
                 "version = version + 1 WHERE id = %s", (discount, delivery, order_id))
    close_offers(conn, order_id, "open")
    reprice(conn, order_id)
    log_event(conn, order_id, f"staff:{staff_id}", "edited", before, snapshot(conn, order_id))
    return get_order(conn, order_id)


def edit(conn: Connection, order_id, staff_id, version: int, lines: list[dict]) -> dict:
    """Replace the lines. Staff choose parts and quantities; prices still come from the table.

    A line may be saved unfinished, with no part or no quantity. It just can't be approved yet.
    """
    _lock_for_staff(conn, order_id, version)
    before = snapshot(conn, order_id)
    old = {x["id"]: x for x in get_lines(conn, order_id)}
    conn.execute("DELETE FROM order_lines WHERE order_id = %s", (order_id,))
    for position, line in enumerate(lines, 1):
        source = old.get(line.get("line_id") or "", {})
        name = source.get("raw_text")
        if line["part_id"]:
            part = conn.execute("SELECT name FROM parts WHERE id = %s AND active",
                                (line["part_id"],)).fetchone()
            if not part:
                raise OrderError("One of the chosen parts is not in the catalogue.")
            name = name or part["name"]
        elif not name:
            raise OrderError("A new line needs a part.")
        same = source.get("part_id") == line["part_id"] and source
        conn.execute("""
            INSERT INTO order_lines (order_id, position, raw_text, vehicle, part_id, qty,
                                     match_method, match_score, candidates)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (order_id, position, name, source.get("vehicle"), line["part_id"], line["qty"],
             source["match_method"] if same else "staff", source["match_score"] if same else 1,
             Jsonb(source.get("candidates", []))))
    reprice(conn, order_id)
    recheck(conn, order_id)
    close_offers(conn, order_id)
    log_event(conn, order_id, f"staff:{staff_id}", "edited", before, snapshot(conn, order_id))
    return get_order(conn, order_id)
