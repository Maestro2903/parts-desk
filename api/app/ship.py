"""Sending an order: the address, the parcel, its e-way bill file and its label.

The e-way bill itself is made on ewaybillgst.gov.in. This makes the file that site takes under
Generate Bulk (version 1.0.0621), and keeps the number it gives back.
"""

import re
from collections.abc import Callable
from datetime import datetime

from psycopg import Connection
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from . import billing, hsn, orders, transit
from .orders import OrderError
from .replies import say

HOW = {"post": "India Post", "own": "the shop's own vehicle"}
# Everything the e-way bill site takes in names and addresses.
NOT_TAKEN = re.compile(r"[^A-Za-z0-9 @#\-/,&.]")


def is_post_number(number: str) -> bool:
    """India Post's numbers, such as EE123456785IN, carry a check digit (UPU S10)."""
    if not re.fullmatch(r"[A-Z]{2}\d{9}IN", number):
        return False
    total = sum(int(n) * w for n, w in zip(number[2:10], (8, 6, 4, 2, 3, 5, 9, 7), strict=True))
    return int(number[10]) == {10: 0, 11: 5}.get(11 - total % 11, 11 - total % 11)


class Dispatch:
    def __init__(self, pool: ConnectionPool, link: Callable[[dict], str],
                 tell: Callable[[Connection, dict, str, str], None]):
        self.pool, self.link, self.tell = pool, link, tell

    # Where it goes

    def save_address(self, order_id, to: dict, actor: str) -> None:
        with self.pool.connection() as conn:
            order = orders.lock(conn, order_id)
            if order["status"] in ("rejected", "cancelled"):
                raise OrderError("This order is closed.", "stale")
            if order["handed_over_at"]:
                raise OrderError("The parts have already left the shop, so the address can't "
                                 "change.", "stale")
            states = transit.pin_states(to["pincode"])
            if states and to["state"] not in states:
                raise OrderError(f"PIN code {to['pincode']} is in "
                                 f"{' or '.join(billing.STATES[s] for s in states)}. "
                                 "Check the PIN code and the state.")
            if to == order["send_to"]:
                return
            if actor == "customer" and billing.find(conn, order_id):
                # The bill is already made for the old address.
                raise OrderError("Your bill is made, so ask the shop to change the address.",
                                 "stale")
            conn.execute("UPDATE orders SET send_to = %s, to_send = true, updated_at = now() "
                         "WHERE id = %s", (Jsonb(to), order_id))
            conn.execute("UPDATE customers SET send_to = %s WHERE id = %s",
                         (Jsonb(to), order["customer_id"]))
            orders.log_event(conn, order_id, actor, "address")

    def ask_address(self, order_id) -> None:
        with self.pool.connection() as conn:
            orders.lock(conn, order_id)
            order = orders.get_order(conn, order_id)
            if order["status"] != "confirmed" or not order["payable"] or order["handed_over_at"]:
                raise OrderError("Only an approved order still in the shop needs an address.",
                                 "stale")
            if not order["can_write"]:
                raise OrderError(orders.cannot_write(order))
            conn.execute("UPDATE orders SET to_send = true, updated_at = now() WHERE id = %s",
                         (order_id,))
            minute = int(datetime.now().timestamp() // 60)
            self.tell(conn, order, f"address:{order_id}:{minute}",
                      say("ask_address", order["language"], no=order["order_no"],
                          link=self.link(order)))

    # The parcel

    def save(self, order_id, staff_id, new: dict, send: bool) -> None:
        """Save how it travels. With `send`, the parts leave the shop now."""
        new = self._tidy(new)
        with self.pool.connection() as conn:
            row = orders.lock(conn, order_id)
            old = self._live(conn, order_id)
            gone = bool(old and old["sent_at"])
            if row["status"] != "confirmed" or not row["payable"] or (
                    row["handed_over_at"] and not gone):
                raise OrderError("Only an approved order still in the shop can be sent.", "stale")
            if gone and new["method"] != old["method"]:
                raise OrderError("It has already been sent, so how it travels can't change.")
            new["eway_at"] = None
            if new["eway_no"]:
                same = old and old["eway_no"] == new["eway_no"]
                new["eway_at"] = old["eway_at"] if same else datetime.now(transit.IST)
            if old:
                conn.execute("""
                    UPDATE shipments SET method = %(method)s, carrier = %(carrier)s,
                        tracking_no = %(tracking_no)s, tracking_url = %(tracking_url)s,
                        vehicle_no = %(vehicle_no)s, transporter_id = %(transporter_id)s,
                        distance_km = %(distance_km)s, eway_no = %(eway_no)s,
                        eway_at = %(eway_at)s, eway_by_carrier = %(eway_by_carrier)s
                    WHERE id = %(id)s""", {**new, "id": old["id"]})
            else:
                conn.execute("""
                    INSERT INTO shipments (order_id, method, carrier, tracking_no, tracking_url,
                        vehicle_no, transporter_id, distance_km, eway_no, eway_at,
                        eway_by_carrier)
                    VALUES (%(order)s, %(method)s, %(carrier)s, %(tracking_no)s,
                        %(tracking_url)s, %(vehicle_no)s, %(transporter_id)s, %(distance_km)s,
                        %(eway_no)s, %(eway_at)s, %(eway_by_carrier)s)""",
                    {**new, "order": order_id})
            conn.execute("UPDATE orders SET to_send = true, updated_at = now() WHERE id = %s",
                         (order_id,))
            if gone:
                # The receipt with the number often comes later.
                if new["tracking_no"] and new["tracking_no"] != old["tracking_no"]:
                    order = orders.get_order(conn, order_id)
                    self.tell(conn, order, f"track:{old['id']}:{new['tracking_no']}",
                              "\n".join(self._tracking(order)))
            elif send:
                self._send(conn, order_id, staff_id)

    def _send(self, conn: Connection, order_id, staff_id) -> None:
        order = orders.get_order(conn, order_id)
        parcel, eway = order["shipment"], order["eway"]
        if parcel["method"] != "own" and not order["send_to"]:
            raise OrderError("Add the delivery address first.", "address")
        if eway["needed"] and not parcel["eway_no"] and not parcel["eway_by_carrier"]:
            other = "" if parcel["method"] == "own" else ", or tick that the carrier makes it"
            raise OrderError("This needs an e-way bill before it leaves. "
                             f"Enter its number{other}.", "eway")
        had = billing.find(conn, order_id)
        billing.issue(conn, order_id)
        conn.execute("UPDATE shipments SET sent_at = now(), send_to = %s "
                     "WHERE order_id = %s AND returned_at IS NULL",
                     (Jsonb(order["send_to"]) if order["send_to"] else None, order_id))
        conn.execute("UPDATE orders SET handed_over_at = now(), version = version + 1 "
                     "WHERE id = %s", (order_id,))
        carrier = parcel["carrier"] or HOW["own"]
        orders.log_event(conn, order_id, f"staff:{staff_id}", "sent",
                         after={"carrier": carrier, "tracking_no": parcel["tracking_no"]})
        now, language = orders.get_order(conn, order_id), order["language"]
        lines = [say("on_way", language, no=order["order_no"]) if parcel["method"] == "own"
                 else say("shipped", language, no=order["order_no"], carrier=carrier),
                 *self._tracking(now)]
        if not had:
            lines.append(say("bill", language, link=self.link(now)))
        key = conn.execute("SELECT id FROM shipments WHERE order_id = %s AND returned_at IS NULL",
                           (order_id,)).fetchone()["id"]
        self.tell(conn, now, f"sent:{key}", "\n".join(lines))

    def _tracking(self, order: dict) -> list[str]:
        parcel = order["shipment"]
        if not parcel["tracking_no"]:
            return []
        return [say("tracking", order["language"], number=parcel["tracking_no"]),
                *([parcel["track_link"]] if parcel["track_link"] else [])]

    def arrived(self, order_id, staff_id) -> None:
        with self.pool.connection() as conn:
            order = orders.lock(conn, order_id)
            parcel = self._live(conn, order_id)
            if order["status"] != "confirmed" or not parcel or not parcel["sent_at"]:
                raise OrderError("This order hasn't been sent.", "stale")
            if parcel["delivered_at"]:
                return
            conn.execute("UPDATE shipments SET delivered_at = now() WHERE id = %s",
                         (parcel["id"],))
            orders.log_event(conn, order_id, f"staff:{staff_id}", "delivered")
            order = orders.get_order(conn, order_id)
            self.tell(conn, order, f"delivered:{parcel['id']}",
                      say("delivered", order["language"], no=order["order_no"]))

    def came_back(self, order_id, staff_id) -> None:
        """Nobody took it. The order stands, so it can go out again or be cancelled."""
        with self.pool.connection() as conn:
            order = orders.lock(conn, order_id)
            parcel = self._live(conn, order_id)
            if order["status"] != "confirmed" or not parcel or not parcel["sent_at"]:
                raise OrderError("This order hasn't been sent.", "stale")
            conn.execute("UPDATE shipments SET returned_at = now(), delivered_at = NULL "
                         "WHERE id = %s", (parcel["id"],))
            conn.execute("UPDATE orders SET handed_over_at = NULL, version = version + 1, "
                         "updated_at = now() WHERE id = %s", (order_id,))
            orders.log_event(conn, order_id, f"staff:{staff_id}", "came_back")

    @staticmethod
    def _live(conn: Connection, order_id) -> dict | None:
        return conn.execute("SELECT * FROM shipments WHERE order_id = %s AND returned_at IS NULL",
                            (order_id,)).fetchone()

    @staticmethod
    def _tidy(new: dict) -> dict:
        """Numbers are copied by hand from receipts, so spaces and small letters are fine."""
        def close(key):
            return re.sub(r"[\s-]", "", new[key]).upper()
        new = {**new, "vehicle_no": close("vehicle_no"), "eway_no": close("eway_no"),
               "transporter_id": close("transporter_id"),
               "tracking_no": re.sub(r"\s", "", new["tracking_no"]).upper()}
        method = new["method"]
        if method in ("courier", "transport") and not new["carrier"]:
            raise OrderError("Enter who is carrying it.")
        if method == "post":
            new |= {"carrier": transit.CARRIER["post"], "vehicle_no": "", "transporter_id": "",
                    "eway_no": "", "eway_by_carrier": False}
        if method == "own":
            new |= {"carrier": "", "transporter_id": "", "eway_by_carrier": False,
                    "tracking_no": "", "tracking_url": ""}
        if new["eway_no"] and not re.fullmatch(r"\d{12}|\d{14}", new["eway_no"]):
            raise OrderError("An e-way bill number has 12 digits, or 14 from January 2027.")
        if new["vehicle_no"] and not transit.VEHICLE.fullmatch(new["vehicle_no"]):
            raise OrderError("That vehicle number isn't right. It looks like TN09AB1234.")
        if new["transporter_id"] and not re.fullmatch(r"\d{2}[0-9A-Z]{13}",
                                                      new["transporter_id"]):
            raise OrderError("A transporter ID has 15 letters and digits, like a GSTIN.")
        return new

    # Papers

    def eway_file(self, order_id) -> tuple[dict, str]:
        """What the e-way bill site takes under Generate Bulk, and a name for the file."""
        with self.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
            bill = billing.find(conn, order_id)
            shop = billing.profile(conn)
        if not order or not bill or order["status"] != "confirmed":
            raise OrderError("Make the bill first. The file is made from it.")
        return (eway_file(shop, bill["data"], order["send_to"], order["shipment"] or {}),
                f"eway-{bill['number'].replace('/', '-')}.json")

    def label(self, order_id) -> tuple[bytes, str]:
        from . import pdf  # the fonts are only read when a label is drawn
        with self.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
            shop = billing.profile(conn)
        if not order or not order["send_to"]:
            raise OrderError("Add the delivery address first.", "address")
        return pdf.label(shop, order), f"label-{order['order_no']}.pdf"


def eway_file(shop: dict, bill: dict, to: dict | None, parcel: dict) -> dict:
    """One bill in the site's own words. Every problem is told at once, before it is uploaded."""
    wrong = []

    def text(value: str, what: str, most: int) -> str:
        clean = " ".join(NOT_TAKEN.sub(" ", value or "").split())
        if not re.search(r"[A-Za-z]", clean):
            wrong.append(f"{what} in English letters")
        return clean[:most].strip()

    if bill["tax_mode"] == "none":
        raise OrderError("Only a shop with a GSTIN makes e-way bills here.")
    if not shop["pincode"] or not shop["place"]:
        wrong.append("your shop's town and PIN code, in Bill setup")
    if not to:
        wrong.append("the delivery address")
    if not parcel.get("vehicle_no") and not parcel.get("transporter_id"):
        wrong.append("a vehicle number or a transporter ID")
    if to and to["pincode"] == shop["pincode"] and not parcel.get("distance_km"):
        wrong.append("the distance, because both PIN codes are the same")
    goods = [x for x in bill["lines"] if x["name"] != billing.DELIVERY]
    for line in goods:
        if fault := hsn.problem(line["hsn"]):
            wrong.append(f"a right HSN code for {line['name']} ({fault.lower()})")
    main = max(goods, key=lambda x: x["total_paise"])
    delivery = sum(x.get("taxable", x["total_paise"]) for x in bill["lines"]
                   if x["name"] == billing.DELIVERY)
    items = []
    for number, line in enumerate(goods, 1):
        rate, away = line.get("rate", 0), bool(bill.get("igst"))
        # Delivery is part of what the main goods cost.
        value = line.get("taxable", line["total_paise"]) + (delivery if line is main else 0)
        items.append({
            "itemNo": number, "productName": text(line["name"], f"the name of {line['name']}", 100),
            "productDesc": text(line["name"], f"the name of {line['name']}", 100),
            "hsnCode": line["hsn"], "quantity": line["qty"],
            "qtyUnit": billing.UNITS.get(line["unit"], "NOS"), "taxableAmount": value / 100,
            "sgstRate": 0 if away else rate / 2, "cgstRate": 0 if away else rate / 2,
            "igstRate": rate if away else 0, "cessRate": 0, "cessNonAdvol": 0})
    seller, buyer = bill["shop"], bill["to"]
    to = to or {"address": "x", "place": "x", "pincode": "0", "state": seller["state_code"]}
    here, there = text(shop["address"], "your shop's address", 240), text(
        to["address"], "the delivery address", 240)
    before = bill.get("taxable", bill["total_paise"])
    entry = {
        "userGstin": seller["gstin"], "supplyType": "O", "subSupplyType": 1, "subSupplyDesc": "",
        "docType": "INV" if bill["tax_mode"] == "regular" else "BIL", "docNo": bill["number"],
        "docDate": datetime.fromisoformat(bill["date"]).strftime("%d/%m/%Y"),
        # 2 is billed to one place and sent to another.
        "transType": 2 if buyer["state_code"] != to["state"] else 1,
        "fromGstin": seller["gstin"], "fromTrdName": text(seller["name"], "your shop's name", 100),
        "fromAddr1": here[:120].strip(), "fromAddr2": here[120:].strip(),
        "fromPlace": text(shop["place"] or "x", "your shop's town", 50),
        "fromPincode": int(shop["pincode"] or 0), "fromStateCode": int(seller["state_code"]),
        "actualFromStateCode": int(seller["state_code"]),
        "toGstin": buyer["gstin"] or "URP",
        "toTrdName": text(buyer["name"], "the customer's name", 100),
        "toAddr1": there[:120].strip(), "toAddr2": there[120:].strip(),
        "toPlace": text(to["place"], "the town it goes to", 50),
        "toPincode": int(to["pincode"]), "toStateCode": int(buyer["state_code"]),
        "actualToStateCode": int(to["state"]),
        "totalValue": before / 100,
        **{f"{k}Value": bill.get(k, 0) / 100 for k in ("cgst", "sgst", "igst")},
        "cessValue": 0, "TotNonAdvolVal": 0, "OthValue": 0,
        "totInvValue": bill["total_paise"] / 100,
        # 1 is by road. A distance of 0 lets the site work it out from the PIN codes.
        "transMode": 1, "transDistance": parcel.get("distance_km") or 0,
        "transporterName": " ".join(NOT_TAKEN.sub(" ", parcel.get("carrier", "")).split()),
        "transporterId": parcel.get("transporter_id", ""), "transDocNo": "", "transDocDate": "",
        "vehicleNo": parcel.get("vehicle_no", ""), "vehicleType": "R",
        "mainHsnCode": main["hsn"], "itemList": items}
    if wrong:
        raise OrderError("The e-way bill file still needs " + "; ".join(dict.fromkeys(wrong)) + ".",
                         "eway_details")
    return {"version": "1.0.0621", "billLists": [entry]}
