"""USDA FoodData Central, SR Legacy (April 2018 release): branded US restaurant items.

Public-domain US government data. SR Legacy includes lab-analysed items from some fast-food
chains (mostly analysed c. 2006–2012, US recipes). Rows are region=US,
source_type=government, confidence=Calculated (derived from composition data, not
published by the restaurant). We emit per-100 g values, plus per-serving rows where
USDA gives a portion weight.

Data: https://fdc.nal.usda.gov/download-datasets (SR Legacy CSV, ~6 MB zip).
"""
from __future__ import annotations

import csv
import io
import zipfile
from collections import defaultdict

from ..common import Item, RAW, fetch, clean

SRC = "usda_sr"
ZIP_URL = "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip"
PREFIX = "FoodData_Central_sr_legacy_food_csv_2018-04/"
BRANDS = {  # description prefix -> restaurant_id (only chains present in Singapore)
    "MCDONALD'S": "mcdonalds", "KFC": "kfc", "BURGER KING": "burger-king", "SUBWAY": "subway",
    "PIZZA HUT": "pizza-hut", "DOMINO'S": "dominos", "POPEYES": "popeyes",
}
NUTR = {"1008": "calories_kcal", "1003": "protein_g", "1004": "fat_g", "1005": "carbs_g",
        "1079": "fibre_g", "2000": "sugar_g", "1093": "sodium_mg", "1258": "sat_fat_g"}


def _csv(z: zipfile.ZipFile, name: str):
    return csv.DictReader(io.TextIOWrapper(z.open(PREFIX + name), encoding="utf-8"))


def collect() -> list[Item]:
    z = zipfile.ZipFile(io.BytesIO(fetch(ZIP_URL, SRC, binary=True, timeout=120)))
    foods = {}
    for f in _csv(z, "food.csv"):
        d = f["description"]
        for prefix, rid in BRANDS.items():
            if d.upper().startswith(prefix):
                foods[f["fdc_id"]] = (rid, d)
    vals = defaultdict(dict)
    for r in _csv(z, "food_nutrient.csv"):
        if r["fdc_id"] in foods and r["nutrient_id"] in NUTR:
            vals[r["fdc_id"]][NUTR[r["nutrient_id"]]] = float(r["amount"])
    portions = defaultdict(list)
    for p in _csv(z, "food_portion.csv"):
        if p["fdc_id"] in foods and p["gram_weight"]:
            desc = clean(" ".join(x for x in [p["amount"] if p["amount"] not in ("", "1") else "",
                                              p["portion_description"], p["modifier"]] if x))
            portions[p["fdc_id"]].append((desc or "serving", float(p["gram_weight"])))
    items = []
    for fdc, (rid, desc) in foods.items():
        v = vals.get(fdc, {})
        if v.get("calories_kcal") is None:
            continue
        name = desc.split(",", 1)[1].strip() if "," in desc else desc
        url = f"https://fdc.nal.usda.gov/food-details/{fdc}/nutrients"
        base = dict(restaurant_id=rid, item_name=name, region="US", source_type="government",
                    source_name=f"USDA FoodData Central SR Legacy (fdc_id {fdc})", source_url=url,
                    source_doc_date="2018-04", confidence="Calculated", description=desc,
                    notes="US product analysed by USDA (mostly c. 2006–2012); may differ from the current SG menu.")
        items.append(Item(**base, **v, variant="per 100 g", basis="per_100g", serving_size_g=100,
                          method_note="USDA per-100 g composition values."))
        for pdesc, grams in portions.get(fdc, [])[:3]:
            f = grams / 100
            items.append(Item(**base, **{k: round(x * f, 1) for k, x in v.items()},
                              variant=f"{pdesc} ({grams:g} g)", serving_size_g=grams,
                              method_note=f"Calculated: USDA per-100 g x USDA portion weight {grams:g} g."))
    return items
