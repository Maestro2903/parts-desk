"""Everything the shop side reads and changes about parts, plus the overview figures."""

import re

from psycopg import Connection

from .text import VEHICLES, script_language

CODE = {"brakes": "BRK", "cables": "CBL", "engine": "ENG", "filters": "FLT", "drive": "DRV",
        "body": "BDY", "electrical": "ELC", "oils": "OIL", "tyres": "TYR"}
LOW = 3


class PartError(Exception):
    pass


def get_part(conn: Connection, part_id) -> dict | None:
    return conn.execute("""
        SELECT id::text, sku, name, brand, category, unit, price_paise, stock_qty
        FROM parts WHERE id = %s AND active""", (part_id,)).fetchone()


def like(text: str) -> str:
    """A search pattern where % and _ mean themselves."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", text.strip()) + "%"


def summary(conn: Connection, days: int) -> dict:
    """Totals only, with no customer details, so a visitor may see them too."""
    span = {"d": days}
    totals = conn.execute("""
        WITH o AS (SELECT *, (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                          (now() AT TIME ZONE 'Asia/Kolkata')::date AS today
                   FROM orders WHERE status <> 'collecting')
        SELECT count(*) FILTER (WHERE status = 'awaiting_approval') AS waiting,
               count(*) FILTER (WHERE status = 'awaiting_approval' AND needs_person) AS needs_look,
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
        FROM o""", span).fetchone()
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
        WHERE active AND stock_qty <= %s ORDER BY stock_qty, name LIMIT 6""", (LOW,)).fetchall()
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


def part_detail(conn: Connection, part_id, customer_id: str | None) -> dict | None:
    """One part. A visitor sees only their own orders for it, and no staff changes."""
    part = get_part(conn, part_id)
    if not part:
        return None
    scope = {"p": part_id, "c": customer_id}
    return {
        "part": part,
        "fits": [r["name"] for r in conn.execute(
            "SELECT make || ' ' || model AS name FROM part_fitments WHERE part_id = %s "
            "ORDER BY name", (part_id,))],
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
            WHERE l.part_id = %(p)s AND o.status IN ('awaiting_approval', 'confirmed', 'rejected')
              AND (%(c)s::uuid IS NULL OR o.customer_id = %(c)s::uuid)
            ORDER BY o.created_at DESC LIMIT 5""", scope).fetchall(),
        "changes": [] if customer_id else conn.execute("""
            SELECT h.id, h.field, h.old_value, h.new_value, h.created_at, s.name AS actor
            FROM part_changes h JOIN staff s ON s.id = h.staff_id
            WHERE h.part_id = %s ORDER BY h.id DESC LIMIT 10""", (part_id,)).fetchall(),
    }


def update_part(conn: Connection, part_id, staff_id, changes: dict) -> dict | None:
    before = conn.execute("SELECT stock_qty, price_paise FROM parts WHERE id = %s AND active "
                          "FOR UPDATE", (part_id,)).fetchone()
    if not before:
        return None
    for field, value in changes.items():
        if value != before[field]:
            conn.execute("INSERT INTO part_changes (part_id, staff_id, field, old_value, "
                         "new_value) VALUES (%s, %s, %s, %s, %s)",
                         (part_id, staff_id, field, before[field], value))
    # A count set by hand is also the level the demo refills to, so a refill never undoes it.
    conn.execute("""
        UPDATE parts SET stock_qty = coalesce(%(stock)s, stock_qty),
               demo_stock_qty = coalesce(%(stock)s, demo_stock_qty),
               price_paise = coalesce(%(price)s, price_paise), updated_at = now()
        WHERE id = %(id)s""",
        {"id": part_id, "stock": changes.get("stock_qty"),
         "price": changes.get("price_paise")})
    return get_part(conn, part_id)


def add_part(conn: Connection, staff_id, name: str, category: str, price_paise: int,
             stock_qty: int, vehicle: str | None, names: list[str]) -> dict:
    full = f"{name} - {VEHICLES[vehicle][0]} {vehicle}" if vehicle else name
    if conn.execute("SELECT 1 FROM parts WHERE active AND lower(name) = lower(%s)",
                    (full,)).fetchone():
        raise PartError(f"{full} is already in the list.")
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('new part number'))")
    code = CODE[category]
    last = conn.execute(r"SELECT coalesce(max(substring(sku FROM '\d+$')::int), 100) AS n "
                        r"FROM parts WHERE sku ~ %s", (rf"^{code}-\d+$",)).fetchone()["n"]
    part_id = conn.execute("""
        INSERT INTO parts (sku, name, brand, category, price_paise, stock_qty, demo_stock_qty)
        VALUES (%s, %s, 'Shop', %s, %s, %s, %s) RETURNING id""",
        (f"{code}-{last + 1}", full, category, price_paise, stock_qty, stock_qty)).fetchone()["id"]
    if vehicle:
        conn.execute("INSERT INTO part_fitments (part_id, make, model) VALUES (%s, %s, %s)",
                     (part_id, VEHICLES[vehicle][0], vehicle))
    for alias in [name, *names]:
        add_name(conn, part_id, alias)
    conn.execute("INSERT INTO part_changes (part_id, staff_id, field, new_value) "
                 "VALUES (%s, %s, 'added', %s)", (part_id, staff_id, stock_qty))
    return get_part(conn, part_id)


def add_name(conn: Connection, part_id, alias: str) -> None:
    """Teach the matcher another word customers use for a part."""
    conn.execute("INSERT INTO part_aliases (part_id, alias, language) VALUES (%s, %s, %s) "
                 "ON CONFLICT (part_id, alias) DO NOTHING",
                 (part_id, alias.strip().lower(), script_language(alias) or "en"))


def remove_name(conn: Connection, part_id, name_id: int) -> None:
    conn.execute("SELECT 1 FROM parts WHERE id = %s FOR UPDATE", (part_id,))
    left = conn.execute("SELECT count(*) AS n FROM part_aliases WHERE part_id = %s",
                        (part_id,)).fetchone()["n"]
    if left <= 1:
        raise PartError("A part needs at least one name, or customers can't order it.")
    conn.execute("DELETE FROM part_aliases WHERE part_id = %s AND id = %s", (part_id, name_id))
