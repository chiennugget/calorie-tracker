"""Domino's: AUSTRALIAN nutritional information page (fallback, region=AU).

Domino's Singapore publishes allergens only. Domino's Pizza Enterprises runs both the
AU and SG markets, and many pizza names overlap, but recipes and sizes can differ.
Each product card embeds values for every serving option (crust/size), per slice.
"""
from __future__ import annotations

import json
import re

from bs4 import BeautifulSoup

from ..common import Item, fetch, num

SRC = "dominos_au"
RID = "dominos"
URL = "https://www.dominos.com.au/menu/nutritional-information"
KEYS = {
    "serving size": "serving", "energy (calories)": "calories_kcal", "protein": "protein_g",
    "fat - total": "fat_g", "fat - sat": "sat_fat_g", "carbohydrate": "carbs_g",
    "sugars": "sugar_g", "sodium": "sodium_mg",
}


def collect() -> list[Item]:
    soup = BeautifulSoup(fetch(URL, SRC), "html.parser")
    items = []
    for card in soup.select("div.card[id$=-nutritional-info-product-card]"):
        head = card.select_one(".product-card-heading")
        if not head:
            continue
        name = head.get_text(" ", strip=True)
        rng = card.find_previous(class_="nutritional-product-range")
        category = rng.get_text(" ", strip=True) if rng else ""
        # parameter id -> field, from the visible list (span ids embed the parameter guid)
        param = {}
        for li in card.select(".serving-info li"):
            k = li.select_one(".serving-info-name")
            if k and k.get("id"):
                key = KEYS.get(k.get_text(" ", strip=True).lower())
                m = re.search(r"serving-parameter-([0-9a-f-]{36})", k["id"])
                if key and m:
                    param[m.group(1)] = key
        options = {}
        for inp in card.select("input[data-servinginfo]"):
            try:
                info = json.loads(inp["data-servinginfo"])
                options[info["Id"]] = info.get("Name", "")
            except Exception:
                pass
        try:
            data = json.loads(card.get("data-productservinginfo") or "[]")
        except Exception:
            data = []
        per_option: dict[str, dict] = {}
        for d in data:
            key = param.get(d.get("ServingParameterId"))
            if key:
                per_option.setdefault(d.get("ServingId"), {})[key] = num(d.get("Value"))
        txt = card.get_text(" ", strip=True)
        m = re.search(r"(\d+)\s+Servings per", txt)
        per = f"per serving (1/{m.group(1)} of item)" if m else "per serving"
        for sid, vals in per_option.items():
            if vals.get("calories_kcal") is None:
                continue
            option = options.get(sid, "")
            items.append(Item(
                restaurant_id=RID, item_name=name, variant=", ".join(x for x in [option, per] if x),
                category=category, confidence="Official", region="AU", source_type="official",
                source_name="Domino's Australia Nutritional Information page", source_url=URL,
                serving_size_g=vals.get("serving"),
                calories_kcal=vals.get("calories_kcal"), protein_g=vals.get("protein_g"),
                carbs_g=vals.get("carbs_g"), fat_g=vals.get("fat_g"), sat_fat_g=vals.get("sat_fat_g"),
                sugar_g=vals.get("sugar_g"), sodium_mg=vals.get("sodium_mg"),
                method_note="Values from the page's embedded per-option data (all crust/size options).",
                notes="AUSTRALIAN figures. Domino's SG publishes allergens only; SG recipes/sizes may differ."))
    return items
