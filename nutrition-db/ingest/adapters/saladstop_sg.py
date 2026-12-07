"""SaladStop! Singapore: official menu data (saladstop.com.sg).

Each menu page (Salads/Wraps, Protein Bowls, ...) renders from a static JSON file under
/wp-content/json/ that holds per-item nutrition_breakdown (energy, protein, fat, carbs,
sugars, fibre, sodium). We discover the JSON URL from each menu page's own HTML. Items
offered as Salad *and* Wrap appear as a list of variants. Create-your-own
ingredients (cyo.json) are stored as components.
"""
from __future__ import annotations

import json
import re

from ..common import Item, fetch, num

SRC = "saladstop_sg"
RID = "saladstop"
BASE = "https://saladstop.com.sg"
PAGES = ["salads-wraps", "protein-bowls", "warm-bowls", "acai-bowls", "breakfast", "mini-wrap",
         "all-natural-smoothies", "beverages", "snacks", "seasonals", "family-size-salads",
         "cyo-landing-page"]
LABELS = {"energy": "calories_kcal", "protein": "protein_g", "total fat": "fat_g",
          "saturated fat": "sat_fat_g", "carbohydrate": "carbs_g", "carbohydrates": "carbs_g",
          "total sugars": "sugar_g", "sugars": "sugar_g", "dietary fiber": "fibre_g",
          "dietary fibre": "fibre_g", "sodium": "sodium_mg"}
DICT_KEYS = {"calories": "calories_kcal", "energy": "calories_kcal", "kcal": "calories_kcal",
             "protein": "protein_g", "fat": "fat_g", "total_fat": "fat_g", "carbs": "carbs_g",
             "carbohydrate": "carbs_g", "carbohydrates": "carbs_g", "sugar": "sugar_g",
             "sugars": "sugar_g", "fiber": "fibre_g", "fibre": "fibre_g", "sodium": "sodium_mg",
             "saturated_fat": "sat_fat_g"}


def _vals(p: dict) -> dict:
    out = {}
    for n in p.get("nutrition_breakdown") or []:
        k = LABELS.get(str(n.get("label", "")).strip().lower())
        if k:
            out[k] = num(n.get("amount"))
    for k, v in (p.get("nutrition") or {}).items() if isinstance(p.get("nutrition"), dict) else []:
        kk = DICT_KEYS.get(str(k).lower())
        if kk and kk not in out:
            out[kk] = num(v)
    return out


def collect() -> list[Item]:
    items = []
    for page in PAGES:
        page_url = f"{BASE}/{page}/"
        try:
            html = fetch(page_url, SRC)
        except Exception as e:
            print(f"  [saladstop] skip {page}: {e}")
            continue
        m = re.search(r"itemsUrl\s*=\s*[\"'`]([^\"'`]+)", html)
        if not m:
            continue
        data = json.loads(fetch(m.group(1), SRC))
        is_cyo = bool(data.get("is_cyo")) or page.startswith("cyo")
        for entry in data.get("items", []):
            variants = entry if isinstance(entry, list) else [entry]
            for p in variants:
                if not isinstance(p, dict):
                    continue
                v = _vals(p)
                if v.get("calories_kcal") is None:
                    continue
                label = p.get("label") or p.get("name") or ""
                cat = p.get("category") or ""
                name = f"Create-your-own: {label}" if is_cyo else label
                items.append(Item(
                    restaurant_id=RID, item_name=name,
                    variant=cat if (len(variants) > 1 and cat) else "",
                    category=(p.get("group") or page.replace("-", " ").title()) if not is_cyo else f"CYO - {cat or p.get('group', '')}",
                    description=p.get("description", "") or "",
                    confidence="Official", region="SG", source_type="official",
                    source_name="SaladStop! Singapore menu data", source_url=page_url,
                    method_note=f"From the menu page's data file {m.group(1)}. Serving weight not published.",
                    **{k: v.get(k) for k in ("calories_kcal", "protein_g", "carbs_g", "fat_g",
                                             "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg")}))
    return items
