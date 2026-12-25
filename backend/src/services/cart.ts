import { config } from "../config";
import { AppError } from "../lib/errors";
import { cartFingerprint } from "../lib/fingerprint";
import { etaMinutes, haversineKm } from "../lib/geo";
import { Cart, Dish, Restaurant } from "../models";
import { publicRestaurant } from "./catalog";
import { assertDishAllowed, assertWithinBudget, effectiveBudget } from "./guardrails";
import { evaluateSafety } from "./safeorder";

export { cartFingerprint };

export const MAX_LINE_QTY = 25;

async function loadCart(user: any) {
  let cart: any = await Cart.findOne({ userId: user._id });
  if (!cart) cart = await Cart.create({ userId: user._id, items: [] });
  return cart;
}

/** Re-reads dishes from the database so prices/allergens are never taken from client input. */
export async function hydrateCart(user: any, requestLimit?: number | null) {
  const cart: any = await Cart.findOne({ userId: user._id });
  const budget = effectiveBudget(user.profile, requestLimit);
  if (!cart || !cart.items.length) {
    return {
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      total: 0,
      eta_minutes: null,
      budget,
      budget_remaining: budget,
      _dishes: [] as any[],
      _restaurantDoc: null as any,
    };
  }
  const rest: any = await Restaurant.findById(cart.restaurantId).lean();
  const dishes: any[] = await Dish.find({ _id: { $in: cart.items.map((i: any) => i.dishId) } }).lean();
  const map = new Map(dishes.map((d) => [String(d._id), d]));
  const items = cart.items
    .map((i: any) => {
      const d = map.get(i.dishId);
      if (!d) return null;
      return {
        dish_id: i.dishId,
        name: d.name,
        quantity: i.quantity,
        unit_price: d.price,
        line_total: d.price * i.quantity,
        veg_type: d.veg_type,
        spice_level: d.spice_level,
        allergens: d.allergens,
        prep_minutes: d.prep_minutes,
      };
    })
    .filter(Boolean) as any[];
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const fee = items.length ? config.deliveryFee : 0;
  const total = subtotal + fee;
  const dist = haversineKm({ lat: rest.lat, lng: rest.lng }, user.profile.address);
  const prep = Math.max(...items.map((i) => i.prep_minutes));
  return {
    restaurant: publicRestaurant(rest, user),
    items: items.map(({ prep_minutes, allergens, ...rest }) => rest),
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    delivery_fee: fee,
    total,
    eta_minutes: etaMinutes(prep, dist),
    distance_km: Math.round(dist * 10) / 10,
    budget,
    budget_remaining: budget === null ? null : budget - total,
    _dishes: dishes,
    _restaurantDoc: rest,
  };
}

export type HydratedCart = Awaited<ReturnType<typeof hydrateCart>>;
export const publicCart = ({ _dishes, _restaurantDoc, ...c }: HydratedCart) => c;

/** Cart as shown to clients: totals plus the SafeOrder validation report. */
export async function cartWithSafety(user: any) {
  const h = await hydrateCart(user);
  return { ...publicCart(h), safety: await evaluateSafety(user, h as any) };
}

export async function viewCart(user: any) {
  return cartWithSafety(user);
}

export interface AddInput {
  dish_id: string;
  quantity: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
}

export async function addToCart(user: any, input: AddInput) {
  const mode = input.mode ?? "add";
  const dish: any = await Dish.findById(input.dish_id).lean();
  if (!dish) throw new AppError("DISH_NOT_FOUND", `Dish ${input.dish_id} not found`, 404);
  const rest: any = await Restaurant.findById(dish.restaurant_id).lean();
  if (!rest) throw new AppError("RESTAURANT_NOT_FOUND", "Restaurant not found", 404);

  const cart = await loadCart(user);
  const existing = cart.items.find((i: any) => i.dishId === input.dish_id);
  const newQty = mode === "set" ? input.quantity : (existing?.quantity ?? 0) + input.quantity;

  // Removing is always allowed, even for closed restaurants or unsafe dishes.
  if (newQty <= 0) {
    cart.items = cart.items.filter((i: any) => i.dishId !== input.dish_id);
    if (!cart.items.length) cart.restaurantId = null;
    await cart.save();
    return cartWithSafety(user);
  }
  if (newQty > MAX_LINE_QTY) {
    throw new AppError("QUANTITY_LIMIT", `Maximum ${MAX_LINE_QTY} of one dish per order`, 422);
  }
  if (!rest.is_open) {
    throw new AppError("RESTAURANT_CLOSED", `${rest.name} is currently closed and cannot take orders`, 422, {
      restaurant_id: String(rest._id),
    });
  }
  if (rest.city !== user.profile.city) {
    throw new AppError(
      "NOT_DELIVERABLE",
      `${rest.name} is in ${rest.city}; your delivery city is ${user.profile.city}`,
      422
    );
  }
  assertDishAllowed(user.profile, dish);

  if (cart.restaurantId && cart.restaurantId !== String(rest._id)) {
    if (!input.replace_cart) {
      throw new AppError(
        "CART_RESTAURANT_MISMATCH",
        "Your cart has items from another restaurant. Set replace_cart=true to start a new cart.",
        409
      );
    }
    cart.items = [];
  }
  cart.restaurantId = String(rest._id);
  const idx = cart.items.findIndex((i: any) => i.dishId === input.dish_id);
  if (idx >= 0) cart.items[idx].quantity = newQty;
  else cart.items.push({ dishId: input.dish_id, quantity: newQty });

  // Budget check on the prospective cart.
  const prospective = await priceOf(cart.items);
  assertWithinBudget(prospective + config.deliveryFee, effectiveBudget(user.profile));
  await cart.save();
  return cartWithSafety(user);
}

async function priceOf(items: { dishId: string; quantity: number }[]) {
  const dishes: any[] = await Dish.find({ _id: { $in: items.map((i) => i.dishId) } }).lean();
  const map = new Map(dishes.map((d) => [String(d._id), d.price as number]));
  return items.reduce((s, i) => s + (map.get(i.dishId) ?? 0) * i.quantity, 0);
}

export async function clearCart(user: any) {
  await Cart.updateOne({ userId: user._id }, { $set: { items: [], restaurantId: null } });
}


