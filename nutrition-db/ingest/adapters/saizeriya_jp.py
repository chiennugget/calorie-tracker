"""Saizeriya: JAPAN official allergen & calorie/salt list (fallback, region=JP).

Saizeriya Singapore publishes no nutrition. Saizeriya Japan's list
(allergy.saizeriya.co.jp/allergy, updated 2026-11-23) gives **only energy (kcal) and salt per
serving**. Protein, carbs and fat are not published, so these rows carry `macros_incomplete`.
The page is client-rendered, so the table was extracted once through a browser into
manual/saizeriya_jp_raw.csv. Retail bottles, condiments per gram, and rows repeated on
lunch/takeaway menus were dropped. English names are our translations.
"""
from __future__ import annotations

from ..common import Item, num, read_manual_csv

RID = "saizeriya"
URL = "https://allergy.saizeriya.co.jp/allergy"
DOC_DATE = "2026-11-23"
EXTRACTED = "2026-11-27"


def collect() -> list[Item]:
    items = []
    for r in read_manual_csv("saizeriya_jp_raw.csv"):
        salt = num(r["salt_g"])
        items.append(Item(
            restaurant_id=RID, item_name=r["item_name_en"], description=f"Japanese name: {r['item_name_ja']}",
            calories_kcal=num(r["calories_kcal"]), protein_g=None, carbs_g=None, fat_g=None,
            sodium_mg=round(salt * 393.4) if salt is not None else None,
            confidence="Official", region="JP", source_type="official",
            source_name="Saizeriya Japan allergen & calorie/salt list", source_url=URL,
            source_doc_date=DOC_DATE, last_verified=EXTRACTED,
            method_note=(f"kcal as published. Sodium converted from published salt {salt:g} g (x 393.4). "
                         "Protein/carbs/fat not published. English name is our translation."),
            notes="JAPAN figures, energy only. Saizeriya Singapore publishes no nutrition; SG portions may differ."))
    return items
