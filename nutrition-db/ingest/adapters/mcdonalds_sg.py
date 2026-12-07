"""McDonald's Singapore: official per-item pages (mcdonalds.com.sg/food-menu/*).

Discovery: sitemap.xml + links on every /food-category/* page and /full-menu.
Each product page has a "Nutrition Facts" table (kcal, protein, fat, sat fat,
cholesterol, carbs, fibre, sodium). Serving weight is not published.
"""
from __future__ import annotations
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..common import Item, fetch, num

SRC = "mcdonalds_sg"
BASE = "https://www.mcdonalds.com.sg"
RID = "mcdonalds"
SKIP_PREFIXES = ("/faq", "/news", "/locate", "/careers", "/about", "/user", "/search",
                 "/privacy", "/terms", "/contact", "/family", "/ronald", "/mccafe-",
                 "/news-category", "/node")

FIELD_MAP = {
    "energy": "calories_kcal", "protein": "protein_g", "total fat": "fat_g",
    "saturated fat": "sat_fat_g", "carbohydrates": "carbs_g", "carbohydrate": "carbs_g",
    "dietary fibres": "fibre_g", "dietary fibre": "fibre_g", "sodium": "sodium_mg",
    "sugars": "sugar_g", "sugar": "sugar_g", "total sugar": "sugar_g",
}


def _discover() -> tuple[list[str], dict[str, str]]:
    sm = fetch(f"{BASE}/sitemap.xml", SRC)
    locs = re.findall(r"<loc>([^<]+)</loc>", sm)
    urls, category_of = set(), {}
    cat_pages = [u for u in locs if "/food-category/" in u] + [f"{BASE}/full-menu", f"{BASE}/full-mccafe-menu"]
    for u in locs:
        path = u.replace(BASE, "").replace("https://mcdonalds.com.sg", "")
        if "/food-menu/" in u or (path.count("/") == 1 and not path.startswith(SKIP_PREFIXES) and len(path) > 1):
            urls.add(u.rstrip("/"))
    for cp in cat_pages:
        try:
            html = fetch(cp, SRC)
        except Exception:
            continue
        cat = cp.rstrip("/").split("/")[-1].replace("-", " ").title()
        for href in re.findall(r'href="(/food-menu/[^"#?]+)"', html):
            u = urljoin(BASE, href).rstrip("/")
            urls.add(u)
            if "/food-category/" in cp:
                category_of.setdefault(u.split("/")[-1], cat)
    return sorted(urls), category_of


def parse(html: str, url: str, category: str = "") -> Item | None:
    soup = BeautifulSoup(html, "html.parser")
    table = soup.select_one("table.card__table")
    title = soup.select_one(".product-details__title")
    if not table or not title:
        return None
    vals = {}
    for tr in table.select("tbody tr"):
        tds = tr.find_all("td")
        if len(tds) != 2:
            continue
        key = tds[0].get_text(" ", strip=True).lower()
        if key in FIELD_MAP:
            vals[FIELD_MAP[key]] = num(tds[1].get_text(" ", strip=True))
    if vals.get("calories_kcal") is None:
        return None
    desc_el = soup.select_one(".product-details__description")
    page_text = soup.get_text(" ", strip=True)
    m = re.search(r"current as of ([A-Z][a-z]{2,8}\.? \d{4})", page_text)
    return Item(
        restaurant_id=RID,
        item_name=title.get_text(" ", strip=True),
        category=category,
        description=desc_el.get_text(" ", strip=True) if desc_el else "",
        confidence="Official", region="SG", source_type="official",
        source_name="McDonald's Singapore product page", source_url=url,
        source_doc_date=m.group(1) if m else "",
        method_note="Serving weight not published by McDonald's SG.",
        calories_kcal=vals.get("calories_kcal"), protein_g=vals.get("protein_g"),
        carbs_g=vals.get("carbs_g"), fat_g=vals.get("fat_g"),
        sat_fat_g=vals.get("sat_fat_g"), fibre_g=vals.get("fibre_g"),
        sodium_mg=vals.get("sodium_mg"), sugar_g=vals.get("sugar_g"),
    )


def collect() -> list[Item]:
    urls, category_of = _discover()
    items = []
    for u in urls:
        try:
            html = fetch(u, SRC)
        except Exception as e:
            print(f"  [mcdonalds] skip {u}: {e}")
            continue
        it = parse(html, u, category_of.get(u.split("/")[-1], ""))
        if it:
            items.append(it)
    return items
