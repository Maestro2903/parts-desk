"""Made-up past orders, so the overview and order lists have something to show in the demo."""

import random

from psycopg import Connection
from psycopg.types.json import Jsonb

from .seed import STAFF_EMAIL

PEOPLE = [("Arun Garage", "ta"), ("Meena Two Wheelers", "ta"), ("Kavin Motors", "ta"),
          ("Ravi Bike Point", "hi"), ("Sunita Auto Works", "hi"), ("Farhan Cycles", "en"),
          ("Lakshmi Service", "ta"), ("Joseph Bikes", "en"), ("Imran Repairs", "hi"),
          ("Priya Scooters", "en"), ("Selvam Workshop", "ta"), ("Deepak Riders", "hi")]


def add_samples(conn: Connection, count: int = 84) -> int:
    """Runs once. Sample customers have an ID starting "sample:", and stock is left alone."""
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('sample orders'))")
    if conn.execute("SELECT 1 FROM customers "
                    "WHERE external_id LIKE 'sample:%' LIMIT 1").fetchone():
        return 0
    rng = random.Random(7)
    staff = conn.execute("SELECT id FROM staff WHERE email = %s", (STAFF_EMAIL,)).fetchone()["id"]
    parts = conn.execute("SELECT id, name, price_paise, sku FROM parts WHERE active "
                         "ORDER BY sku").fetchall()
    # A few parts sell far more than the rest, as in a real shop.
    rng.shuffle(parts)
    weights = [1 / (i + 2) for i in range(len(parts))]
    people = [conn.execute(
        "INSERT INTO customers (channel, external_id, name, language) "
        "VALUES ('web', %s, %s, %s) RETURNING id", (f"sample:{i}", name, language)).fetchone()["id"]
        for i, (name, language) in enumerate(PEOPLE)]
    ages = sorted((rng.uniform(1, 59) for _ in range(count)), reverse=True)
    for n, age in enumerate(ages):
        customer = rng.choice(people)
        chosen = {}
        for part in rng.choices(parts, weights, k=rng.choice([1, 1, 2, 2, 3, 4])):
            chosen[part["id"]] = part
        lines = [(p, rng.choice([1, 1, 1, 2, 2, 4])) for p in chosen.values()]
        total = sum(p["price_paise"] * q for p, q in lines)
        text = ", ".join(f"{p['name']} x {q}" for p, q in lines)
        # Shop hours only: a whole number of days back, at a time between 9:30 am and 7:30 pm.
        when = conn.execute(
            "SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date - %s::int + time '09:30' "
            "+ make_interval(mins => %s)) AT TIME ZONE 'Asia/Kolkata' AS t",
            (int(age) or 1, rng.randrange(600))).fetchone()["t"]
        wait = rng.randrange(2, 26)
        status = "rejected" if rng.random() < 0.1 else "confirmed"
        message = conn.execute("""
            INSERT INTO messages (channel, external_id, customer_id, direction, kind, body, status,
                                  created_at)
            VALUES ('web', %s, %s, 'in', 'text', %s, 'done', %s) RETURNING id""",
            (f"sample:{n}", customer, text, when)).fetchone()["id"]
        order = conn.execute("""
            INSERT INTO orders (customer_id, source_message_id, status, total_paise, approved_by,
                                approved_at, created_at, updated_at, person_reasons)
            VALUES (%(c)s, %(m)s, %(s)s, %(t)s, %(by)s,
                    %(at)s::timestamptz + make_interval(mins => %(w)s), %(at)s, %(at)s, %(r)s)
            RETURNING id""",
            {"c": customer, "m": message, "s": status, "t": total, "at": when, "w": wait,
             "by": staff, "r": ["Out of stock"] if status == "rejected" else []}).fetchone()["id"]
        conn.execute("UPDATE messages SET order_id = %s WHERE id = %s", (order, message))
        for position, (part, qty) in enumerate(lines, 1):
            conn.execute("""
                INSERT INTO order_lines (order_id, position, raw_text, part_id, qty,
                                         unit_price_paise, match_method, match_score, stock_ok)
                VALUES (%s, %s, %s, %s, %s, %s, 'exact', 1, true)""",
                (order, position, part["name"], part["id"], qty, part["price_paise"]))
        after = {"reason": "Out of stock"} if status == "rejected" else {"total_paise": total}
        conn.execute("""
            INSERT INTO order_events (order_id, actor, action, after, created_at) VALUES
            (%(o)s, 'agent', 'submitted', %(t)s, %(at)s),
            (%(o)s, %(by)s, %(what)s, %(a)s, %(at)s::timestamptz + make_interval(mins => %(w)s))""",
            {"o": order, "t": Jsonb({"total_paise": total}), "at": when, "w": wait,
             "by": f"staff:{staff}", "what": "approved" if status == "confirmed" else "rejected",
             "a": Jsonb(after)})
    return count
