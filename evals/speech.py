"""Compare speech models on Tamil: general speech (FLEURS) and shop orders.

    uv run --project api python evals/speech.py CLIPS_DIR ORDERS_DIR

CLIPS_DIR holds FLEURS' test.tsv and test/*.wav. ORDERS_DIR holds NAME.wav files, and is made from
ORDERS below with macOS's Tamil voice when empty, so those results are for a clear, synthetic voice.
"""

import csv
import json
import subprocess
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).parents[1] / "api"))
from app.vocabulary import KEYTERMS  # noqa: E402

# What is said, and the words the text must contain for the order to be read (any one per group).
ORDERS = [
    ("ஆக்டிவா ஹாரன் ஒன்று வேணும்", ["activa|ஆக்டிவா", "horn|ஹாரன்|ஹார்ன்", "1|one|ஒன்று|ஒன்னு"]),
    ("அண்ணா பல்சர் நூத்தி அம்பது பிரேக் பேட் ரெண்டு வேணும்",
     ["pulsar|பல்சர்", "150|நூத்தி|நூற்றி", "brake|பிரேக்", "pad|பேட்", "2|two|ரெண்டு|இரண்டு"]),
    ("ஸ்பிளெண்டர் கிளட்ச் கேபிள் மூணு அனுப்புங்க",
     ["splendor|ஸ்பிளெண்டர்|ஸ்ப்ளெண்டர்|ஸ்பிளெண்டர்", "clutch|கிளட்ச்|க்ளட்ச்", "cable|கேபிள்",
      "3|three|மூணு|மூன்று"]),
    ("ஜூபிட்டர் சைடு மிரர் ரெண்டு", ["jupiter|ஜூபிட்டர்|ஜுபிட்டர்|ஜூபிடர்", "mirror|மிரர்",
                                 "2|two|ரெண்டு|இரண்டு"]),
    ("ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு, ஏர் ஃபில்டர் ஒன்று",
     ["activa|ஆக்டிவா", "brake|பிரேக்", "shoe|ஷூ", "filter|ஃபில்டர்|பில்டர்|ஃபில்டர்",
      "2|two|ரெண்டு|இரண்டு"]),
    ("இன்ஜின் ஆயில் அஞ்சு பாட்டில் வேணும்", ["engine|இன்ஜின்|என்ஜின்|எஞ்சின்", "oil|ஆயில்",
                                          "5|five|அஞ்சு|ஐந்து"]),
]


def keys() -> dict:
    lines = (Path(__file__).parents[1] / ".env").read_text().splitlines()
    return {k: v.strip("'\" ") for k, v in (x.split("=", 1) for x in lines if "=" in x[1:])}


KEYS = keys()


def scribe(model: str, terms: bool):
    def run(path: Path) -> str:
        data = {"model_id": model, "tag_audio_events": "false"}
        if terms:
            data["keyterms"] = KEYTERMS
        for wait in (2, 5, 10, 0):
            r = httpx.post("https://api.elevenlabs.io/v1/speech-to-text", data=data, timeout=60,
                           headers={"xi-api-key": KEYS["ELEVENLABS_API_KEY"]},
                           files={"file": path.read_bytes()})
            if r.status_code != 429 or not wait:
                break
            time.sleep(wait)
        if r.is_error:
            raise RuntimeError(f"{r.status_code} {r.text[:160]}")
        return r.json()["text"]
    return run


def fish(path: Path) -> str:
    r = httpx.post("https://api.fish.audio/v1/asr", timeout=60, data={"diarize": "false"},
                   headers={"Authorization": f"Bearer {KEYS['FISH_AUDIO_API_KEY']}",
                            "model": "transcribe-2-pro"}, files={"audio": path.read_bytes()})
    if r.is_error:
        raise RuntimeError(f"{r.status_code} {r.text[:160]}")
    return r.json()["text"]


MODELS = {"scribe_v3": scribe("scribe_v3", False), "scribe_v2": scribe("scribe_v2", False),
          "scribe_v3+terms": scribe("scribe_v3", True),
          "scribe_v2+terms": scribe("scribe_v2", True), "fish transcribe-2-pro": fish}


def plain(text: str) -> str:
    text = unicodedata.normalize("NFC", text).lower()
    return " ".join("".join(c if unicodedata.category(c)[0] in "LMN" else " "
                            for c in text).split())


def distance(a, b) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def main(clips: Path, orders: Path, count: int = 24) -> None:
    said = {r[1]: r[2] for r in csv.reader(open(clips / "test.tsv"), delimiter="\t",
                                           quoting=csv.QUOTE_NONE)}
    # A clip cut off by a partial download would count as a mistake, so leave the newest out.
    found = sorted((clips / "test").glob("*.wav"), key=lambda p: p.stat().st_mtime_ns)
    general = [p for p in found if p.name in said][:-1][:count]
    for i, (words, _) in enumerate(ORDERS):
        if not (orders / f"{i}.wav").exists():
            subprocess.run(["say", "-v", "Vani", "-o", orders / f"{i}.wav",
                            "--data-format=LEI16@16000", words], check=True)
    out = {}
    for name, run in MODELS.items():
        def timed(path, run=run):
            began = time.monotonic()
            return run(path), time.monotonic() - began
        paths = [*([] if "+terms" in name else general),
                 *(orders / f"{i}.wav" for i in range(len(ORDERS)))]
        try:
            with ThreadPoolExecutor(3) as pool:
                heard = list(pool.map(timed, paths))
        except RuntimeError as error:
            print(f"{name:24} did not run: {error}")
            continue
        texts = [t for t, _ in heard]
        cut = len(paths) - len(ORDERS)
        letters = words = letter_errors = word_errors = 0
        for path, text in zip(paths[:cut], texts[:cut], strict=True):
            want, got = plain(said[path.name]), plain(text)
            letters, words = letters + len(want), words + len(want.split())
            letter_errors += distance(want, got)
            word_errors += distance(want.split(), got.split())
        right = total = whole = 0
        for (_, groups), text in zip(ORDERS, texts[cut:], strict=True):
            hits = [any(plain(w) in plain(text) for w in g.split("|")) for g in groups]
            right, total, whole = right + sum(hits), total + len(hits), whole + all(hits)
        took = sorted(s for _, s in heard)[len(heard) // 2]
        rate = (f"letters wrong {letter_errors / letters:5.1%}, words wrong "
                f"{word_errors / words:5.1%} ({cut} clips)" if cut else "")
        print(f"{name:24} orders {whole}/{len(ORDERS)}, key words {right}/{total}, "
              f"middle time {took:.1f}s  {rate}")
        out[name] = texts[cut:]
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
