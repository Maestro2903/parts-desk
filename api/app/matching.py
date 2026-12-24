"""Find catalogue parts for a customer's words. Confidence is computed here, never by a model."""

import re
from dataclasses import dataclass, field
from typing import Protocol

from psycopg import Connection
from rapidfuzz import fuzz

from .text import NUMBER_WORDS, POSITION_OF, find_vehicles, normalise, resolve_vehicle

SURE_SCORE = 0.82  # below this, ask
SURE_GAP = 0.08  # closer than this to the runner-up, ask
FLOOR = 0.55  # below this, it is not a candidate
MAX_OPTIONS = 4

FILLER = set(normalise(
    "venum vendum vennum kudunga kodunga anuppunga anna bhai sir please pls need want send give me "
    "i the a an for of my chahiye chaiye dena do bhejo ka ke ki ku kku pcs pc piece pieces nos no "
    "x vandi gaadi bike scooter and also order side "
    "வேண்டும் வேணும் கொடுங்க அனுப்புங்க அண்ணா எனக்கு க்கு चाहिए भेजो भेज दो दीजिए का के की मुझे भाई"
).split())
SET_WORDS = {normalise(w) for w in ("set", "sets", "செட்", "सेट")}
_NUMBER_WORDS = {normalise(w) for words in NUMBER_WORDS.values() for w in words.split()}


class Embedder(Protocol):
    def __call__(self, texts: list[str]) -> list[list[float]]: ...


@dataclass
class Candidate:
    part_id: str
    sku: str
    name: str
    score: float

    def as_json(self) -> dict:
        return {"part_id": self.part_id, "sku": self.sku, "name": self.name,
                "score": round(self.score, 3)}


@dataclass
class Match:
    method: str  # sku | name | meaning | none
    sure: bool
    candidates: list[Candidate] = field(default_factory=list)
    vehicle: str | None = None

    @property
    def best(self) -> Candidate | None:
        return self.candidates[0] if self.candidates else None


@dataclass
class _Part:
    id: str
    sku: str
    name: str
    extra: set[str]  # brand and size words that may appear in a request
    aliases: list[list[str]]
    models: set[str]


def _near(a: str, b: str) -> float:
    ratio = fuzz.ratio(a, b) / 100
    # Sizes must be exact: 10w30 is not nearly 20w40.
    if any(c.isdigit() for c in a + b):
        return 1.0 if a == b else 0.0
    return ratio if ratio >= 0.75 else 0.0


def _similarity(query: list[str], alias: list[str], extra: set[str]) -> float:
    asked = sum(max((_near(q, t) for t in [*alias, *extra]), default=0) for q in query)
    named = sum(max((_near(t, q) for q in query), default=0) for t in alias)
    score = 0.65 * asked / len(query) + 0.35 * named / len(alias)
    # "brakepad" and "brake pad" are the same request.
    joined_query, joined_alias = "".join(query), "".join(alias)
    if not any(c.isdigit() for c in joined_query + joined_alias):
        joined = fuzz.ratio(joined_query, joined_alias) / 100
        score = max(score, joined if joined >= 0.85 else 0)
    return score


def _words(text: str) -> list[str]:
    return [POSITION_OF.get(w, w) for w in normalise(text).split()]


def _load(conn: Connection) -> list[_Part]:
    rows = conn.execute("""
        SELECT p.id::text, p.sku, p.name, p.brand,
               (SELECT array_agg(a.alias) FROM part_aliases a WHERE a.part_id = p.id) AS aliases,
               (SELECT array_agg(f.model) FROM part_fitments f WHERE f.part_id = p.id) AS models
        FROM parts p WHERE p.active ORDER BY p.sku""").fetchall()
    parts = []
    for r in rows:
        # "Front Brake Pad - Bajaj Pulsar 150": only the part before the dash describes the part.
        name_words = set(_words(r["name"].split(" - ")[0]))
        parts.append(_Part(
            r["id"], r["sku"], r["name"], set(normalise(r["brand"]).split()) | name_words,
            [_words(a) for a in r["aliases"] or []], set(r["models"] or [])))
    return parts


def query_words(text: str) -> list[str]:
    _, rest = find_vehicles(text)
    words = [w for w in rest.split() if w not in FILLER and w not in _NUMBER_WORDS]
    # A lone small number is a quantity, but keep it if it is part of a size like "17 inch".
    keep = []
    for i, word in enumerate(words):
        nxt = words[i + 1] if i + 1 < len(words) else ""
        after_size = i > 0 and "/" in words[i - 1]
        if word.isdigit() and nxt != "inch" and not after_size:
            continue
        keep.append(POSITION_OF.get(word, word))
    return keep


def _own_sides(query: list[str], said: str) -> list[str]:
    """Take front, rear, left and right only from the customer. A model can drop or swap them."""
    words = set(_words(said))
    for sides in ({"front", "rear"}, {"left", "right"}):
        theirs = sides & words
        query = [w for w in query if w not in sides] + (list(theirs) if len(theirs) == 1 else [])
    return query


def match_part(conn: Connection, texts: list[str], vehicle_text: str | None,
               embed: Embedder | None = None, said: str | None = None) -> Match:
    """`texts` are alternative wordings of one item, such as the original and its English name.
    `said` is what the customer wrote about it, when some of `texts` came from a model."""
    texts = [t for t in texts if t and t.strip()]
    named_vehicles = find_vehicles(" ".join([*texts, vehicle_text or "", said or ""]))[0]
    if len(named_vehicles) > 1:
        vehicle = None
    else:
        vehicle = named_vehicles[0] if named_vehicles else resolve_vehicle(vehicle_text)
    vehicle_unknown = bool(vehicle_text and vehicle_text.strip()) and vehicle is None
    parts = _load(conn)

    for text in texts:
        for part in parts:
            if normalise(part.sku) in normalise(text):
                # A part number for the wrong vehicle is a contradiction, so it is asked about.
                fits = not (vehicle and part.models) or vehicle in part.models
                found = Candidate(part.id, part.sku, part.name, 1.0)
                return Match("sku", fits, [found], vehicle)

    # The whole name, as the customer's own parts list and "Order again" write it.
    for text in [*texts, said or ""]:
        name = re.sub(r"(?: x)? \d+$", "", normalise(text))
        named = [p for p in parts if name and normalise(p.name) in (name, normalise(text))]
        if len(named) == 1:
            found = Candidate(named[0].id, named[0].sku, named[0].name, 1.0)
            return Match("name", True, [found], vehicle)

    fitting = [p for p in parts if not p.models or not vehicle or vehicle in p.models]
    queries = [q for q in (query_words(t) for t in texts) if q]
    if said:
        queries = [q for q in (_own_sides(q, said) for q in queries) if q]
    # "2 set brake pad" is not a different part, but "chain set" is, so try it both ways.
    queries += [short for q in queries
                if (short := [w for w in q if w not in SET_WORDS]) and short != q]
    scored = []
    for part in fitting:
        score = max((_similarity(q, a, part.extra) for q in queries for a in part.aliases),
                    default=0.0)
        if score >= FLOOR:
            scored.append(Candidate(part.id, part.sku, part.name, score))
    scored.sort(key=lambda c: (-c.score, c.sku))

    models = {p.id: p.models for p in parts}
    if scored:
        best = scored[0]
        gap = best.score - scored[1].score if len(scored) > 1 else 1.0
        # "for R15" when we do not know that bike must never pick a bike-specific part.
        wrong_bike_risk = vehicle_unknown and bool(models[best.part_id])
        if best.score >= SURE_SCORE and gap >= SURE_GAP and not wrong_bike_risk:
            return Match("name", True, scored[:MAX_OPTIONS], vehicle)
        return Match("name", False,
                     [c for c in scored if best.score - c.score < 0.2], vehicle)

    if embed and queries:
        nearby = _by_meaning(conn, " ".join(queries[0]), {p.id for p in fitting}, embed)
        if nearby:
            # Meaning search only ever suggests options. It never decides alone.
            return Match("meaning", False, nearby[:MAX_OPTIONS], vehicle)
    return Match("none", False, [], vehicle)


def _by_meaning(conn: Connection, text: str, allowed: set[str], embed: Embedder) -> list[Candidate]:
    try:
        vector = str(embed([text])[0])
    except Exception:  # search still works without it
        return []
    rows = conn.execute("""
        SELECT p.id::text, p.sku, p.name, max(1 - (a.embedding <=> %(v)s::vector)) AS score
        FROM part_aliases a JOIN parts p ON p.id = a.part_id
        WHERE a.embedding IS NOT NULL AND p.id = ANY(%(ids)s::uuid[])
        GROUP BY p.id ORDER BY score DESC, p.sku LIMIT %(n)s""",
        {"v": vector, "ids": list(allowed), "n": MAX_OPTIONS}).fetchall()
    return [Candidate(r["id"], r["sku"], r["name"], r["score"]) for r in rows if r["score"] >= 0.6]
