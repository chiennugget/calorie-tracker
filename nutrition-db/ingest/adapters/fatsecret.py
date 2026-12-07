"""FatSecret Platform API: THIRD-PARTY, mostly crowd-sourced/brand-submitted data (optional).

Runs only when FATSECRET_CLIENT_ID and FATSECRET_CLIENT_SECRET are set. Get free keys at
https://platform.fatsecret.com (your own account). The API is used as documented:
no page scraping.

Every row is confidence=Estimated, source_type=third_party, region=UNK (FatSecret doesn't
reliably say which market an entry describes). The FatSecret food URL is kept as source_url.
Fills gaps for chains with no official data. Don't treat these rows as verified.
"""
from __future__ import annotations

import json
import os
import re
import time

import requests

from ..common import Item, RAW, REFRESH, TODAY, num

SRC = "fatsecret"
TOKEN_URL = "https://oauth.fatsecret.com/connect/token"
API = "https://platform.fatsecret.com/rest/server.api"
# restaurant_id -> brand names as they appear in FatSecret's brand_name field
BRANDS = {
    "mcdonalds": ["McDonald's"], "kfc": ["KFC"], "burger-king": ["Burger King"], "subway": ["Subway"],
    "starbucks": ["Starbucks"], "jollibee": ["Jollibee"], "saizeriya": ["Saizeriya"],
    "mos-burger": ["MOS Burger", "Mos Burger"], "shake-shack": ["Shake Shack"], "4fingers": ["4Fingers"],
    "wingstop": ["Wingstop"], "texas-chicken": ["Texas Chicken", "Church's Chicken"],
    "popeyes": ["Popeyes", "Popeyes Louisiana Kitchen"], "pizza-hut": ["Pizza Hut"], "dominos": ["Domino's", "Domino's Pizza"],
    "stuffd": ["Stuff'd"], "ya-kun": ["Ya Kun", "Ya Kun Kaya Toast"], "toast-box": ["Toast Box"],
    "guzman-y-gomez": ["Guzman y Gomez"], "din-tai-fung": ["Din Tai Fung"],
    "old-chang-kee": ["Old Chang Kee"], "yoshinoya": ["Yoshinoya"], "sukiya": ["Sukiya"],
    "pepper-lunch": ["Pepper Lunch"], "tim-hortons": ["Tim Hortons"], "krispy-kreme": ["Krispy Kreme"],
    "coffee-bean": ["The Coffee Bean & Tea Leaf", "Coffee Bean & Tea Leaf"], "nandos": ["Nando's"],
    "aw": ["A&W"], "llaollao": ["llaollao"], "liho": ["LiHO"], "koi": ["KOI"], "gong-cha": ["Gong Cha"],
    "mr-bean": ["Mr Bean"], "paris-baguette": ["Paris Baguette"], "breadtalk": ["BreadTalk"],
    "auntie-annes": ["Auntie Anne's"], "luckin": ["Luckin Coffee"], "long-john-silvers": ["Long John Silver's"],
    "swensens": ["Swensen's"], "fish-and-co": ["Fish & Co"], "astons": ["Astons"], "genki-sushi": ["Genki Sushi"],
    "sushi-express": ["Sushi Express"], "crystal-jade": ["Crystal Jade"], "tim-ho-wan": ["Tim Ho Wan"],
    "paradise-dynasty": ["Paradise Dynasty"], "pastamania": ["PastaMania"], "collins": ["Collin's"],
}
DESC = re.compile(r"Per (?P<serv>.+?) - Calories: (?P<kcal>[\d.]+)kcal \| Fat: (?P<fat>[\d.]+)g \| "
                  r"Carbs: (?P<carb>[\d.]+)g \| Protein: (?P<prot>[\d.]+)g")


def _token(cid: str, secret: str) -> str:
    r = requests.post(TOKEN_URL, data={"grant_type": "client_credentials", "scope": "basic"},
                      auth=(cid, secret), timeout=30)
    r.raise_for_status()
    return r.json()["access_token"]


def collect(max_pages: int = 5) -> list[Item]:
    cid, secret = os.environ.get("FATSECRET_CLIENT_ID"), os.environ.get("FATSECRET_CLIENT_SECRET")
    if not (cid and secret):
        print("  [fatsecret] skipped: set FATSECRET_CLIENT_ID / FATSECRET_CLIENT_SECRET to enable")
        return []
    tok = _token(cid, secret)
    cache = RAW / SRC
    cache.mkdir(parents=True, exist_ok=True)
    items, seen = [], set()
    fails = 0
    for rid, brands in BRANDS.items():
        for brand in brands:
            for page in range(max_pages):
                cfile = cache / f"{rid}_{re.sub(r'[^a-z0-9]+', '-', brand.lower())}_{page}.json"
                data = None
                if cfile.exists() and not REFRESH["on"]:
                    data = json.loads(cfile.read_text())     # successful responses are cached
                else:
                    for attempt in range(3):   # allowlist changes propagate unevenly; retry error 21
                        r = requests.get(API, headers={"Authorization": f"Bearer {tok}"}, timeout=30, params={
                            "method": "foods.search", "search_expression": brand, "format": "json",
                            "page_number": page, "max_results": 50})
                        time.sleep(0.5)
                        if r.status_code != 200 or (r.json().get("error") or {}).get("code") != 21:
                            break
                        time.sleep(3 * (attempt + 1))
                    if r.status_code != 200:
                        print(f"  [fatsecret] {brand} p{page}: HTTP {r.status_code}")
                        break
                    data = r.json()
                    if "error" in data:
                        err = data["error"]
                        fails += 1
                        print(f"  [fatsecret] {brand} p{page}: API error {err.get('code')}: {err.get('message')}")
                        if fails >= 8:
                            print("  [fatsecret] too many errors; stopping. Cached pages are kept, so rerun later to continue.")
                            return items
                        break
                    cfile.write_text(json.dumps(data))
                foods = (data.get("foods") or {}).get("food") or []
                if isinstance(foods, dict):
                    foods = [foods]
                for f in foods:
                    if f.get("food_type") != "Brand" or (f.get("brand_name") or "").lower() != brand.lower():
                        continue
                    m = DESC.search(f.get("food_description", ""))
                    if not m or f["food_id"] in seen:
                        continue
                    seen.add(f["food_id"])
                    serv = m.group("serv")
                    g = re.search(r"([\d.]+)\s*g\b", serv)
                    items.append(Item(
                        restaurant_id=rid, item_name=f["food_name"], variant=f"per {serv}",
                        serving_size_g=num(g.group(1)) if g else None,
                        calories_kcal=num(m.group("kcal")), protein_g=num(m.group("prot")),
                        carbs_g=num(m.group("carb")), fat_g=num(m.group("fat")),
                        confidence="Estimated", region="UNK", source_type="third_party",
                        source_name=f"FatSecret Platform API (food_id {f['food_id']})",
                        source_url=f.get("food_url", ""), last_verified=TODAY,
                        method_note="Third-party database entry (crowd-sourced/brand-submitted); not verified against the restaurant.",
                        notes="Market unknown; may be a non-SG menu item."))
                if len(foods) < 50:
                    break
    return items
