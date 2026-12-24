"""When stock is short: offer the customer what the shop has, and act on the answer.

Staff see the message before it goes. Prices, quantities and totals in it come from the database.
A yes only changes the draft. Staff still approve the order.
"""

from psycopg import Connection
from psycopg.types.json import Jsonb

from . import orders
from .orders import OrderError
from .replies import T, rupees, say
from .text import choice_number, normalise

# Long enough to answer overnight. After that anyone can have the parts.
HOLD_HOURS = 24

ANSWERS = {"yes": "offer_yes", "wait": "offer_wait", "cancel": "offer_cancel"}
# Only a message that is nothing but this is an answer. Anything longer goes to staff.
WORDS = {
    "yes": """yes|yes please|yes ok|ok|okay|ok ok|k|fine|its ok|it is ok|thats fine|sure|send it|
        go ahead|yes send|sari|seri|sari anuppunga|ok sari|aama|ama|amam|haan|han|ha|haan ji|
        ji haan|theek hai|thik hai|ok hai|chalega|சரி|ஆமா|ஆமாம்|ஆம்|ஓகே|சரி அனுப்புங்க|हाँ|हां|जी हाँ|
        हाँ जी|        ठीक है|ओके|चलेगा|हाँ भेज दो""",
    "wait": """wait|i will wait|ill wait|i can wait|wait pannaren|wait panren|wait karunga|
        wait karenge|காத்திருக்கிறேன்|வெயிட் பண்றேன்|रुकूंगा|इंतज़ार करूँगा|इंतजार करूंगा""",
}
SAID = {normalise(w): answer for answer, words in WORDS.items()
        for w in " ".join(words.split()).split("|") if normalise(w)}


def options(order_no: int, language: str, some: bool) -> list[str]:
    keys = ["offer_yes", "offer_wait"] if some else ["offer_wait"]
    return [say(k, language, no=order_no) for k in (*keys, "offer_cancel")]


def draft(conn: Connection, order: dict, changes: list[dict], note: str = "") -> dict:
    """The offer and its message. Without changes, each short line gets what is left."""
    if any(not x["part_id"] or not x["qty"] for x in order["lines"]):
        raise OrderError("Choose a part and a quantity for every line first.")
    if order["status"] != "awaiting_approval":
        raise OrderError("Only orders waiting for approval can be changed.", "stale")
    wanted = {c["line_id"]: c for c in changes}
    if set(wanted) - {x["id"] for x in order["lines"]}:
        raise OrderError("This order changed since you opened it. Check it again.", "stale")
    ids = {x["part_id"] for x in order["lines"]} | {c["part_id"] for c in changes}
    parts = {p["id"]: p for p in conn.execute(
        "SELECT id::text, name, price_paise, free_stock(id, %s) AS left "
        "FROM parts WHERE id = ANY(%s::uuid[])", (order["id"], list(ids)))}
    language, lines, news = order["language"], [], []
    left = {i: p["left"] for i, p in parts.items()}
    for line in order["lines"]:
        change = wanted.get(line["id"], {"part_id": line["part_id"], "qty": line["qty"]})
        part = parts.get(change["part_id"])
        if not part:
            raise OrderError("One of the chosen parts is not in the catalogue.")
        # Two lines can share a part, so the first one takes its share before the second.
        qty = min(change["qty"], left[part["id"]])
        if line["id"] in wanted and qty < change["qty"]:
            raise OrderError(f"Only {left[part['id']]} of {part['name']} left to offer.")
        left[part["id"]] -= qty
        old = parts[line["part_id"]]
        swapped = part["id"] != old["id"]
        lines.append({"line_id": line["id"], "part_id": part["id"], "name": part["name"],
                      "instead_of": old["name"] if swapped else None, "asked": line["qty"],
                      "qty": qty, "price_paise": part["price_paise"]})
        if swapped and qty:
            news.append(say("offer_swap", language, old=old["name"], new=part["name"]))
        elif not qty:
            news.append(say("offer_none", language, name=old["name"]))
        elif qty < line["qty"]:
            news.append(say("offer_less", language, name=old["name"], asked=line["qty"], qty=qty))
    if not news:
        raise OrderError("Nothing to ask. There is enough stock for this order.", "enough")
    kept = [x for x in lines if x["qty"]]
    worth = sum(x["qty"] * x["price_paise"] for x in kept)
    total = worth - order["discount_paise"] + order["delivery_paise"] if kept else 0
    if kept and order["discount_paise"] > worth - 100:
        raise OrderError("The discount is more than these parts cost. Make it smaller first.")
    choices = options(order["order_no"], language, bool(kept))
    rows = [f"{x['qty']} x {x['name']}: {rupees(x['qty'] * x['price_paise'])}" for x in kept]
    extras = [say(k, language, total=rupees(order[f"{k}_paise"]))
              for k in ("discount", "delivery") if kept and order[f"{k}_paise"]]
    if kept:
        offer = [say("offer_have", language), *rows, *extras,
                 say("total", language, total=rupees(total)), "", *([note, ""] if note else []),
                 say("offer_held", language, hours=HOLD_HOURS), say("offer_ok", language)]
    else:
        offer = [*([note, ""] if note else []), say("offer_ask_wait", language)]
    body = "\n".join([say("offer_short", language, no=order["order_no"]), *news, "", *offer,
                      *(f"{i}. {o}" for i, o in enumerate(choices, 1))])
    return {"lines": lines, "total_paise": total, "options": choices, "body": body}


def send(conn: Connection, order: dict, staff_id, changes: list[dict], note: str) -> dict:
    # Two offers of the last piece wait for each other here, so only one of them gets it.
    conn.execute("SELECT id FROM parts WHERE id = ANY(%s::uuid[]) ORDER BY id FOR NO KEY UPDATE",
                 (list({x["part_id"] for x in order["lines"] if x["part_id"]}
                       | {c["part_id"] for c in changes}),))
    made = draft(conn, order, changes, note)
    orders.close_offers(conn, order["id"])
    conn.execute("""
        INSERT INTO offers (order_id, staff_id, lines, total_paise, options, body, held_until)
        VALUES (%s, %s, %s, %s, %s, %s, now() + make_interval(hours => %s))""",
        (order["id"], staff_id, Jsonb(made["lines"]), made["total_paise"],
         Jsonb(made["options"]), made["body"], HOLD_HOURS))
    conn.execute("UPDATE orders SET version = version + 1, updated_at = now() WHERE id = %s",
                 (order["id"],))
    orders.log_event(conn, order["id"], f"staff:{staff_id}", "offered",
                     after={"total_paise": made["total_paise"]})
    return made


def tapped(text: str) -> tuple[str, int] | None:
    """A choice from an offer, even an old one. Each choice names its order."""
    number = next((int(w) for w in normalise(text).split() if w.isdigit()), None)
    if number is None:
        return None
    for answer, key in ANSWERS.items():
        if normalise(text) in {normalise(x.format(no=number)) for x in T[key].values()}:
            return answer, number
    return None


def understood(text: str, choices: list[str]) -> str | None:
    """A typed answer to the offer that was just sent, or None if a person should read it."""
    number = choice_number(text)
    if number is not None:
        picked = tapped(choices[number - 1]) if 1 <= number <= len(choices) else None
        return picked and picked[0]
    said = SAID.get(normalise(text)) or ("yes" if text.strip() == "👍" else None)
    if said == "yes" and len(choices) < 3:
        return "wait"  # there was nothing to offer, and the question was whether to wait
    return said


def settle(conn: Connection, order_id, answer: str, actor: str) -> bool:
    """Apply a yes or a wait. False if the offer is no longer open."""
    order = orders.lock(conn, order_id)
    offer = conn.execute("SELECT * FROM offers WHERE order_id = %s AND status = 'open'",
                         (order_id,)).fetchone()
    if not offer or order["status"] != "awaiting_approval":
        return False
    if answer == "yes" and not any(x["qty"] for x in offer["lines"]):
        if actor == "customer":
            return False  # they tapped "yes" on an older offer
        raise OrderError("There is nothing in this offer to say yes to.")
    conn.execute("SELECT id FROM parts WHERE id = ANY(%s::uuid[]) ORDER BY id FOR NO KEY UPDATE",
                 ([x["part_id"] for x in offer["lines"]],))
    before = orders.snapshot(conn, order_id)
    conn.execute("UPDATE offers SET status = %s, answered_at = now() WHERE id = %s",
                 ("accepted" if answer == "yes" else "waiting", offer["id"]))
    reasons = []
    if answer == "yes":
        if all(x["stock_ok"] for x in orders.get_lines(conn, order_id)):
            reasons.append("They agreed to less, but there is enough for the full order now")
        for line in offer["lines"]:
            if not line["qty"]:
                conn.execute("DELETE FROM order_lines WHERE id = %s", (line["line_id"],))
            else:
                conn.execute("""
                    UPDATE order_lines SET qty = %(q)s, part_id = %(p)s,
                           match_method = CASE WHEN part_id = %(p)s THEN match_method
                                               ELSE 'customer' END
                    WHERE id = %(l)s""",
                    {"q": line["qty"], "p": line["part_id"], "l": line["line_id"]})
        if orders.reprice(conn, order_id) != offer["total_paise"]:
            reasons.append(f"A price changed. They agreed to {rupees(offer['total_paise'])}")
        enough = all(x["stock_ok"] for x in orders.get_lines(conn, order_id))
        if not enough:
            reasons.append("Stock changed again after they were asked")
        # Keep the parts while staff approve, unless someone else has them by now.
        conn.execute("UPDATE offers SET held_until = CASE WHEN %s "
                     "THEN now() + make_interval(hours => %s) END WHERE id = %s",
                     (enough, HOLD_HOURS, offer["id"]))
    orders.recheck(conn, order_id, reasons)
    orders.log_event(conn, order_id, actor, "offer_yes" if answer == "yes" else "offer_wait",
                     before, orders.snapshot(conn, order_id))
    return True
