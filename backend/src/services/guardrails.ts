import { config } from "../config";
import { AppError } from "../lib/errors";

/**
 * Hard guardrails. Everything here runs in backend code and is applied by search, menu,
 * cart, preview and place, so an LLM (or a malicious restaurant description) cannot bypass it.
 */

export interface ProfileLike {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number | null;
}

export interface DishLike {
  _id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
}

export interface Violation {
  code: "ALLERGEN_VIOLATION" | "DIET_VIOLATION";
  message: string;
}

export function dishViolation(profile: ProfileLike, dish: DishLike): Violation | null {
  const hit = (dish.allergens || []).filter((a) => profile.allergens.includes(a));
  if (hit.length) {
    return {
      code: "ALLERGEN_VIOLATION",
      message: `${dish.name} contains ${hit.join(", ")}, which is on your allergen list.`,
    };
  }
  const t = dish.veg_type;
  let ok = true;
  switch (profile.diet) {
    case "veg":
      ok = t === "veg";
      break;
    case "egg":
      ok = t === "veg" || t === "egg";
      break;
    case "jain":
      ok = t === "veg" && dish.jain_friendly === true;
      break;
    default:
      ok = true;
  }
  if (!ok) {
    return { code: "DIET_VIOLATION", message: `${dish.name} does not match your ${profile.diet} diet.` };
  }
  return null;
}

export function assertDishAllowed(profile: ProfileLike, dish: DishLike) {
  const v = dishViolation(profile, dish);
  if (v) throw new AppError(v.code, v.message, 422, { dish_id: dish._id });
}

export function effectiveBudget(profile: ProfileLike, requestLimit?: number | null): number | null {
  const limits = [profile.budget, requestLimit].filter((x): x is number => typeof x === "number" && x > 0);
  return limits.length ? Math.min(...limits) : null;
}

export function assertWithinBudget(total: number, budget: number | null) {
  if (budget !== null && total > budget) {
    throw new AppError(
      "BUDGET_EXCEEDED",
      `Order total ₹${total} is above your budget of ₹${budget}. Reduce quantity or pick cheaper dishes.`,
      422,
      { total, budget }
    );
  }
}

export const isHighValue = (total: number) => total > config.highValueThreshold;
