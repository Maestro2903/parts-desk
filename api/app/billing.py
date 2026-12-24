"""Bills: shop details, tax, numbering, and the copy each bill keeps.

Rules followed: CGST Rules 46 (tax invoice), 49 (bill of supply) and 53(1A) (credit note).
Prices in the shop include GST, so tax is worked out from the price and never added to it.
"""

import csv
import hashlib
import io
import re
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from PIL import Image
from psycopg import Connection
from psycopg.types.json import Jsonb

from . import hsn
from .orders import PHONE, OrderError, get_lines
from .pay import is_upi_id
from .photos import _open
from .transit import IST, in_words, pin_states

NEEDS_ADDRESS_PAISE = 50_000_00
STATES = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
    "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
    "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
    "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
    "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu",
    "34": "Puducherry", "35": "Andaman and Nicobar Islands", "36": "Telangana",
    "37": "Andhra Pradesh", "38": "Ladakh"}
TITLES = {"none": "Bill", "regular": "Tax Invoice", "composition": "Bill of Supply"}
DELIVERY = "Delivery"
ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def is_gstin(text: str) -> bool:
    """The right shape, a real state, and a last character that matches the rest."""
    if not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]", text):
        return False
    total = 0
    for place, letter in enumerate(text[:14]):
        product = ALPHABET.index(letter) * (1 + place % 2)
        total += product // 36 + product % 36
    return text[:2] in STATES and ALPHABET[-total % 36] == text[14]


# The shop

def profile(conn: Connection) -> dict:
    row = conn.execute("SELECT * FROM shop_profile").fetchone()
    del row["id"]
    return {**row, "gst_rate": float(row["gst_rate"])}


def save_profile(conn: Connection, new: dict) -> dict:
    if new["upi_id"] and not is_upi_id(new["upi_id"]):
        raise OrderError("That UPI ID isn't right. It looks like name@bank.")
    if new["tax_mode"] != "none":
        if not is_gstin(new["gstin"]):
            raise OrderError("That GSTIN isn't right. Check each letter and number.")
        if new["gstin"][:2] != new["state"]:
            raise OrderError(f"That GSTIN belongs to {STATES[new['gstin'][:2]]}. "
                             "Choose the same state.")
        if not new["address"]:
            raise OrderError("A GST bill needs the shop's address.")
        if new["hsn"] and new["hsn"] != profile(conn)["hsn"] and new["hsn"] not in hsn.codes():
            raise OrderError(f"{new['hsn']} isn't on the GST list of HSN codes.")
    if new["pincode"] and new["state"] not in (pin_states(new["pincode"]) or [new["state"]]):
        raise OrderError("That PIN code isn't in the state you chose.")
    conn.execute("""
        UPDATE shop_profile SET name = %(name)s, address = %(address)s, state = %(state)s,
            phone = %(phone)s, email = %(email)s, tax_mode = %(tax_mode)s, gstin = %(gstin)s,
            gst_rate = %(gst_rate)s, hsn = %(hsn)s, prefix = %(prefix)s, footer = %(footer)s,
            upi_id = %(upi_id)s, place = %(place)s, pincode = %(pincode)s,
            eway_limit_paise = %(eway_limit_paise)s""", new)
    return profile(conn)


def save_logo(conn: Connection, data: bytes | None) -> dict:
    """Old logos are kept, because old bills still show them."""
    version = None
    if data:
        picture: Image.Image = _open(data)
        picture.thumbnail((600, 600))
        out = io.BytesIO()
        picture.save(out, "PNG", optimize=True)
        version = hashlib.sha256(out.getvalue()).hexdigest()[:16]
        conn.execute("INSERT INTO shop_logos (version, image) VALUES (%s, %s) "
                     "ON CONFLICT DO NOTHING", (version, out.getvalue()))
    conn.execute("UPDATE shop_profile SET logo = %s", (version,))
    return profile(conn)


def logo(conn: Connection, version: str | None) -> bytes | None:
    row = conn.execute("SELECT image FROM shop_logos WHERE version = %s", (version,)).fetchone()
    return bytes(row["image"]) if row else None


# Tax and numbers

def split_tax(total: int, rate, same_state: bool) -> dict:
    """The tax inside a price. The parts always add up to the price exactly."""
    rate = Decimal(str(rate))
    tax = total - int((Decimal(total) * 100 / (100 + rate)).quantize(Decimal(1), ROUND_HALF_UP))
    if not same_state:
        return {"taxable": total - tax, "cgst": 0, "sgst": 0, "igst": tax}
    half = tax // 2  # the two halves must be equal
    return {"taxable": total - 2 * half, "cgst": half, "sgst": half, "igst": 0}


def year_of(when: datetime) -> str:
    """The financial year, April to March: 26-27."""
    day = when.astimezone(IST)
    start = day.year - (day.month < 4)
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


def _number(conn: Connection, kind: str, prefix: str, now: datetime) -> str:
    """The next number, with no gaps: if the bill isn't saved, neither is the count."""
    year = year_of(now)
    last = conn.execute("""
        INSERT INTO bill_counters (kind, year, last) VALUES (%s, %s, 1)
        ON CONFLICT (kind, year) DO UPDATE SET last = bill_counters.last + 1 RETURNING last""",
        (kind, year)).fetchone()["last"]
    return f"{prefix}{'-C' if kind == 'credit' else ''}/{year}/{last:04d}"


# Bills

def spread(amount: int, over: list[int]) -> list[int]:
    """Share an amount in proportion, to the last paisa."""
    shares, seen, given = [], 0, 0
    for part in over:
        seen += part
        upto = amount * seen // sum(over)
        shares.append(upto - given)
        given = upto
    return shares


def _data(shop: dict, order_no: int, to: dict, lines: list[dict], discount: int = 0,
          delivery: int = 0) -> dict:
    """A discount lowers each line, and its tax. Delivery is taxed like the costliest part."""
    shares = spread(discount, [x["total_paise"] for x in lines])
    lines = [{**x, "total_paise": x["total_paise"] - off, "discount_paise": off}
             for x, off in zip(lines, shares, strict=True)]
    if delivery:
        main = max(lines, key=lambda x: x["total_paise"])
        lines.append({**main, "name": DELIVERY, "qty": 1, "unit": "", "price_paise": delivery,
                      "total_paise": delivery, "discount_paise": 0})
    mode = shop["tax_mode"]
    state = to.get("state") or shop["state"]
    rows = []
    for line in lines:
        row = {"name": line["name"], "qty": line["qty"], "unit": line["unit"],
               "price_paise": line["price_paise"], "total_paise": line["total_paise"],
               "discount_paise": line["discount_paise"],
               "hsn": "" if mode == "none" else line["hsn"] or shop["hsn"]}
        if mode == "regular":
            rate = shop["gst_rate"] if line["gst_rate"] is None else float(line["gst_rate"])
            row |= {"rate": rate, **split_tax(row["total_paise"], rate, state == shop["state"])}
        rows.append(row)
    data = {"title": TITLES[mode], "tax_mode": mode, "order_no": order_no,
            "shop": {k: shop[k] for k in ("name", "address", "phone", "email", "gstin", "footer",
                                          "logo")} | {"state": STATES[shop["state"]],
                                                      "state_code": shop["state"]},
            "to": {**to, "state_code": state, "state": STATES[state]},
            "lines": rows, "discount_paise": discount,
            "total_paise": sum(r["total_paise"] for r in rows)}
    if mode == "none":
        data["shop"]["gstin"] = ""
    if mode == "regular":
        data |= {k: sum(r[k] for r in rows) for k in ("taxable", "cgst", "sgst", "igst")}
    return data


def _for_order(conn: Connection, order_id, at_counter: bool) -> dict:
    order = conn.execute(f"""
        SELECT o.order_no, o.discount_paise, o.delivery_paise, o.send_to,
               c.name, c.channel, c.bill_to, {PHONE} AS phone
        FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.id = %s""", (order_id,)).fetchone()  # noqa: S608
    tax = {r["id"]: r for r in conn.execute("""
        SELECT p.id::text, p.hsn, p.gst_rate FROM parts p
        JOIN order_lines l ON l.part_id = p.id WHERE l.order_id = %s""", (order_id,))}
    # Goods that are sent are taxed where they arrive, unless the buyer gave a billing state.
    # Collected at the counter, they are taxed in the shop's state.
    sent = order["send_to"]
    arrive = (sent and not at_counter and sent["state"]) or ""
    to = {"name": order["bill_to"].get("name") or (sent and sent["name"]) or order["name"],
          "phone": order["phone"] or "",
          "address": order["bill_to"].get("address") or in_words(sent),
          "gstin": order["bill_to"].get("gstin", ""),
          "state": order["bill_to"].get("state") or arrive}
    return _data(profile(conn), order["order_no"], to, [
        {"name": x["part_name"], "qty": x["qty"], "unit": x["unit"],
         "price_paise": x["unit_price_paise"], "total_paise": x["line_total_paise"],
         "hsn": tax[x["part_id"]]["hsn"], "gst_rate": tax[x["part_id"]]["gst_rate"]}
        for x in get_lines(conn, order_id)],
        order["discount_paise"], order["delivery_paise"])


def missing(conn: Connection, order: dict) -> str | None:
    """Why this order can't be billed yet, or None."""
    shop = profile(conn)
    if (shop["tax_mode"] != "none" and order["total_paise"] >= NEEDS_ADDRESS_PAISE
            and not order["send_to"]
            and not (order["bill_to"].get("address") and order["bill_to"].get("name"))):
        return "A GST bill of ₹50,000 or more needs the customer's name and address."
    return None


def issue(conn: Connection, order_id, at_counter: bool = False) -> dict:
    """Make the bill, or return the one already made."""
    order = conn.execute("""
        SELECT o.*, c.bill_to FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.id = %s FOR UPDATE OF o""", (order_id,)).fetchone()
    old = find(conn, order_id)
    if old:
        return old
    if order["status"] != "confirmed" or not order["payable"]:
        raise OrderError("Only an approved order can be billed.")
    if reason := missing(conn, order):
        raise OrderError(reason, "bill_details")
    data = _for_order(conn, order_id, at_counter)
    return _save(conn, order_id, "bill", profile(conn)["prefix"], data)


def credit(conn: Connection, order_id) -> dict | None:
    """Undo a bill. The bill itself stays as it was."""
    bill = find(conn, order_id)
    if not bill or find(conn, order_id, "credit"):
        return None
    data = {**bill["data"], "title": "Credit Note",
            "against": {"number": bill["number"], "date": bill["data"]["date"]}}
    return _save(conn, order_id, "credit", bill["number"].split("/")[0], data)


def _save(conn: Connection, order_id, kind: str, prefix: str, data: dict) -> dict:
    now = datetime.now(IST)
    number = _number(conn, kind, prefix, now)
    conn.execute("INSERT INTO bills (order_id, kind, number, total_paise, data) "
                 "VALUES (%s, %s, %s, %s, %s)",
                 (order_id, kind, number, data["total_paise"],
                  Jsonb({**data, "number": number, "date": now.isoformat(timespec="seconds")})))
    return find(conn, order_id, kind)


def find(conn: Connection, order_id, kind: str = "bill") -> dict | None:
    return conn.execute("SELECT id::text, number, kind, total_paise, data, created_at FROM bills "
                        "WHERE order_id = %s AND kind = %s", (order_id, kind)).fetchone()


def _month(month: str) -> tuple[datetime, datetime]:
    start = datetime.strptime(month, "%Y-%m").replace(tzinfo=IST)
    return start, (start + timedelta(days=32)).replace(day=1)


def saved(conn: Connection, search: str, kind: str, month: str, page: int, size: int) -> dict:
    """Every bill and credit note ever made, newest first."""
    start, end = _month(month) if month else (None, None)
    rows = conn.execute("""
        SELECT b.id::text, b.order_id::text, b.kind, b.number, b.total_paise, b.created_at,
               o.order_no, b.data -> 'to' ->> 'name' AS customer_name, b.data,
               count(*) OVER () AS found
        FROM bills b JOIN orders o ON o.id = b.order_id
        WHERE (%(k)s = 'all' OR b.kind = %(k)s)
          AND (%(from)s::timestamptz IS NULL
               OR (b.created_at >= %(from)s AND b.created_at < %(to)s))
          AND (b.number ILIKE %(q)s OR o.order_no::text LIKE %(q)s
               OR b.data -> 'to' ->> 'name' ILIKE %(q)s OR b.data -> 'to' ->> 'phone' LIKE %(q)s)
        ORDER BY b.created_at DESC, b.number DESC LIMIT %(n)s OFFSET %(skip)s""",
        {"k": kind, "from": start, "to": end, "q": search, "n": size,
         "skip": (page - 1) * size}).fetchall()
    return {"bills": [{**r, "data": shown(r)} for r in rows],
            "total": rows[0]["found"] if rows else 0}


def register(conn: Connection, month: str) -> str:
    """Every bill of one month as a spreadsheet, a line for each GST rate on it.

    Credit notes are minus amounts, so each column adds up to what the shop kept."""
    start, end = _month(month)
    out = io.StringIO()
    write = csv.writer(out)
    write.writerow(["Date", "Number", "Type", "Against", "Order", "Customer", "Customer GSTIN",
                    "Place of supply", "HSN", "GST %", "Before tax", "CGST", "SGST", "IGST",
                    "Total"])
    for bill in conn.execute("SELECT kind, number, data FROM bills WHERE created_at >= %s "
                             "AND created_at < %s ORDER BY created_at, number", (start, end)):
        data, sign = bill["data"], -1 if bill["kind"] == "credit" else 1
        groups: dict = {}
        for line in data["lines"]:
            groups.setdefault((line["hsn"], line.get("rate")), []).append(line)
        for (code, rate), lines in groups.items():
            def add(key, lines=lines, sign=sign):
                return f"{Decimal(sign * sum(x.get(key, 0) for x in lines)) / 100:.2f}"
            taxed = rate is not None
            write.writerow([
                data["date"][:10], bill["number"], data["title"],
                data.get("against", {}).get("number", ""), data["order_no"],
                _plain(data["to"]["name"]), data["to"]["gstin"], data["to"]["state"], code,
                f"{rate:g}" if taxed else "", add("taxable" if taxed else "total_paise"),
                *(add(k) for k in ("cgst", "sgst", "igst")), add("total_paise")])
    return "\ufeff" + out.getvalue()  # the mark lets Excel read Tamil and Hindi


# How the GST portal names what a part is sold by.
UNITS = {"piece": "PCS", "set": "SET", "kit": "SET", "pair": "PRS", "bottle": "BTL", "can": "CAN"}


def hsn_summary(conn: Connection, month: str) -> str:
    """Table 12 of GSTR-1: what was sold under each code, apart for businesses and consumers."""
    start, end = _month(month)
    groups: dict = {}
    for bill in conn.execute("SELECT kind, data FROM bills WHERE created_at >= %s "
                             "AND created_at < %s", (start, end)):
        data, sign = bill["data"], -1 if bill["kind"] == "credit" else 1
        if data["tax_mode"] != "regular":
            continue
        # Delivery goes with the main part, and isn't counted as a piece of anything.
        main = max((x for x in data["lines"] if x["name"] != DELIVERY),
                   key=lambda x: x["total_paise"])
        for line in data["lines"]:
            delivery = line["name"] == DELIVERY
            unit = UNITS.get((main if delivery else line)["unit"], "NOS")
            key = ("B2B" if data["to"]["gstin"] else "B2C", line["hsn"], unit, line["rate"])
            row = groups.setdefault(key, dict.fromkeys(
                ("qty", "total_paise", "taxable", "igst", "cgst", "sgst"), 0))
            row["qty"] += 0 if delivery else sign * line["qty"]
            for field in ("total_paise", "taxable", "igst", "cgst", "sgst"):
                row[field] += sign * line[field]
    out = io.StringIO()
    write = csv.writer(out)
    write.writerow(["Type", "HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate",
                    "Taxable Value", "Integrated Tax Amount", "Central Tax Amount",
                    "State/UT Tax Amount", "Cess Amount"])
    for (kind, code, unit, rate), row in sorted(groups.items()):
        def rupees(field, row=row):
            return f"{Decimal(row[field]) / 100:.2f}"
        write.writerow([kind, code, hsn.describe(code)[:200], f"{unit}", row["qty"],
                        rupees("total_paise"), f"{rate:g}", rupees("taxable"), rupees("igst"),
                        rupees("cgst"), rupees("sgst"), "0.00"])
    return "\ufeff" + out.getvalue()


def _plain(text: str) -> str:
    """A spreadsheet runs a cell starting with = or + as a formula."""
    return f"'{text}" if text[:1] in tuple("=+-@\t") else text


ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
        "fifteen sixteen seventeen eighteen nineteen").split()
TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()


def _words(n: int) -> str:
    for size, name in ((10**7, "crore"), (10**5, "lakh"), (1000, "thousand"), (100, "hundred")):
        if n >= size:
            rest = n % size
            return f"{_words(n // size)} {name}" + (f" {_words(rest)}" if rest else "")
    if n < 20:
        return ONES[n]
    return TENS[n // 10 - 2] + (f"-{ONES[n % 10]}" if n % 10 else "")


def total_in_words(paise: int) -> str:
    """The way Indian bills write it: Rupees one lakh two hundred and fifty paise only."""
    whole, cents = divmod(paise, 100)
    return f"Rupees {_words(whole)}" + (f" and {_words(cents)} paise" if cents else "") + " only"


def shown(bill: dict | None) -> dict | None:
    """A saved bill with its total in words, which older bills don't have."""
    return bill and {**bill["data"], "words": total_in_words(bill["total_paise"])}


def sample(shop: dict) -> dict:
    """What the next bill would look like, for the setup page."""
    now = datetime.now(IST)
    to = {"name": "Kumar Auto Works", "phone": "+919876543210", "address": "", "gstin": "",
          "state": ""}
    lines = [{"name": "Front Brake Pad - Bajaj Pulsar 150", "qty": 2, "unit": "set",
              "price_paise": 32000, "total_paise": 64000, "hsn": None, "gst_rate": None},
             {"name": "Air Filter - Honda Activa 6G", "qty": 1, "unit": "piece",
              "price_paise": 24500, "total_paise": 24500, "hsn": None, "gst_rate": None}]
    data = _data(shop, 1024, to, lines)
    return {**data, "words": total_in_words(data["total_paise"]),
            "number": f"{shop['prefix']}/{year_of(now)}/0001",
            "date": now.isoformat(timespec="seconds")}
