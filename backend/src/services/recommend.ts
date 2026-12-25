import { AppError } from "../lib/errors";
import { etaMinutes, haversineKm } from "../lib/geo";
import { Dish, Order, Restaurant } from "../models";
import { publicDish, publicRestaurant } from "./catalog";
import { dishViolation, effectiveBudget } from "./guardrails";
import { getMemory } from "./memory";
import { DESSERT_NAME, Mood, MOODS, dishStem, scoreDish } from "./scoring";

/** Loads open restaurants in the user's city and their dishes that pass every safety rule. */
async function safePool(user: any) {
  const restaurants: any[] = await Restaurant.find({ city: user.profile.city, is_open: true }).lean();
  const dishes: any[] = await Dish.find({ restaurant_id: { $in: restaurants.map((r) => r._id) } }).lean();
  const rById = new Map(restaurants.map((r) => [String(r._id), r]));
  const safe = dishes.filter((d) => !dishViolation(user.profile, d));
  return { restaurants, rById, safe, unsafeCount: dishes.length - safe.length };
}

const lite = (user: any) => ({ spice: user.profile.spice ?? null, cuisines: user.profile.cuisines ?? [] });

const dishCard = (d: any, r: any, user: any) => ({
  ...publicDish(d, r, user),
  restaurant: { id: String(r._id), name: r.name, cuisine: r.cuisine, rating: r.rating },
});

export async function recommend(user: any, opts: { mood?: Mood; max_price?: number; limit?: number }) {
  if (opts.mood && !MOODS.includes(opts.mood)) throw new AppError("VALIDATION_ERROR", "Unknown mood", 400);
  const { rById, safe } = await safePool(user);
  const memory = await getMemory(user);
  const budget = effectiveBudget(user.profile);
  const maxPrice = opts.max_price ?? budget ?? undefined;
  const seenStem = new Set<string>();
  const perRest = new Map<string, number>();
  const ranked = safe
    .filter((d) => maxPrice === undefined || d.price <= maxPrice)
    .map((d) => {
      const r = rById.get(String(d.restaurant_id));
      const eta = etaMinutes(d.prep_minutes, haversineKm({ lat: r.lat, lng: r.lng }, user.profile.address));
      return { d, r, eta, ...scoreDish(lite(user), d, r, eta, { mood: opts.mood, memory, budget }) };
    })
    .sort((a, b) => b.score - a.score);
  const out: any[] = [];
  for (const x of ranked) {
    const stem = dishStem(x.d.name);
    const rid = String(x.r._id);
    if (seenStem.has(stem) || (perRest.get(rid) ?? 0) >= 2) continue; // variety
    seenStem.add(stem);
    perRest.set(rid, (perRest.get(rid) ?? 0) + 1);
    out.push({ ...dishCard(x.d, x.r, user), score: x.score, why: x.reasons });
    if (out.length >= (opts.limit ?? 8)) break;
  }
  return { mood: opts.mood ?? null, city: user.profile.city, recommendations: out };
}

/** Cheaper same-dish options or similar substitutes. Every candidate passes all safety rules. */
export async function alternatives(
  user: any,
  dishId: string,
  mode: "budget" | "substitute",
  opts: { max_spice?: number; max_price?: number } = {}
) {
  const ref: any = await Dish.findById(dishId).lean();
  if (!ref) throw new AppError("DISH_NOT_FOUND", `Dish ${dishId} not found`, 404);
  const refRest: any = await Restaurant.findById(ref.restaurant_id).lean();
  const { rById, safe } = await safePool(user);
  const stem = dishStem(ref.name);
  const refTokens = new Set(stem.split(/\s+/).filter((t) => t.length > 2));
  const budget = effectiveBudget(user.profile);
  const cap = opts.max_price ?? (mode === "budget" ? ref.price - 1 : budget ?? undefined);

  const cands = safe
    .filter((d) => String(d._id) !== dishId)
    .filter((d) => (cap === undefined ? true : d.price <= cap))
    .filter((d) => (opts.max_spice === undefined ? true : d.spice_level <= opts.max_spice))
    .map((d) => {
      const r = rById.get(String(d.restaurant_id));
      const toks = dishStem(d.name).split(/\s+/);
      const overlap = toks.filter((t) => refTokens.has(t)).length;
      const sameStem = dishStem(d.name) === stem;
      const sameRest = String(d.restaurant_id) === String(ref.restaurant_id);
      return { d, r, overlap, sameStem, sameRest };
    })
    .filter((x) => (mode === "budget" ? x.sameStem || (x.sameRest && x.d.veg_type === ref.veg_type) : x.overlap > 0 || x.sameRest));

  const reasonsFor = (x: (typeof cands)[number]) => {
    const rs: string[] = [];
    if (x.d.price < ref.price) rs.push(`₹${ref.price - x.d.price} cheaper than ${ref.name}`);
    if (x.sameStem && !x.sameRest) rs.push(`Same dish at ${x.r.name}`);
    if (x.sameRest) rs.push(`Same restaurant (${x.r.name})`);
    if (x.d.spice_level < ref.spice_level) rs.push(`Milder: spice ${x.d.spice_level}/5 vs ${ref.spice_level}/5`);
    if (x.overlap > 0 && mode === "substitute") rs.push("Similar ingredients/name");
    if (x.d.rating >= ref.rating) rs.push(`Rated ${x.d.rating}/5`);
    return rs.slice(0, 3);
  };
  const sorted = cands.sort((a, b) =>
    mode === "budget"
      ? a.d.price - b.d.price || b.d.rating - a.d.rating
      : Number(b.sameRest) - Number(a.sameRest) ||
        b.overlap - a.overlap ||
        Math.abs(a.d.spice_level - Math.min(ref.spice_level, opts.max_spice ?? ref.spice_level)) -
          Math.abs(b.d.spice_level - Math.min(ref.spice_level, opts.max_spice ?? ref.spice_level)) ||
        b.d.rating - a.d.rating
  );
  return {
    reference: { ...dishCard(ref, refRest, user), restaurant_open: !!refRest?.is_open },
    mode,
    alternatives: sorted.slice(0, 6).map((x) => ({ ...dishCard(x.d, x.r, user), why: reasonsFor(x) })),
  };
}

/** Same dish across restaurants in the user's city, cheapest first. */
export async function priceCompare(user: any, q: string) {
  const needle = q.trim().toLowerCase();
  if (needle.length < 3) throw new AppError("VALIDATION_ERROR", "Search text must be at least 3 characters", 400);
  const { rById, safe } = await safePool(user);
  const rows = safe
    .filter((d) => dishStem(d.name).includes(needle))
    .map((d) => ({ ...dishCard(d, rById.get(String(d.restaurant_id)), user) }))
    .sort((a, b) => a.price - b.price || b.rating - a.rating)
    .slice(0, 15);
  const cheapest = rows[0]?.price;
  return {
    query: q,
    results: rows.map((r) => ({ ...r, extra_vs_cheapest: cheapest === undefined ? 0 : r.price - cheapest })),
  };
}

/** A small meal: a main plus a complementary dish (and a dessert if the same restaurant sells one), from one restaurant. */
export async function buildCombo(user: any, opts: { budget?: number; people?: number; mood?: Mood }) {
  const people = Math.min(Math.max(opts.people ?? 1, 1), 10);
  const { rById, safe } = await safePool(user);
  const memory = await getMemory(user);
  const budget = opts.budget ?? effectiveBudget(user.profile) ?? undefined;
  const byRest = new Map<string, any[]>();
  for (const d of safe) {
    const k = String(d.restaurant_id);
    byRest.set(k, [...(byRest.get(k) ?? []), d]);
  }
  let best: any = null;
  for (const [rid, ds] of byRest) {
    const r = rById.get(rid);
    const scored = ds
      .map((d) => {
        const eta = etaMinutes(d.prep_minutes, haversineKm({ lat: r.lat, lng: r.lng }, user.profile.address));
        return { d, eta, ...scoreDish(lite(user), d, r, eta, { mood: opts.mood, memory, budget: budget ?? null }) };
      })
      .sort((a, b) => b.score - a.score);
    const main = scored.find((x) => !DESSERT_NAME.test(x.d.name));
    if (!main) continue;
    const picks = [main];
    const second = scored.find((x) => !picks.includes(x) && dishStem(x.d.name) !== dishStem(main.d.name) && !DESSERT_NAME.test(x.d.name));
    if (second) picks.push(second);
    const dessert = scored.find((x) => !picks.includes(x) && DESSERT_NAME.test(x.d.name));
    if (dessert) picks.push(dessert);
    // Drop items from the end until the combo fits the budget.
    while (picks.length > 1 && budget !== undefined && picks.reduce((s, x) => s + x.d.price * people, 0) > budget) picks.pop();
    const total = picks.reduce((s, x) => s + x.d.price * people, 0);
    if (budget !== undefined && total > budget) continue;
    const value = picks.reduce((s, x) => s + x.score, 0) / picks.length + picks.length * 6;
    if (!best || value > best.value) best = { r, picks, total, value };
  }
  if (!best) throw new AppError("NO_COMBO", "No combination fits that budget with your diet and allergens.", 404);
  return {
    restaurant: publicRestaurant(best.r, user),
    people,
    items: best.picks.map((x: any) => ({
      ...publicDish(x.d, best.r, user),
      quantity: people,
      line_total: x.d.price * people,
      why: x.reasons,
    })),
    total: best.total,
    eta_minutes: Math.max(...best.picks.map((x: any) => x.eta)),
    budget: budget ?? null,
    note: "Combos are suggestions from one restaurant. Add them to the cart to validate and preview.",
  };
}

/** Landing-page discovery. `basis` says honestly whether "trending" comes from real orders. */
export async function discover(user: any) {
  const { restaurants, rById, safe } = await safePool(user);
  const popular = [...restaurants].sort((a, b) => b.rating - a.rating).slice(0, 6);
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const agg: any[] = await Order.aggregate([
    { $match: { placedAt: { $gte: since }, status: { $ne: "CANCELLED" }, synthetic: { $ne: true } } },
    { $unwind: "$items" },
    { $group: { _id: "$items.dishId", n: { $sum: "$items.quantity" }, buyers: { $addToSet: "$userId" } } },
    { $match: { n: { $gte: 1 } } },
    { $sort: { n: -1 } },
    { $limit: 40 },
  ]);
  const safeById = new Map(safe.map((d) => [String(d._id), d]));
  const real = agg.map((a) => ({ d: safeById.get(String(a._id)), n: a.n })).filter((x) => x.d).slice(0, 6);
  const useReal = real.length >= 3;
  const picked = useReal
    ? real.map((x) => x.d)
    : [...safe].sort((a, b) => b.rating - a.rating || a.price - b.price).slice(0, 6);
  return {
    city: user.profile.city,
    moods: MOODS,
    popular_restaurants: popular.map((r) => ({ ...publicRestaurant(r, user) })),
    trending_dishes: picked.map((d) => dishCard(d, rById.get(String(d.restaurant_id)), user)),
    trending_basis: useReal ? "orders_last_7_days" : "top_rated",
  };
}

