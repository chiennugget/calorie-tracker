# Singapore Restaurant Nutrition DB: Source Audit and Plan

Audit date: 2026-11-27. Status: **approved 2026-11-27** (D1–D3 as recommended; D4: no Playwright).

## 1. Source audit (what's actually out there)

I probed each chain's official Singapore site directly, using plain HTTP and a real browser for JavaScript-rendered sites. I also checked overseas official sources and the government and open databases.

### 1a. Official Singapore data found (Tier A, will be `Official`, `region=SG`)

| Chain | Source | Format | Coverage | Serving grams? | Extraction |
|---|---|---|---|---|---|
| **McDonald's** | mcdonalds.com.sg/food-menu/* (117 item URLs in `sitemap.xml`) | Server-rendered HTML, "Nutrition Facts" block | Burgers, meals, McCafé, breakfast, Happy Meal | ❌ (kcal, P, F, sat-fat, chol, C, fibre, Na only) | `requests` + HTML parse via sitemap. robots.txt allows `/food-menu/` |
| **KFC** | kfc.com.sg/nutritionandallergen | JS-rendered tables, 7 category tabs (Chicken, Burger, Wraps, Bowls & Sides, Breakfast, Lil' Bucket, Drinks) | Full core menu | ✅ "Servings (g)" | One-off extraction via the in-app browser → `manual/kfc_sg.csv` with source URL + date (no Playwright, per D4). Refresh = re-run the documented browser snippet |
| **Starbucks** | starbucks.com.sg/menu/{beverages,food}/... | Server-rendered HTML per product | Food: per serving. Drinks: **per 100 ml** | Food ✅; drinks need cup volume | `requests`, crawl category pages → product pages. Drinks: per-100 ml × size volume (Tall 354 ml, etc.) gives *Calculated* per-cup rows |
| **Ya Kun** | yakun.com/media/Yakun-NIP-…pdf (15 pp) | PDF, per 100 ml | **Beverages only** (26 drinks × size × hot/iced × dine-in/takeaway × sugar level) | per 100 ml + oz size | `pdfplumber`. Toast and food: no official data |
| **Stuff'd** | stuffd.com/sg/nutrition/ | HTML calculator, values in `data-calculate-*` attributes | **Per component** (tortillas, proteins, sauces…) for Kebab, Burrito, Quesadilla, Bowl | partial | HTML parse. Store components as items. Standard builds become *Calculated* rows |

### 1b. Official SG page exists but has no usable nutrition figures

| Chain | Finding |
|---|---|
| **Subway SG** | The nutrition page is marketing copy only. Product pages return an error page. The 2017 SG nutrition PDF now 404s. Wayback Machine copy is worth trying (archived official doc, kept clearly dated). |
| **Guzman y Gomez SG** | The SG guide (gyg.com.sg/nutrition, PDF dated 20 Oct 2026) has **allergens and ingredients only, no energy/macros**. The AU guide (Oct/Nov 2026) has full nutrition. |
| **Domino's SG** | "Nutritional Information & Allergens" page shows only an allergen PNG. |
| **Shake Shack SG** | Only an allergen PDF (Sept 2026). |
| **Pizza Hut SG** | Only a dine-in menu PDF (names and prices). |
| **Burger King, Jollibee, MOS Burger, Texas Chicken, Popeyes, 4Fingers, Wingstop, Din Tai Fung, Saizeriya** | No nutrition found on official SG sites. Saizeriya SG has a Grand Menu PDF with names and prices only. |
| **Toast Box** | Site currently shows a "Website Maintenance Notice". |

### 1c. Overseas official data (fallback, still `Official` but `region≠SG`, flagged)

Same brand, but a different market's recipes and portions. These are useful as a labelled fallback and are never shown as SG figures.

| Chain | Overseas official source (to verify during build) |
|---|---|
| Subway | AU/NZ nutrition pages (closest APAC menu). Wayback copy of the 2017 SG PDF |
| Guzman y Gomez | AU Nutrition & Allergen Guide PDF (Nov 2026) |
| Burger King | BK US/MY nutrition PDFs |
| Shake Shack | US Nutrition PDF (shakeshack.com) |
| Domino's | AU nutrition page / US Nutrition Guide PDF |
| Pizza Hut | US nutrition portal / TH or IN PDFs (overlap with SG menu is low) |
| Jollibee | US/Canada nutrition pages |
| Popeyes, Wingstop | US nutrition PDFs |
| MOS Burger | mos.jp per-item nutrition (Japan) |
| Saizeriya | saizeriya.co.jp nutrition/allergen data (Japan) |
| Texas Chicken | Church's Texas Chicken US nutrition (same parent brand) |

### 1d. Government and open databases

| Source | Finding | Use |
|---|---|---|
| **HPB SG FoodID** (pphtpc.hpb.gov.sg/web/sgfoodid) | Replaced FOCOS (FOCOS is being retired from 17 Nov 2025). Public search UI with a "download" feature. Holds **generic SG dishes** (e.g. "Kaya and butter toast", "French toast with kaya"), not chain-branded items. Terms allow reuse with acknowledgement. | The basis for **Calculated/Estimated** rows for chains with no official data (Toast Box, Ya Kun food, Din Tai Fung dumplings, etc.). ⚠️ My test call to its internal JSON endpoint was blocked by the session's safety check, so access should go through the site's own download feature (see decision D3). |
| **USDA FoodData Central** | Free API (needs a free key; `DEMO_KEY` works for light use). The SR Legacy/FNDDS datasets include generic fast-food items and some US restaurant entries. | Cross-check and US-chain fallback, labelled `region=US` |
| **Open Food Facts** | Packaged goods only. Weak for restaurant meals. | Packaged drinks sold at chains (Coke, Dasani, Ice Mountain…), if needed |
| **HPB Healthier Dining Programme** | Partner list on data.gov.sg. Partners show kcal for "lower-calorie" items in stores, but not in a central dataset. | Use for discovering chains only |
| FatSecret / MyFitnessPal / Nutritionix / CalorieKing | Crowd-sourced or proprietary databases | **Excluded** (proprietary, unverifiable, ToS) |

### Bottom line of the audit

- **Only ~5 of the 20 named chains publish Singapore nutrition data**: McDonald's, KFC, Starbucks, Ya Kun (drinks only) and Stuff'd. Those will make up the high-confidence core, probably about 400–700 rows including size and variant expansions.
- For the other ~15 named chains, the best available sources are **overseas official** data (clearly flagged) or **Calculated/Estimated** rows from SG FoodID generic dishes.
- Expect the same pattern, or worse, for the extra ~30 chains. Many will be "gap documented" with menu items listed but no nutrition.

## 2. Proposed scope: 50 chains

The 20 named chains, plus 30 popular SG chains (to finalise in step 1 of the build):

Old Chang Kee, Yoshinoya, Sukiya, Pepper Lunch, Genki Sushi, Sushi Express, Fish & Co., Astons, Swensen's, Crystal Jade, Tim Ho Wan, Paradise Dynasty, Nando's, A&W, Long John Silver's, Pastamania, Collin's, SaladStop!, The Coffee Bean & Tea Leaf, Tim Hortons, Luckin Coffee, Mr Bean, Paris Baguette, BreadTalk, Krispy Kreme, Auntie Anne's, llaollao, LiHO, KOI Thé, Gong Cha

Each extra chain gets the same audit: official SG source, then overseas official, then calculated/estimated, otherwise documented as a gap.

## 3. Data model

**restaurants.csv / `restaurants` table**
`restaurant_id, name, category (burger/chicken/coffee/…), website_sg, nutrition_source_status (official_sg | official_overseas | calculated_only | none), notes, last_audited`

**menu_items.csv / `menu_items` table**

| column | notes |
|---|---|
| `item_id` | stable slug `restaurant__item__variant` |
| `restaurant_id` | FK |
| `item_name`, `variant` | variant = size / hot-iced / sugar level / piece count |
| `category` | burger, chicken, drink, side… |
| `description` | if published |
| `serving_size_g`, `serving_size_ml` | null when not published (never guessed for Official rows) |
| `calories_kcal, protein_g, carbs_g, fat_g` | required macros |
| `sat_fat_g, sugar_g, fibre_g, sodium_mg` | optional, kept when published |
| `basis` | `per_serving` or `per_100ml` / `per_100g` (raw as published) |
| `confidence` | `Official` / `Calculated` / `Estimated` |
| `region` | `SG`, `AU`, `US`, `JP`… (data's market). `is_sg_specific` boolean |
| `source_name, source_url, source_doc_date` | document date if stated (e.g. "current as of Dec 2023") |
| `last_verified` | ingestion date |
| `method_note` | e.g. "per-100ml × 354 ml Tall", "SG FoodID 'Kaya and butter toast' × 1 serving" |
| `validation_flags` | e.g. `atwater_mismatch` |

**Plus** a `sources` table (one row per document/URL fetched, with retrieval date, file hash and raw snapshot path) and a `gaps` table (chain, what's missing, what was checked).

## 4. Pipeline

```
ingest/
  adapters/            one module per source: fetch → raw snapshot → parse → rows
    mcdonalds_sg.py    sitemap → item pages
    kfc_sg.py          loads manual/kfc_sg.csv (browser-extracted, see D4)
    starbucks_sg.py    category crawl → product pages
    yakun_sg.py        PDF (pdfplumber)
    stuffd_sg.py       data-attributes
    gyg_au.py, subway_au.py, shakeshack_us.py, ...   overseas fallbacks
    sgfoodid.py        from the official download (CSV/XLSX) if one is available
    manual/*.csv       hand-transcribed rows from PDFs/images, each with source URL
  normalize.py         units, names, variants → schema
  validate.py          range checks + Atwater (4P+4C+9F vs kcal, ±20% → flag)
  dedupe.py            same restaurant + normalized name + variant → keep highest confidence, then newest
  build.py             writes data/restaurants.csv, data/menu_items.csv, data/nutrition.sqlite
data/raw/<source>/<date>/   cached raw HTML/PDF so rebuilds are reproducible offline
docs/SOURCES.md, docs/LIMITATIONS.md
```

- Python 3 in a project venv (`requests`, `beautifulsoup4`, `pdfplumber`). Single command: `python -m ingest.build [--refresh]`.
- Polite crawling: respect robots.txt, ~1 request/sec, identifiable but generic User-Agent, cache everything.
- No logins, no private APIs, no crowd-sourced databases.

### Confidence rules

- **Official**: the figure appears as published by the chain, including unit-only conversions (kJ→kcal).
- **Calculated**: derived arithmetically from official or government data. Examples: per-100 ml × known cup volume, summing official Stuff'd components into a standard build, or a SG FoodID dish matched 1:1 to a menu item with a stated portion.
- **Estimated**: anything involving judgement, such as an approximate portion or a nearest-match generic dish. These always carry `method_note` and are never mixed into "Official" views.

## 5. Build order

1. Scaffold the repo, venv, schema, validators, and the 5 Tier-A SG adapters (McDonald's, KFC, Starbucks, Ya Kun, Stuff'd).
2. Overseas-official fallbacks for the remaining named chains.
3. Audit and adapters for the extra 30 chains.
4. Calculated/Estimated layer from SG FoodID for chains with nothing official (only after D2/D3 below).
5. Dedupe, validate, export CSV + SQLite, write SOURCES.md / LIMITATIONS.md including the gap list.

## 6. Decisions (resolved 2026-11-27)

- **D1:** Overseas official data is included, flagged with `region` and `is_sg_specific=0`.
- **D2:** Estimated rows come from SG FoodID, direct 1:1 dish matches only.
- **D3:** SG FoodID data comes from the site's own search/download feature, used through the browser. No scripted endpoint calls.
- **D4:** No Playwright. KFC is extracted once through the in-app browser into `ingest/adapters/manual/kfc_sg.csv`, with its source URL and date. That table won't refresh automatically on re-runs.
