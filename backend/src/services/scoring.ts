import type { Memory } from "./memory";

export const MOODS = ["comfort", "healthy", "celebration", "late_night", "quick"] as const;
export type Mood = (typeof MOODS)[number];

export interface ScoreCtx {
  mood?: Mood;
  memory?: Memory | null;
  budget?: number | null;
}

const COMFORT_NAME = /dal|khichdi|rajma|biryani|curd|rice|butter|paratha|idli|sambar|pulao|kadhi/i;
const HEALTHY_NAME = /salad|sprout|grill|soup|bowl|oats|millet|fruit|steam|quinoa|tikka/i;
export const DESSERT_NAME = /gulab|jamun|rasmalai|brownie|custard|kulfi|halwa|chikki|ice cream|cake|payasam|kheer|jalebi/i;

/**
 * Transparent, rule-based ranking. Every point added is paired with a human-readable reason,
 * so "why is this recommended" is always the real explanation, not generated text.
 */
export function scoreDish(
  profile: { spice: number | null; cuisines: string[] },
  dish: { _id: string; name: string; spice_level: number; price: number; rating: number; prep_minutes: number },
  rest: { cuisine: string; open_hours: string; price_band: number },
  etaMinutes: number,
  ctx: ScoreCtx = {}
): { score: number; reasons: string[] } {
  let score = dish.rating * 10;
  const reasons: { w: number; t: string }[] = [];
  const add = (w: number, t?: string) => {
    score += w;
    if (t) reasons.push({ w, t });
  };
  const m = ctx.memory;

  const pref = profile.spice ?? m?.avg_spice ?? null;
  if (pref !== null) {
    const diff = Math.abs(dish.spice_level - pref);
    add(10 - 3 * diff);
    if (diff <= 1) add(0, `Spice level ${dish.spice_level}/5 matches your preference (${Math.round(pref)}/5)`);
  }
  if (profile.cuisines.includes(rest.cuisine)) add(8, `You like ${rest.cuisine}`);
  else if (m?.top_cuisines.some((c) => c.cuisine === rest.cuisine)) add(5, `You often order ${rest.cuisine}`);

  const freq = m?.frequent_dishes.find((d) => d.dish_id === dish._id);
  if (freq) add(15, `You've ordered this ${freq.times_ordered}x before`);
  if (m?.favourites.some((d) => d.dish_id === dish._id)) add(12, "One of your saved favourites");

  if (ctx.budget && dish.price <= ctx.budget * 0.6) add(4, `₹${dish.price} is comfortably within your ₹${ctx.budget} budget`);
  if (etaMinutes <= 30) add(5, `Arrives in about ${etaMinutes} min`);
  if (dish.rating >= 4.5) add(3, `Rated ${dish.rating}/5`);

  switch (ctx.mood) {
    case "comfort":
      if (["North Indian", "South Indian", "Biryani"].includes(rest.cuisine)) add(12, "Classic comfort cuisine");
      if (dish.spice_level <= 3) add(4);
      if (COMFORT_NAME.test(dish.name)) add(6, "Homely comfort dish");
      break;
    case "healthy":
      if (rest.cuisine === "Healthy") add(15, "From a healthy-eating kitchen");
      if (dish.spice_level <= 2) add(4, "Light on spice");
      if (HEALTHY_NAME.test(dish.name)) add(8, "Lighter preparation");
      break;
    case "celebration":
      if (rest.cuisine === "Desserts" || rest.cuisine === "Biryani") add(12, "A celebratory pick");
      if (dish.rating >= 4.3) add(6, "Highly rated");
      if (rest.price_band >= 3) add(4);
      break;
    case "late_night":
      if (/02:00/.test(rest.open_hours)) add(15, `Open late (${rest.open_hours})`);
      if (rest.cuisine === "Street Food") add(8, "Street-food late-night favourite");
      break;
    case "quick":
      if (etaMinutes <= 25) add(20, `Quick: ${etaMinutes} min`);
      if (dish.prep_minutes <= 12) add(6, `Only ${dish.prep_minutes} min to prepare`);
      break;
  }
  return {
    score: Math.round(score * 10) / 10,
    reasons: reasons
      .sort((a, b) => b.w - a.w)
      .map((r) => r.t)
      .slice(0, 3),
  };
}

/** "Paneer Biryani (Large)" -> "paneer biryani": groups size variants of the same dish. */
export const dishStem = (name: string) => name.replace(/\s*\(.*?\)\s*/g, "").trim().toLowerCase();
