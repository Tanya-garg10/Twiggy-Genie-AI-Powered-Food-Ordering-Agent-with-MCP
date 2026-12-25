import { config } from "../config";
import { cartFingerprint } from "../lib/fingerprint";
import { Confirmation, Order } from "../models";
import { dishViolation, effectiveBudget } from "./guardrails";

/**
 * SafeOrder: one place that turns every backend safety rule into a transparent report.
 * The same rules block the action (cart/preview/place). This report explains the outcome.
 */
export type CheckStatus = "pass" | "fail" | "warn" | "pending";
export interface SafetyCheck {
  id: "diet" | "allergen" | "budget" | "availability" | "eta" | "duplicate" | "confirmation";
  label: string;
  status: CheckStatus;
  detail: string;
}
export interface SafetyReport {
  ok: boolean;
  checks: SafetyCheck[];
  rejected_items: { dish_id: string; name: string; code: string; reason: string }[];
}

const ACTIVE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"];

export async function findDuplicateOrder(userId: any, fingerprint: string) {
  const since = new Date(Date.now() - config.duplicateWindowSeconds * 1000);
  return Order.findOne({
    userId,
    cartFingerprint: fingerprint,
    status: { $in: ACTIVE },
    placedAt: { $gte: since },
  }).lean() as Promise<any>;
}

export async function evaluateSafety(
  user: any,
  cart: {
    restaurant: { id: string; name: string } | null;
    items: any[];
    total: number;
    eta_minutes: number | null;
    _dishes: any[];
    _restaurantDoc: any;
  },
  opts: { requestLimit?: number | null; maxEta?: number | null } = {}
): Promise<SafetyReport> {
  const checks: SafetyCheck[] = [];
  const rejected: SafetyReport["rejected_items"] = [];
  const p = user.profile;

  if (!cart.items.length) {
    const pend = (id: SafetyCheck["id"], label: string): SafetyCheck => ({
      id,
      label,
      status: "pending",
      detail: "Add a dish to see this check.",
    });
    return {
      ok: true,
      rejected_items: [],
      checks: [
        pend("diet", "Diet compatibility"),
        pend("allergen", "Allergen check"),
        pend("budget", "Budget check"),
        pend("availability", "Restaurant availability"),
        pend("eta", "Delivery ETA"),
        pend("confirmation", "Order confirmation"),
      ],
    };
  }

  for (const d of cart._dishes) {
    const v = dishViolation(p, d);
    if (v) rejected.push({ dish_id: String(d._id), name: d.name, code: v.code, reason: v.message });
  }
  const dietBad = rejected.filter((r) => r.code === "DIET_VIOLATION");
  const allergenBad = rejected.filter((r) => r.code !== "DIET_VIOLATION");
  checks.push({
    id: "diet",
    label: "Diet compatibility",
    status: dietBad.length ? "fail" : "pass",
    detail: dietBad.length
      ? dietBad.map((r) => r.reason).join(" ")
      : `All ${cart._dishes.length} dish(es) fit your ${p.diet} diet.`,
  });
  checks.push({
    id: "allergen",
    label: "Allergen check",
    status: allergenBad.length ? "fail" : "pass",
    detail: allergenBad.length
      ? allergenBad.map((r) => r.reason).join(" ")
      : p.allergens.length
        ? `No ${p.allergens.join(", ")} in any dish (dish metadata and names checked).`
        : "You have no declared allergens.",
  });

  const budget = effectiveBudget(p, opts.requestLimit);
  checks.push(
    budget === null
      ? { id: "budget", label: "Budget check", status: "pass", detail: `₹${cart.total}. No budget limit is set.` }
      : cart.total > budget
        ? { id: "budget", label: "Budget check", status: "fail", detail: `₹${cart.total} is ₹${cart.total - budget} over your ₹${budget} budget.` }
        : { id: "budget", label: "Budget check", status: "pass", detail: `₹${cart.total} within your ₹${budget} budget (₹${budget - cart.total} left).` }
  );
  if (cart.total > config.highValueThreshold) {
    checks.push({
      id: "budget",
      label: "High-value order",
      status: "warn",
      detail: `Total is above ₹${config.highValueThreshold}. A second explicit confirmation is required.`,
    });
  }

  const r = cart._restaurantDoc;
  const open = !!r?.is_open;
  const sameCity = r?.city === p.city;
  checks.push({
    id: "availability",
    label: "Restaurant availability",
    status: open && sameCity ? "pass" : "fail",
    detail: !open
      ? `${r?.name} is closed and cannot take orders.`
      : !sameCity
        ? `${r?.name} is in ${r?.city} and does not deliver to ${p.city}.`
        : `${r.name} is open (${r.open_hours}) and delivers to ${p.city}.`,
  });

  const eta = cart.eta_minutes ?? 0;
  const etaCheck: SafetyCheck =
    opts.maxEta && eta > opts.maxEta
      ? { id: "eta", label: "Delivery ETA", status: "fail", detail: `ETA ${eta} min is above your ${opts.maxEta} min limit.` }
      : eta > 60
        ? { id: "eta", label: "Delivery ETA", status: "warn", detail: `ETA is long: ${eta} min.` }
        : { id: "eta", label: "Delivery ETA", status: "pass", detail: `About ${eta} min${opts.maxEta ? ` (limit ${opts.maxEta})` : ""}.` };
  checks.push(etaCheck);

  const fp = cartFingerprint(cart as any);
  const dup = await findDuplicateOrder(user._id, fp);
  if (dup) {
    checks.push({
      id: "duplicate",
      label: "Duplicate order",
      status: "warn",
      detail: `An identical order (${dup._id}) was placed less than ${config.duplicateWindowSeconds}s ago and is still active.`,
    });
  }

  const conf: any = await Confirmation.findOne({ userId: user._id, supersededAt: null })
    .sort({ expiresAt: -1 })
    .lean();
  let confCheck: SafetyCheck;
  if (!conf) {
    confCheck = { id: "confirmation", label: "Order confirmation", status: "pending", detail: "No preview yet. Nothing is ordered until you preview and confirm." };
  } else if (conf.usedAt) {
    confCheck = { id: "confirmation", label: "Order confirmation", status: "pending", detail: "The last confirmation was used. A new preview is needed for a new order." };
  } else if (new Date(conf.expiresAt).getTime() <= Date.now()) {
    confCheck = { id: "confirmation", label: "Order confirmation", status: "fail", detail: "The confirmation expired. Preview again." };
  } else if (conf.cartFingerprint !== fp) {
    confCheck = { id: "confirmation", label: "Order confirmation", status: "warn", detail: "The cart changed after the last preview. Preview again." };
  } else {
    confCheck = {
      id: "confirmation",
      label: "Order confirmation",
      status: "pass",
      detail: `Preview ready. Confirmation valid until ${new Date(conf.expiresAt).toLocaleTimeString("en-IN")}${conf.highValue ? ", needs a second acknowledgement" : ""}.`,
    };
  }
  checks.push(confCheck);

  return { ok: !checks.some((c) => c.status === "fail"), checks, rejected_items: rejected };
}
