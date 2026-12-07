"""Guzman y Gomez: AUSTRALIAN Nutrition & Allergen Guide PDF (fallback, region=AU).

GYG Singapore's guide (gyg.com.sg/nutrition, Oct 2026) lists allergens and ingredients only,
with no energy or macros. The Australian guide has full per-item nutrition, but the recipes,
portions and menu differ from Singapore, so every row is flagged region=AU.
Modifier rows ("For spicy add", "Swap white rice for brown") are recorded in method_note
on the build, not as separate items.
"""
from __future__ import annotations

import io
import re

import pdfplumber

from ..common import Item, fetch, num

SRC = "gyg_au"
RID = "guzman-y-gomez"
URL = "https://www.guzmanygomez.com.au/wp-content/uploads/2026/11/261029_NUTRITION_ALLERGEN_GUIDE_420X297MM.pdf"
DOC_DATE = "2026-10-29"
HEAD = {
    "serve size": "serving", "energy (cal)": "calories_kcal", "protein": "protein_g",
    "total fat": "fat_g", "saturated fat": "sat_fat_g", "carbohydrate": "carbs_g",
    "sugars": "sugar_g", "fibre": "fibre_g", "sodium": "sodium_mg",
}


def _colmap(header: list) -> dict[int, str]:
    out = {}
    for i, h in enumerate(header):
        h = re.sub(r"\s+", " ", (h or "")).lower()
        unit = "ml" if "(ml)" in h else ""
        h = re.sub(r"\(.*?\)", "", h).strip()
        if h == "energy" and "cal" in (header[i] or "").lower():
            h = "energy (cal)"
        for k, v in HEAD.items():
            if h == k or (k == "energy (cal)" and "cal" in (header[i] or "").lower() and "energy" in h):
                out[i] = v + ("_ml" if v == "serving" and unit else "")
    return out


def collect() -> list[Item]:
    pdf = pdfplumber.open(io.BytesIO(fetch(URL, SRC, binary=True)))
    items = []
    for page in pdf.pages:
        text = page.extract_text() or ""
        if "NUTRITIONAL INFORMATION" not in text:
            continue
        section = text.splitlines()[0].replace("NUTRITIONAL INFORMATION", "").strip().title()
        for table in page.extract_tables():
            if not table or len(table[0]) < 6:
                continue
            cat = re.sub(r"\s+", " ", table[0][0] or "").strip().title()
            cmap = _colmap(table[0])
            if "calories_kcal" not in cmap.values():
                continue
            modifiers = []
            rows = []
            for r in table[1:]:
                name = re.sub(r"\s+", " ", r[0] or "").strip()
                if not name:
                    continue
                if re.match(r"^(for |swap |add |sub |with )", name, re.I) or any("+" in (c or "") for c in r[1:]):
                    modifiers.append(f"{name}: {(r[3] or '').replace(' ', '')} kcal")
                    continue
                rows.append((name, r))
            for name, r in rows:
                vals = {v: num(r[i]) for i, v in cmap.items() if i < len(r)}
                items.append(Item(
                    restaurant_id=RID, item_name=f"{cat} - {name}" if cat else name,
                    category=" / ".join(x for x in [section, cat] if x),
                    confidence="Official", region="AU", source_type="official",
                    source_name="Guzman y Gomez Australia Nutrition & Allergen Guide (PDF)",
                    source_url=URL, source_doc_date=DOC_DATE,
                    serving_size_g=vals.get("serving"), serving_size_ml=vals.get("serving_ml"),
                    calories_kcal=vals.get("calories_kcal"), protein_g=vals.get("protein_g"),
                    carbs_g=vals.get("carbs_g"), fat_g=vals.get("fat_g"),
                    sat_fat_g=vals.get("sat_fat_g"), sugar_g=vals.get("sugar_g"),
                    fibre_g=vals.get("fibre_g"), sodium_mg=vals.get("sodium_mg"),
                    method_note=("Modifiers: " + "; ".join(modifiers)) if modifiers else "",
                    notes="AUSTRALIAN figures. GYG Singapore publishes allergens only; SG recipes/portions may differ."))
    return items
