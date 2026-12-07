"""Build restaurants.csv, menu_items.csv and nutrition.sqlite from all adapters.

Usage:
    .venv/bin/python -m ingest.build            # reuse cached raw files in data/raw/
    .venv/bin/python -m ingest.build --refresh  # re-download everything
    .venv/bin/python -m ingest.build --only kfc_sg,starbucks_sg
    .venv/bin/python -m ingest.build --with-fatsecret   # local only; see ingest/export.py
"""
from __future__ import annotations

import argparse
import csv
import importlib
import sqlite3
import traceback
from collections import Counter, defaultdict

from .common import ITEM_COLUMNS, REFRESH, ROOT, SOURCE_LOG, TODAY, Item, slug
from .restaurants import RESTAURANTS

ADAPTERS = [
    # Official, Singapore
    "mcdonalds_sg", "kfc_sg", "starbucks_sg", "yakun_sg", "stuffd_sg", "saladstop_sg",
    # Official, overseas (flagged)
    "gyg_au", "dominos_au", "mos_jp", "saizeriya_jp",
    # Government composition data (US)
    "usda_sr",
]
# Third-party, opt-in with --with-fatsecret (needs API keys). FatSecret's terms allow caching for
# 24 hours at most, so never publish a build that includes it; ingest.export strips these rows.
OPTIONAL_ADAPTERS = ["fatsecret"]
OUT = ROOT / "data"
CONF_RANK = {"Official": 0, "Calculated": 1, "Estimated": 2}
SRC_RANK = {"official": 0, "government": 1, "third_party": 2}


def validate(it: Item) -> None:
    flags = []
    p, c, f, k = it.protein_g, it.carbs_g, it.fat_g, it.calories_kcal
    for name in ("calories_kcal", "protein_g", "carbs_g", "fat_g", "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg"):
        v = getattr(it, name)
        if v is not None and v < 0:
            flags.append(f"negative_{name}")
    if None in (p, c, f):
        flags.append("macros_incomplete")
    elif k is not None and k >= 30:
        est = 4 * p + 4 * c + 9 * f
        if est and not (0.75 <= k / est <= 1.30):
            flags.append(f"atwater_mismatch({k:g} vs {est:.0f})")
    if it.fat_g is not None and it.sat_fat_g is not None and it.sat_fat_g > it.fat_g + 0.5:
        flags.append("sat_fat_gt_total_fat")
    if it.carbs_g is not None and it.sugar_g is not None and it.sugar_g > it.carbs_g + 0.5:
        flags.append("sugar_gt_carbs")
    if it.basis == "per_serving" and k is not None and k > 2500:
        flags.append("very_high_kcal_check_serving")
    it.validation_flags = ";".join(flags)


def dedupe(items: list[Item]) -> list[Item]:
    """Same restaurant + item + variant + basis + region + source type: keep the best row.
    Then make item_id unique."""
    best: dict[tuple, Item] = {}
    for it in items:
        key = (it.restaurant_id, slug(it.item_name), slug(it.variant), it.basis, it.region, it.source_type)
        cur = best.get(key)
        if cur is None or (CONF_RANK[it.confidence], -len(it.validation_flags)) < (CONF_RANK[cur.confidence], -len(cur.validation_flags)):
            best[key] = it
    out = sorted(best.values(), key=lambda i: (i.restaurant_id, SRC_RANK[i.source_type], i.region != "SG",
                                               CONF_RANK[i.confidence], i.category, i.item_name, i.variant))
    seen = Counter()
    for it in out:
        seen[it.item_id] += 1
        if seen[it.item_id] > 1:
            it.item_id = f"{it.item_id}__{seen[it.item_id]}"
    return out


def restaurant_rows(items: list[Item]) -> list[dict]:
    by = defaultdict(list)
    for it in items:
        by[it.restaurant_id].append(it)
    rows = []
    for r in RESTAURANTS:
        its = by.get(r["restaurant_id"], [])
        kinds = {(i.source_type, i.region == "SG") for i in its}
        if ("official", True) in kinds:
            status = "official_sg"
        elif any(st == "official" for st, _ in kinds):
            status = "official_overseas"
        elif any(st == "government" for st, _ in kinds):
            status = "government_us_only"
        elif any(st == "third_party" for st, _ in kinds):
            status = "third_party_only"
        else:
            status = "none"
        c = Counter(i.confidence for i in its)
        rows.append(dict(r, nutrition_source_status=status, item_count=len(its),
                         sg_item_count=sum(1 for i in its if i.region == "SG"),
                         official=c["Official"], calculated=c["Calculated"], estimated=c["Estimated"],
                         last_audited="2026-11-27"))
    return rows


def write_outputs(items: list[Item], restaurants: list[dict]) -> None:
    OUT.mkdir(exist_ok=True)
    rcols = list(restaurants[0].keys())
    with (OUT / "restaurants.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=rcols)
        w.writeheader()
        w.writerows(restaurants)
    with (OUT / "menu_items.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=ITEM_COLUMNS)
        w.writeheader()
        for it in items:
            w.writerow({c: getattr(it, c) for c in ITEM_COLUMNS})
    # sources: unique documents fetched in this build
    src = {}
    for s in SOURCE_LOG:
        src[s["url"]] = s
    db = OUT / "nutrition.sqlite"
    if db.exists():
        db.unlink()
    con = sqlite3.connect(db)
    num_cols = {"serving_size_g", "serving_size_ml", "calories_kcal", "protein_g", "carbs_g", "fat_g",
                "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg"}
    con.execute("CREATE TABLE restaurants (" + ", ".join(
        f"{c} {'INTEGER' if c in ('item_count', 'sg_item_count', 'official', 'calculated', 'estimated') else 'TEXT'}"
        + (" PRIMARY KEY" if c == "restaurant_id" else "") for c in rcols) + ")")
    con.execute("CREATE TABLE menu_items (" + ", ".join(
        f"{c} {'REAL' if c in num_cols else 'INTEGER' if c == 'is_sg_specific' else 'TEXT'}"
        + (" PRIMARY KEY" if c == "item_id" else "")
        + (" REFERENCES restaurants(restaurant_id)" if c == "restaurant_id" else "") for c in ITEM_COLUMNS) + ")")
    con.execute("CREATE TABLE sources (url TEXT PRIMARY KEY, source TEXT, raw_path TEXT, sha1 TEXT, retrieved TEXT)")
    con.executemany(f"INSERT INTO restaurants VALUES ({','.join('?' * len(rcols))})",
                    [[r[c] for c in rcols] for r in restaurants])
    con.executemany(f"INSERT INTO menu_items VALUES ({','.join('?' * len(ITEM_COLUMNS))})",
                    [[getattr(i, c) for c in ITEM_COLUMNS] for i in items])
    con.executemany("INSERT INTO sources VALUES (?,?,?,?,?)",
                    [(s["url"], s["source"], s["raw_path"], s["sha1"], s["retrieved"]) for s in src.values()])
    con.executescript("""
        CREATE INDEX idx_items_restaurant ON menu_items(restaurant_id);
        CREATE INDEX idx_items_name ON menu_items(item_name);
        CREATE VIEW sg_official AS
            SELECT * FROM menu_items WHERE region='SG' AND source_type='official';
        CREATE VIEW loggable_servings AS
            SELECT * FROM menu_items WHERE basis='per_serving' AND calories_kcal IS NOT NULL;
        CREATE VIEW gaps AS
            SELECT restaurant_id, name, nutrition_source_status, item_count, audit_note
            FROM restaurants WHERE nutrition_source_status <> 'official_sg';
    """)
    con.commit()
    con.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="re-download sources instead of using cache")
    ap.add_argument("--only", default="", help="comma-separated adapter names")
    ap.add_argument("--with-fatsecret", action="store_true",
                    help="also pull third-party FatSecret rows (local use only, never publish)")
    args = ap.parse_args()
    REFRESH["on"] = args.refresh
    pool = ADAPTERS + (OPTIONAL_ADAPTERS if args.with_fatsecret else [])
    names = [n for n in pool if not args.only or n in args.only.split(",")]
    items: list[Item] = []
    for name in names:
        try:
            mod = importlib.import_module(f".adapters.{name}", package=__package__)
            got = mod.collect()
            print(f"{name:15s} {len(got):5d} rows")
            items += got
        except Exception:
            print(f"{name:15s} FAILED")
            traceback.print_exc()
    known = {r["restaurant_id"] for r in RESTAURANTS}
    for it in items:
        assert it.restaurant_id in known, it.restaurant_id
        assert it.confidence in CONF_RANK, it.confidence
        it.finalize()
        validate(it)
    before = len(items)
    items = dedupe(items)
    restaurants = restaurant_rows(items)
    write_outputs(items, restaurants)
    c = Counter(i.confidence for i in items)
    flagged = sum(1 for i in items if "atwater" in i.validation_flags)
    print(f"\n{before} rows collected -> {len(items)} after dedupe "
          f"({c['Official']} Official, {c['Calculated']} Calculated, {c['Estimated']} Estimated)")
    print(f"SG-specific rows: {sum(i.is_sg_specific for i in items)}; Atwater-flagged: {flagged}")
    print("Status:", Counter(r["nutrition_source_status"] for r in restaurants))
    print(f"Wrote {OUT/'restaurants.csv'}, {OUT/'menu_items.csv'}, {OUT/'nutrition.sqlite'}")


if __name__ == "__main__":
    main()
