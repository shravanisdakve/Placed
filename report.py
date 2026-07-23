"""Professional PDF report generation for Placed.

Produces a single A4 document containing the prediction, probability,
confidence, academic profile, AI explanation, feature importance and
recommendations — matching the in-app results dashboard.
"""
import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

ACCENT = colors.HexColor("#6E56CF")
DARK = colors.HexColor("#0B0B0F")
GRAY = colors.HexColor("#5F5F68")
FAINT = colors.HexColor("#8F8F98")
BG = colors.HexColor("#F6F6F8")
BORDER = colors.HexColor("#E8E8EC")
WHITE = colors.white
SUCCESS = colors.HexColor("#12A06F")
WARNING = colors.HexColor("#B7791F")
DANGER = colors.HexColor("#D64545")

PAGE_W, PAGE_H = A4
MARGIN = 20 * mm
CONTENT_W = PAGE_W - 2 * MARGIN
BOTTOM_LIMIT = 24 * mm

VERDICT_COLORS = {"High": SUCCESS, "Moderate": WARNING, "Low": DANGER}

FONT = "Helvetica"
FONT_B = "Helvetica-Bold"
FONT_O = "Helvetica-Oblique"


def _round_rect(c, x, y, w, h, r):
    c.setLineWidth(0)
    c.roundRect(x, y, w, h, r, stroke=0, fill=1)


def _draw_logo(c, x, y, size):
    """Graduation-cap + AI chip mark (flat, matches the web logo)."""
    r = size
    _round_rect(c, x, y, r, r, r * 0.22)
    cx, cy = x + r / 2, y + r / 2
    cap = r * 0.34
    c.setFillColor(WHITE)
    # mortarboard band
    c.rect(cx - cap, cy - cap * 0.45, cap * 2, cap * 0.62, stroke=0, fill=1)
    # mortarboard top (diamond)
    p = c.beginPath()
    p.moveTo(cx - cap * 1.15, cy)
    p.lineTo(cx, cy + cap * 0.62)
    p.lineTo(cx + cap * 1.15, cy)
    p.lineTo(cx, cy - cap * 0.62)
    p.close()
    c.drawPath(p, fill=1, stroke=0)
    # tassel
    c.setStrokeColor(WHITE)
    c.setLineWidth(size * 0.035)
    c.line(cx + cap * 0.75, cy + cap * 0.3, cx + cap * 1.1, cy - cap * 0.25)


def _draw_brand_header(c, y):
    _draw_logo(c, MARGIN, y, 13 * mm)
    c.setFillColor(DARK)
    c.setFont(FONT_B, 20)
    c.drawString(MARGIN + 17 * mm, y + 4 * mm, "Placed")
    c.setFont(FONT, 9.5)
    c.setFillColor(FAINT)
    c.drawString(MARGIN, y - 4 * mm, "ML-powered placement prediction · generated " + datetime.now().strftime("%d %b %Y, %H:%M"))
    return y - 9 * mm


def _new_page_if_needed(c, y):
    if y < BOTTOM_LIMIT:
        c.showPage()
        y = PAGE_H - MARGIN
    return y


def _section_title(c, y, text):
    y = _new_page_if_needed(c, y)
    c.setFillColor(ACCENT)
    c.setFont(FONT_B, 12)
    c.drawString(MARGIN, y, text)
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.6)
    c.line(MARGIN, y - 2.5 * mm, MARGIN + CONTENT_W, y - 2.5 * mm)
    return y - 8 * mm


def _bullets(c, y, items, width, mark="•"):
    for item in items:
        y = _new_page_if_needed(c, y)
        c.setFillColor(ACCENT)
        c.setFont(FONT_B, 10)
        c.drawString(MARGIN + 1 * mm, y, mark)
        c.setFont(FONT, 9.5)
        c.setFillColor(DARK)
        lines = simpleSplit(item, FONT, 9.5, width)
        for line in lines:
            c.drawString(MARGIN + 4.5 * mm, y, line)
            y -= 4.4 * mm
        y -= 2.2 * mm
    return y


def build_report(data):
    """Build the PDF bytes for a prediction payload."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle("Placed - Placement Prediction Report")

    y = PAGE_H - MARGIN
    y = _draw_brand_header(c, y)

    # --- Prediction card ---
    verdict = data["verdict"]
    vcolor = VERDICT_COLORS.get(verdict, ACCENT)
    readiness = data.get("readiness", 0.0)
    card_top = y - 2 * mm
    card_h = 42 * mm
    _round_rect(c, MARGIN, card_top - card_h, CONTENT_W, card_h, 6 * mm)
    c.setFillColor(DARK)
    c.setFont(FONT_B, 15)
    c.drawString(MARGIN + 6 * mm, card_top - 10 * mm, f"{verdict} chance of placement")
    c.setFont(FONT, 9.5)
    c.setFillColor(GRAY)
    c.drawString(MARGIN + 6 * mm, card_top - 16 * mm, f"Confidence: {data['confidence']:.0f}%")
    # readiness score (left) with a mini progress bar
    c.setFillColor(GRAY)
    c.setFont(FONT, 9.5)
    c.drawString(MARGIN + 6 * mm, card_top - 24 * mm, f"Placement Readiness: {readiness:.0f} / 100")
    bar_x = MARGIN + 6 * mm
    bar_y = card_top - 29 * mm
    bar_w = CONTENT_W * 0.55
    bar_h = 3.4 * mm
    c.setFillColor(BG)
    _round_rect(c, bar_x, bar_y, bar_w, bar_h, 1.7 * mm)
    c.setFillColor(ACCENT)
    _round_rect(c, bar_x, bar_y, bar_w * max(0.0, min(1.0, readiness / 100.0)), bar_h, 1.7 * mm)
    # probability (right aligned)
    c.setFillColor(vcolor)
    c.setFont(FONT_B, 34)
    c.drawRightString(MARGIN + CONTENT_W - 6 * mm, card_top - 12 * mm, f"{data['probability']:.1f}%")
    c.setFillColor(GRAY)
    c.setFont(FONT, 9)
    c.drawRightString(MARGIN + CONTENT_W - 6 * mm, card_top - 20 * mm, "placement probability")
    y = card_top - card_h - 6 * mm

    # --- Academic profile ---
    y = _section_title(c, y, "Academic profile")
    rows = [
        ("Age", f"{data['inputs']['age']} years"),
        ("Gender", "Male" if data["inputs"]["gender"] == 1 else "Female"),
        ("Stream", data.get("stream_label", "")),
        ("Internships", f"{data['inputs']['internships']}"),
        ("CGPA", f"{data['inputs']['cgpa']:.1f} / 10"),
        ("Residence", "Hosteller" if data["inputs"]["hostel"] == 1 else "Day scholar"),
        ("Backlogs", "None" if data["inputs"]["backlogs"] == 0 else str(data["inputs"]["backlogs"])),
    ]
    row_h = 7 * mm
    table_y = y - row_h
    for label, value in rows:
        y = _new_page_if_needed(c, table_y)
        _round_rect(c, MARGIN, table_y - 4.5 * mm, CONTENT_W, 6.5 * mm, 2.5 * mm)
        c.setFont(FONT, 9)
        c.setFillColor(FAINT)
        c.drawString(MARGIN + 5 * mm, table_y - 1.8 * mm, label.upper())
        c.setFont(FONT_B, 10)
        c.setFillColor(DARK)
        c.drawRightString(MARGIN + CONTENT_W - 5 * mm, table_y - 1.8 * mm, value)
        table_y -= row_h
    y = table_y - 4 * mm

    # --- Explanation ---
    y = _section_title(c, y, "Why Placed made this prediction")
    for point in data.get("explanation", []):
        y = _new_page_if_needed(c, y)
        mark = "+" if point["kind"] == "positive" else "−" if point["kind"] == "negative" else "="
        color = SUCCESS if point["kind"] == "positive" else DANGER if point["kind"] == "negative" else FAINT
        c.setFillColor(color)
        c.setFont(FONT_B, 10.5)
        c.drawString(MARGIN + 1 * mm, y, mark)
        c.setFillColor(DARK)
        c.setFont(FONT_B, 10)
        c.drawString(MARGIN + 6 * mm, y, point["title"])
        c.setFillColor(GRAY)
        c.setFont(FONT, 9)
        y -= 4.4 * mm
        for line in simpleSplit(point["detail"], FONT, 9, CONTENT_W - 8 * mm):
            c.drawString(MARGIN + 6 * mm, y, line)
            y -= 4.2 * mm
        y -= 2.5 * mm

    # --- Feature importance ---
    y = _section_title(c, y, "What drives the prediction")
    max_weight = max((p["weight"] for p in data.get("feature_importance", [])), default=1)
    for p in data.get("feature_importance", []):
        y = _new_page_if_needed(c, y)
        c.setFont(FONT, 9)
        c.setFillColor(DARK)
        c.drawString(MARGIN, y, p["feature"])
        bar_w = CONTENT_W * 0.55
        bar_h = 4.4 * mm
        frac = p["weight"] / max_weight
        _round_rect(c, MARGIN + CONTENT_W * 0.28, y - 1.6 * mm, bar_w, bar_h, 2.2 * mm)
        _round_rect(c, MARGIN + CONTENT_W * 0.28, y - 1.6 * mm, bar_w * frac, bar_h, 2.2 * mm)
        c.setFillColor(ACCENT)
        c.setFont(FONT_B, 9)
        c.drawRightString(MARGIN + CONTENT_W, y, f"{p['weight'] * 100:.0f}%")
        y -= 8 * mm

    # --- Recommendations ---
    y = _section_title(c, y, "Recommendations")
    for i, rec in enumerate(data.get("recommendations", []), start=1):
        y = _new_page_if_needed(c, y)
        c.setFillColor(ACCENT)
        c.setFont(FONT_B, 10)
        c.drawString(MARGIN, y, f"{i}.")
        c.setFillColor(DARK)
        c.setFont(FONT_B, 10)
        c.drawString(MARGIN + 6 * mm, y, rec["title"])
        y -= 4.4 * mm
        c.setFillColor(GRAY)
        c.setFont(FONT, 9)
        for line in simpleSplit(rec["detail"], FONT, 9, CONTENT_W - 8 * mm):
            c.drawString(MARGIN + 6 * mm, y, line)
            y -= 4.2 * mm
        y -= 2.5 * mm

    # --- Responsible AI note ---
    y = _section_title(c, y, "Model confidence & limitations")
    box_h = 30 * mm
    y = _new_page_if_needed(c, y)
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.8)
    c.roundRect(MARGIN, y - box_h, CONTENT_W, box_h, 3 * mm, stroke=1, fill=0)
    ty = y - 8 * mm
    c.setFillColor(DARK)
    c.setFont(FONT_B, 10)
    c.drawString(MARGIN + 5 * mm, ty, f"Confidence: {data['confidence']:.0f}% · Verdict: {verdict} · Readiness: {readiness:.0f}/100")
    ty -= 6 * mm
    c.setFillColor(GRAY)
    c.setFont(FONT, 9)
    lines = simpleSplit(
        "This prediction is based on historical campus placement data. It is an estimate, "
        "not a guarantee of placement. Outcomes depend on many factors outside this dataset, "
        "including skills, projects, and interview performance.",
        FONT, 9, CONTENT_W - 10 * mm,
    )
    for line in lines:
        c.drawString(MARGIN + 5 * mm, ty, line)
        ty -= 4.4 * mm
    c.setFont(FONT_O, 8)
    c.setFillColor(FAINT)
    c.drawString(MARGIN + 5 * mm, ty - 2 * mm, f"Generated {datetime.now().strftime('%d %b %Y, %H:%M')} by Placed")

    # --- Footer ---
    c.setFont(FONT, 8)
    c.setFillColor(FAINT)
    c.drawCentredString(PAGE_W / 2, 12 * mm, "Generated by Placed · Random Forest model · 92.3% accuracy")

    c.showPage()
    c.save()
    return buf.getvalue()
