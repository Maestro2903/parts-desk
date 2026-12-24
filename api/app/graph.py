"""The conversation flow for one message, as a LangGraph graph.

load -> answer (a question is open) -> submit
     -> read -> match -> ask | submit
             -> talk (price, status, change, greeting)
All state that matters lives in Postgres, inside the caller's transaction.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from psycopg import Connection
from psycopg.types.json import Jsonb

from . import orders
from .extract import Extraction, ExtractionFailed, Extractor, Item, Usage, rule_extract
from .matching import Embedder, Match, match_part, query_words
from .replies import order_sent, rupees, say
from .text import choice_number, find_vehicles, normalise, numbers_in, script_language

log = logging.getLogger("parts_desk")


@dataclass
class Context:
    conn: Connection
    extract: Extractor
    embed: Embedder | None
    record_usage: Callable[[Usage], None]


class State(TypedDict, total=False):
    message: dict
    customer: dict
    language: str
    question: dict | None
    extraction: Extraction
    model_failed: bool
    lines: list[dict]
    order_id: str
    reasons: list[str]
    reply: str
    reply_kind: str
    options: list[str]


Run = Runtime[Context]


def load(state: State, runtime: Run) -> State:
    question = runtime.context.conn.execute("""
        SELECT c.*, l.raw_text, l.vehicle FROM clarifications c
        JOIN orders o ON o.id = c.order_id JOIN order_lines l ON l.id = c.order_line_id
        WHERE o.customer_id = %s AND o.status = 'collecting' AND c.answer_message_id IS NULL""",
        (state["customer"]["id"],)).fetchone()
    return {"question": question, "language": state["customer"]["language"], "reasons": []}


def _pick(answer: str, options: list[dict]) -> dict | None:
    """Work out which option an answer means, or None if it isn't clear."""
    clean = normalise(answer)
    for option in options:
        if clean in (normalise(option["name"]), normalise(option["sku"])):
            return option
    number = choice_number(answer)
    if number is not None:
        return options[number - 1] if 1 <= number <= len(options) else None
    vehicles, _ = find_vehicles(answer)
    left = [o for o in options if find_vehicles(o["name"])[0] == vehicles] if vehicles else options
    if len(left) == 1:
        return left[0]
    # Keep only words that tell the remaining options apart.
    names = [set(normalise(o["name"]).split()) for o in left]
    shared = set.intersection(*names) if names else set()
    words = set(query_words(answer)) | {w for w in clean.split() if "/" in w}
    hits = [len(words & (n - shared)) for n in names]
    top = max(hits, default=0)
    return left[hits.index(top)] if top and hits.count(top) == 1 else None


def answer(state: State, runtime: Run) -> State:
    """Use the reply to our one question. If it doesn't settle it, a person takes over."""
    conn, q, text = runtime.context.conn, state["question"], state["message"]["body"]
    line_id, order_id, reasons = q["order_line_id"], q["order_id"], []
    if q["kind"] == "choice":
        chosen = _pick(text, q["options"])
        if chosen:
            conn.execute("""UPDATE order_lines SET part_id = %s, match_method = 'customer',
                            match_score = 1 WHERE id = %s""", (chosen["part_id"], line_id))
    elif q["kind"] == "quantity":
        counts = numbers_in(text)
        if len(counts) == 1 and counts[0] > 0:
            conn.execute("UPDATE order_lines SET qty = %s WHERE id = %s", (counts[0], line_id))
    else:
        found = match_part(conn, [text, f"{q['raw_text']} {text}"], q["vehicle"],
                           runtime.context.embed)
        conn.execute("""UPDATE order_lines SET part_id = %s, match_method = %s, match_score = %s,
                        candidates = %s, vehicle = %s WHERE id = %s""",
                     (found.best.part_id if found.sure else None, found.method,
                      found.best.score if found.best else 0,
                      Jsonb(_choices(conn, found)), found.vehicle, line_id))
    settled = conn.execute("SELECT part_id, qty FROM order_lines WHERE id = %s",
                           (line_id,)).fetchone()
    target = "qty" if q["kind"] == "quantity" else "part_id"
    if settled[target] is None:
        reasons.append(f'Unclear answer from customer: "{text[:120]}"')
    elif target == "part_id" and len(numbers_in(text)) > 1:
        reasons.append(f'Answer may include more than one request: "{text[:120]}"')
    conn.execute("UPDATE clarifications SET answer_message_id = %s WHERE id = %s",
                 (state["message"]["id"], q["id"]))
    conn.execute("UPDATE messages SET order_id = %s WHERE id = %s",
                 (order_id, state["message"]["id"]))
    return {"order_id": str(order_id), "reasons": reasons}


def read(state: State, runtime: Run) -> State:
    text, failed = state["message"]["body"], False
    try:
        extraction, usage = runtime.context.extract(text)
    except ExtractionFailed as error:
        log.warning("model could not read message %s: %s", state["message"]["id"], error)
        runtime.context.record_usage(error.usage)
        extraction, usage = rule_extract(text)
        failed = True
    if usage.model != "rules":
        runtime.context.record_usage(usage)
    reasons = []
    if usage.dropped:
        reasons.append("Check the message. It may also ask for: " + ", ".join(usage.dropped))
        if not extraction.items:  # better to ask about their own words than to say hello
            extraction = extraction.model_copy(update={"items": rule_extract(text)[0].items})
    # The script on screen is certain; the model's guess is only used for Roman letters.
    language = script_language(text) or extraction.language
    runtime.context.conn.execute("UPDATE customers SET language = %s WHERE id = %s",
                                 (language, state["customer"]["id"]))
    return {"extraction": extraction, "model_failed": failed, "language": language,
            "reasons": reasons}


def _checked_qty(quantity: int | None, text: str) -> int | None:
    """Accept a quantity only if that number is really in the customer's message."""
    return quantity if quantity and quantity > 0 and quantity in numbers_in(text) else None


def _said(state: State, item: Item) -> str:
    """With one item, the whole message is about it, so nothing the model left out is lost."""
    return state["message"]["body"] if len(state["extraction"].items) == 1 else item.text


def _choices(conn: Connection, found: Match) -> list[dict]:
    """Candidates by name, with the brand added where two parts share one."""
    choices = [c.as_json() for c in found.candidates]
    names = [c["name"] for c in choices]
    for choice in choices:
        if names.count(choice["name"]) > 1:
            brand = conn.execute("SELECT brand FROM parts WHERE id = %s",
                                 (choice["part_id"],)).fetchone()["brand"]
            choice["name"] = f"{choice['name']} ({brand})"
    return choices


def match(state: State, runtime: Run) -> State:
    text = state["message"]["body"]
    lines = []
    for item in state["extraction"].items[:30]:
        found: Match = match_part(runtime.context.conn, [item.text, item.english], item.vehicle,
                                  runtime.context.embed, _said(state, item))
        lines.append({
            "raw_text": item.text[:200], "vehicle": found.vehicle or item.vehicle,
            "part_id": found.best.part_id if found.sure else None,
            "qty": _checked_qty(item.quantity, text), "method": found.method,
            "score": found.best.score if found.best else 0,
            "candidates": _choices(runtime.context.conn, found)})
    order_id = orders.create_order(runtime.context.conn, state["customer"]["id"],
                                   state["message"]["id"], lines)
    reasons = list(state["reasons"])
    if state["model_failed"]:
        reasons.append("The model was unavailable, so check every line")
    if len(state["extraction"].items) > 30:
        reasons.append("More than 30 items in one message")
    return {"order_id": order_id, "reasons": reasons}


def ask(state: State, runtime: Run) -> State:
    """Ask about the first doubtful line only. Other doubts go to staff."""
    conn, language = runtime.context.conn, state["language"]
    lines = orders.get_lines(conn, state["order_id"])
    line = next((x for x in lines if not x["part_id"]), None)
    options: list[dict] = []
    if line and 1 < len(line["candidates"]) <= 10:
        kind, options = "choice", line["candidates"]
        text = say("choice", language, item=line["raw_text"])
        text += "\n" + "\n".join(f"{i}. {o['name']}" for i, o in enumerate(options, 1))
    elif line:
        kind = "details"
        text = say("details", language, item=line["raw_text"])
    else:
        line = next(x for x in lines if not x["qty"])
        kind = "quantity"
        text = say("quantity", language, item=line["part_name"])
    conn.execute("""INSERT INTO clarifications (order_id, order_line_id, kind, question, options)
                    VALUES (%s, %s, %s, %s, %s)""",
                 (state["order_id"], line["id"], kind, text, Jsonb(options)))
    for reason in state["reasons"]:
        orders.flag(conn, state["order_id"], reason)
    return {"reply": text, "reply_kind": "question", "options": [o["name"] for o in options]}


def submit(state: State, runtime: Run) -> State:
    conn = runtime.context.conn
    earlier = conn.execute("SELECT person_reasons FROM orders WHERE id = %s",
                           (state["order_id"],)).fetchone()["person_reasons"]
    orders.submit(conn, state["order_id"], [*earlier, *state["reasons"]])
    return {"reply": order_sent(orders.get_order(conn, state["order_id"]), state["language"])}


def talk(state: State, runtime: Run) -> State:
    conn, language = runtime.context.conn, state["language"]
    intent = state["extraction"].intent
    latest = conn.execute("""SELECT id, order_no, status FROM orders WHERE customer_id = %s
                             ORDER BY created_at DESC LIMIT 1""",
                          (state["customer"]["id"],)).fetchone()
    if intent == "price":
        rows = []
        for item in state["extraction"].items[:10]:
            found = match_part(conn, [item.text, item.english], item.vehicle,
                               runtime.context.embed, _said(state, item))
            if found.sure:
                p = conn.execute("SELECT name, price_paise, unit, "
                                 "free_stock(id, NULL) AS stock_qty FROM parts "
                                 "WHERE id = %s", (found.best.part_id,)).fetchone()
                stock = say("in_stock" if p["stock_qty"] else "out_of_stock", language)
                rows.append(say("price", language, name=p["name"], unit=p["unit"],
                                price=rupees(p["price_paise"]), stock=stock))
        return {"reply": "\n".join(rows) or say("price_unsure", language)}
    if intent in ("change", "status"):
        if not latest:
            return {"reply": say("no_open_order", language)}
        if latest["status"] in ("confirmed", "rejected") and intent == "status":
            return {"reply": say(latest["status"], language, no=latest["order_no"])}
        if intent == "status":
            return {"reply": say("waiting", language, no=latest["order_no"])}
        if latest["status"] not in ("awaiting_approval", "confirmed"):
            return {"reply": say("no_open_order", language)}
        orders.flag(conn, latest["id"], f'Customer asked for a change: '
                                        f'"{state["message"]["body"][:200]}"')
        conn.execute("UPDATE messages SET order_id = %s WHERE id = %s",
                     (latest["id"], state["message"]["id"]))
        return {"reply": say("change_sent", language, no=latest["order_no"])}
    return {"reply": say("greeting", language)}


def after_read(state: State) -> str:
    found = state["extraction"]
    return "match" if found.intent == "order" and found.items else "talk"


def after_match(state: State, runtime: Run) -> str:
    lines = orders.get_lines(runtime.context.conn, state["order_id"])
    return "ask" if any(not x["part_id"] or not x["qty"] for x in lines) else "submit"


def build():
    g = StateGraph(State, context_schema=Context)
    for node in (load, answer, read, match, ask, submit, talk):
        g.add_node(node.__name__, node)
    g.add_edge(START, "load")
    g.add_conditional_edges("load", lambda s: "answer" if s["question"] else "read",
                            ["answer", "read"])
    g.add_conditional_edges("read", after_read, ["match", "talk"])
    g.add_conditional_edges("match", after_match, ["ask", "submit"])
    g.add_edge("answer", "submit")
    for last in ("ask", "submit", "talk"):
        g.add_edge(last, END)
    return g.compile()


GRAPH = build()
