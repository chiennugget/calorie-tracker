// fatsecret-search: live FatSecret food search for the app.
//
// FatSecret's terms allow caching its data for 24 hours at most and require attribution on the free
// tier, so this function STORES NOTHING: every call goes straight to FatSecret and the response is
// returned with `Cache-Control: no-store` and the attribution the UI must show ("Powered by fatsecret").
// Only the OAuth access token is kept in memory, until it expires.
//
// Secrets (set with `supabase secrets set` or in the dashboard): FATSECRET_CLIENT_ID, FATSECRET_CLIENT_SECRET.
// FatSecret checks the caller's IP against an allowlist, and Edge Functions have no fixed egress IP, so the
// FatSecret app's allowlist must be 0.0.0.0/0 (CIDR ranges need FatSecret Premier).
// Optional secret FATSECRET_REGION (e.g. "SG", Premier only): search that market's database instead of the
// default (mostly US) one.
//
// Request:  GET ?q=zinger&page=0&max=20   (or POST {"q": "...", "page": 0, "max": 20})
// Response: { foods: [...], page, max, total, attribution: { text, url } }

const TOKEN_URL = "https://oauth.fatsecret.com/connect/token";
const API_URL = "https://platform.fatsecret.com/rest/server.api";
const ATTRIBUTION = { text: "Powered by fatsecret", url: "https://www.fatsecret.com" };
const ALLOWED_ORIGINS = new Set([
  "https://chiennugget.github.io",
  "http://localhost:5173",
  "http://localhost:4173",
]);

// "Per 1 burger - Calories: 509kcal | Fat: 25.00g | Carbs: 41.00g | Protein: 30.00g"
const DESC =
  /Per (?<serving>.+?) - Calories: (?<kcal>[\d.]+)kcal \| Fat: (?<fat>[\d.]+)g \| Carbs: (?<carbs>[\d.]+)g \| Protein: (?<protein>[\d.]+)g/;

type FatSecretFood = {
  food_id: string;
  food_name: string;
  food_type: string; // "Brand" | "Generic"
  brand_name?: string;
  food_url?: string;
  food_description?: string;
};

export type FoodResult = {
  id: string;
  name: string;
  brand: string | null;
  type: string;
  url: string | null;
  serving: string | null;
  serving_g: number | null;
  calories_kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  confidence: "Estimated";
  source: "fatsecret";
};

let token: { value: string; expiresAt: number } | null = null;

class HttpError extends Error {
  constructor(public status: number, message: string, public code?: number) {
    super(message);
  }
}

async function getToken(): Promise<string> {
  if (token && Date.now() < token.expiresAt) return token.value;
  const id = Deno.env.get("FATSECRET_CLIENT_ID");
  const secret = Deno.env.get("FATSECRET_CLIENT_SECRET");
  if (!id || !secret) throw new HttpError(500, "FatSecret credentials are not configured");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${id}:${secret}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "basic" }),
  });
  if (!res.ok) throw new HttpError(502, `FatSecret token request failed (${res.status})`);
  const body = await res.json();
  token = { value: body.access_token, expiresAt: Date.now() + (Number(body.expires_in ?? 3600) - 60) * 1000 };
  return token.value;
}

function num(s: string | undefined): number | null {
  if (s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function toResult(f: FatSecretFood): FoodResult {
  const m = DESC.exec(f.food_description ?? "")?.groups;
  const grams = m?.serving.match(/([\d.]+)\s*g\b/);
  return {
    id: f.food_id,
    name: f.food_name,
    brand: f.brand_name ?? null,
    type: f.food_type,
    url: f.food_url ?? null,
    serving: m?.serving ?? null,
    serving_g: grams ? num(grams[1]) : null,
    calories_kcal: num(m?.kcal),
    protein_g: num(m?.protein),
    carbs_g: num(m?.carbs),
    fat_g: num(m?.fat),
    confidence: "Estimated",
    source: "fatsecret",
  };
}

async function search(q: string, page: number, max: number) {
  const params = new URLSearchParams({
    method: "foods.search",
    search_expression: q,
    format: "json",
    page_number: String(page),
    max_results: String(max),
  });
  const region = Deno.env.get("FATSECRET_REGION");
  if (region) params.set("region", region);
  let attempt = 0;
  while (true) {
    const res = await fetch(`${API_URL}?${params}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
    if (res.status === 401 && attempt === 0) {
      token = null; // expired early; get a new one once
      attempt++;
      continue;
    }
    if (!res.ok) throw new HttpError(502, `FatSecret search failed (${res.status})`);
    const body = await res.json();
    if (body.error) {
      // 21 = "Invalid IP address": the FatSecret allowlist must be 0.0.0.0/0 for Edge Functions.
      throw new HttpError(502, `FatSecret error ${body.error.code}: ${body.error.message}`, body.error.code);
    }
    const foods = body.foods?.food ?? [];
    const list: FatSecretFood[] = Array.isArray(foods) ? foods : [foods];
    return { foods: list.map(toResult), total: Number(body.foods?.total_results ?? list.length) };
  }
}

function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    Vary: "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
  try {
    let input: Record<string, unknown> = {};
    if (req.method === "GET") input = Object.fromEntries(new URL(req.url).searchParams);
    else if (req.method === "POST") input = await req.json().catch(() => ({}));
    else return json({ error: "Method not allowed" }, 405, origin);

    const q = String(input.q ?? "").trim();
    if (q.length < 2 || q.length > 100) return json({ error: "q must be 2-100 characters" }, 400, origin);
    const page = Math.min(Math.max(Math.trunc(Number(input.page ?? 0)) || 0, 0), 20);
    const max = Math.min(Math.max(Math.trunc(Number(input.max ?? 20)) || 20, 1), 50);

    const { foods, total } = await search(q, page, max);
    return json({ foods, page, max, total, attribution: ATTRIBUTION }, 200, origin);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const code = e instanceof HttpError ? e.code : undefined;
    console.error("fatsecret-search", status, e instanceof Error ? e.message : e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error", code, attribution: ATTRIBUTION },
      status, origin);
  }
});
