# Restaurant nutrition data (Supabase)

Two server-side pieces back restaurant food search in **Add food → Search**:
our table is searched as you type (the "Restaurants" section), and FatSecret runs when you press Search
("More restaurant & brand items", with the required "Powered by fatsecret" link). Code: `src/lib/restaurantApi.ts`,
`src/components/MenuItemPicker.tsx`. Both use the cloud-backup build variables, so without them the sections stay hidden.

| Piece | What | Stores data? |
|---|---|---|
| `restaurant_items` table + `search_restaurant_items` RPC | 2,176 Official / Calculated menu items for Singapore chains, built by [`nutrition-db/`](../nutrition-db/README.md) | Yes, read-only for clients |
| `fatsecret-search` Edge Function | Live FatSecret search, for chains with no official data | **No.** FatSecret allows caching for 24 hours at most, so nothing is kept |

## 1. Table and search RPC

Apply [`supabase/migrations/0002_restaurant_items.sql`](../supabase/migrations/0002_restaurant_items.sql) in the SQL Editor (safe to run again).
Anyone with the anon key can `select` and call the RPC, and no client can write.

```js
const { data } = await supabase.rpc('search_restaurant_items', {
  q: 'mcspicy', p_sg_only: true, p_loggable_only: true, p_limit: 20,
})
// rows carry confidence ('Official' | 'Calculated'), region, source_name/source_url, notes, validation_flags, score
```

Show `confidence`, and `notes` for non-SG rows. `basis = 'per_100g' | 'per_100ml'` rows need a quantity.

## 2. Loading or refreshing the data

From `nutrition-db/`, with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `nutrition-db/.env` (gitignored, never commit it):

```bash
.venv/bin/python -m ingest.build && .venv/bin/python -m ingest.load_supabase
```

The loader refuses third-party rows, and it removes rows that an older build loaded and the new one no longer has.

## 3. `fatsecret-search` Edge Function (parked)

**Status:** deployed, but **switched off in the app**. FatSecret's free tier only allowlists single IPs, and Edge
Functions have no fixed egress IP, so FatSecret answers error 21 ("Invalid IP address"). A Premier (Free) application
is pending. Until then the "More restaurant & brand items" section is hidden; nothing else depends on it.

### Turning it on (once Premier is approved)

1. **FatSecret console:** set the app's IP allowlist to `0.0.0.0/0` (CIDR is Premier-only). It can take 10+ minutes to apply.
2. **Supabase → Edge Functions → Secrets**
   (https://supabase.com/dashboard/project/ncyixcsedoaxwudjtdrm/functions/secrets):
   - `FATSECRET_CLIENT_ID`: the FatSecret Client ID
   - `FATSECRET_CLIENT_SECRET`: the OAuth 2.0 Client Secret (not the OAuth 1.0 consumer secret)
   - `FATSECRET_REGION` = `SG` (optional, Premier only): Singapore results instead of the default, mostly US, database
3. **Check:** `curl -H "apikey: <publishable key>" "https://ncyixcsedoaxwudjtdrm.supabase.co/functions/v1/fatsecret-search?q=zinger"`
   returns `foods`.
4. **GitHub → Settings → Secrets and variables → Actions → Variables:** add `VITE_FATSECRET_ENABLED` = `true`,
   then re-run the deploy workflow (or push to `main`). Locally, put it in `.env.local`.

The function needs no redeploy for steps 1–3; secrets apply immediately. The E2E build always turns the flag on, so
the FatSecret UI stays tested while it's hidden in production.

### Contract

- Deployed with JWT verification on; the app calls it with the publishable key.
- CORS allows `https://chiennugget.github.io` and localhost.
- It stores nothing (`Cache-Control: no-store`; only the OAuth token is kept in memory).

```js
const { data } = await supabase.functions.invoke('fatsecret-search', { body: { q: 'zinger', max: 20 } })
// { foods: [{ id, name, brand, serving, calories_kcal, protein_g, carbs_g, fat_g, confidence: 'Estimated', url }],
//   total, attribution: { text: 'Powered by fatsecret', url } }
```

The UI **must** show the attribution wherever FatSecret results appear, and label results as Estimated.
