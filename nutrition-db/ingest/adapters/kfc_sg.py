"""KFC Singapore: official Nutrition & Allergen page (kfc.com.sg/nutritionandallergen).

The page is rendered client-side, with one tab per category. Per decision D4 (no headless
browser dependency), the tables were extracted once through a browser into
manual/kfc_sg_raw.csv. To refresh: open the page, run the snippet in docs/SOURCES.md
in the browser console, and overwrite the CSV.

The "Servings (g)" column is grams for food and millilitres for drinks. Drink rows
with a serving of 100 are the published per-100 ml lines.
"""
from __future__ import annotations

import re

from ..common import Item, MANUAL, num, read_manual_csv

RID = "kfc"
URL = "https://www.kfc.com.sg/nutritionandallergen"
EXTRACTED = "2026-11-27"


def collect() -> list[Item]:
    items = []
    for r in read_manual_csv("kfc_sg_raw.csv"):
        is_drink = r["category"] == "Drinks"
        serving = num(r["serving"])
        name = r["item_name"].replace("[HCS]", "").strip()
        variant = ""
        m = re.match(r"^(.*?)\s*\((reg|med|large|per can|\d+\s*pcs?|1pc|14 oz)\)$", name, re.I)
        if m:
            name, variant = m.group(1), m.group(2)
        m = re.match(r"^1\.5L\s+(.*)$", name)
        if m:
            name, variant = m.group(1), "1.5L bottle"
        basis = "per_serving"
        if is_drink and serving == 100:
            basis = "per_100ml"
            variant = (variant + " " if variant else "") + "(per 100 ml)"
        elif is_drink and not variant and serving:
            variant = f"{serving:g} ml"
        notes = []
        if r.get("allergens") and r["allergens"] != "NA":
            notes.append("Allergens: " + r["allergens"])
        if "[HCS]" in r["item_name"]:
            notes.append("Carries Healthier Choice Symbol.")
        items.append(Item(
            restaurant_id=RID, item_name=name, variant=variant, category=r["category"],
            confidence="Official", region="SG", source_type="official",
            source_name="KFC Singapore Nutrition & Allergen page", source_url=URL,
            source_doc_date="", last_verified=EXTRACTED, basis=basis,
            serving_size_g=None if is_drink else serving,
            serving_size_ml=serving if is_drink else None,
            calories_kcal=num(r["calories_kcal"]), protein_g=num(r["protein_g"]),
            carbs_g=num(r["carbs_g"]), fat_g=num(r["fat_g"]), sat_fat_g=num(r["sat_fat_g"]),
            sugar_g=num(r["sugar_g"]), sodium_mg=num(r["sodium_mg"]),
            method_note="Extracted from the rendered page through a browser (see adapter docstring).",
            notes=" ".join(notes)))
    return items
