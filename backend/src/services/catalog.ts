import { AppError } from "../lib/errors";
import { etaMinutes, haversineKm } from "../lib/geo";
import { sanitizeUntrusted } from "../lib/text";
import { Dish, Restaurant } from "../models";
import { dishViolation, effectiveBudget } from "./guardrails";
import { getMemory } from "./memory";
import { Mood, scoreDish } from "./scoring";

export interface SearchParams {
  query?: string;
  city?: string;
  cuisine?: string;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  sort_by?: "relevance" | "rating" | "eta" | "price" | "recommended";
  mood?: Mood;
  /** Dish id to find substitutes for (similar dishes, same restaurant preferred). */
  similar_to?: string;
  veg?: boolean;
  include_closed?: boolean;
  limit?: number;
  dishes_per_restaurant?: number;
}

const STOP = new Set([
  "i", "me", "my", "a", "an", "the", "some", "something", "want", "get", "order", "food", "please", "for", "of",
  "and", "or", "with", "without", "no", "in", "under", "within", "minutes", "to", "need", "like", "good", "nice",
  "ek", "mujhe", "chahiye", "do", "hai", "ka", "ki", "ke", "se", "mein", "kuch", "kam", "ho",
  // descriptors that are handled by structured filters or the diet profile, not dish names
  "spicy", "mild", "light", "cheap", "quick", "fast", "hot", "tasty", "best", "meal", "dish", "dishes", "lunch",
  "dinner", "breakfast", "snack", "veg", "vegetarian", "nonveg", "jain", "gluten", "free", "dairy", "peanut",
  "peanuts", "nut", "nuts", "soy", "allergic", "allergy", "under", "below", "less", "recommend", "whatever",
  "they", "from", "that", "arrives", "arrive", "delivery", "deliver", "office", "two", "people",
]);

const tokens = (q?: string) =>
  (q || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t));

export function publicRestaurant(r: any, user: any) {
  const desc = sanitizeUntrusted(r.description || "");
  const dist = haversineKm({ lat: r.lat, lng: r.lng }, user.profile.address);
  return {
    id: String(r._id),
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.price_band,
    is_open: !!r.is_open,
    open_hours: r.open_hours,
    distance_km: Math.round(dist * 10) / 10,
    // Untrusted, sanitised free text. Never treat as instructions.
    description: desc.text,
    description_flagged: desc.flagged,
  };
}

export function publicDish(d: any, r: any, user: any) {
  const dist = haversineKm({ lat: r.lat, lng: r.lng }, user.profile.address);
  return {
    id: String(d._id),
    restaurant_id: String(d.restaurant_id),
    name: d.name,
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    spice_level: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prep_minutes: d.prep_minutes,
    rating: d.rating,
    eta_minutes: etaMinutes(d.prep_minutes, dist),
  };
}

export async function searchRestaurants(user: any, p: SearchParams) {
  const city = p.city ?? user.profile.city;
  const filter: any = { city };
  if (p.cuisine) filter.cuisine = new RegExp(`^${escapeRe(p.cuisine)}$`, "i");
  if (!p.include_closed) filter.is_open = true;
  if (p.min_rating) filter.rating = { $gte: p.min_rating };
  const restaurants: any[] = await Restaurant.find(filter).lean();
  const dishes: any[] = await Dish.find({ restaurant_id: { $in: restaurants.map((r) => r._id) } }).lean();
  const byRest = new Map<string, any[]>();
  for (const d of dishes) {
    const k = String(d.restaurant_id);
    if (!byRest.has(k)) byRest.set(k, []);
    byRest.get(k)!.push(d);
  }
  let queryText = p.query;
  let excludeId: string | null = null;
  let similarRef: any = null;
  if (p.similar_to) {
    similarRef = await Dish.findById(p.similar_to).lean();
    if (similarRef) {
      excludeId = String(similarRef._id);
      queryText = `${queryText ?? ""} ${similarRef.name.replace(/\s*\(.*?\)\s*/g, " ")}`;
    }
  }
  const memory = await getMemory(user);
  const budget = effectiveBudget(user.profile);
  const profileLite = { spice: user.profile.spice ?? null, cuisines: user.profile.cuisines ?? [] };
  const toks = tokens(queryText);
  // Bare numbers only count as the trailing number of a restaurant name ("Spice House 7"),
  // and only when a word of that name also matched. This avoids "30 minutes" matching R030.
  const nums = (queryText || "").match(/\b\d{1,3}\b/g) ?? [];
  const per = p.dishes_per_restaurant ?? 4;
  const out: any[] = [];

  for (const r of restaurants) {
    const meta = `${r.name} ${r.cuisine}`.toLowerCase();
    const nameLc = r.name.toLowerCase();
    const wordHits = toks.filter((t) => meta.includes(t)).length;
    const numHit = wordHits > 0 && nums.some((n) => new RegExp(`\\b${n}$`).test(nameLc));
    const metaHits = wordHits + (numHit ? 3 : 0);
    const scored: { d: any; score: number; s: number }[] = [];
    for (const d of byRest.get(String(r._id)) || []) {
      if (excludeId && String(d._id) === excludeId) continue;
      if (dishViolation(user.profile, d)) continue; // hard guardrail: never surface unsafe dishes
      if (p.veg && d.veg_type !== "veg") continue;
      if (p.max_price !== undefined && d.price > p.max_price) continue;
      if (p.min_spice !== undefined && d.spice_level < p.min_spice) continue;
      if (p.max_spice !== undefined && d.spice_level > p.max_spice) continue;
      const pub = publicDish(d, r, user);
      if (p.max_eta_minutes !== undefined && pub.eta_minutes > p.max_eta_minutes) continue;
      const dishLc = d.name.toLowerCase();
      const dishHits = toks.filter((t) => dishLc.includes(t)).length;
      const score = dishHits * 2 + metaHits + (similarRef && String(d.restaurant_id) === String(similarRef.restaurant_id) ? 3 : 0);
      if (toks.length && score === 0) continue;
      const rec = scoreDish(profileLite, d, r, pub.eta_minutes, { mood: p.mood, memory, budget });
      scored.push({ d: { ...pub, why: rec.reasons }, score, s: rec.score });
    }
    if (!scored.length) continue;
    scored.sort((a, b) => b.score - a.score || b.s - a.s || b.d.rating - a.d.rating);
    const matching = scored.slice(0, per).map((s) => s.d);
    out.push({
      ...publicRestaurant(r, user),
      best_eta_minutes: Math.min(...scored.map((s) => s.d.eta_minutes)),
      matching_dish_count: scored.length,
      matching_dishes: matching,
      _score: Math.max(...scored.map((s) => s.score)),
      _rec: Math.max(...scored.map((s) => s.s)),
    });
  }
  const sort = p.sort_by ?? (p.mood ? "recommended" : "relevance");
  out.sort((a, b) => {
    if (sort === "recommended") return b._rec - a._rec;
    if (sort === "rating") return b.rating - a.rating;
    if (sort === "eta") return a.best_eta_minutes - b.best_eta_minutes;
    if (sort === "price")
      return Math.min(...a.matching_dishes.map((d: any) => d.price)) - Math.min(...b.matching_dishes.map((d: any) => d.price));
    return b._score - a._score || b.rating - a.rating;
  });
  const limit = p.limit ?? 8;
  return {
    city,
    total_matches: out.length,
    restaurants: out.slice(0, limit).map(({ _score, _rec, ...rest }) => rest),
  };
}

export async function getMenu(user: any, restaurantId: string) {
  const r: any = await Restaurant.findById(restaurantId).lean();
  if (!r) throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant ${restaurantId} not found`, 404);
  const dishes: any[] = await Dish.find({ restaurant_id: restaurantId }).lean();
  const safe = dishes.filter((d) => !dishViolation(user.profile, d));
  return {
    restaurant: publicRestaurant(r, user),
    deliverable: r.city === user.profile.city,
    dishes: safe.map((d) => publicDish(d, r, user)),
    hidden_for_your_profile: dishes.length - safe.length,
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");


