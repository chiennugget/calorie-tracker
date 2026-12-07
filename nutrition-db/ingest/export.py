"""Write a publishable copy of the database with no third-party (FatSecret) rows.

FatSecret's terms allow caching for 24 hours at most, so its rows must never be published or loaded
into Supabase. This reads the full build in data/ and writes restaurants.csv, menu_items.csv and
nutrition.sqlite to OUT_DIR with `source_type = 'third_party'` removed and the per-restaurant counts
and status recomputed.

Usage:
    .venv/bin/python -m ingest.export OUT_DIR
"""
from __future__ import annotations

import argparse
import csv
import shutil
import sqlite3
from collections import Counter
from pathlib import Path

from .common import ROOT

SRC_DB = ROOT / "data" / "nutrition.sqlite"


def status(kinds: set[tuple[str, bool]]) -> str:
    if ("official", True) in kinds:
        return "official_sg"
    if any(st == "official" for st, _ in kinds):
        return "official_overseas"
    if any(st == "government" for st, _ in kinds):
        return "government_us_only"
    return "none"


def export(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    out_db = out_dir / "nutrition.sqlite"
    if out_db.resolve() == SRC_DB.resolve():
        raise SystemExit("OUT_DIR must not be data/ itself")
    shutil.copyfile(SRC_DB, out_db)
    con = sqlite3.connect(out_db)
    con.row_factory = sqlite3.Row
    con.execute("DELETE FROM menu_items WHERE source_type = 'third_party'")
    con.execute("DELETE FROM sources WHERE source = 'fatsecret'")
    for r in con.execute("SELECT restaurant_id FROM restaurants").fetchall():
        rid = r["restaurant_id"]
        its = con.execute("SELECT source_type, region, confidence FROM menu_items WHERE restaurant_id = ?",
                          (rid,)).fetchall()
        c = Counter(i["confidence"] for i in its)
        con.execute(
            "UPDATE restaurants SET nutrition_source_status=?, item_count=?, sg_item_count=?, official=?,"
            " calculated=?, estimated=? WHERE restaurant_id=?",
            (status({(i["source_type"], i["region"] == "SG") for i in its}), len(its),
             sum(1 for i in its if i["region"] == "SG"), c["Official"], c["Calculated"], c["Estimated"], rid))
    con.commit()
    con.execute("VACUUM")
    for table in ("restaurants", "menu_items"):
        cur = con.execute(f"SELECT * FROM {table} ORDER BY rowid")
        with (out_dir / f"{table}.csv").open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow([d[0] for d in cur.description])
            w.writerows(["" if v is None else v for v in row] for row in cur)
    n = con.execute("SELECT confidence, count(*) FROM menu_items GROUP BY 1").fetchall()
    left = con.execute("SELECT count(*) FROM menu_items WHERE source_type = 'third_party'").fetchone()[0]
    con.close()
    assert left == 0
    print("Exported to", out_dir, dict((r[0], r[1]) for r in n))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out_dir", type=Path)
    export(ap.parse_args().out_dir)


if __name__ == "__main__":
    main()
