# Singapore Restaurant Nutrition Database

A personal-use dataset of menu-item nutrition for 50 popular Singapore restaurant chains, with
source attribution and a confidence label on every row.

**Outputs** (in `data/`):

| File | What |
|---|---|
| `restaurants.csv` | 50 chains, with source status, row counts and an audit note explaining any gap |
| `menu_items.csv` | One row per item × variant (size, crust, sugar level, per-100 ml…) |
| `nutrition.sqlite` | The same data, plus a `sources` table (every document fetched, with retrieval date and SHA-1) and the views `sg_official`, `loggable_servings` and `gaps` |

Published build of 2026-11-27: **2,176 rows** across 14 chains. 996 are Singapore-specific; 1,621 are Official and 555
Calculated. Third-party FatSecret data is **not** included (see below).
Only 6 of the 50 chains publish Singapore nutrition data. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Rebuild

```bash
python3 -m venv .venv && .venv/bin/pip install requests beautifulsoup4 pdfplumber
.venv/bin/python -m ingest.build              # from cached raw files (data/raw/)
.venv/bin/python -m ingest.build --refresh    # re-download all sources
.venv/bin/python -m ingest.build --only starbucks_sg,kfc_sg
```

KFC Singapore is the exception: its table is extracted by hand through a browser (see
[docs/SOURCES.md](docs/SOURCES.md#kfc-singapore)), so `--refresh` doesn't update it.

### Third-party data (FatSecret): local only, never published

FatSecret's terms allow caching for 24 hours at most and require attribution, so its rows are never committed or loaded
into Supabase. The app queries FatSecret live through the `fatsecret-search` Edge Function instead
(`supabase/functions/fatsecret-search/`).

For local exploration only: put `FATSECRET_CLIENT_ID` and `FATSECRET_CLIENT_SECRET` in `.env` (gitignored) and run
`ingest.build --with-fatsecret`. Those rows come in as `Estimated` / `third_party`. Before committing or loading anything,
write a clean copy:

```bash
.venv/bin/python -m ingest.export /path/to/out    # drops source_type = 'third_party', recomputes restaurant counts
```

### Loading into Supabase

`ingest/load_supabase.py` pushes `data/menu_items.csv` into the read-only `restaurant_items` table
(schema: `supabase/migrations/0002_restaurant_items.sql` in the app repo). It refuses to load any `third_party` row,
tags rows with a build id and removes rows from older builds.

```bash
# needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (never commit the service key)
.venv/bin/python -m ingest.load_supabase --dry-run
.venv/bin/python -m ingest.load_supabase
.venv/bin/python -m ingest.load_supabase --sql /tmp/load   # or: SQL files for the dashboard's SQL editor
```

## Using the data in an app

- For logging a meal, use `loggable_servings` (`basis = 'per_serving'`). Rows with `basis = per_100ml` or
  `per_100g` are reference values and need a quantity.
- Prefer `region = 'SG'`. Rows from other regions (`AU`, `US`, `UNK`) are labelled fallbacks for chains that
  don't publish SG figures. Show the `notes` text to the user.
- `confidence`: **Official** = as published by the restaurant. **Calculated** = arithmetic on official or government
  data (`method_note` says how). **Estimated** = third-party or judgement-based. Never present Estimated rows as verified.
- `validation_flags` marks rows whose calories don't match their macros (Atwater check), where sat fat
  exceeds total fat, and similar cases. These are almost always errors in the source document, kept as published.

## Layout

```
ingest/
  build.py           orchestrates adapters → validate → dedupe → CSV + SQLite
  export.py          writes a publishable copy without third-party rows
  load_supabase.py   loads the published rows into Supabase
  common.py          Item schema, cached polite fetch, helpers
  restaurants.py     the 50 chains + audit notes
  adapters/          one module per source; manual/ holds browser-extracted tables
data/raw/<source>/   cached raw HTML/PDF/JSON for offline rebuilds (gitignored, never published)
docs/                PLAN.md, SOURCES.md, LIMITATIONS.md
```
