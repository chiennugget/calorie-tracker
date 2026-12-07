# Data sources

Retrieved 2026-11-27 unless a row's `last_verified` says otherwise. Each adapter caches what it fetched
under `data/raw/<adapter>/`, and the `sources` table in `nutrition.sqlite` lists every URL with its SHA-1.

## Official, Singapore (`region = SG`, `source_type = official`)

| Chain | Source | Method | Notes |
|---|---|---|---|
| McDonald's | `mcdonalds.com.sg/food-menu/*`, found via `sitemap.xml` and category pages | HTML parse | Pages say values are "current as of Dec 2023". No serving weights. robots.txt allows these paths. |
| KFC | `kfc.com.sg/nutritionandallergen` | Browser extraction → `ingest/adapters/manual/kfc_sg_raw.csv` | Includes serving grams. For drinks, the "Servings (g)" column is millilitres. |
| Starbucks | `starbucks.com.sg/menu/{beverages,food}/…` product pages | HTML parse | Food: per serving with grams. Drinks: per 100 ml "before addition of ice". Hot drinks also get Calculated Tall/Grande/Venti rows (354/473/591 ml). |
| Ya Kun | `yakun.com/media/Yakun-NIP-this-is-for-product-nutrition-page.pdf` | PDF, column-cropped | Beverages only, per 100 ml, by size × hot/iced × dine-in/takeaway × sugar level. Hot drinks also get Calculated per-cup rows (oz × 29.57 ml). |
| STUFF'D | `stuffd.com/sg/nutrition/` calculator | HTML `data-*` attributes | Components are Official. "Base build" rows (tortilla + main + base) are Calculated. Sauces and add-ons are logged separately. |
| SaladStop! | `saladstop.com.sg/<menu page>/`, whose data file is under `/wp-content/json/` | JSON | Signatures, bowls, breakfast, drinks and create-your-own ingredients. No serving weights. |

### KFC Singapore

The page is client-rendered, and per plan decision D4 there's no headless-browser dependency. To refresh:
open the page in a browser, then paste this into the devtools console. It clicks each category tab and prints CSV.
Replace `ingest/adapters/manual/kfc_sg_raw.csv` with the output and update `EXTRACTED` in `kfc_sg.py`.

```js
const labels=['Chicken','Burger','Wraps','Bowls & Sides','KFC Breakfast',"Lil' Bucket",'Drinks'];
const keymap={'Servings (g)':'serving','Energy (kcal)':'calories_kcal','Protein (g)':'protein_g','Total Fat (g)':'fat_g','Saturated fat (g)':'sat_fat_g','Carbohydrate (g)':'carbs_g','Total Sugar (g)':'sugar_g','Sodium (mg)':'sodium_mg','Allergens':'allergens'};
const cols=['category','item_name','allergens','serving','calories_kcal','protein_g','fat_g','sat_fat_g','carbs_g','sugar_g','sodium_mg'];
const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"'; const lines=[cols.join(',')]; const seen=new Set();
for(const k of labels){
  const a=[...document.querySelectorAll('a')].find(a=>a.innerText.trim().toLowerCase()===k.toLowerCase()); a.click(); await new Promise(r=>setTimeout(r,2000));
  for(const tbl of document.querySelectorAll('table')){
    const rows=[...tbl.rows].map(r=>[...r.cells].map(c=>c.innerText.trim().replace(/\n/g,'; ')));
    const hdr=rows[0]; const H=hdr.length; let lastAllerg='';
    for(const r of rows.slice(1)){ if(r.length<H-1) continue; const rec={category:k,item_name:r[0]}; const off=H-r.length;
      for(let i=1;i<H;i++){const ri=i-off; const key=keymap[hdr[i]]; if(!key||ri<1) continue; rec[key]=r[ri];}
      if(off===0) lastAllerg=rec.allergens||''; else rec.allergens=lastAllerg;
      const line=cols.map(c=>q(rec[c])).join(','); if(!seen.has(line)){seen.add(line); lines.push(line);} } } }
console.log(lines.join('\n'));
```

## Official, overseas fallbacks (`source_type = official`, `region ≠ SG`)

Used only where the Singapore site publishes no figures. Every row's `notes` says so.

| Chain | Source | Why it's used |
|---|---|---|
| Guzman y Gomez | Australian Nutrition & Allergen Guide PDF (info current 29 Oct 2026) | GYG Singapore's guide (20 Oct 2026) has allergens and ingredients only |
| Domino's | `dominos.com.au/menu/nutritional-information` (every crust option, per slice) | Domino's SG shows an allergen image only. The same company operates both markets. |
| MOS Burger | `mos.jp/menu/pdf/nutrition.pdf` (updated 11 Nov 2026; lab-analysed, gram weights) | MOS SG publishes nothing. Japanese names kept; ~30 core items given English names (our translation). |
| Saizeriya | `allergy.saizeriya.co.jp/allergy` (updated 23 Nov 2026), extracted via browser → `manual/saizeriya_jp_raw.csv` | Saizeriya SG publishes nothing. **kcal and salt only**: no protein/carbs/fat. English names are our translation. |

## Government composition data (`source_type = government`)

| Source | Coverage | Classification |
|---|---|---|
| USDA FoodData Central, SR Legacy (Apr 2018 release, public domain) | Branded US items for McDonald's, KFC, Burger King, Subway, Pizza Hut, Domino's and Popeyes (lab-analysed c. 2006–2012) | `Calculated`, `region = US`. Per 100 g plus per USDA portion weight. |

## Third-party (`source_type = third_party`)

| Source | Status |
|---|---|
| FatSecret Platform API | `fatsecret.py`, keys in `.env`. Searches each chain's brand name (up to 5 pages × 50 results) and keeps only entries whose `brand_name` matches exactly. 2,830 rows for 19 chains in the 2026-11-27 local build. All are `Estimated`, `region = UNK`, with the FatSecret URL in `source_url`. **Opt-in (`--with-fatsecret`), local only:** FatSecret allows caching for 24 hours at most, so these rows are never published or loaded into Supabase (`ingest.export` strips them). The app queries FatSecret live instead. |
| FatSecret / MyFitnessPal / Nutritionix / CalorieKing website pages | **Not scraped.** These are proprietary databases, and the brief rules out scraping them. FatSecret's official API is the permitted route. |
| Open Food Facts | Checked. Its API was returning "temporarily unavailable" and it has almost no SG restaurant items (packaged goods only). Not used. |

## Checked, no usable data

Subway SG (nutrition page has no figures, product pages error, the 2017 PDF is 404) · Shake Shack SG (allergen PDF only;
the US nutrition PDF returns 403 to scripts) · Pizza Hut SG (menu PDF, names and prices) · Jollibee SG (none; the US site returns 403) ·
Burger King, Texas Chicken,
4Fingers, Wingstop, Popeyes, Din Tai Fung, Toast Box (site under maintenance) · HPB SG FoodID (generic dishes only;
not used yet, see LIMITATIONS) · the 30 additional chains except SaladStop! (see `restaurants.csv` → `audit_note`).
