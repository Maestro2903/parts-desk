"""Everything the shop side reads and changes about parts, plus the overview figures."""

import re

from psycopg import Connection, sql

from . import hsn as hsn_list
from .orders import DUE, LOOK, PHONE, UNPAID
from .text import VEHICLES, script_language

CODE = {"brakes": "BRK", "cables": "CBL", "engine": "ENG", "filters": "FLT", "drive": "DRV",
        "body": "BDY", "electrical": "ELC", "oils": "OIL", "tyres": "TYR"}
LABELS = {"name": "name", "brand": "brand", "category": "category", "unit": "unit",
          "min_stock": "low stock level", "location": "shelf", "notes": "notes",
          "hsn": "HSN code", "gst_rate": "GST rate"}
ADDS, TAKES = ("delivery", "returned"), ("damaged", "lost")


class PartError(Exception):
    pass


def list_parts(conn: Connection, staff: bool) -> list[dict]:
    """Staff also get archived parts and what each one costs. Nobody else may see those."""
    rows = conn.execute("""
        SELECT id::text, sku, name, brand, category, unit, price_paise, stock_qty, min_stock,
               (SELECT coalesce(sum(h.qty), 0) FROM part_holds h
                WHERE h.part_id = parts.id)::int AS held,
               image, active, location, notes, cost_paise, hsn, gst_rate::float AS gst_rate
        FROM parts WHERE active OR %s ORDER BY name, sku""", (staff,)).fetchall()
    return rows if staff else [_public(row) for row in rows]


def _public(part: dict) -> dict:
    """Parts kept for someone count as gone."""
    shown = {k: v for k, v in part.items()
             if k not in ("location", "notes", "cost_paise", "hsn", "gst_rate", "held")}
    return {**shown, "stock_qty": max(0, part["stock_qty"] - part["held"])}


def no_cost(part: dict) -> dict:
    """For staff who don't set prices. What the shop pays isn't for everyone."""
    return {**part, "cost_paise": None}


def get_part(conn: Connection, part_id, staff: bool = True) -> dict | None:
    part = conn.execute("""
        SELECT id::text, sku, name, brand, category, unit, price_paise, stock_qty, min_stock,
               (SELECT coalesce(sum(h.qty), 0) FROM part_holds h
                WHERE h.part_id = parts.id)::int AS held,
               image, active, location, notes, cost_paise, hsn, gst_rate::float AS gst_rate
        FROM parts WHERE id = %s AND (active OR %s)""", (part_id, staff)).fetchone()
    return part if staff or not part else _public(part)


def log_change(conn: Connection, part_id, staff_id, field: str, old=None, new=None,
               reason: str | None = None, note: str = "", order_id=None) -> None:
    conn.execute("""
        INSERT INTO part_changes (part_id, staff_id, field, old_value, new_value, reason, note,
                                  order_id) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
        (part_id, staff_id, field, old, new, reason, note, order_id))


def like(text: str) -> str:
    """A search pattern where % and _ mean themselves."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", text.strip()) + "%"


def summary(conn: Connection, days: int) -> dict:
    """Totals only, with no customer details, so a visitor may see them too."""
    span = {"d": days}
    totals = conn.execute(f"""
        WITH o AS (SELECT *, (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                          (now() AT TIME ZONE 'Asia/Kolkata')::date AS today
                   FROM orders WHERE status <> 'collecting')
        SELECT count(*) FILTER (WHERE status = 'awaiting_approval') AS waiting,
               count(*) FILTER (WHERE {LOOK}) AS needs_look,
               count(*) FILTER (WHERE {UNPAID}) AS unpaid,
               coalesce(sum({DUE}), 0)::bigint AS unpaid_paise,
               count(*) FILTER (WHERE status = 'confirmed' AND day > today - %(d)s) AS confirmed,
               count(*) FILTER (WHERE status = 'confirmed' AND day > today - 2 * %(d)s
                                AND day <= today - %(d)s) AS confirmed_before,
               coalesce(sum(total_paise) FILTER (WHERE status = 'confirmed'
                        AND day > today - %(d)s), 0)::bigint AS value_paise,
               coalesce(sum(total_paise) FILTER (WHERE status = 'confirmed'
                        AND day > today - 2 * %(d)s AND day <= today - %(d)s), 0)::bigint
                   AS value_before_paise,
               extract(epoch FROM percentile_cont(0.5) WITHIN GROUP (
                       ORDER BY approved_at - created_at)
                       FILTER (WHERE status = 'confirmed' AND day > today - %(d)s))::int
                   AS approve_seconds
        FROM o""", span).fetchone()  # noqa: S608
    series = conn.execute("""
        SELECT d::date AS day, count(o.id) AS confirmed,
               coalesce(sum(o.total_paise), 0)::bigint AS value_paise
        FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - (%(d)s - 1),
                             (now() AT TIME ZONE 'Asia/Kolkata')::date, '1 day') d
        LEFT JOIN orders o ON (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
                           AND o.status = 'confirmed'
        GROUP BY d ORDER BY d""", span).fetchall()
    top = conn.execute("""
        SELECT p.id::text, p.name, p.category, sum(l.qty)::int AS qty,
               sum(l.line_total_paise)::bigint AS value_paise
        FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN parts p ON p.id = l.part_id
        WHERE o.status = 'confirmed' AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date
              > (now() AT TIME ZONE 'Asia/Kolkata')::date - %(d)s
        GROUP BY p.id ORDER BY qty DESC, value_paise DESC LIMIT 6""", span).fetchall()
    low = conn.execute("""
        SELECT id::text, name, category, stock_qty FROM parts
        WHERE active AND stock_qty <= min_stock ORDER BY stock_qty, name LIMIT 6""").fetchall()
    languages = conn.execute("""
        SELECT c.language, count(*) AS n FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.status <> 'collecting' AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date
              > (now() AT TIME ZONE 'Asia/Kolkata')::date - %(d)s
        GROUP BY c.language ORDER BY n DESC""", span).fetchall()
    has_samples = conn.execute("SELECT EXISTS (SELECT 1 FROM customers "
                               "WHERE external_id LIKE 'sample:%') AS yes").fetchone()["yes"]
    return {"totals": totals, "days": series, "top_parts": top, "low_stock": low,
            "languages": languages, "has_samples": has_samples}


def model_use(conn: Connection, days: int) -> dict:
    return conn.execute("""
        SELECT count(*) AS calls, coalesce(sum(cost_usd), 0)::float AS cost_usd,
               coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms), 0)::int
                   AS latency_ms, count(*) FILTER (WHERE NOT ok) AS failed
        FROM model_calls WHERE created_at > now() - make_interval(days => %s)""",
        (days,)).fetchone()


def part_detail(conn: Connection, part_id) -> dict | None:
    part = get_part(conn, part_id)
    if not part:
        return None
    return {
        "part": part,
        "fits": [r["name"] for r in conn.execute(
            "SELECT make || ' ' || model AS name FROM part_fitments WHERE part_id = %s "
            "ORDER BY name", (part_id,))],
        "vehicles": [r["model"] for r in conn.execute(
            "SELECT model FROM part_fitments WHERE part_id = %s ORDER BY model", (part_id,))],
        "names": conn.execute("SELECT id, alias, language FROM part_aliases WHERE part_id = %s "
                              "ORDER BY id", (part_id,)).fetchall(),
        "sold_30d": conn.execute("""
            SELECT coalesce(sum(l.qty), 0)::int AS n FROM order_lines l
            JOIN orders o ON o.id = l.order_id WHERE l.part_id = %s AND o.status = 'confirmed'
            AND o.created_at > now() - interval '30 days'""", (part_id,)).fetchone()["n"],
        "orders": conn.execute("""
            SELECT o.id::text, o.order_no, c.name AS customer_name, o.status, l.qty, o.created_at
            FROM order_lines l JOIN orders o ON o.id = l.order_id
            JOIN customers c ON c.id = o.customer_id
            WHERE l.part_id = %s AND o.status IN ('awaiting_approval', 'confirmed', 'rejected',
                                                  'cancelled')
            ORDER BY o.created_at DESC LIMIT 5""", (part_id,)).fetchall(),
        "changes": conn.execute("""
            SELECT h.id, h.field, h.old_value, h.new_value, h.reason, h.note, h.created_at,
                   coalesce(s.name, 'Parts Desk') AS actor, h.order_id::text, o.order_no
            FROM part_changes h LEFT JOIN staff s ON s.id = h.staff_id
            LEFT JOIN orders o ON o.id = h.order_id
            WHERE h.part_id = %s ORDER BY h.id DESC LIMIT 30""", (part_id,)).fetchall(),
    }


def _check_name(conn: Connection, name: str, part_id=None) -> None:
    if conn.execute("SELECT 1 FROM parts WHERE active AND lower(name) = lower(%s) "
                    "AND id IS DISTINCT FROM %s", (name, part_id)).fetchone():
        raise PartError(f"{name} is already in the list. Give one of them another name.")


def update_part(conn: Connection, part_id, staff_id, changes: dict, reason: str = "count",
                note: str = "") -> dict | None:
    """Save new values and write each change into the part's history."""
    before = conn.execute("SELECT * FROM parts WHERE id = %s FOR NO KEY UPDATE",
                          (part_id,)).fetchone()
    if not before:
        return None
    changes = dict(changes)
    vehicles = changes.pop("vehicles", None)
    new = {k: v for k, v in changes.items() if v != before[k]}
    _check_hsn(new.get("hsn"))
    if "name" in new or new.get("active"):
        _check_name(conn, new.get("name", before["name"]), part_id)
    details = [label for field, label in LABELS.items() if field in new]
    if vehicles is not None and _set_vehicles(conn, part_id, vehicles):
        details.append("bikes it fits")
    if details:
        log_change(conn, part_id, staff_id, "details", note=", ".join(details))
    for field in ("price_paise", "cost_paise"):
        if field in new:
            log_change(conn, part_id, staff_id, field, before[field], new[field])
    if "stock_qty" in new:
        log_change(conn, part_id, staff_id, "stock_qty", before["stock_qty"], new["stock_qty"],
                   reason, note)
        # A count set by hand is also the level the demo refills to, so a refill never undoes it.
        new["demo_stock_qty"] = new["stock_qty"]
    if "active" in new:
        log_change(conn, part_id, staff_id, "restored" if new["active"] else "archived")
    if "name" in new:
        # Customers can order it by the new name straight away.
        add_name(conn, part_id, new["name"].split(" - ")[0])
    if new:
        columns = sql.SQL(", ").join(
            sql.SQL("{} = {}").format(sql.Identifier(k), sql.Placeholder(k)) for k in new)
        conn.execute(sql.SQL("UPDATE parts SET {}, updated_at = now() WHERE id = %(part_id)s")
                     .format(columns), {**new, "part_id": part_id})
    return get_part(conn, part_id)


def _check_hsn(code: str | None) -> None:
    if code and code not in hsn_list.codes():
        raise PartError(f"{code} isn't on the GST list of HSN codes. Search for the right one.")


def _set_vehicles(conn: Connection, part_id, vehicles: list[str]) -> bool:
    now = {r["model"] for r in conn.execute(
        "SELECT model FROM part_fitments WHERE part_id = %s", (part_id,))}
    if now == set(vehicles):
        return False
    conn.execute("DELETE FROM part_fitments WHERE part_id = %s", (part_id,))
    for model in dict.fromkeys(vehicles):
        conn.execute("INSERT INTO part_fitments (part_id, make, model) VALUES (%s, %s, %s)",
                     (part_id, VEHICLES[model][0], model))
    return True


def move_stock(conn: Connection, part_id, staff_id, reason: str, qty: int, note: str
               ) -> dict | None:
    """Add or take from the count as it is now, so a sale made meanwhile is never lost."""
    row = conn.execute("SELECT stock_qty FROM parts WHERE id = %s FOR NO KEY UPDATE",
                       (part_id,)).fetchone()
    if not row:
        return None
    after = (qty if reason == "count" else
             row["stock_qty"] + (qty if reason in ADDS else -qty))
    if after < 0:
        raise PartError(f"There are only {row['stock_qty']} in stock.")
    if after > 99999:
        raise PartError("That is more than 99,999 in stock. Check the number.")
    return update_part(conn, part_id, staff_id, {"stock_qty": after}, reason, note)


def bulk(conn: Connection, staff_id, ids: list, price_percent: float | None,
         min_stock: int | None, active: bool | None) -> int:
    """One change for many parts, all or nothing. New prices are rounded to a whole rupee."""
    rows = conn.execute("SELECT id, price_paise FROM parts WHERE id = ANY(%s) ORDER BY id "
                        "FOR NO KEY UPDATE", (ids,)).fetchall()
    for row in rows:
        change = {}
        if price_percent is not None:
            rupees = round(row["price_paise"] * (100 + price_percent) / 10_000)
            change["price_paise"] = min(max(rupees * 100, 100), 100_000_00)
        if min_stock is not None:
            change["min_stock"] = min_stock
        if active is not None:
            change["active"] = active
        update_part(conn, row["id"], staff_id, change)
    return len(rows)


def import_parts(conn: Connection, staff_id, rows: list[dict], save: bool) -> list[dict]:
    """Rows with a number change that part; rows without one are added.

    Nothing is saved if any row has a problem.
    """
    known = {p["sku"].lower(): p for p in list_parts(conn, staff=True)}
    seen_numbers: set[str] = set()
    seen_names: set[str] = set()
    result, work = [], []
    for row in rows:
        data = {k: v for k, v in row.items() if v is not None}
        sku = data.pop("sku", "").strip().lower()
        old = known.get(sku) if sku else None
        # Two parts that already share a name may keep it.
        named = not old or old["name"].lower() != data["name"].lower()
        problem = None
        if sku and not old:
            problem = f"No part has the number {sku.upper()}. Leave it empty to add a new part."
        elif sku in seen_numbers or named and data["name"].lower() in seen_names:
            problem = "This part is in the file twice."
        elif named and any(p["active"] and p["name"].lower() == data["name"].lower()
                           and p is not old
                           for p in known.values()):
            problem = "Another part already has this name."
        if sku:
            seen_numbers.add(sku)
        seen_names.add(data["name"].lower())
        changed = {k: v for k, v in data.items() if old and old[k] != v}
        kind = ("problem" if problem else "new" if not old else "changed" if changed else "same")
        result.append({"kind": kind, "name": data["name"], "problem": problem,
                       "changes": [{"field": k, "old": old[k], "new": v}
                                   for k, v in changed.items()]})
        if kind == "changed":
            work.append((old["id"], changed))
        elif kind == "new":
            work.append((None, data))
    if save and not any(r["kind"] == "problem" for r in result):
        for part_id, data in work:
            if part_id:
                update_part(conn, part_id, staff_id, data, "import")
            else:
                add_part(conn, staff_id, vehicles=[], names=[], **data)
    return result


def add_part(conn: Connection, staff_id, name: str, category: str, price_paise: int,
             stock_qty: int, vehicles: list[str], names: list[str], brand: str = "Shop",
             unit: str = "piece", min_stock: int = 3, location: str = "", notes: str = "",
             cost_paise: int | None = None, hsn: str | None = None,
             gst_rate: float | None = None) -> dict:
    # A part for one bike carries the bike in its name, like the rest of the list.
    full = f"{name} - {VEHICLES[vehicles[0]][0]} {vehicles[0]}" if len(vehicles) == 1 else name
    # Before the name check, so the same part added twice at once is caught.
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('new part number'))")
    _check_name(conn, full)
    _check_hsn(hsn)
    code = CODE[category]
    last = conn.execute(r"SELECT coalesce(max(substring(sku FROM '\d+$')::int), 100) AS n "
                        r"FROM parts WHERE sku ~ %s", (rf"^{code}-\d+$",)).fetchone()["n"]
    part_id = conn.execute("""
        INSERT INTO parts (sku, name, brand, category, unit, price_paise, cost_paise, stock_qty,
                           demo_stock_qty, min_stock, location, notes, hsn, gst_rate)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
        (f"{code}-{last + 1}", full, brand, category, unit, price_paise, cost_paise, stock_qty,
         stock_qty, min_stock, location, notes, hsn or None, gst_rate)).fetchone()["id"]
    _set_vehicles(conn, part_id, vehicles)
    for alias in [name.split(" - ")[0], *names]:
        add_name(conn, part_id, alias)
    log_change(conn, part_id, staff_id, "added", new=stock_qty)
    return get_part(conn, part_id)


def add_name(conn: Connection, part_id, alias: str) -> None:
    """Teach the matcher another word customers use for a part."""
    conn.execute("INSERT INTO part_aliases (part_id, alias, language) VALUES (%s, %s, %s) "
                 "ON CONFLICT (part_id, alias) DO NOTHING",
                 (part_id, alias.strip().lower(), script_language(alias) or "en"))


def remove_name(conn: Connection, part_id, name_id: int) -> None:
    conn.execute("SELECT 1 FROM parts WHERE id = %s FOR NO KEY UPDATE", (part_id,))
    left = conn.execute("SELECT count(*) AS n FROM part_aliases WHERE part_id = %s",
                        (part_id,)).fetchone()["n"]
    if left <= 1:
        raise PartError("A part needs at least one name, or customers can't order it.")
    conn.execute("DELETE FROM part_aliases WHERE part_id = %s AND id = %s", (part_id, name_id))


def customers(conn: Connection, search: str, page: int, size: int, owes: bool = False) -> dict:
    rows = conn.execute(f"""
        SELECT c.id::text, c.name, {PHONE} AS phone, c.language, c.channel, c.note,
               count(o.id) AS orders,
               coalesce(sum(o.total_paise - {DUE}) FILTER (WHERE o.status = 'confirmed'),
                        0)::bigint AS spent_paise,
               coalesce(sum({DUE}), 0)::bigint AS owes_paise,
               max(o.created_at) AS last_order, count(*) OVER () AS found
        FROM customers c JOIN orders o ON o.customer_id = c.id AND o.status <> 'collecting'
        WHERE c.name ILIKE %(q)s OR {PHONE} LIKE %(q)s
        GROUP BY c.id HAVING NOT %(owes)s OR count(*) FILTER (WHERE {UNPAID}) > 0
        ORDER BY last_order DESC, c.id
        LIMIT %(n)s OFFSET %(skip)s""",  # noqa: S608
        {"q": like(search), "owes": owes, "n": size, "skip": (page - 1) * size}).fetchall()
    return {"customers": rows, "total": rows[0]["found"] if rows else 0}


def change_customer(conn: Connection, customer_id, name: str, phone: str | None,
                    note: str) -> dict | None:
    """A WhatsApp customer's number is the one they write from, so it can't be changed."""
    return conn.execute(f"""
        UPDATE customers c SET name = %s, note = %s,
               phone = CASE WHEN channel = 'whatsapp' THEN phone ELSE %s END,
               -- The customer confirmed the old number, not this one.
               -- Putting back the number they confirmed undoes a typing mistake.
               phone_verified_at = CASE
                   WHEN phone = %s THEN phone_verified_at
                   WHEN verified_phone = %s AND NOT EXISTS (
                       SELECT 1 FROM customers x WHERE x.channel = 'web' AND x.phone = %s
                       AND x.phone_verified_at IS NOT NULL) THEN now() END
        WHERE id = %s RETURNING id::text, name, {PHONE} AS phone, note""",  # noqa: S608
        (name, note, phone, phone, phone, phone, customer_id)).fetchone()


def customer_orders(conn: Connection, customer_id) -> list[dict]:
    return conn.execute("""
        SELECT o.id::text, o.order_no, o.status, o.total_paise, o.created_at,
               (SELECT array_agg(coalesce(p.name, l.raw_text) ORDER BY l.position)
                FROM order_lines l LEFT JOIN parts p ON p.id = l.part_id
                WHERE l.order_id = o.id) AS items
        FROM orders o WHERE o.customer_id = %s AND o.status <> 'collecting'
        ORDER BY o.created_at DESC LIMIT 50""", (customer_id,)).fetchall()
