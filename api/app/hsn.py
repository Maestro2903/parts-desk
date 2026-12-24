"""HSN codes: the official list, search, and what to look at in the shop's own codes.

data/hsn.tsv.gz holds the goods codes of the GST portal's HSN list, as converted by
github.com/mhdstk/gst-master-data (MIT) in April 2026.

RATES covers only what a spare parts shop sells. It is read from the West Bengal tax department's
consolidated chart of goods, as amended up to 31 March 2026 (comtax.wb.gov.in).
"""

import gzip
import re
from functools import cache
from pathlib import Path

LIST = Path(__file__).parent / "data" / "hsn.tsv.gz"
# Vehicles, engines, electrical, tyres, oils: what a spare parts shop sells.
LIKELY = {"87": 0, "85": 1, "84": 1, "40": 2, "27": 2, "38": 3, "70": 3, "73": 4, "68": 4, "34": 4}

# The usual code for each kind of part, first match wins. Parts made for motorcycles go under
# 8714, except the kinds the tariff names elsewhere. The accountant has the last word.
USUAL = [
    (r"air filter|air cleaner", "84213100"), (r"oil filter|petrol filter|fuel filter", "84212300"),
    (r"spark plug", "85111000"), (r"\bhorn\b", "85123010"),
    (r"led .*bulb|bulb .*led", "85395200"), (r"bulb", "85392120"),
    (r"indicator|head ?light|tail ?light|brake light", "85122010"), (r"battery", "85071000"),
    (r"mirror", "70091090"), (r"engine oil", "27101972"), (r"brake fluid", "38190010"),
    (r"coolant", "38200000"), (r"\btube\b", "40139020"), (r"\btyre\b|\btire\b", "40114010"),
    (r"drive belt", "4010"), (r"carburettor", "84099191"), (r"piston ring", "84099113"),
    (r"chain lube|grease", "3403"), (r"gasket", "8484"), (r"bearing", "8482"),
    (r"brake|clutch|cable|sprocket|seat cover|grip|shock|fork|lever|foot ?rest|mud ?flap|guard",
     "87141090")]


# GST in percent by the start of a code; the longest match wins. Headings whose rate depends on more
# than the code, such as 8708 with its tractor parts, are left out.
RATES = {
    **dict.fromkeys((
        "271019", "3403", "3405", "3506", "3814", "3819", "3820", "3917", "4009", "4010", "401110",
        "401120", "401140", "4012", "401310", "40139020", "401693", "6813", "7009", "7318", "7320",
        "8204", "8205", "8301", "8302", "8409", "842123", "842131", "8481", "8482", "8483", "8484",
        "8507", "8511", "8512", "8536", "8539", "8544", "8714", "9029"), 18),
    # Bicycle and wheelchair parts.
    "871420": 5, "87149": 5}


def rate(code: str | None) -> int | None:
    return next((RATES[code[:n]] for n in range(len(code or ""), 3, -1) if code[:n] in RATES), None)


@cache
def codes() -> dict[str, str]:
    rows = gzip.decompress(LIST.read_bytes()).decode().splitlines()
    return dict(row.split("\t", 1) for row in rows)


def describe(code: str) -> str:
    """What a code covers: its own line, or the nearest one above that says something."""
    names = [codes()[code[:n]] for n in (4, 6, 8) if n <= len(code) and code[:n] in codes()]
    said = [n for n in names if n.lower() != "other"]
    if not said:
        return ""
    text = said[-1].lower()
    if text.startswith("of ") and len(said) > 1:
        text = f"{said[-2].lower()}, {text}"
    text = re.sub(r"\bled\b", "LED", text)
    return text[:1].upper() + text[1:] + (", other" if names[-1].lower() == "other" else "")


def problem(code: str | None) -> str | None:
    if not code:
        return "No code"
    if code not in codes():
        return "Not on the GST list"
    return None


def usual(name: str) -> str | None:
    return next((code for words, code in USUAL if re.search(words, name.lower())), None)


def search(text: str, limit: int = 12) -> list[dict]:
    """By the start of a code, or by words anywhere in what it covers."""
    text = text.strip().lower()
    if re.fullmatch(r"[0-9 ]+", text):
        text = text.replace(" ", "")
        found = [c for c in codes() if len(c) >= 4 and c.startswith(text)]
        found.sort(key=lambda c: (c != text, len(c), c))
    else:
        words = re.findall(r"[a-z0-9]+", text)
        if not words:
            return []
        stems = [w[:-1] if len(w) > 3 and w.endswith("s") else w for w in words]
        own = usual(text)
        found = [c for c in codes() if len(c) >= 4 and all(w in _whole(c) for w in stems)]
        # Words in the code's own line beat words in the headings above it.
        # Whole words come first, so a spark plug isn't something that is "plugged" in.
        found.sort(key=lambda c: (not all(re.search(rf"\b{w}s?\b", _whole(c)) for w in stems),
                                  not all(w in codes()[c].lower() for w in stems),
                                  LIKELY.get(c[:2], 9), -len(c), c))
        if own:
            found = [own, *(c for c in found if c != own)]
    return [about(c) for c in found[:limit]]


def about(code: str) -> dict:
    return {"code": code, "text": describe(code), "rate": rate(code)}


@cache
def _whole(code: str) -> str:
    return " ".join(codes().get(code[:n], "") for n in (4, 6, 8) if n <= len(code)).lower()


def check(parts: list[dict], shop: dict) -> list[dict]:
    """Each part's code and rate as they will be printed, and what to look at.

    A code someone chose for the part is trusted, so only the shop's usual code is questioned.
    """
    rows = []
    for part in parts:
        code = part["hsn"] or shop["hsn"]
        prints = None
        if shop["tax_mode"] == "regular":
            own = part["gst_rate"]
            prints = float(shop["gst_rate"] if own is None else own)
        wrong, better, usually = problem(code), usual(part["name"]), rate(code)
        # A longer version of the same code isn't a different answer.
        if better and not wrong and (part["hsn"] or code.startswith(better)
                                     or better.startswith(code)):
            better = None
        todo = "code" if wrong or better else (
            "rate" if prints is not None and usually is not None and prints != usually else None)
        rows.append({"id": part["id"], "name": part["name"], "sku": part["sku"], "hsn": code,
                     "text": "" if wrong else describe(code), "own": bool(part["hsn"]),
                     "rate": prints, "usual_rate": usually, "problem": wrong, "todo": todo,
                     "suggestion": about(better) if better else None})
    return rows
