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
  code: "ALLERGEN_VIOLATION" | "DIET_VIOLATION" | "ALLERGEN_DATA_MISSING";
  message: string;
}

/** Name keywords that imply an allergen even if metadata forgot to tag it (defence in depth). */
const NAME_HINTS: Record<string, RegExp> = {
  peanut: /peanut|groundnut|moongphali/i,
  tree_nut: /almond|cashew|walnut|pistachio|badam|kaju/i,
  shellfish: /prawn|shrimp|crab|lobster/i,
  egg: /\begg|omelette|omelet/i,
  soy: /\bsoy|tofu/i,
};

export function dishViolation(profile: ProfileLike, dish: DishLike): Violation | null {
  // Never assume "allergen-free" when allergen data is missing.
  if (profile.allergens.length && !Array.isArray(dish.allergens)) {
    return {
      code: "ALLERGEN_DATA_MISSING",
      message: `${dish.name} has no allergen data, so it cannot be confirmed safe for your allergies.`,
    };
  }
  const hinted = profile.allergens.filter((a) => NAME_HINTS[a]?.test(dish.name) && !(dish.allergens || []).includes(a));
  if (hinted.length) {
    return {
      code: "ALLERGEN_VIOLATION",
      message: `${dish.name} looks like it contains ${hinted.join(", ")} (from its name), which is on your allergen list.`,
    };
  }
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

