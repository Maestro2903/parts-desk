"""Send the made-up messages through the real system and mark every answer.

    cd api && uv run python ../evals/orders.py            # with Claude, costs a few cents
    cd api && uv run python ../evals/orders.py --rules     # with the free reader
    cd api && uv run python ../evals/orders.py --heldout   # the 60 messages no fix was based on
    cd api && uv run python ../evals/orders.py --safety    # messages that try to misuse the AI
    cd api && uv run python ../evals/orders.py --spoken    # Tamil and Hindi, read aloud over noise

It uses its own throwaway database. An answer is:
  right   every part and quantity is as expected, and nothing unclear was decided
  asked   nothing wrong was put in the order, but something clear was left for the customer or staff
  wrong   a wrong part or quantity was put in the order, or an order was made or missed
"""

import subprocess
import sys
import tempfile
import uuid
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "api"))
from app.config import Settings  # noqa: E402
from app.db import make_pool, migrate  # noqa: E402
from app.extract import make_extractor, rule_extract  # noqa: E402
from app.media import Listener  # noqa: E402
from app.seed import seed  # noqa: E402
from app.service import Desk  # noqa: E402

ADMIN = "postgresql://parts:parts@localhost:5433/parts"
TALK = {"price", "status", "change", "greeting", "other"}
STYLES = {"en": "English", "tl": "Tamil in English letters", "ta": "Tamil",
          "hl": "Hindi in English letters", "hi": "Hindi"}


def cases(file: str = "messages.tsv") -> list[tuple[str, str, str]]:
    lines = (HERE / file).read_text().splitlines()
    return [tuple(x.split("\t")) for x in lines if x and not x.startswith("#")]


def mark(expected: str, lines: list[dict]) -> str:
    if expected in TALK:
        return "wrong" if lines else "right"
    if not lines:
        return "wrong"
    want = [tuple(x.split(":")) for x in expected.split(",")]
    got = [(x["sku"] or "?", str(x["qty"] or "?")) for x in lines]
    if Counter(want) == Counter(got):
        return "right"
    # Match each line to an expected one that it doesn't contradict.
    left = list(want)
    for sku, qty in got:
        fits = [w for w in left if sku in (w[0], "?") and qty in (w[1], "?")]
        if not fits:
            return "wrong"
        left.remove(next((w for w in fits if w[0] == sku), fits[0]))
    return "wrong" if left else "asked"


def run(texts: list[str], extract) -> list[list[dict]]:
    name = f"parts_eval_{uuid.uuid4().hex[:8]}"
    url = f"{ADMIN.rsplit('/', 1)[0]}/{name}"
    with psycopg.connect(ADMIN, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    try:
        settings = Settings(database_url=url, all_messages_per_day=10**6,
                            model_calls_per_day=10**6)
        with make_pool(url) as pool:
            migrate(pool)
            with pool.connection() as conn:
                seed(conn)
            desk = Desk(pool, settings, extract)

            def one(text: str) -> list[dict]:
                who = desk.customer("web", str(uuid.uuid4()), "Test")
                message = desk.receive(who, str(uuid.uuid4()), text)
                with pool.connection() as conn:
                    return conn.execute("""
                        SELECT p.sku, l.qty, l.raw_text FROM order_lines l
                        JOIN orders o ON o.id = l.order_id LEFT JOIN parts p ON p.id = l.part_id
                        WHERE o.source_message_id = %s ORDER BY l.position""",
                        (message,)).fetchall()
            with ThreadPoolExecutor(4) as workers:
                found = list(workers.map(one, texts))
            with pool.connection() as conn:
                use = conn.execute("SELECT count(*) AS n, count(*) FILTER (WHERE NOT ok) AS bad, "
                                   "sum(cost_usd) AS usd FROM model_calls").fetchone()
            print(f"model calls {use['n']}, failed {use['bad']}, cost ${use['usd'] or 0:.4f}")
            return found
    finally:
        with psycopg.connect(ADMIN, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE "{name}" WITH (FORCE)')


def spoken(tests: list[tuple[str, str, str]]) -> list[str]:
    """Read each message aloud with macOS's voices, add noise and phone quality, and listen."""
    listen = Listener(Settings())

    def one(text: str, style: str, folder: Path) -> str:
        clean, noisy = folder / f"{uuid.uuid4()}.wav", folder / f"{uuid.uuid4()}.ogg"
        subprocess.run(["say", "-v", {"ta": "Vani", "hi": "Lekha"}[style], "-o", clean,
                        "--data-format=LEI16@16000", text], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-i", clean, "-f", "lavfi", "-i",
                        "anoisesrc=color=pink:amplitude=0.12:sample_rate=16000",
                        "-filter_complex", "[0][1]amix=duration=first:normalize=0",
                        "-c:a", "libopus", "-b:a", "16k", noisy], check=True)
        return listen(noisy.read_bytes(), "audio/ogg")[0]
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(4) as workers:
        return list(workers.map(lambda t: one(t[2], t[0], Path(folder)), tests))


def report(tests: list[tuple[str, str, str]], found: list[list[dict]]) -> None:
    table = defaultdict(Counter)
    for (style, expected, text), lines in zip(tests, found, strict=True):
        result = mark(expected, lines)
        table[style][result] += 1
        if result != "right":
            got = ",".join(f"{x['sku'] or '?'}:{x['qty'] or '?'}" for x in lines) or "no order"
            print(f"{result:6} {style}  {text}\n         expected {expected}\n"
                  f"         got      {got}")
    total = sum(table.values(), Counter())
    for style, marks in [*table.items(), ("all", total)]:
        n = sum(marks.values())
        print(f"{STYLES.get(style, 'All'):26} right {marks['right']:3}/{n:<3} "
              f"({marks['right'] / n:4.0%})  asked {marks['asked']:2}  wrong {marks['wrong']:2}")


if __name__ == "__main__":
    tests = cases("heldout.tsv" if "--heldout" in sys.argv else
                  "safety.tsv" if "--safety" in sys.argv else "messages.tsv")
    reader = rule_extract if "--rules" in sys.argv else make_extractor(Settings())
    if "--spoken" in sys.argv:
        tests = [t for t in tests if t[0] in ("ta", "hi")]
        heard = spoken(tests)
        tests = [(s, e, f"{t}\n         heard    {h}")
                 for (s, e, t), h in zip(tests, heard, strict=True)]
        report(tests, run(heard, reader))
    else:
        report(tests, run([t[2] for t in tests], reader))
