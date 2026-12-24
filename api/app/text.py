"""Text clean-up, numbers and vehicles in English, Tamil, Hindi and romanised forms."""

import re
import unicodedata

from rapidfuzz import fuzz

NUMBER_WORDS = {
    1: "one single oru onnu ondru ek ஒரு ஒன்று ஒண்ணு ஒன்னு एक",
    2: "two rendu irandu do இரண்டு ரெண்டு ரண்டு दो",
    3: "three moonu mundru teen மூன்று மூணு மூனு तीन",
    4: "four naalu naangu char chaar நான்கு நாலு चार",
    5: "five anju ainthu paanch panch ஐந்து அஞ்சு पांच पाँच",
    6: "six aaru chhe che ஆறு छह छः",
    7: "seven ezhu elu saat ஏழு सात",
    8: "eight ettu aath எட்டு आठ",
    9: "nine onbathu ombathu nau ஒன்பது नौ",
    10: "ten pathu patthu das பத்து दस",
    12: "dozen twelve பன்னிரண்டு दर्जन बारह",
    20: "twenty irubathu bees இருபது बीस",
}
ORDINALS = {
    1: "first muthal pehla முதல் पहला पहली",
    2: "second rendavathu irandavathu doosra dusra இரண்டாவது ரெண்டாவது दूसरा दूसरी",
    3: "third moonavathu teesra மூன்றாவது तीसरा तीसरी",
}

# Position words are swapped for one English word before matching.
POSITIONS = {
    "front": "front mun munnadi aage முன் முன்னாடி முன்பக்க आगे अगला",
    "rear": "rear back pin pinnadi peeche பின் பின்னாடி பின்பக்க पीछे पिछला",
    "left": "left idathu இடது बायां बाएं",
    "right": "right valathu வலது दायां दाएं",
}

# Model name -> spellings customers use. The first group is what we print.
VEHICLES: dict[str, tuple[str, list[str]]] = {
    "Activa 6G": ("Honda", ["activa 6g", "activa", "aktiva", "ஆக்டிவா", "एक्टिवा"]),
    "Shine 125": ("Honda", ["shine 125", "cb shine", "shine", "ஷைன்", "शाइन"]),
    "Splendor Plus": ("Hero", ["splendor plus", "splendor", "splender", "ஸ்ப்ளெண்டர்",
                               "ஸ்பிளெண்டர்", "स्प्लेंडर"]),
    "HF Deluxe": ("Hero", ["hf deluxe", "hf delux", "hero deluxe", "எச்எஃப் டீலக்ஸ்", "एचएफ डीलक्स"]),
    "Pulsar 150": ("Bajaj", ["pulsar 150", "pulser 150", "பல்சர் 150", "पल्सर 150"]),
    "Pulsar NS200": ("Bajaj", ["pulsar ns200", "pulsar ns 200", "ns200", "ns 200", "pulsar 200",
                               "பல்சர் 200", "पल्सर 200"]),
    "Jupiter 110": ("TVS", ["jupiter 110", "jupiter", "ஜூபிடர்", "ஜுபிடர்", "जुपिटर"]),
    "XL100": ("TVS", ["xl100", "xl 100", "tvs xl", "எக்ஸ்எல்", "एक्सएल"]),
    "Access 125": ("Suzuki", ["access 125", "access", "அக்சஸ்", "ஆக்சஸ்", "एक्सेस"]),
    "Classic 350": ("Royal Enfield", ["classic 350", "bullet classic", "bullet", "கிளாசிக் 350",
                                      "புல்லட்", "क्लासिक 350", "बुलेट"]),
}
# "Pulsar" alone could be either model, so it never picks one.
VAGUE_VEHICLES = ["pulsar", "pulser", "பல்சர்", "पल्सर"]


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    text = "".join(str(unicodedata.digit(c)) if c.isdigit() and not c.isascii()
                   and unicodedata.digit(c, None) is not None else c for c in text)
    # Some keyboards add invisible joiners inside Tamil and Hindi words.
    text = re.sub("[\u200c\u200d\u2060\ufeff]", "", text)
    # Keep letters, digits, combining marks (needed for Tamil and Hindi) and / . inside sizes.
    text = "".join(c if unicodedata.category(c)[0] in "LMN" or c in "/." else " " for c in text)
    text = re.sub(r"(?<!\d)[/.]|[/.](?!\d)", " ", text)
    return " ".join(text.split())


_WORD_TO_NUMBER = {normalise(w): n for n, ws in NUMBER_WORDS.items() for w in ws.split()}
_WORD_TO_ORDINAL = {normalise(w): n for n, ws in ORDINALS.items() for w in ws.split()}
POSITION_OF = {normalise(w): p for p, ws in POSITIONS.items() for w in ws.split()}
_VEHICLE_ALIASES = sorted(
    ((normalise(a), model) for model, (_, names) in VEHICLES.items() for a in names),
    key=lambda pair: -len(pair[0]),
)
_VAGUE = [normalise(v) for v in VAGUE_VEHICLES]


def _find(alias: str, text: str) -> re.Match | None:
    # The optional tail allows Tamil and Hindi case endings such as "activa-ku".
    return re.search(rf"(?<!\w){re.escape(alias)}(?!\d)(?:ku|kku|vukku|வுக்கு|க்கு)?(?!\w)", text)


def find_vehicles(text: str) -> tuple[list[str], str]:
    """Return known models in the text, and the normalised text without them."""
    rest, found = normalise(text), []
    for alias, model in _VEHICLE_ALIASES:
        while match := _find(alias, rest):
            if model not in found:
                found.append(model)
            rest = f"{rest[: match.start()]} {rest[match.end() :]}"
    return found, " ".join(rest.split())


def resolve_vehicle(text: str | None) -> str | None:
    if not text:
        return None
    found, _ = find_vehicles(text)
    if len(found) == 1:
        return found[0]
    if found or normalise(text) in _VAGUE:
        return None
    # Letters may be misspelt, but Pulsar 220 is another bike, not a misspelt Pulsar 200.
    numbers = re.findall(r"\d+", normalise(text))
    scored = sorted(((fuzz.ratio(normalise(text), a), m) for a, m in _VEHICLE_ALIASES
                     if re.findall(r"\d+", a) == numbers), reverse=True)
    return scored[0][1] if scored and scored[0][0] >= 85 else None


def numbers_in(text: str) -> list[int]:
    """Quantities stated in the text. Sizes such as 20w40 and vehicle numbers are ignored."""
    _, rest = find_vehicles(text)
    for vague in _VAGUE:
        rest = rest.replace(vague, " ")
    out = []
    for token in rest.split():
        match = re.fullmatch(r"x?(\d{1,5})(?:x|pcs?|pieces?|nos?|sets?|pairs?)?", token)
        if match:
            out.append(int(match[1]))
        elif token in _WORD_TO_NUMBER:
            out.append(_WORD_TO_NUMBER[token])
    return out


def choice_number(text: str) -> int | None:
    """Read "2", "option 2", "second one" as a choice. Anything longer is not a choice."""
    tokens = [t for t in normalise(text).split() if t not in {"option", "number", "no", "one"}]
    if not tokens:
        return 1 if "one" in normalise(text).split() else None
    if len(tokens) != 1:
        return None
    token = tokens[0]
    if token.isdigit():
        return int(token)
    return _WORD_TO_ORDINAL.get(token) or _WORD_TO_NUMBER.get(token)


def script_language(text: str) -> str | None:
    if re.search(r"[\u0B80-\u0BFF]", text):
        return "ta"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    return None
