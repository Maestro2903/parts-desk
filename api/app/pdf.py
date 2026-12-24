"""A bill as an A4 PDF, drawn only from the copy the bill keeps."""

from datetime import datetime
from io import BytesIO
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos
from PIL import Image

from .billing import STATES, total_in_words
from .replies import rupees

FONTS = Path(__file__).parent / "fonts"
INK, SOFT, LINE = (24, 26, 27), (98, 104, 104), (214, 219, 218)
NEXT = {"new_x": XPos.LMARGIN, "new_y": YPos.NEXT}


def plain(rate: float) -> str:
    return f"{rate:g}%"


def money(paise: int) -> str:
    """Always with paise, so columns line up."""
    text = rupees(paise)[1:]
    return text if "." in text else text + ".00"


def units(qty: int, unit: str) -> str:
    """2 pieces, 1 set. Delivery has no unit."""
    return f"{qty} {unit}{'' if qty == 1 else 's'}" if unit else str(qty)


class Page(FPDF):
    def __init__(self, size):
        super().__init__(format=size)
        for name in ("NotoSans", "NotoSansTamil", "NotoSansDevanagari"):
            for style, weight in (("", "Regular"), ("B", "Bold")):
                self.add_font(name, style, FONTS / f"{name}-{weight}.ttf")
        self.set_fallback_fonts(["NotoSansTamil", "NotoSansDevanagari"], exact_match=False)
        self.set_text_shaping(True)

    def write_in(self, size: float, bold: bool = False, colour=INK) -> None:
        # After Tamil or Hindi the page is still on that font, but fpdf thinks nothing changed.
        self.font_family = ""
        self.set_font("NotoSans", "B" if bold else "", size)
        self.set_text_color(*colour)


class Sheet(Page):
    def __init__(self, data: dict):
        super().__init__("A4")
        self.data = data
        self.set_title(f"{data['title']} {data['number']}")
        self.set_author(data["shop"]["name"])
        self.set_margins(16, 15)
        self.set_auto_page_break(True, 20)

    def footer(self) -> None:
        self.set_y(-14)
        self.write_in(8, colour=SOFT)
        self.cell(0, 5, f"{self.data['title']} {self.data['number']}")
        self.set_x(self.l_margin)
        self.cell(0, 5, f"Page {self.page_no()} of {{nb}}", align="R")


def draw(data: dict, logo: bytes | None, status: str = "") -> bytes:
    pdf = Sheet(data)
    pdf.add_page()
    shop, to, mode = data["shop"], data["to"], data["tax_mode"]
    width, left = pdf.epw, pdf.l_margin

    if mode == "composition":
        # Rule 49 asks for these words at the top.
        pdf.write_in(8.5, colour=SOFT)
        pdf.multi_cell(0, 5, "Composition taxable person, not eligible to collect tax on supplies",
                       align="C", **NEXT)
        pdf.ln(2)

    top = pdf.get_y()
    if logo:
        across, tall = Image.open(BytesIO(logo)).size
        wide = min(46, 16 * across / tall)
        pdf.image(logo, x=left + width - wide, y=top, w=wide)
    pdf.set_xy(left, top)
    pdf.write_in(20, True)
    pdf.cell(0, 9, data["title"], **NEXT)
    pdf.write_in(10.5, colour=SOFT)
    pdf.cell(0, 6, data["number"], **NEXT)
    pdf.set_y(max(pdf.get_y(), top + 18) + 5)

    facts = [("Date", _day(data["date"]), 32), ("Order", str(data["order_no"]), 24)]
    if data.get("against"):
        facts.append(("For bill", f"{data['against']['number']}, {_day(data['against']['date'])}",
                      62))
    if status:
        facts.append(("Payment", status, 60))
    y = pdf.get_y()
    x = left
    for name, value, wide in facts:
        pdf.set_xy(x, y)
        pdf.write_in(8.5, colour=SOFT)
        pdf.cell(wide, 4.8, name, new_x=XPos.LEFT, new_y=YPos.NEXT)
        pdf.write_in(9.5, True)
        pdf.cell(wide, 5, value)
        x += wide
    pdf.set_y(y + 15)

    pdf.set_draw_color(*LINE)
    pdf.line(left, pdf.get_y(), left + width, pdf.get_y())
    pdf.ln(4.5)
    y = pdf.get_y()
    ends = [
        _party(pdf, left, y, width * 0.46, "From", shop["name"], [
            shop["address"], f"{shop['state']} ({shop['state_code']})" if mode != "none" else "",
            shop["phone"], shop["email"], f"GSTIN {shop['gstin']}" if shop["gstin"] else ""]),
        _party(pdf, left + width * 0.5, y, width * 0.5, "Billed to", to["name"], [
            to["address"], to["phone"], f"GSTIN {to['gstin']}" if to["gstin"] else "",
            f"Place of supply: {to['state']} ({to['state_code']})" if mode == "regular" else ""])]
    pdf.set_y(max(ends) + 7)

    _lines(pdf, data)
    _totals(pdf, data)

    pdf.write_in(9, colour=SOFT)
    notes = [shop["footer"], "Prices include GST." if mode == "regular" else "",
             "Half of the GST is CGST and half is SGST."
             if mode == "regular" and not data["igst"] else "",
             "Tax payable on reverse charge: No" if mode == "regular" else ""]
    notes = [text for text in notes if text]
    tall = 4.8 * sum(len(pdf.multi_cell(width * 0.58, 4.8, text, dry_run=True, output="LINES"))
                     for text in notes)
    tall = max(tall, 25 if mode != "none" else 0)
    # The notes and the signature sit at the foot of the page, like on a printed bill form.
    foot = pdf.h - 24 - tall
    if pdf.get_y() + 8 > foot:
        pdf.add_page()
    y = max(foot, pdf.get_y())
    if tall:
        pdf.line(left, y - 4, left + width, y - 4)
    pdf.set_y(y)
    for text in notes:
        pdf.multi_cell(width * 0.58, 4.8, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    if mode != "none":
        pdf.set_xy(left + width * 0.62, y)
        pdf.write_in(9)
        pdf.multi_cell(width * 0.38, 5, f"For {shop['name']}", align="R")
        pdf.set_xy(left + width * 0.62, y + 20)
        pdf.write_in(8.5, colour=SOFT)
        pdf.cell(width * 0.38, 5, "Authorised signatory", align="R")
    return bytes(pdf.output())


def _day(iso: str) -> str:
    day = datetime.fromisoformat(iso)
    return f"{day.day} {day:%b %Y}"


def _party(pdf: Page, x: float, y: float, wide: float, label: str, name: str,
           lines: list[str]) -> float:
    """One side of the sale. Returns where it ends."""
    pdf.set_xy(x, y)
    pdf.write_in(8.5, colour=SOFT)
    pdf.cell(wide, 4.8, label, new_x=XPos.LEFT, new_y=YPos.NEXT)
    pdf.write_in(10.5, True)
    pdf.multi_cell(wide, 5.6, name, align="L", new_x=XPos.LEFT, new_y=YPos.NEXT)
    pdf.write_in(9, colour=SOFT)
    for text in filter(None, lines):
        pdf.multi_cell(wide, 4.8, text, align="L", new_x=XPos.LEFT, new_y=YPos.NEXT)
    return pdf.get_y()


def label(shop: dict, order: dict) -> bytes:
    """An A6 address label. The person it goes to is the biggest thing on it."""
    pdf = Page((105, 148))
    pdf.set_title(f"Label for order {order['order_no']}")
    pdf.set_margins(8, 8)
    pdf.set_auto_page_break(False)
    pdf.add_page()
    to, parcel = order["send_to"], order["shipment"] or {}

    def block(rows: list[tuple[str, float, bool]], least: float) -> None:
        """Smaller letters rather than words cut off."""
        for size in (1, 0.9, 0.8, 0.7):
            tall = 0
            for text, points, bold in rows:
                pdf.write_in(points * size, bold)
                tall += len(pdf.multi_cell(0, 1, text, dry_run=True, output="LINES")) \
                    * points * size * 0.48
            if tall <= least:
                break
        for text, points, bold in rows:
            pdf.write_in(points * size, bold)
            pdf.multi_cell(0, points * size * 0.48, text, align="L", **NEXT)

    pdf.write_in(9, colour=SOFT)
    pdf.cell(0, 5, "To", **NEXT)
    block([(to["name"], 16, True), (to["address"], 12.5, False),
           (f"{to['place']}, {STATES[to['state']]}", 12.5, False), (to["pincode"], 20, True),
           (f"Phone {to['phone']}", 12.5, False)], 72)
    pdf.set_draw_color(*LINE)
    pdf.line(8, 90, 97, 90)
    pdf.set_y(93)
    pdf.write_in(9, colour=SOFT)
    pdf.cell(0, 5, "From", **NEXT)
    town = f"{shop['place']} {shop['pincode']}".strip()
    block([(x, points, bold) for x, points, bold in (
        (shop["name"], 10.5, True), (shop["address"].replace("\n", ", "), 9, False),
        (town, 9, False), (f"Phone {shop['phone']}" if shop["phone"] else "", 9, False)) if x], 27)
    pdf.line(8, 128, 97, 128)
    pdf.set_y(130)
    pdf.write_in(9)
    bill = f", bill {order['bill_no']}" if order["bill_no"] else ""
    rows = [f"Order {order['order_no']}{bill}",
            " ".join(x for x in (parcel.get("carrier"), parcel.get("tracking_no")) if x),
            f"E-way bill {parcel['eway_no']}" if parcel.get("eway_no") else ""]
    for text in filter(None, rows):
        pdf.cell(0, 4.6, text, **NEXT)
    return bytes(pdf.output())


def _lines(pdf: Sheet, data: dict) -> None:
    mode = data["tax_mode"]
    columns = [("Part", 0, "L")]
    if mode != "none":
        columns.append(("HSN", 17, "L"))
    columns += [("Qty", 18, "R"), ("Price", 20, "R")]
    if mode == "regular":
        columns += [("Before tax", 21, "R"), ("GST", 11, "R"), ("Tax", 19, "R")]
    columns.append(("Amount", 23, "R"))
    first = pdf.epw - sum(c[1] for c in columns)
    widths = [first, *(c[1] for c in columns[1:])]

    def heading() -> None:
        pdf.write_in(8.5, colour=SOFT)
        for (label, _, align), wide in zip(columns, widths, strict=True):
            pdf.cell(wide, 5, label, align=align)
        pdf.ln(6.5)
        pdf.set_draw_color(*INK)
        pdf.line(pdf.l_margin, pdf.get_y(), pdf.l_margin + pdf.epw, pdf.get_y())
        pdf.set_draw_color(*LINE)
        pdf.ln(2)

    heading()
    for line in data["lines"]:
        values = [units(line["qty"], line["unit"]), money(line["price_paise"])]
        if mode != "none":
            values.insert(0, line["hsn"])
        if mode == "regular":
            values += [money(line["taxable"]), plain(line["rate"]),
                       money(line["cgst"] + line["sgst"] + line["igst"])]
        values.append(money(line["total_paise"]))
        name = line["name"]
        if line.get("discount_paise"):
            name += f"\n{money(line['discount_paise'])} discount taken off"
        pdf.write_in(9)
        tall = len(pdf.multi_cell(first - 2, 5, name, dry_run=True,
                                  output="LINES")) * 5
        if pdf.get_y() + tall > pdf.h - 24:
            pdf.add_page()
            heading()
            pdf.write_in(9)
        y = pdf.get_y()
        pdf.multi_cell(first - 2, 5, name, align="L", new_x=XPos.RIGHT, new_y=YPos.TOP)
        pdf.set_xy(pdf.l_margin + first, y)
        for (_, _, align), wide, value in zip(columns[1:], widths[1:], values, strict=True):
            pdf.cell(wide, 5, value, align=align)
        pdf.set_y(y + tall + 1.8)
        pdf.line(pdf.l_margin, pdf.get_y(), pdf.l_margin + pdf.epw, pdf.get_y())
        pdf.ln(1.8)


def _totals(pdf: Sheet, data: dict) -> None:
    rows = []
    if data["tax_mode"] == "regular":
        rates = {x["rate"] for x in data["lines"]}
        rate = rates.pop() if len(rates) == 1 else None

        def tax(name: str, share: float) -> str:
            return name if rate is None else f"{name} {plain(rate * share)}"
        rows = [("Before tax", data["taxable"])]
        rows += ([(tax("IGST", 1), data["igst"])] if data["igst"]
                 else [(tax("CGST", 0.5), data["cgst"]), (tax("SGST", 0.5), data["sgst"])])
    if pdf.get_y() + 6 * len(rows) + 16 > pdf.h - 24:
        pdf.add_page()
    pdf.ln(1.5)
    top, x = pdf.get_y(), pdf.l_margin + pdf.epw * 0.58
    wide = pdf.epw * 0.42
    pdf.write_in(8.5, colour=SOFT)
    pdf.cell(0, 6, "Total in words", **NEXT)
    pdf.write_in(9)
    pdf.multi_cell(pdf.epw * 0.5, 4.8, total_in_words(data["total_paise"]), align="L", **NEXT)
    below = pdf.get_y()
    pdf.set_y(top)
    for name, amount in rows:
        pdf.set_x(x)
        pdf.write_in(9, colour=SOFT)
        pdf.cell(wide * 0.5, 6, name)
        pdf.write_in(9)
        pdf.cell(wide * 0.5, 6, money(amount), align="R", **NEXT)
    if rows:
        pdf.line(x, pdf.get_y() + 1.5, x + wide, pdf.get_y() + 1.5)
        pdf.ln(3)
    pdf.set_x(x)
    pdf.write_in(13, True)
    pdf.cell(wide * 0.35, 8, "Total")
    pdf.cell(wide * 0.65, 8, "₹" + money(data["total_paise"]), align="R", **NEXT)
    pdf.set_y(max(below, pdf.get_y()))
