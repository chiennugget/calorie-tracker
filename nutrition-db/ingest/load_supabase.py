"""Load data/menu_items.csv into Supabase's read-only public.restaurant_items table.

Only Official and Calculated rows are allowed. Any third-party (FatSecret) row aborts the load,
because FatSecret's terms forbid storing its data beyond 24 hours. Run ingest.export first if your
local build used --with-fatsecret.

Each load tags its rows with a build_id (date + content hash), upserts them, then deletes rows
from older builds, so items dropped from the menu disappear.

Usage:
    # Direct, through the REST API (needs the service role key; keep it in .env, never commit it):
    SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \\
        .venv/bin/python -m ingest.load_supabase
    # Or write SQL to run in the dashboard's SQL editor (or via the Supabase MCP):
    .venv/bin/python -m ingest.load_supabase --sql out_dir/   # writes load_000.sql, load_001.sql, ...
    # Check without writing anything:
    .venv/bin/python -m ingest.load_supabase --dry-run
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import os
import sys
from pathlib import Path

from .common import ROOT

DATA = ROOT / "data"
TABLE = "restaurant_items"
REAL = ["serving_size_g", "serving_size_ml", "calories_kcal", "protein_g", "carbs_g", "fat_g", "sat_fat_g",
        "sugar_g", "fibre_g", "sodium_mg"]
TEXT = ["item_id", "restaurant_id", "restaurant_name", "item_name", "variant", "category", "description", "basis",
        "confidence", "region", "source_type", "source_name", "source_url", "source_doc_date", "last_verified",
        "method_note", "notes", "validation_flags", "build_id"]
COLUMNS = TEXT[:8] + REAL + TEXT[8:] + ["is_sg_specific"]


def load_rows() -> tuple[list[dict], str]:
    names = {}
    with (DATA / "restaurants.csv").open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            names[r["restaurant_id"]] = r["name"]
    raw = (DATA / "menu_items.csv").read_bytes()
    build_id = f"{dt.date.today().isoformat()}-{hashlib.sha1(raw).hexdigest()[:8]}"
    rows = []
    with (DATA / "menu_items.csv").open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if r["source_type"] == "third_party" or r["confidence"] not in ("Official", "Calculated"):
                sys.exit(f"Refusing to load: {r['item_id']} is {r['source_type']}/{r['confidence']}. "
                         "Run `python -m ingest.export` and load the exported copy.")
            row = {c: (r.get(c) or None) for c in TEXT if c not in ("restaurant_name", "build_id")}
            row["restaurant_name"] = names[r["restaurant_id"]]
            row["build_id"] = build_id
            for c in REAL:
                row[c] = float(r[c]) if r[c] not in ("", None) else None
            row["is_sg_specific"] = r["is_sg_specific"] in ("1", "True", "true")
            rows.append(row)
    ids = [r["item_id"] for r in rows]
    assert len(ids) == len(set(ids)), "duplicate item_id"
    return rows, build_id


def _lit(v) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def write_sql(rows: list[dict], build_id: str, out: Path, batch: int = 400) -> None:
    out.mkdir(parents=True, exist_ok=True)
    cols = ", ".join(COLUMNS)
    upd = ", ".join(f"{c} = excluded.{c}" for c in COLUMNS if c != "item_id")
    parts = [rows[i:i + batch] for i in range(0, len(rows), batch)]
    for n, part in enumerate(parts):
        values = ",\n".join("(" + ", ".join(_lit(r[c]) for c in COLUMNS) + ")" for r in part)
        sql = f"insert into public.{TABLE} ({cols}) values\n{values}\non conflict (item_id) do update set {upd};\n"
        if n == len(parts) - 1:
            sql += f"delete from public.{TABLE} where build_id <> {_lit(build_id)};\n"
        (out / f"load_{n:03d}.sql").write_text(sql, encoding="utf-8")
    print(f"Wrote {len(parts)} SQL files to {out} (build {build_id}). Run them in order; the last one removes old rows.")


def push(rows: list[dict], build_id: str, batch: int = 500) -> None:
    import requests

    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not (url and key):
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in the environment or .env), or use --sql.")
    base = f"{url.rstrip('/')}/rest/v1/{TABLE}"
    h = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    for i in range(0, len(rows), batch):
        r = requests.post(base, params={"on_conflict": "item_id"}, data=json.dumps(rows[i:i + batch]),
                          headers={**h, "Prefer": "resolution=merge-duplicates,return=minimal"}, timeout=60)
        if r.status_code >= 300:
            sys.exit(f"Upsert failed ({r.status_code}): {r.text[:500]}")
    r = requests.delete(base, params={"build_id": f"neq.{build_id}"}, headers={**h, "Prefer": "return=minimal"},
                        timeout=60)
    if r.status_code >= 300:
        sys.exit(f"Cleanup failed ({r.status_code}): {r.text[:500]}")
    r = requests.get(base, params={"select": "item_id"}, headers={**h, "Prefer": "count=exact", "Range": "0-0"},
                     timeout=60)
    print(f"Loaded {len(rows)} rows (build {build_id}); table now reports {r.headers.get('Content-Range')}.")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sql", type=Path, help="write SQL files to this folder instead of calling the API")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    rows, build_id = load_rows()
    print(f"{len(rows)} rows ready (build {build_id}).")
    if args.dry_run:
        return
    if args.sql:
        write_sql(rows, build_id, args.sql)
    else:
        push(rows, build_id)


if __name__ == "__main__":
    main()
