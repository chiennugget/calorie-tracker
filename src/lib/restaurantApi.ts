import type { Nutrients } from './types'

/**
 * Restaurant menu search, from two server-side sources (see docs/restaurant-data.md):
 *  - our own `restaurant_items` table (Official / Calculated rows for SG chains), via the
 *    `search_restaurant_items` RPC;
 *  - FatSecret, queried live through the `fatsecret-search` Edge Function. FatSecret data must never
 *    be stored (24-hour cache limit) and must be shown with "Powered by fatsecret".
 *
 * Plain fetch with the project URL and public key passed in, so it stays portable (React Native).
 */

export interface SupabaseTarget {
  url: string
  key: string
}

export type Confidence = 'Official' | 'Calculated' | 'Estimated'
export type Basis = 'per_serving' | 'per_100g' | 'per_100ml'

export interface MenuItem {
  key: string
  provider: 'restaurant' | 'fatsecret'
  /** Item name, e.g. "Zinger". */
  name: string
  /** Restaurant or brand, e.g. "KFC". */
  brand?: string
  /** Size or option, e.g. "Tall" or "per 1 burger". */
  variant?: string
  basis: Basis
  /** Per serving for `per_serving`, else per 100 g / 100 ml. */
  nutrients: Nutrients
  /** Default amount in g/ml for per-100 rows. */
  servingAmount?: number
  confidence: Confidence
  /** Market the figures describe (SG, AU, JP, US); undefined when unknown. */
  region?: string
  /** True when protein/carbs/fat weren't all published (missing ones are 0). */
  macrosIncomplete: boolean
  note?: string
  sourceName?: string
  sourceUrl?: string
}

export const FATSECRET_ATTRIBUTION = { text: 'Powered by fatsecret', url: 'https://www.fatsecret.com' }

const TIMEOUT_MS = 10000

function withTimeout(signal?: AbortSignal): AbortSignal | undefined {
  if (typeof AbortSignal.timeout !== 'function') return signal
  const t = AbortSignal.timeout(TIMEOUT_MS)
  if (!signal) return t
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, t]) : signal
}

const round1 = (n: number) => Math.round(n * 10) / 10
const numOrNull = (v: unknown): number | null => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : null
}

export interface RestaurantRow {
  item_id: string
  restaurant_name: string
  item_name: string
  variant: string | null
  basis: string
  serving_size_g: number | null
  serving_size_ml: number | null
  calories_kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  confidence: string
  region: string
  notes: string | null
  source_name: string | null
  source_url: string | null
}

/** Converts an RPC row; rows without calories (nothing to log) are dropped. */
export function parseRestaurantRow(r: RestaurantRow): MenuItem | null {
  const kcal = numOrNull(r.calories_kcal)
  if (kcal === null || !r.item_name) return null
  const basis: Basis = r.basis === 'per_100g' || r.basis === 'per_100ml' ? r.basis : 'per_serving'
  const p = numOrNull(r.protein_g)
  const c = numOrNull(r.carbs_g)
  const f = numOrNull(r.fat_g)
  const amount = basis === 'per_100ml' ? numOrNull(r.serving_size_ml) : basis === 'per_100g' ? numOrNull(r.serving_size_g) : null
  return {
    key: `r:${r.item_id}`,
    provider: 'restaurant',
    name: r.item_name,
    brand: r.restaurant_name || undefined,
    variant: r.variant || undefined,
    basis,
    nutrients: { calories: Math.round(kcal), protein: round1(p ?? 0), carbs: round1(c ?? 0), fat: round1(f ?? 0) },
    servingAmount: amount ?? undefined,
    confidence: r.confidence === 'Calculated' ? 'Calculated' : 'Official',
    region: r.region || undefined,
    macrosIncomplete: p === null || c === null || f === null,
    note: r.notes || undefined,
    sourceName: r.source_name || undefined,
    sourceUrl: r.source_url || undefined,
  }
}

export interface FatSecretFood {
  id: string
  name: string
  brand: string | null
  url: string | null
  serving: string | null
  serving_g: number | null
  calories_kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
}

/** Converts an Edge Function result. "Per 100g" / "Per 100ml" servings become per-100 rows. */
export function parseFatSecretFood(f: FatSecretFood): MenuItem | null {
  const kcal = numOrNull(f.calories_kcal)
  if (kcal === null || !f.name) return null
  const serving = f.serving?.trim() || undefined
  const per100 = serving?.match(/^100\s*(g|ml)$/i)?.[1].toLowerCase()
  return {
    key: `fs:${f.id}`,
    provider: 'fatsecret',
    name: f.name,
    brand: f.brand || undefined,
    variant: per100 ? undefined : serving,
    basis: per100 === 'g' ? 'per_100g' : per100 === 'ml' ? 'per_100ml' : 'per_serving',
    nutrients: {
      calories: Math.round(kcal),
      protein: round1(numOrNull(f.protein_g) ?? 0),
      carbs: round1(numOrNull(f.carbs_g) ?? 0),
      fat: round1(numOrNull(f.fat_g) ?? 0),
    },
    servingAmount: per100 ? 100 : undefined,
    confidence: 'Estimated',
    region: undefined,
    macrosIncomplete: false,
    sourceName: 'FatSecret',
    sourceUrl: f.url || undefined,
  }
}

/** Name to log: "KFC Zinger", without repeating a brand the item name already has. */
export function menuItemName(i: MenuItem): string {
  if (!i.brand || i.name.toLowerCase().includes(i.brand.toLowerCase())) return i.name
  return `${i.brand} ${i.name}`
}

export const unitOf = (i: MenuItem) => (i.basis === 'per_100ml' ? 'ml' : 'g')

/** Short line for a result list, e.g. "541 kcal · Tall" or "45 kcal / 100 ml". */
export function menuItemSummary(i: MenuItem): string {
  const k = `${i.nutrients.calories.toLocaleString()} kcal`
  if (i.basis !== 'per_serving') return `${k} / 100 ${unitOf(i)}`
  return i.variant ? `${k} · ${i.variant}` : k
}

/** Searches our restaurant table. Throws on network/HTTP errors. */
export async function searchRestaurantItems(t: SupabaseTarget, query: string, signal?: AbortSignal): Promise<MenuItem[]> {
  const res = await fetch(`${t.url}/rest/v1/rpc/search_restaurant_items`, {
    method: 'POST',
    headers: { apikey: t.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, p_limit: 20 }),
    signal: withTimeout(signal),
  })
  if (!res.ok) throw new Error(`Restaurant search failed (${res.status})`)
  const rows = (await res.json()) as RestaurantRow[]
  return rows.map(parseRestaurantRow).filter((i): i is MenuItem => i !== null)
}

/** Searches FatSecret live (nothing is stored). Throws on network/HTTP errors or when it isn't set up. */
export async function searchFatSecret(t: SupabaseTarget, query: string, signal?: AbortSignal): Promise<MenuItem[]> {
  const res = await fetch(`${t.url}/functions/v1/fatsecret-search`, {
    method: 'POST',
    headers: { apikey: t.key, Authorization: `Bearer ${t.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, max: 20 }),
    signal: withTimeout(signal),
  })
  if (!res.ok) throw new Error(`FatSecret search failed (${res.status})`)
  const body = (await res.json()) as { foods?: FatSecretFood[] }
  return (body.foods ?? []).map(parseFatSecretFood).filter((i): i is MenuItem => i !== null)
}
