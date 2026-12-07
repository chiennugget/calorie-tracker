-- Restaurant menu nutrition (Singapore chains), read-only for the app.
-- Source: nutrition-db/ (see its README). Only Official and Calculated rows are loaded here.
-- Third-party FatSecret data is NEVER stored: its terms allow caching for 24 hours at most, so the app
-- queries it live through the fatsecret-search Edge Function instead.
-- Loaded and refreshed with nutrition-db/ingest/load_supabase.py. Safe to run again.

create extension if not exists pg_trgm with schema extensions;

create table if not exists public.restaurant_items (
  item_id          text primary key,
  restaurant_id    text    not null,
  restaurant_name  text    not null,
  item_name        text    not null,
  variant          text,
  category         text,
  description      text,
  serving_size_g   real,
  serving_size_ml  real,
  basis            text    not null check (basis in ('per_serving', 'per_100g', 'per_100ml')),
  calories_kcal    real,
  protein_g        real,
  carbs_g          real,
  fat_g            real,
  sat_fat_g        real,
  sugar_g          real,
  fibre_g          real,
  sodium_mg        real,
  confidence       text    not null check (confidence in ('Official', 'Calculated')),
  region           text    not null,              -- SG, AU, JP, US
  is_sg_specific   boolean not null default false,
  source_type      text    not null check (source_type in ('official', 'government')),
  source_name      text,
  source_url       text,
  source_doc_date  text,
  last_verified    date,
  method_note      text,
  notes            text,
  validation_flags text,
  build_id         text    not null,              -- which nutrition-db build loaded this row
  search_text      text generated always as
                     (lower(restaurant_name || ' ' || item_name || coalesce(' ' || variant, ''))) stored
);

create index if not exists restaurant_items_restaurant_idx on public.restaurant_items (restaurant_id);
create index if not exists restaurant_items_search_trgm on public.restaurant_items
  using gin (search_text extensions.gin_trgm_ops);

-- Everyone may read; nobody may write from the client. The loader uses the service role, which bypasses RLS.
alter table public.restaurant_items enable row level security;

drop policy if exists "restaurant items are public" on public.restaurant_items;
create policy "restaurant items are public" on public.restaurant_items
  for select to anon, authenticated
  using (true);

revoke all on public.restaurant_items from anon, authenticated;
grant select on public.restaurant_items to anon, authenticated;
-- The loader (nutrition-db/ingest/load_supabase.py) writes with the service role. Newer projects don't grant it
-- table privileges by default.
grant select, insert, update, delete on public.restaurant_items to service_role;

-- Search by name with typo tolerance (trigram), ranked:
--   name similarity (plus whole-name closeness), then prefix/substring matches on the item name, then SG rows, then Official over Calculated.
-- p_restaurant_id: restrict to one chain. p_sg_only: only region = 'SG'. p_loggable_only: only per-serving
-- rows that have calories (per-100 g/ml rows are reference values that need a quantity).
create or replace function public.search_restaurant_items(
  q               text,
  p_restaurant_id text    default null,
  p_sg_only       boolean default false,
  p_loggable_only boolean default false,
  p_limit         int     default 20
)
returns table (
  item_id text, restaurant_id text, restaurant_name text, item_name text, variant text, category text,
  basis text, serving_size_g real, serving_size_ml real,
  calories_kcal real, protein_g real, carbs_g real, fat_g real, sat_fat_g real, sugar_g real, fibre_g real,
  sodium_mg real, confidence text, region text, is_sg_specific boolean, source_type text, source_name text,
  source_url text, source_doc_date text, last_verified date, method_note text, notes text,
  validation_flags text, score real
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select lower(btrim(coalesce(q, ''))) as term,
           -- escape LIKE wildcards in the user's text
           replace(replace(replace(lower(btrim(coalesce(q, ''))), '\', '\\'), '%', '\%'), '_', '\_') as lit
  ),
  scored as (
    select r.*,
           ( greatest(extensions.word_similarity(p.term, lower(r.item_name)),
                      0.9 * extensions.word_similarity(p.term, r.search_text))
             -- whole-name similarity breaks ties in favour of the closest name ("zinger" -> "Zinger", not "Smokey Zinger")
             + 0.2 * extensions.similarity(p.term, lower(r.item_name))
             + case when lower(r.item_name) like p.lit || '%' then 0.30
                    when lower(r.item_name) like '%' || p.lit || '%' then 0.15
                    else 0 end
             + case when r.region = 'SG' then 0.05 else 0 end
             + case when r.confidence = 'Official' then 0.03 else 0 end
           )::real as score
    from public.restaurant_items r, params p
    where length(p.term) >= 2
      and (extensions.word_similarity(p.term, r.search_text) >= 0.35
           or r.search_text like '%' || p.lit || '%')
      and (p_restaurant_id is null or r.restaurant_id = p_restaurant_id)
      and (not p_sg_only or r.region = 'SG')
      and (not p_loggable_only or (r.basis = 'per_serving' and r.calories_kcal is not null))
  )
  select s.item_id, s.restaurant_id, s.restaurant_name, s.item_name, s.variant, s.category,
         s.basis, s.serving_size_g, s.serving_size_ml,
         s.calories_kcal, s.protein_g, s.carbs_g, s.fat_g, s.sat_fat_g, s.sugar_g, s.fibre_g,
         s.sodium_mg, s.confidence, s.region, s.is_sg_specific, s.source_type, s.source_name,
         s.source_url, s.source_doc_date, s.last_verified, s.method_note, s.notes,
         s.validation_flags, s.score
  from scored s
  order by s.score desc, s.restaurant_name, s.item_name, s.variant
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_restaurant_items(text, text, boolean, boolean, int) from public;
grant execute on function public.search_restaurant_items(text, text, boolean, boolean, int) to anon, authenticated;
