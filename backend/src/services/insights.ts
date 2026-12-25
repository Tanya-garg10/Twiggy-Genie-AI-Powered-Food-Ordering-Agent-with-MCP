import { config } from "../config";
import { Order } from "../models";
import { alternatives } from "./recommend";

/** Budget Guardian: spending summaries from the user's real orders. Limits raise alerts; they are not enforced. */
function periodStarts(now = new Date()) {
  const off = config.timezoneOffsetMinutes * 60_000;
  const local = new Date(now.getTime() + off);
  const dayStartLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  return {
    day: new Date(dayStartLocal - off),
    week: new Date(dayStartLocal - dow * 86_400_000 - off),
  };
}

export async function getInsights(user: any) {
  const { day, week } = periodStarts();
  const orders: any[] = await Order.find({ userId: user._id, status: { $ne: "CANCELLED" }, placedAt: { $gte: week } })
    .sort({ placedAt: -1 })
    .lean();
  const todayOrders = orders.filter((o) => new Date(o.placedAt) >= day);
  const sum = (xs: any[]) => xs.reduce((s, o) => s + o.total, 0);
  const p = user.profile;
  const mk = (label: string, list: any[], limit: number | null) => ({
    label,
    spent: sum(list),
    orders: list.length,
    limit,
    percent_used: limit ? Math.round((sum(list) / limit) * 100) : null,
    remaining: limit ? Math.max(limit - sum(list), 0) : null,
  });
  const today = mk("Today", todayOrders, p.dailyBudget ?? null);
  const thisWeek = mk("This week", orders, p.weeklyBudget ?? null);

  const alerts: { level: "info" | "warn" | "danger"; message: string }[] = [];
  for (const s of [today, thisWeek]) {
    if (s.limit && s.percent_used !== null) {
      if (s.percent_used >= 100) alerts.push({ level: "danger", message: `${s.label}: you are over your ₹${s.limit} limit (₹${s.spent} spent).` });
      else if (s.percent_used >= 80) alerts.push({ level: "warn", message: `${s.label}: ${s.percent_used}% of your ₹${s.limit} limit used (₹${s.remaining} left).` });
    }
  }
  if (!p.dailyBudget && !p.weeklyBudget) {
    alerts.push({ level: "info", message: "Set a daily or weekly budget in Profile to get spending alerts." });
  }

  const byCuisine = new Map<string, number>();
  for (const o of orders) byCuisine.set(o.restaurantCuisine ?? "Other", (byCuisine.get(o.restaurantCuisine ?? "Other") ?? 0) + o.total);

  // Cheaper swaps for what the user actually ordered this week.
  const seen = new Set<string>();
  const swaps: any[] = [];
  for (const o of orders) {
    for (const i of o.items) {
      if (seen.has(i.dishId) || swaps.length >= 3) continue;
      seen.add(i.dishId);
      try {
        const alt = await alternatives(user, i.dishId, "budget");
        const best = alt.alternatives[0];
        if (best) swaps.push({ ordered: { dish_id: i.dishId, name: i.name, unit_price: i.unitPrice }, cheaper: best, saves: i.unitPrice - best.price });
      } catch {
        /* dish no longer in catalogue */
      }
    }
  }

  return {
    today,
    this_week: thisWeek,
    average_order_value: orders.length ? Math.round(sum(orders) / orders.length) : null,
    spend_by_cuisine: [...byCuisine.entries()].map(([cuisine, spent]) => ({ cuisine, spent })).sort((a, b) => b.spent - a.spent),
    alerts,
    cheaper_swaps: swaps,
    note: "Based on your non-cancelled orders. Limits trigger alerts only; the per-order budget is the one that is enforced.",
  };
}
