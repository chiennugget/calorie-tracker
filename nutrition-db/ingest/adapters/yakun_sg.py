"""Ya Kun Kaya Toast Singapore: official Nutrition Information Panel PDF (beverages only).

The PDF lays out up to three drink panels side by side. Each panel has: item + sugar %,
size (oz) + Nutri-Grade, dine-in/takeaway, hot/iced, then values per 100 ml.
We crop each page into three column strips and parse each strip top to bottom.
Hot drinks also get a Calculated per-cup row (per-100 ml x nominal oz volume).
Ya Kun toast and food items have no published nutrition; build.py records that as a gap.
"""
from __future__ import annotations

import io
import re

import pdfplumber

from ..common import Item, fetch, num

SRC = "yakun_sg"
RID = "ya-kun"
URL = "https://yakun.com/media/Yakun-NIP-this-is-for-product-nutrition-page.pdf"
COLS = [(0, 330), (330, 590), (590, 842)]
OZ_ML = 29.5735
KEYS = {
    "energy (kcal)": "calories_kcal", "protein (g)": "protein_g", "fat (g)": "fat_g",
    "saturated fat (g)": "sat_fat_g", "carbohydrate (g)": "carbs_g", "total sugar (g)": "sugar_g",
}
SECTIONS = {"coffee", "tea", "yuan yang", "milo", "horlicks", "ginger tea", "ginger water",
            "soya series", "buzzy honey lemon", "lemon tea", "silkyz barley", "barley"}


def _strip_lines(pdf) -> list[list[str]]:
    """Return text lines for each (page, column) strip, in reading order."""
    strips = []
    for page in pdf.pages:
        for x0, x1 in COLS:
            x1 = min(x1, page.width)
            txt = page.crop((x0, 0, x1, page.height)).extract_text() or ""
            strips.append([l.strip() for l in txt.splitlines() if l.strip()])
    return strips


def _parse_strip(lines: list[str], heading: str, carry: dict | None):
    """Parse one strip. `carry` is a panel left incomplete at the bottom of the previous page."""
    panels, cur, sub = [], carry, ""
    for line in lines:
        low = line.lower()
        if low in SECTIONS:
            heading, sub = line, ""
            continue
        m = re.match(r"Item(.+?)\s+Sugar\s*%\s*(\d+)", line)
        if m:
            if cur:
                panels.append(cur)
            cur = {"item": m.group(1).strip(), "sugar_pct": m.group(2), "heading": heading, "sub": sub}
            continue
        if cur is None:
            if not re.match(r"(Total|100ml|Energy|Protein|Fat|Saturated|Carbohydrate|Lactose|Size|Hot|Dine)", line):
                sub = line   # e.g. "Soya Milk Soya Milk" sub-heading
            continue
        m = re.match(r"Size\s*(\S+?)\s+Grade\s*([A-D])", line)
        if m:
            cur["size"], cur["grade"] = m.group(1), m.group(2)
            continue
        m = re.match(r"Dine In/Takeaway\s*(Dine In|Takeaway)", line)
        if m:
            cur["mode"] = m.group(1)
        m = re.search(r"Hot/Cold\s*(Hot|Iced)", line)
        if m:
            cur["temp"] = m.group(1)
            continue
        for label, key in KEYS.items():
            if low.startswith(label):
                cur[key] = num(line[len(label):])
        if low.startswith("lactose"):
            panels.append(cur)
            cur = None
    leftover = None
    if cur:
        if cur.get("calories_kcal") is None:
            leftover = cur          # continues on the next page, same column
        else:
            panels.append(cur)
    return panels, heading, leftover


def collect() -> list[Item]:
    pdf = pdfplumber.open(io.BytesIO(fetch(URL, SRC, binary=True)))
    headings = ["", "", ""]
    carry = [None, None, None]
    items, seen = [], set()
    for idx, lines in enumerate(_strip_lines(pdf)):
        col = idx % 3
        # Section headings only print in the left column; carry them across.
        panels, headings[col], carry[col] = _parse_strip(lines, headings[0] if col else headings[col], carry[col])
        if col == 0:
            headings = [headings[0]] * 3
        for p in panels:
            if p.get("calories_kcal") is None:
                print(f"  [yakun] panel without values skipped: {p.get('item')} {p.get('size')}")
                continue
            name, note = p["item"], ""
            if p.get("sub") and "soya" in p["sub"].lower() and "soya" not in name.lower():
                note = f"PDF labels this panel '{name}' under the 'Soya Milk' sub-heading."
                name = f"Soya Milk ({name})"
            variant = ", ".join(x for x in [p.get("size", ""), p.get("temp", ""), p.get("mode", ""),
                                            f"sugar {p['sugar_pct']}%"] if x)
            key = (name, variant)
            if key in seen:
                continue
            seen.add(key)
            macros = {k: p.get(k) for k in ("calories_kcal", "protein_g", "carbs_g", "fat_g", "sat_fat_g", "sugar_g")}
            base = dict(restaurant_id=RID, item_name=name, category="Beverage",
                        region="SG", source_type="official", source_url=URL,
                        source_name="Ya Kun Nutrition Information Panel (PDF)")
            grade = f"Nutri-Grade {p.get('grade', '?')}."
            items.append(Item(**base, **macros, variant=variant + " (per 100 ml)", confidence="Official",
                              basis="per_100ml", serving_size_ml=100,
                              method_note="As published, per 100 ml.", notes=(grade + " " + note).strip()))
            oz = num(p.get("size", "")) if "oz" in p.get("size", "") else None
            if oz and p.get("temp") == "Hot":
                ml = round(oz * OZ_ML)
                f = ml / 100
                scaled = {k: (round(v * f, 1) if v is not None else None) for k, v in macros.items()}
                items.append(Item(**base, **scaled, variant=variant, confidence="Calculated",
                                  serving_size_ml=ml,
                                  method_note=f"Calculated: official per-100 ml x {oz:g} oz ({ml} ml) nominal cup.",
                                  notes=(grade + " " + note).strip()))
    return items
