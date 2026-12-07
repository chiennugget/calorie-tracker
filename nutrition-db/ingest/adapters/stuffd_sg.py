"""STUFF'D Singapore: official nutrition calculator (stuffd.com/sg/nutrition/).

The page lists every component (tortilla, main, base, sauces, toppings, add-ons) for
each product type (Kebab, Burrito, Quesadilla, Daily Bowl), with values in data-* attributes.
We store each component as an Official row. We also add Calculated "base build" rows
(white tortilla, or bowl equivalent, + one main + all base items), so a typical order can
be logged in one go. Sauces and add-ons are not in the build and are logged separately.
"""
from __future__ import annotations

from bs4 import BeautifulSoup

from ..common import Item, fetch, num

SRC = "stuffd_sg"
RID = "stuffd"
URL = "https://www.stuffd.com/sg/nutrition/"
TITLE_MAP = {
    "energy [kcal]": "calories_kcal", "total fat [g]": "fat_g", "saturated fat [g]": "sat_fat_g",
    "sodium [mg]": "sodium_mg", "carbohydrates [g]": "carbs_g", "protein [g]": "protein_g",
    "dietary fibres [g]": "fibre_g", "sugars [g]": "sugar_g",
}
MACROS = ("calories_kcal", "protein_g", "carbs_g", "fat_g", "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg")


def _values(a) -> dict:
    out = {}
    i = 0
    while a.has_attr(f"data-calculate-{i}"):
        title = a.get(f"data-calculate-title-{i}", "").strip().lower()
        if title in TITLE_MAP:
            out[TITLE_MAP[title]] = num(a[f"data-calculate-{i}"])
        i += 1
    return out


def collect() -> list[Item]:
    soup = BeautifulSoup(fetch(URL, SRC), "html.parser")
    items = []
    for pane in soup.select(".tab-pane"):
        product = pane.get("id", "").replace("-", " ").title() or "Unknown"
        groups: dict[str, list[tuple[str, dict]]] = {}
        group = ""
        for tr in pane.select("tr"):
            a = tr.select_one("[data-calculate-0]")
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["td", "th"])]
            if not a:
                if len(cells) == 1 or (cells and all(not c for c in cells[1:])):
                    group = cells[0]
                continue
            name = cells[0].replace("″", '"')
            vals = _values(a)
            groups.setdefault(group, []).append((name, vals))
            items.append(Item(
                restaurant_id=RID, item_name=f"{product} component: {name}", category=f"{product} - {group}",
                confidence="Official", region="SG", source_type="official",
                source_name="STUFF'D Singapore nutrition calculator", source_url=URL,
                method_note="Per portion as used in the build-your-own calculator; serving weight not published.",
                **{k: vals.get(k) for k in MACROS}))
        # Calculated base builds
        tortillas = [t for t in groups.get("Tortilla", []) if "wholemeal" not in t[0].lower()
                     and "cheese" not in t[0].lower()][:1]
        included = [t for t in groups.get("Tortilla", []) if "included" in t[0].lower()]
        base = groups.get("Base", [])
        for main_name, main_vals in groups.get("Main", []):
            parts = tortillas + included + [(main_name, main_vals)] + base
            total = {k: round(sum((v.get(k) or 0) for _, v in parts), 1) for k in MACROS}
            items.append(Item(
                restaurant_id=RID, item_name=f"{product} - {main_name.title()} (base build)", category=product,
                confidence="Calculated", region="SG", source_type="official",
                source_name="STUFF'D Singapore nutrition calculator", source_url=URL,
                method_note="Calculated: sum of official components: " + " + ".join(n for n, _ in parts)
                            + ". Excludes sauces, toppings and add-ons.",
                **total))
    return items
