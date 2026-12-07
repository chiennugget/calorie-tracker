# Limitations and known gaps

## Coverage

- Only **6 of 50 chains** publish Singapore nutrition data online: McDonald's, KFC, Starbucks, Ya Kun (drinks only),
  STUFF'D and SaladStop!. Those 6 account for all 996 SG-specific rows.
- 8 more chains have rows only from other markets: Guzman y Gomez and Domino's (official AU), MOS Burger and
  Saizeriya (official JP; Saizeriya is kcal + salt only), and Burger King,
  Pizza Hut, Popeyes and Subway (USDA US lab data, c. 2006–2012, often for items not on today's SG menu).
- **36 chains have no rows in the published data.** For 12 of them (Shake Shack, Wingstop, Texas Chicken, Jollibee,
  Tim Hortons, Paris Baguette, Krispy Kreme, A&W, Long John Silver's, Yoshinoya, Nando's and Din Tai Fung) FatSecret has
  third-party entries, but FatSecret's terms forbid storing them beyond 24 hours, so the app searches FatSecret live
  instead. Each chain's `audit_note` in `restaurants.csv` (or the `gaps` view) says what was checked. Asking the chain
  directly (many show kcal on in-store menu boards or trayliners) is the realistic next step.
- Not yet ingested, but available officially overseas: Shake Shack US PDF and Wingstop US (both block scripts, so
  they'd need manual download), and Jollibee US/CA.
- **FatSecret results (live search, local `--with-fatsecret` builds) are Estimated and mostly describe US menus**, as
  FatSecret's default database is US. Treat them as rough guides; in the 2026-11-27 local build 110 of 2,830 failed the
  calories-vs-macros check. Prefer any Official or Calculated row for the same chain.
- HPB SG FoodID wasn't used. It has generic Singapore dishes (e.g. "Kaya and butter toast"), not chain items. Plan
  decision D3 allows site-download only, and Estimated rows built from it (D2) are still to do.

## Accuracy caveats

- **McDonald's SG** pages say "current as of Dec 2023" and publish no serving weights.
- **Per-100 ml drinks** (Starbucks, Ya Kun, some KFC): Calculated cup rows assume the full nominal cup volume, so they're
  an upper bound (foam and headspace aren't deducted). Iced drinks get no per-cup row, because the published values are
  "before addition of ice" and the liquid volume is unknown.
- **STUFF'D base builds** exclude sauces and add-ons. Log those components separately.
- **Overseas rows** may differ from SG recipes, portion sizes and names. Always check `region` and `notes`.
- **USDA rows** are lab analyses of US products from about 15–20 years ago.

## Source-data inconsistencies (kept as published, flagged)

`validation_flags` marks 43 published rows on the Atwater check (local builds with FatSecret add 110 more). The 43 almost all reproduce the source document faithfully:

- **Ya Kun PDF (37 rows):** several drinks list energy that doesn't match their macros. Ginger Water shows 25–29 kcal per 100 ml
  with ~0.3 g carbs and no fat or protein; Soya Milk Coffee/Tea list less energy than their macros imply; the panel under
  the "Soya Milk" heading is labelled "Coffee O" and repeats Ginger Tea O's values. We store it as "Soya Milk (Coffee O)" with a note.
- **STUFF'D:** "Sweet Thai Sauce" is 30 kcal with 0.7 g carbs.
- **Domino's AU:** "BBQ Sausage and Onion, Extra Large" has sat fat above total fat and kcal far above its macros.
- **SaladStop!:** "Cauliflower rice" (79 kcal vs ~23 from macros).

## Method

- Rows are deduplicated on restaurant + item + variant + basis + region + source type. The highest-confidence row wins.
- Nothing is invented. Missing values stay empty: no serving weight, sugar or fibre is guessed for Official rows.
- No logins, private APIs or crowd-sourced websites were scraped. robots.txt was respected, at about 1 request per second.
