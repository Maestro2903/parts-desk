"""Fake catalogue. Part brands, prices and stock are invented; vehicle names only show fit."""

import hashlib

from psycopg import Connection

from .text import VEHICLES

SCOOTERS = ["Activa 6G", "Jupiter 110", "Access 125"]
DISC = ["Pulsar 150", "Pulsar NS200", "Classic 350", "Access 125", "Shine 125"]
BIKES = [m for m in VEHICLES if m not in SCOOTERS]
CLUTCH = [m for m in BIKES if m != "XL100"]
ALL = list(VEHICLES)

# code, name, category, base price in rupees, models, extra names by language
FITTED = [
    ("BSF", "Front Brake Shoe", "brakes", 190, [m for m in ALL if m not in DISC],
     {"en": ["brake shoe", "front brake shoe", "brake liner"],
      "ta": ["பிரேக் ஷூ", "முன் பிரேக் ஷூ", "mun brake shoe"],
      "hi": ["ब्रेक शू", "आगे का ब्रेक शू", "aage ka brake shoe"]}),
    ("BSR", "Rear Brake Shoe", "brakes", 210, [m for m in ALL if m != "Pulsar NS200"],
     {"en": ["brake shoe", "rear brake shoe", "back brake shoe", "brake liner"],
      "ta": ["பிரேக் ஷூ", "பின் பிரேக் ஷூ", "pin brake shoe"],
      "hi": ["ब्रेक शू", "पीछे का ब्रेक शू", "peeche ka brake shoe"]}),
    ("BPF", "Front Brake Pad", "brakes", 280, DISC,
     {"en": ["brake pad", "front brake pad", "disc pad"],
      "ta": ["பிரேக் பேட்", "டிஸ்க் பேட்"], "hi": ["ब्रेक पैड", "डिस्क पैड"]}),
    ("CLC", "Clutch Cable", "cables", 145, CLUTCH,
     {"en": ["clutch cable", "clutch wire"], "ta": ["கிளட்ச் கேபிள்", "கிளட்ச் ஒயர்"],
      "hi": ["क्लच केबल", "क्लच वायर"]}),
    ("THC", "Throttle Cable", "cables", 160, ALL,
     {"en": ["throttle cable", "accelerator cable", "accelerator wire"],
      "ta": ["ஆக்ஸிலரேட்டர் கேபிள்"], "hi": ["एक्सीलेटर केबल", "एक्सीलेटर वायर"]}),
    ("CLP", "Clutch Plate Set", "engine", 640, CLUTCH,
     {"en": ["clutch plate", "clutch plate set"], "ta": ["கிளட்ச் பிளேட்"],
      "hi": ["क्लच प्लेट"]}),
    ("AIF", "Air Filter", "filters", 230, ALL,
     {"en": ["air filter", "air cleaner"], "ta": ["ஏர் ஃபில்டர்", "ஏர் பில்டர்"],
      "hi": ["एयर फिल्टर"]}),
    ("CSK", "Chain Sprocket Kit", "drive", 1150, CLUTCH,
     {"en": ["chain sprocket kit", "chain sprocket", "chain set", "chain kit"],
      "ta": ["செயின் ஸ்ப்ராக்கெட்", "செயின் செட்"], "hi": ["चेन स्प्रोकेट", "चेन सेट"]}),
    ("DRB", "Drive Belt", "drive", 520, SCOOTERS,
     {"en": ["drive belt", "belt", "cvt belt"], "ta": ["டிரைவ் பெல்ட்", "பெல்ட்"],
      "hi": ["ड्राइव बेल्ट", "बेल्ट"]}),
    ("MRL", "Left Side Mirror", "body", 175, ALL,
     {"en": ["mirror", "side mirror", "left mirror", "left side mirror"],
      "ta": ["கண்ணாடி", "இடது கண்ணாடி", "idathu mirror"],
      "hi": ["शीशा", "बायां शीशा", "left sheesha"]}),
    ("MRR", "Right Side Mirror", "body", 175, ALL,
     {"en": ["mirror", "side mirror", "right mirror", "right side mirror"],
      "ta": ["கண்ணாடி", "வலது கண்ணாடி", "valathu mirror"],
      "hi": ["शीशा", "दायां शीशा", "right sheesha"]}),
    ("IND", "Indicator Lamp", "electrical", 130, ALL,
     {"en": ["indicator", "indicator lamp", "indicator light"], "ta": ["இண்டிகேட்டர்"],
      "hi": ["इंडिकेटर"]}),
    ("SEC", "Seat Cover", "body", 350, ALL,
     {"en": ["seat cover"], "ta": ["சீட் கவர்"], "hi": ["सीट कवर"]}),
    ("CDK", "Carburettor Repair Kit", "engine", 260, BIKES,
     {"en": ["carburettor repair kit", "carburetor kit", "carb kit"],
      "ta": ["கார்புரேட்டர் கிட்"], "hi": ["कार्बोरेटर किट"]}),
]
OIL = {"en": ["engine oil"], "ta": ["என்ஜின் ஆயில்", "இன்ஜின் ஆயில்"], "hi": ["इंजन ऑयल"]}
PLUG = {"en": ["spark plug", "plug"], "ta": ["ஸ்பார்க் பிளக்", "பிளக்"],
        "hi": ["स्पार्क प्लग", "प्लग"]}
BULB = {"en": ["headlight bulb", "head light bulb"], "ta": ["ஹெட்லைட் பல்பு"],
        "hi": ["हेडलाइट बल्ब"]}
TYRE = {"en": ["tyre", "tire"], "ta": ["டயர்"], "hi": ["टायर"]}
TUBE = {"en": ["tube", "tyre tube"], "ta": ["டியூப்"], "hi": ["ट्यूब"]}
# sku, name, brand, category, unit, rupees, size words, names
UNIVERSAL = [
    ("OIL-10W30-V", "Engine Oil 10W30 1L", "Velora", "oils", "bottle", 410, "10w30", OIL),
    ("OIL-20W40-V", "Engine Oil 20W40 1L", "Velora", "oils", "bottle", 390, "20w40", OIL),
    ("OIL-20W40-K", "Engine Oil 20W40 1L", "Kestro", "oils", "bottle", 360, "20w40", OIL),
    ("PLG-STD-N", "Spark Plug Standard", "Nuvolt", "electrical", "piece", 95, "standard", PLUG),
    ("PLG-IRD-N", "Spark Plug Iridium", "Nuvolt", "electrical", "piece", 540, "iridium", PLUG),
    ("BLB-H4-L", "Headlight Bulb H4 Halogen", "Lumeo", "electrical", "piece", 150, "h4 halogen",
     BULB),
    ("BLB-LED-L", "Headlight Bulb LED", "Lumeo", "electrical", "piece", 620, "led", BULB),
    ("TYR-9012-G", "Tyre 90/90-12 Tubeless", "Gripwell", "tyres", "piece", 1480, "90/90 12", TYRE),
    ("TYR-9010-G", "Tyre 90/100-10 Tubeless", "Gripwell", "tyres", "piece", 1390, "90/100 10",
     TYRE),
    ("TYR-10017-R", "Tyre 100/90-17 Tubeless", "Roadix", "tyres", "piece", 2150, "100/90 17",
     TYRE),
    ("TUB-10-G", "Tube 10 inch", "Gripwell", "tyres", "piece", 260, "10 inch", TUBE),
    ("TUB-17-G", "Tube 17 inch", "Gripwell", "tyres", "piece", 310, "17 inch", TUBE),
    ("CLT-500-V", "Coolant 500ml", "Velora", "oils", "bottle", 180, "",
     {"en": ["coolant"], "ta": ["கூலன்ட்"], "hi": ["कूलेंट"]}),
    ("BFL-250-V", "Brake Fluid DOT4 250ml", "Velora", "oils", "bottle", 165, "",
     {"en": ["brake fluid", "brake oil", "dot4"], "ta": ["பிரேக் ஆயில்"], "hi": ["ब्रेक ऑयल"]}),
    ("CHL-150-K", "Chain Lube Spray 150ml", "Kestro", "oils", "can", 240, "",
     {"en": ["chain lube", "chain spray"], "ta": ["செயின் ஸ்ப்ரே"], "hi": ["चेन स्प्रे"]}),
    ("BAT-5AH-N", "Battery 12V 5Ah", "Nuvolt", "electrical", "piece", 1650, "",
     {"en": ["battery"], "ta": ["பேட்டரி"], "hi": ["बैटरी"]}),
    ("HRN-12-L", "Horn 12V", "Lumeo", "electrical", "piece", 220, "",
     {"en": ["horn"], "ta": ["ஹாரன்"], "hi": ["हॉर्न"]}),
    ("GRP-STD-R", "Handle Grip Pair", "Roadix", "body", "pair", 120, "",
     {"en": ["handle grip", "grip cover"], "ta": ["ஹேண்டில் கிரிப்"], "hi": ["हैंडल ग्रिप"]}),
]


def _spread(key: str, size: int) -> int:
    return int(hashlib.sha256(key.encode()).hexdigest(), 16) % size


def catalogue() -> list[dict]:
    parts = []
    for code, name, category, base, models, names in FITTED:
        for model in models:
            make, _ = VEHICLES[model]
            sku = f"{code}-{model.upper().replace(' ', '')}"
            roll = _spread(sku, 20)
            parts.append({
                "sku": sku, "name": f"{name} - {make} {model}", "brand": "Torvex",
                "category": category, "unit": "set" if "Set" in name or "Kit" in name else "piece",
                "price": (base + 10 * _spread(sku + "p", 12)) * 100,
                "stock": 0 if roll == 0 else roll if roll < 4 else 5 + roll,
                "aliases": names, "fitments": [(make, model)],
            })
    for sku, name, brand, category, unit, rupees, size, names in UNIVERSAL:
        aliases = {lang: [*values, *([f"{v} {size}" for v in values] if size else [])]
                   for lang, values in names.items()}
        parts.append({"sku": sku, "name": name, "brand": brand, "category": category, "unit": unit,
                      "price": rupees * 100, "stock": 8 + _spread(sku, 30), "aliases": aliases,
                      "fitments": []})
    return parts


STAFF_EMAIL = "demo.staff@example.com"
VISITOR_EMAIL = "demo.visitor@example.com"


def seed(conn: Connection) -> int:
    """Insert missing rows only, so restarting never resets live stock."""
    conn.execute(
        "INSERT INTO staff (name, email, role) VALUES ('Demo Staff', %s, 'owner') "
        "ON CONFLICT (email) DO NOTHING", (STAFF_EMAIL,))
    conn.execute(
        "INSERT INTO staff (name, email) VALUES ('Visitor trying the shop side', %s) "
        "ON CONFLICT (email) DO NOTHING", (VISITOR_EMAIL,))
    added = 0
    for p in catalogue():
        row = conn.execute(
            "INSERT INTO parts (sku, name, brand, category, unit, price_paise, stock_qty) "
            "VALUES (%(sku)s, %(name)s, %(brand)s, %(category)s, %(unit)s, %(price)s, %(stock)s) "
            "ON CONFLICT (sku) DO NOTHING RETURNING id", p).fetchone()
        if not row:
            continue
        added += 1
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO part_aliases (part_id, alias, language) VALUES (%s, %s, %s)",
                [(row["id"], a, lang) for lang, names in p["aliases"].items() for a in names])
            cur.executemany(
                "INSERT INTO part_fitments (part_id, make, model) VALUES (%s, %s, %s)",
                [(row["id"], make, model) for make, model in p["fitments"]])
    with conn.cursor() as cur:
        cur.executemany("UPDATE parts SET demo_stock_qty = %(stock)s WHERE sku = %(sku)s "
                        "AND demo_stock_qty IS NULL", catalogue())
    return added


def refill(conn: Connection) -> None:
    """Put back demo stock a day after it was last sold, so the demo never runs dry."""
    conn.execute("""
        WITH due AS (
            SELECT id, stock_qty AS before FROM parts
            WHERE stock_qty < demo_stock_qty AND updated_at < now() - interval '1 day' FOR UPDATE),
        filled AS (
            UPDATE parts p SET stock_qty = demo_stock_qty, updated_at = now()
            FROM due WHERE p.id = due.id RETURNING p.id, due.before, p.stock_qty AS after)
        INSERT INTO part_changes (part_id, field, old_value, new_value, reason)
        SELECT id, 'stock_qty', before, after, 'refill' FROM filled""")
