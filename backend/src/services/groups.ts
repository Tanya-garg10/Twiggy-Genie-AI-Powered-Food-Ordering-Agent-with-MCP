import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { CITY_CENTERS, config } from "../config";
import { AppError } from "../lib/errors";
import { normalizeAllergens } from "../lib/text";
import { Dish, DIETS, Group, Restaurant } from "../models";
import { addToCart, MAX_LINE_QTY } from "./cart";
import { getMenu, publicRestaurant } from "./catalog";
import { dishViolation, effectiveBudget } from "./guardrails";

/**
 * Group ordering is a separate flow. Friends add items through a share link. Checkout only copies
 * the validated items into the OWNER's normal cart; the owner still previews and confirms through
 * the standard single-user flow, so no safety or confirmation step is bypassed.
 */
const MAX_PARTICIPANTS = 12;
const MAX_ITEMS = 60;
const GROUP_TTL_HOURS = 24;

const code = () => crypto.randomBytes(4).toString("hex").toUpperCase(); // 8 chars
const hashSecret = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function createGroup(owner: any, restaurantId?: string) {
  if (restaurantId) {
    const r: any = await Restaurant.findById(restaurantId).lean();
    if (!r) throw new AppError("RESTAURANT_NOT_FOUND", "Restaurant not found", 404);
    if (!r.is_open) throw new AppError("RESTAURANT_CLOSED", `${r.name} is closed`, 422);
    if (r.city !== owner.profile.city) throw new AppError("NOT_DELIVERABLE", `${r.name} does not deliver to ${owner.profile.city}`, 422);
  }
  const g: any = await Group.create({
    _id: code(),
    ownerId: owner._id,
    ownerName: owner.name,
    city: owner.profile.city,
    restaurantId: restaurantId ?? null,
    participants: [],
    items: [],
    expiresAt: new Date(Date.now() + GROUP_TTL_HOURS * 3600_000),
  });
  return String(g._id);
}

async function load(codeStr: string) {
  const g: any = await Group.findById(String(codeStr).toUpperCase());
  if (!g) throw new AppError("GROUP_NOT_FOUND", "Group not found or expired", 404);
  return g;
}

export async function joinGroup(codeStr: string, input: { name: string; diet: string; allergens?: string[] }) {
  const g = await load(codeStr);
  if (g.status !== "open") throw new AppError("GROUP_CLOSED", "This group order was already checked out", 409);
  if (g.participants.length >= MAX_PARTICIPANTS) throw new AppError("GROUP_FULL", "This group is full", 409);
  if (!DIETS.includes(input.diet as any)) throw new AppError("VALIDATION_ERROR", "Invalid diet", 400);
  const pid = crypto.randomBytes(4).toString("hex");
  const secret = crypto.randomBytes(16).toString("base64url");
  g.participants.push({
    pid,
    secretHash: hashSecret(secret),
    name: input.name.trim().slice(0, 40),
    diet: input.diet,
    allergens: normalizeAllergens(input.allergens ?? []),
  });
  await g.save();
  return { participant_id: pid, participant_secret: secret };
}

function authParticipant(g: any, header: string | undefined) {
  const [pid, secret] = String(header ?? "").split(".");
  const p = g.participants.find((x: any) => x.pid === pid);
  if (!p || !secret || p.secretHash !== hashSecret(secret)) throw new AppError("UNAUTHORIZED", "Join the group first", 401);
  return p;
}

/** A stand-in user object so existing catalog and guardrail code can validate for a participant. */
const pseudoUser = (g: any, p: any) => ({
  _id: null,
  profile: {
    diet: p.diet,
    allergens: p.allergens,
    city: g.city,
    budget: null,
    address: { text: `${g.city} city centre`, ...CITY_CENTERS[g.city] },
  },
});

export async function groupMenu(codeStr: string, header: string | undefined) {
  const g = await load(codeStr);
  const p = authParticipant(g, header);
  if (!g.restaurantId) throw new AppError("NO_RESTAURANT", "The host has not picked a restaurant yet", 409);
  return getMenu(pseudoUser(g, p), g.restaurantId);
}

export async function addGroupItem(
  codeStr: string,
  header: string | undefined,
  input: { dish_id: string; quantity: number }
) {
  const g = await load(codeStr);
  if (g.status !== "open") throw new AppError("GROUP_CLOSED", "This group order was already checked out", 409);
  const p = authParticipant(g, header);
  const dish: any = await Dish.findById(input.dish_id).lean();
  if (!dish) throw new AppError("DISH_NOT_FOUND", "Dish not found", 404);
  const rest: any = await Restaurant.findById(dish.restaurant_id).lean();
  const idx = g.items.findIndex((i: any) => i.dishId === input.dish_id && i.pid === p.pid);

  if (input.quantity <= 0) {
    if (idx >= 0) g.items.splice(idx, 1);
  } else {
    if (input.quantity > MAX_LINE_QTY) throw new AppError("QUANTITY_LIMIT", `Maximum ${MAX_LINE_QTY} per dish`, 422);
    if (!rest.is_open) throw new AppError("RESTAURANT_CLOSED", `${rest.name} is closed`, 422);
    if (rest.city !== g.city) throw new AppError("NOT_DELIVERABLE", `${rest.name} does not deliver to ${g.city}`, 422);
    if (g.restaurantId && g.restaurantId !== String(rest._id)) {
      throw new AppError("GROUP_RESTAURANT_MISMATCH", "This group orders from one restaurant", 409);
    }
    const v = dishViolation({ diet: p.diet, allergens: p.allergens, city: g.city }, dish);
    if (v) throw new AppError(v.code, v.message, 422, { dish_id: input.dish_id });
    if (idx < 0 && g.items.length >= MAX_ITEMS) throw new AppError("GROUP_FULL", "Too many items in this group", 409);
    if (!g.restaurantId) g.restaurantId = String(rest._id);
    if (idx >= 0) g.items[idx].quantity = input.quantity;
    else g.items.push({ dishId: input.dish_id, quantity: input.quantity, pid: p.pid, name: dish.name });
  }
  await g.save();
  return groupView(codeStr);
}

/** Public view: contributions per participant and the combined total. Allergens are never shown. */
export async function groupView(codeStr: string) {
  const g = await load(codeStr);
  const dishes: any[] = await Dish.find({ _id: { $in: g.items.map((i: any) => i.dishId) } }).lean();
  const price = new Map(dishes.map((d) => [String(d._id), d.price as number]));
  const rest: any = g.restaurantId ? await Restaurant.findById(g.restaurantId).lean() : null;
  const byPid = (pid: string) => g.items.filter((i: any) => i.pid === pid);
  const lineTotal = (i: any) => (price.get(i.dishId) ?? 0) * i.quantity;
  const owner = { profile: { address: { lat: CITY_CENTERS[g.city].lat, lng: CITY_CENTERS[g.city].lng } } };
  return {
    code: String(g._id),
    status: g.status,
    owner_name: g.ownerName,
    city: g.city,
    expires_at: new Date(g.expiresAt).toISOString(),
    restaurant: rest ? publicRestaurant(rest, owner) : null,
    participants: g.participants.map((p: any) => {
      const items = byPid(p.pid);
      return {
        participant_id: p.pid,
        name: p.name,
        diet: p.diet,
        items: items.map((i: any) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity, line_total: lineTotal(i) })),
        subtotal: items.reduce((s: number, i: any) => s + lineTotal(i), 0),
      };
    }),
    total: g.items.reduce((s: number, i: any) => s + lineTotal(i), 0),
    item_count: g.items.reduce((s: number, i: any) => s + i.quantity, 0),
  };
}

/**
 * Re-validates the combined order and copies it into the owner's cart. Items that fail the owner's own
 * rules (allergens, diet, budget, closed restaurant) are rejected with reasons. Does not place anything.
 */
export async function checkoutGroup(owner: any, codeStr: string) {
  const g = await load(codeStr);
  if (String(g.ownerId) !== String(owner._id)) throw new AppError("FORBIDDEN", "Only the host can check out", 403);
  if (!g.items.length) throw new AppError("GROUP_EMPTY", "Nobody has added anything yet", 422);
  const merged = new Map<string, number>();
  for (const i of g.items) merged.set(i.dishId, (merged.get(i.dishId) ?? 0) + i.quantity);
  const added: any[] = [];
  const rejected: any[] = [];
  let first = true;
  for (const [dish_id, quantity] of merged) {
    try {
      await addToCart(owner, { dish_id, quantity: Math.min(quantity, MAX_LINE_QTY), mode: "set", replace_cart: first });
      first = false;
      added.push({ dish_id, quantity });
    } catch (e: any) {
      rejected.push({ dish_id, code: e.code ?? "ERROR", reason: e.message });
    }
  }
  if (added.length) {
    g.status = "checked_out";
    await g.save();
  }
  return {
    added,
    rejected,
    budget: effectiveBudget(owner.profile),
    next: added.length ? "Items are in your cart. Preview and confirm the order as usual." : "Nothing could be added to your cart.",
  };
}

export const groupLink = (codeStr: string, origin?: string) => `${(origin ?? "").replace(/\/$/, "")}/group/${codeStr}`;
void config;
