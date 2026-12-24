"""A bill as an A4 PDF, drawn only from the copy the bill keeps."""

from datetime import datetime
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos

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


class Sheet(FPDF):
    def __init__(self, data: dict):
        super().__init__(format="A4")
        self.data = data
        self.set_title(f"{data['title']} {data['number']}")
        self.set_author(data["shop"]["name"])
        self.set_margins(16, 15)
        self.set_auto_page_break(True, 20)
        for name in ("NotoSans", "NotoSansTamil", "NotoSansDevanagari"):
            for style, weight in (("", "Regular"), ("B", "Bold")):
                self.add_font(name, style, FONTS / f"{name}-{weight}.ttf")
        self.set_fallback_fonts(["NotoSansTamil", "NotoSansDevanagari"], exact_match=False)
        self.set_text_shaping(True)

    def write_in(self, size: float, bold: bool = False, colour=INK) -> None:
        self.set_font("NotoSans", "B" if bold else "", size)
        self.set_text_color(*colour)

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
    inset = 0
    if logo:
        info = pdf.image(logo, x=left, y=top, w=26, h=26, keep_aspect_ratio=True)
        del info
        inset = 31
    pdf.set_xy(left + inset, top)
    pdf.write_in(15, True)
    pdf.multi_cell(width * 0.56 - inset, 7, shop["name"], align="L", new_x=XPos.LEFT,
                   new_y=YPos.NEXT)
    pdf.write_in(9, colour=SOFT)
    about = [shop["address"], f"{shop['state']} ({shop['state_code']})" if mode != "none" else "",
             " | ".join(x for x in (shop["phone"], shop["email"]) if x),
             f"GSTIN {shop['gstin']}" if shop["gstin"] else ""]
    for text in filter(None, about):
        pdf.multi_cell(width * 0.56 - inset, 4.8, text, align="L", new_x=XPos.LEFT,
                       new_y=YPos.NEXT)
    below = max(pdf.get_y(), top + (27 if logo else 0))

    pdf.set_xy(left + width * 0.58, top)
    pdf.write_in(15, True)
    pdf.cell(width * 0.42, 7, data["title"], align="R", new_x=XPos.LEFT, new_y=YPos.NEXT)
    rows = [("No.", data["number"]),
            ("Date", datetime.fromisoformat(data["date"]).strftime("%d %b %Y")),
            ("Order", str(data["order_no"]))]
    if data.get("against"):
        made = datetime.fromisoformat(data["against"]["date"]).strftime("%d %b %Y")
        rows.append(("Against", f"{data['against']['number']}, {made}"))
    if status:
        rows.append(("Payment", status))
    for label, value in rows:
        pdf.write_in(9, colour=SOFT)
        pdf.cell(width * 0.14, 5, label, align="R")
        pdf.write_in(9, True)
        pdf.cell(width * 0.28, 5, value, align="R", new_x=XPos.LEFT, new_y=YPos.NEXT)
        pdf.set_x(left + width * 0.58)
    pdf.set_y(max(below, pdf.get_y()) + 5)

    pdf.set_draw_color(*LINE)
    pdf.line(left, pdf.get_y(), left + width, pdf.get_y())
    pdf.ln(4)
    pdf.write_in(8.5, colour=SOFT)
    pdf.cell(0, 4.5, "Billed to", **NEXT)
    pdf.write_in(10.5, True)
    pdf.multi_cell(0, 6, to["name"], align="L", **NEXT)
    pdf.write_in(9, colour=SOFT)
    for text in filter(None, [to["address"], to["phone"],
                              f"GSTIN {to['gstin']}" if to["gstin"] else "",
                              f"Place of supply: {to['state']} ({to['state_code']})"
                              if mode == "regular" else ""]):
        pdf.multi_cell(0, 4.8, text, align="L", **NEXT)
    pdf.ln(5)

    _lines(pdf, data)
    _totals(pdf, data)

    if pdf.get_y() > pdf.h - 55:
        pdf.add_page()
    pdf.ln(8)
    y = pdf.get_y()
    pdf.write_in(9, colour=SOFT)
    notes = [shop["footer"], "Prices include GST." if mode == "regular" else "",
             "Half of the GST is CGST and half is SGST."
             if mode == "regular" and not data["igst"] else "",
             "Tax payable on reverse charge: No" if mode == "regular" else ""]
    for text in filter(None, notes):
        pdf.multi_cell(width * 0.58, 4.8, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    if mode != "none":
        pdf.set_xy(left + width * 0.62, y)
        pdf.write_in(9)
        pdf.multi_cell(width * 0.38, 5, f"For {shop['name']}", align="R")
        pdf.set_xy(left + width * 0.62, y + 20)
        pdf.write_in(8.5, colour=SOFT)
        pdf.cell(width * 0.38, 5, "Authorised signatory", align="R")
    return bytes(pdf.output())


def _lines(pdf: Sheet, data: dict) -> None:
    mode = data["tax_mode"]
    split = "IGST" if data.get("igst") else "CGST + SGST"
    columns = [("Part", 0, "L")]
    if mode != "none":
        columns.append(("HSN", 17, "L"))
    columns += [("Qty", 19, "R"), ("Price", 21, "R")]
    if mode == "regular":
        columns += [("Before tax", 23, "R"), ("GST", 13, "R"), (split, 25, "R")]
    columns.append(("Amount", 25, "R"))
    first = pdf.epw - sum(c[1] for c in columns)
    widths = [first, *(c[1] for c in columns[1:])]

    def heading() -> None:
        pdf.set_fill_color(243, 245, 244)
        pdf.write_in(8.5, True, SOFT)
        for (label, _, align), wide in zip(columns, widths, strict=True):
            pdf.cell(wide, 7.5, label, align=align, fill=True)
        pdf.ln(9)

    heading()
    for line in data["lines"]:
        values = [f"{line['qty']} {line['unit']}".strip(), money(line["price_paise"])]
        if mode != "none":
            values.insert(0, line["hsn"])
        if mode == "regular":
            values += [money(line["taxable"]), plain(line["rate"]),
                       money(line["cgst"] + line["sgst"] + line["igst"])]
        values.append(money(line["total_paise"]))
        name = line["name"]
        if line.get("discount_paise"):
            name += f"\nless discount {money(line['discount_paise'])}"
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
        rows = [("Before tax", data["taxable"])]
        rows += ([("IGST", data["igst"])] if data["igst"]
                 else [("CGST", data["cgst"]), ("SGST", data["sgst"])])
    if pdf.get_y() + 7 * len(rows) + 12 > pdf.h - 24:
        pdf.add_page()
    pdf.ln(1)
    for label, amount in rows:
        pdf.write_in(9, colour=SOFT)
        pdf.set_x(pdf.l_margin + pdf.epw * 0.55)
        pdf.cell(pdf.epw * 0.2, 6, label)
        pdf.write_in(9)
        pdf.cell(pdf.epw * 0.25, 6, money(amount), align="R", **NEXT)
    pdf.set_x(pdf.l_margin + pdf.epw * 0.55)
    pdf.write_in(12, True)
    pdf.cell(pdf.epw * 0.15, 9, "Total")
    pdf.cell(pdf.epw * 0.3, 9, "₹" + money(data["total_paise"]), align="R", **NEXT)
