"""Turn a message into items. The output has no field for price, stock or total, on purpose."""

import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Protocol

import anthropic
from pydantic import BaseModel, Field
from rapidfuzz import fuzz

from .config import Settings
from .text import find_vehicles, normalise, numbers_in, script_language

Intent = Literal["order", "price", "change", "status", "greeting", "other"]


class Item(BaseModel):
    text: str = Field(description="The customer's own words for this part, copied exactly")
    english: str = Field(description="Short English part name, keeping brand and size")
    quantity: int | None = Field(description="Number stated by the customer, or null")
    vehicle: str | None = Field(description="Bike or scooter this part is for, or null")


class Extraction(BaseModel):
    intent: Intent
    language: Literal["en", "ta", "hi"]
    items: list[Item]


@dataclass
class Usage:
    model: str
    tokens_in: int = 0
    tokens_out: int = 0
    latency_ms: int = 0
    ok: bool = True
    flat_usd: float = 0.0
    dropped: list[str] = field(default_factory=list)  # items that aren't in the message

    @property
    def cost_usd(self) -> float:
        rate_in, rate_out = PRICES.get(self.model, (0.0, 0.0))
        tokens = self.tokens_in * rate_in + self.tokens_out * rate_out
        return self.flat_usd + tokens / 1_000_000


# US dollars per million tokens, input and output, for prompts under 100K tokens.
PRICES = {"claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-6": (2.0, 10.0),
          "claude-opus-5-6": (4.0, 20.0)}


class Extractor(Protocol):
    def __call__(self, text: str) -> tuple[Extraction, Usage]: ...


PROMPTS = Path(__file__).parent / "prompts"


def prompt(name: str) -> str:
    """The limits first, then the job. Both are plain files, so anyone can read or review them."""
    return "\n".join((PROMPTS / f"{x}.md").read_text() for x in ("rules", name))


SYSTEM = prompt("orders")
MAX_ITEMS = 40
_FENCE = re.compile(r"</?\s*message\s*>", re.IGNORECASE)


def _in_message(item: str, message: str) -> bool:
    """Whether one word of the item is in the message, allowing for spelling and joined words."""
    said = "".join(normalise(message).split())
    words = [w for w in re.split(r"[\s/.]", normalise(item)) if w]
    # "chain spray" may be written as one word, and a Tamil ending changes a word's last letter.
    return (set(words) & set(normalise(message).split()) != set()
            or any(len(w) > 2 and fuzz.partial_ratio(w, said) >= 78
                   for w in [*words, "".join(words)] if len(w) <= len(said) + 1))


def only_asked(found: Extraction, message: str) -> tuple[Extraction, list[str]]:
    """Keep only what the customer could have asked for, whatever the model says.

    Also returns what was left out, so a person can look."""
    kept, dropped = [], []
    for item in found.items[:MAX_ITEMS]:
        # Every item quotes the customer. One that shares no word with the message is made up.
        if not _in_message(item.text, message):
            dropped.append((item.english or item.text)[:60])
            continue
        quantity = item.quantity if item.quantity and 0 < item.quantity <= 9999 else None
        kept.append(item.model_copy(update={
            "text": item.text[:200], "english": item.english[:120], "quantity": quantity,
            "vehicle": item.vehicle[:60] if item.vehicle else None}))
    return found.model_copy(update={"items": kept}), dropped


class ExtractionFailed(Exception):
    def __init__(self, usage: Usage, reason: str):
        super().__init__(reason)
        self.usage = usage


class ClaudeExtractor:
    def __init__(self, settings: Settings):
        self.model = settings.extract_model
        self.client = anthropic.Anthropic(
            api_key=settings.anthropic_api_key, timeout=20, max_retries=1)

    def __call__(self, text: str) -> tuple[Extraction, Usage]:
        started = time.monotonic()
        usage = Usage(self.model, ok=False)
        try:
            response = self.client.messages.parse(
                model=self.model, max_tokens=4000, system=SYSTEM,
                output_config={"effort": "low"}, output_format=Extraction,
                messages=[{"role": "user",
                           "content": f"<message>\n{_FENCE.sub(' ', text)}\n</message>"}])
        except (anthropic.APIError, ValueError) as error:  # ValueError covers cut-off JSON
            usage.latency_ms = int((time.monotonic() - started) * 1000)
            raise ExtractionFailed(usage, type(error).__name__) from error
        usage.latency_ms = int((time.monotonic() - started) * 1000)
        usage.tokens_in = response.usage.input_tokens
        usage.tokens_out = response.usage.output_tokens
        if response.stop_reason != "end_turn" or response.parsed_output is None:
            raise ExtractionFailed(usage, f"stopped: {response.stop_reason}")
        usage.ok = True
        found, usage.dropped = only_asked(response.parsed_output, text)
        return found, usage


# "Splendor Plus" is a bike, not a splendor and something else.
_SPLIT = re.compile(r"[\n,;+&]|\s(?:and|aur|और|மற்றும்|then|(?<!splendor )(?<!splender )plus)\s",
                    re.IGNORECASE)
_WORDS = {
    "change": "cancel change instead remove மாத்து ரத்து cancel रद्द बदल",
    "status": "status where ready eppo எப்போ kab कब",
    "price": "price rate cost evlo evvalavu kitna kitne விலை எவ்வளவு कितना कितने दाम available",
    "greeting": "hi hello hey vanakkam namaste thanks thank வணக்கம் நன்றி नमस्ते धन्यवाद",
}
_TAMIL = "venum vendum vennum kudunga kodunga anna rendu onnu moonu evlo vanakkam ku anuppunga"
_HINDI = "chahiye chaiye bhai dena bhejo kitna kitne aur namaste ka ke ki"


def rule_extract(text: str) -> tuple[Extraction, Usage]:
    """A free reader with no model. Used in tests, without a key, and when the model fails."""
    words = set(normalise(text).split())
    language = script_language(text)
    if not language:
        language = "ta" if words & set(_TAMIL.split()) else "hi" if words & set(
            _HINDI.split()) else "en"
    intent: Intent = "order"
    for name, triggers in _WORDS.items():
        if words & {normalise(t) for t in triggers.split()}:
            intent = name  # type: ignore[assignment]
            break
    vehicles = find_vehicles(text)[0]
    items = []
    for piece in _SPLIT.split(text):
        from .matching import query_words  # local import: matching has no need of this module

        names = [w for w in query_words(piece)
                 if not any(w in {normalise(t) for t in ws.split()} for ws in _WORDS.values())]
        if not names:
            continue
        own = find_vehicles(piece)[0]
        vehicle = own[0] if own else vehicles[0] if len(vehicles) == 1 else None
        # Sizes such as 90/90-12 leave a loose number, so only numbers outside sizes count.
        numbers = numbers_in(re.sub(r"\d+/\d+[-\s]\d+|\d+\s*inch", " ", piece))
        items.append(Item(text=piece.strip(), english=" ".join(names),
                          quantity=numbers[0] if numbers else None, vehicle=vehicle))
    if intent == "greeting" and items:
        intent = "order"
    return Extraction(intent=intent, language=language, items=items), Usage("rules")


def make_extractor(settings: Settings) -> Extractor:
    return ClaudeExtractor(settings) if settings.anthropic_api_key else rule_extract
