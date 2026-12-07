"""Starbucks Singapore: official product pages (starbucks.com.sg/menu/...).

Food pages publish per-serving values with serving size in grams.
Beverage pages publish values per 100 mL (Nutri-Grade basis, "default preparation,
before addition of ice"). For hot beverages we add Calculated per-cup rows using
nominal Starbucks cup volumes. For iced drinks we don't, because the liquid volume
after ice is unknown.
"""
from __future__ import annotations

import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..common import Item, fetch, num

SRC = "starbucks_sg"
BASE = "https://www.starbucks.com.sg"
RID = "starbucks"
TOP = [f"{BASE}/menu/beverages", f"{BASE}/menu/food"]
CUP_ML = {"Tall (12 fl oz)": 354, "Grande (16 fl oz)": 473, "Venti (20 fl oz)": 591}
COLD_WORDS = ("iced", "frappuccino", "cold brew", "cold foam", "refresha", "shaken", "nitro",
              "cold", "chilled", "bottled", "juice", "water", "smoothie", "blended")

KEYMAP = {
    "energy": "calories_kcal", "energy (calories)": "calories_kcal", "calories": "calories_kcal",
    "protein": "protein_g", "total fat": "fat_g", "fat": "fat_g", "saturated fat": "sat_fat_g",
    "carbohydrate": "carbs_g", "carbohydrates": "carbs_g", "total sugar": "sugar_g",
    "sugar": "sugar_g", "sugars": "sugar_g", "dietary fiber": "fibre_g", "dietary fibre": "fibre_g",
    "sodium": "sodium_mg",
}


def _links(html: str, pattern: str) -> set[str]:
    return {urljoin(BASE, h).split("#")[0].rstrip("/") for h in re.findall(r'href="([^"]+)"', html)
            if re.match(pattern, h)}


def _discover() -> set[str]:
    products, cats = set(), set()
    for t in TOP:
        html = fetch(t, SRC)
        cats |= _links(html, r"^/menu/(beverages|food)/[a-z0-9-]+/?$")
        products |= _links(html, r"^/menu/(beverages|food)/[a-z0-9-]+/[a-z0-9-]+/?$")
    for c in sorted(cats):
        try:
            html = fetch(c, SRC)
        except Exception:
            continue
        products |= _links(html, r"^/menu/(beverages|food)/[a-z0-9-]+/[a-z0-9-]+/?$")
    return products


def _tables(soup) -> list[dict]:
    """Return one dict per non-empty nutrition table."""
    out = []
    for tbl in soup.select("table.nutrition-table"):
        d = {}
        for tr in tbl.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) < 2:
                continue
            k = tds[0].get_text(" ", strip=True).lower()
            v = tds[1].get_text(" ", strip=True)
            if not k and re.search(r"per\s*100\s*ml", v, re.I):
                d["_basis"] = "per_100ml"
            elif not k and re.search(r"per\s*100\s*g", v, re.I):
                d["_basis"] = "per_100g"
            elif k.startswith("serving size"):
                if "ml" in v.lower():
                    d["serving_size_ml"] = num(v)
                else:
                    d["serving_size_g"] = num(v)
            elif k in KEYMAP:
                d[KEYMAP[k]] = num(v)
        if d.get("calories_kcal") is not None:
            out.append(d)
    return out


def parse(html: str, url: str) -> list[Item]:
    soup = BeautifulSoup(html, "html.parser")
    title = soup.select_one(".product-title")
    if not title:
        return []
    name = title.get_text(" ", strip=True)
    crumbs = [a.get_text(" ", strip=True).title() for a in soup.select(".breadcrumb-item a")]
    category = crumbs[-1] if crumbs else ""
    desc = soup.select_one(".product-desc p")
    desc = desc.get_text(" ", strip=True) if desc else ""
    is_bev = "/menu/beverages/" in url
    items = []
    for t in _tables(soup):
        basis = t.pop("_basis", "per_serving")
        common = dict(restaurant_id=RID, item_name=name, category=category, description=desc,
                      confidence="Official", region="SG", source_type="official",
                      source_name="Starbucks Singapore product page", source_url=url, basis=basis)
        macros = {k: t.get(k) for k in ("calories_kcal", "protein_g", "carbs_g", "fat_g",
                                        "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg")}
        if basis == "per_100ml":
            items.append(Item(**common, **macros, variant="per 100 ml", serving_size_ml=100,
                              method_note="As published: per 100 mL, default preparation, before ice."))
            low = name.lower()
            if is_bev and not any(w in low for w in COLD_WORDS):
                for size, ml in CUP_ML.items():
                    f = ml / 100
                    scaled = {k: (round(v * f, 1) if v is not None else None) for k, v in macros.items()}
                    c = dict(common, confidence="Calculated", basis="per_serving")
                    items.append(Item(**c, **scaled, variant=size, serving_size_ml=ml,
                                      method_note=(f"Calculated: official per-100 mL x {ml} mL nominal cup "
                                                   "volume (upper bound; foam/headspace not deducted).")))
        else:
            items.append(Item(**common, **macros, serving_size_g=t.get("serving_size_g"),
                              serving_size_ml=t.get("serving_size_ml")))
    return items


def collect() -> list[Item]:
    items = []
    for u in sorted(_discover()):
        try:
            items += parse(fetch(u, SRC), u)
        except Exception as e:
            print(f"  [starbucks] skip {u}: {e}")
    return items
