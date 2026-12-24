"""Rules for goods on the road: when an e-way bill is needed, how long it lasts, PIN codes.

CGST Rule 138: goods worth more than 50,000 rupees, GST included and exempt goods left out, need one
before they move. (14) with the annexure leaves out what the Department of Posts carries, and lets
each state set its own limit for goods that stay inside it. (10): a day for every 200 km.
"""

import re
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
LIMIT_PAISE = 50_000_00
CARRIER = {"post": "India Post"}
# Pages that take the number in the address. The others only have a form.
TRACK = {"blue dart": "https://www.bluedart.com/web/guest/trackdartresult?trackFor=0&trackNo={}",
         "delhivery": "https://www.delhivery.com/track-v2/package/{}",
         "india post": "https://www.indiapost.gov.in"}
RISKY = r"\boil\b|fluid|coolant|spray|battery|petrol|paint|adhesive"
VEHICLE = re.compile(r"[A-Z]{2}\d{2}[A-Z]{0,3}\d{4}|[A-Z]{3}\d{4}|[A-Z]{2}\d{3}[A-Z]\d{4}"
                     r"|\d{2}BH\d{4}[A-Z]{1,2}|(TR|TM)[A-Z0-9]{5,13}")

# The first digits of a PIN code say which states it can be in.
_PIN = {"11": "07", "12": "06", "13": "06", "14": "03", "15": "03", "16": "03 04", "17": "02",
        "18": "01", "19": "01 38", "30": "08", "31": "08", "32": "08", "33": "08", "34": "08",
        "36": "24 26", "37": "24", "38": "24", "39": "24 26", "40": "27 30", "41": "27",
        "42": "27", "43": "27", "44": "27", "45": "23", "46": "23", "47": "23", "48": "23",
        "49": "22", "50": "36", "51": "37", "52": "37", "53": "37 34", "56": "29", "57": "29",
        "58": "29", "59": "29", "60": "33 34", "61": "33", "62": "33", "63": "33", "64": "33",
        "67": "32 34", "68": "32 31", "69": "32", "70": "19", "71": "19", "72": "19",
        "73": "19 11", "74": "19 35", "75": "21", "76": "21", "77": "21", "78": "18",
        "79": "12 13 14 15 16 17 18", "80": "10", "81": "10 20", "82": "10 20", "83": "20",
        "84": "10", "85": "10",
        **{str(n): "09 05" for n in range(20, 29)}}


def pin_states(pin: str) -> list[str]:
    return _PIN.get(pin[:2], "").split()


def rule(shop: dict, state: str, value: int, method: str | None) -> dict:
    inside = not state or state == shop["state"]
    limit = shop["eway_limit_paise"] if inside else LIMIT_PAISE
    over = shop["tax_mode"] != "none" and value > limit
    # `over` is for staff who are still choosing how to send it.
    return {"limit_paise": limit, "inside": inside, "over": over,
            "needed": over and method != "post"}


def ends(made: datetime, distance_km: int) -> datetime:
    """Midnight at the end of the last day. The first day ends the day after it is made."""
    days = max(1, -(-distance_km // 200))
    return (made + timedelta(days=days)).replace(hour=23, minute=59, second=0, microsecond=0)


def track_link(carrier: str, number: str, given: str = "") -> str | None:
    if given or not number:
        return given or None
    page = TRACK.get(carrier.lower())
    return page.format(number) if page else None


def in_words(to: dict | None) -> str:
    if not to:
        return ""
    return ", ".join(filter(None, [to["address"], f"{to['place']} {to['pincode']}".strip()]))
