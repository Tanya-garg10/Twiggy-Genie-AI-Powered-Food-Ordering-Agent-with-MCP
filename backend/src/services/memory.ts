import { Dish, Order, Restaurant } from "../models";

/**
 * Genie memory: everything here is computed from this user's own orders and explicit settings.
 * Nothing is invented. Users can delete favourites, forget single dishes, or reset all memory.
 */
export interface Memory {
  frequent_dishes: { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times_ordered: number; last_ordered_at: string }[];
  top_cuisines: { cuisine: string; orders: number }[];
  avg_spice: number | null;
  recent_orders: { order_id: string; placed_at: string; restaurant: string; items: { dish_id: string; name: string; quantity: number }[] }[];
  favourites: { dish_id: string; name: string; price: number; restaurant_id: string; restaurant_name: string }[];
  stated: { spice: number | null; cuisines: string[] };
  forgotten_dish_ids: string[];
  memory_reset_at: string | null;
}

export async function getMemory(user: any): Promise<Memory> {
  const since = user.memoryResetAt ? { placedAt: { $gt: user.memoryResetAt } } : {};
  const orders: any[] = await Order.find({ userId: user._id, status: { $ne: "CANCELLED" }, ...since })
    .sort({ placedAt: -1 })
    .limit(60)
    .lean();
  const forgotten = new Set<string>(user.forgottenDishes ?? []);

  const dishAgg = new Map<string, Memory["frequent_dishes"][number]>();
  const cuisines = new Map<string, number>();
  let spiceSum = 0;
  let spiceN = 0;
  for (const o of orders) {
    if (o.restaurantCuisine) cuisines.set(o.restaurantCuisine, (cuisines.get(o.restaurantCuisine) ?? 0) + 1);
    for (const i of o.items) {
      if (forgotten.has(i.dishId)) continue;
      const cur = dishAgg.get(i.dishId);
      if (cur) cur.times_ordered += i.quantity;
      else
        dishAgg.set(i.dishId, {
          dish_id: i.dishId,
          name: i.name,
          restaurant_id: o.restaurantId,
          restaurant_name: o.restaurantName,
          times_ordered: i.quantity,
          last_ordered_at: new Date(o.placedAt).toISOString(),
        });
      if (typeof i.spice_level === "number") {
        spiceSum += i.spice_level * i.quantity;
        spiceN += i.quantity;
      }
    }
  }
  const favIds: string[] = user.favourites ?? [];
  const favDishes: any[] = favIds.length ? await Dish.find({ _id: { $in: favIds } }).lean() : [];
  const favRests: any[] = favDishes.length
    ? await Restaurant.find({ _id: { $in: [...new Set(favDishes.map((d) => d.restaurant_id))] } }).lean()
    : [];
  const rName = new Map(favRests.map((r) => [String(r._id), r.name]));

  return {
    frequent_dishes: [...dishAgg.values()].sort((a, b) => b.times_ordered - a.times_ordered).slice(0, 8),
    top_cuisines: [...cuisines.entries()].map(([cuisine, n]) => ({ cuisine, orders: n })).sort((a, b) => b.orders - a.orders).slice(0, 4),
    avg_spice: spiceN ? Math.round((spiceSum / spiceN) * 10) / 10 : null,
    recent_orders: orders.slice(0, 5).map((o) => ({
      order_id: String(o._id),
      placed_at: new Date(o.placedAt).toISOString(),
      restaurant: o.restaurantName,
      items: o.items.map((i: any) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity })),
    })),
    favourites: favDishes.map((d) => ({
      dish_id: String(d._id),
      name: d.name,
      price: d.price,
      restaurant_id: String(d.restaurant_id),
      restaurant_name: rName.get(String(d.restaurant_id)) ?? "",
    })),
    stated: { spice: user.profile.spice ?? null, cuisines: user.profile.cuisines ?? [] },
    forgotten_dish_ids: [...forgotten],
    memory_reset_at: user.memoryResetAt ? new Date(user.memoryResetAt).toISOString() : null,
  };
}

export async function toggleFavourite(user: any, dishId: string, on: boolean) {
  const dish = await Dish.findById(dishId).lean();
  if (!dish) return null;
  const set = new Set<string>(user.favourites ?? []);
  on ? set.add(dishId) : set.delete(dishId);
  user.favourites = [...set].slice(-50);
  await user.save();
  return user.favourites as string[];
}

export async function forgetDish(user: any, dishId: string) {
  user.forgottenDishes = [...new Set([...(user.forgottenDishes ?? []), dishId])].slice(-200);
  user.favourites = (user.favourites ?? []).filter((d: string) => d !== dishId);
  await user.save();
}

/** Deletes saved memory: favourites, stated spice/cuisines, and hides all earlier orders from memory. */
export async function resetMemory(user: any) {
  user.favourites = [];
  user.forgottenDishes = [];
  user.memoryResetAt = new Date();
  user.profile.spice = null;
  user.profile.cuisines = [];
  await user.save();
}

/** Compact text for the agent prompt. Empty string when there is nothing to remember. */
export function memoryForPrompt(m: Memory): string {
  const lines: string[] = [];
  if (m.stated.spice !== null) lines.push(`Stated spice preference: ${m.stated.spice}/5.`);
  if (m.stated.cuisines.length) lines.push(`Favourite cuisines: ${m.stated.cuisines.join(", ")}.`);
  if (m.avg_spice !== null) lines.push(`Average spice level of dishes they ordered: ${m.avg_spice}/5.`);
  if (m.frequent_dishes.length)
    lines.push(
      "Most ordered dishes:\n" +
        m.frequent_dishes
          .slice(0, 5)
          .map((d) => `- ${d.name} (${d.dish_id}) from ${d.restaurant_name} (${d.restaurant_id}), ${d.times_ordered}x`)
          .join("\n")
    );
  if (m.favourites.length)
    lines.push("Saved favourites:\n" + m.favourites.map((d) => `- ${d.name} (${d.dish_id}) from ${d.restaurant_name}`).join("\n"));
  if (m.recent_orders.length)
    lines.push(
      "Recent orders (newest first):\n" +
        m.recent_orders
          .slice(0, 3)
          .map(
            (o) =>
              `- ${o.placed_at.slice(0, 10)} ${o.restaurant}: ${o.items.map((i) => `${i.quantity}x ${i.name} (${i.dish_id})`).join(", ")}`
          )
          .join("\n")
    );
  return lines.join("\n");
}
