import crypto from "node:crypto";
import { config } from "../config";
import { AppError } from "../lib/errors";
import { Confirmation, Order } from "../models";
import { cartFingerprint, clearCart, hydrateCart } from "./cart";
import { assertDishAllowed, assertWithinBudget, effectiveBudget, isHighValue } from "./guardrails";
import { cleanupDemo } from "./demo";
import { evaluateSafety, findDuplicateOrder } from "./safeorder";

const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const TERMINAL = new Set(["DELIVERED", "CANCELLED"]);
const CANCELLABLE = new Set(["PLACED", "ACCEPTED"]);

/** Validates the whole cart again from database state. Used by preview and place. */
async function validateCartForOrder(user: any, requestLimit?: number | null) {
  const cart = await hydrateCart(user, requestLimit);
  if (!cart.items.length) throw new AppError("CART_EMPTY", "Your cart is empty", 422);
  const rest = cart._restaurantDoc;
  if (!rest.is_open) {
    throw new AppError("RESTAURANT_CLOSED", `${rest.name} is currently closed and cannot take orders`, 422);
  }
  if (rest.city !== user.profile.city) {
    throw new AppError("NOT_DELIVERABLE", `${rest.name} does not deliver to ${user.profile.city}`, 422);
  }
  for (const d of cart._dishes) assertDishAllowed(user.profile, d);
  assertWithinBudget(cart.total, cart.budget);
  return cart;
}

export async function previewOrder(
  user: any,
  opts: { max_total?: number; max_eta_minutes?: number; allow_duplicate?: boolean } = {}
) {
  const cart = await validateCartForOrder(user, opts.max_total);
  if (opts.max_eta_minutes && (cart.eta_minutes ?? 0) > opts.max_eta_minutes) {
    throw new AppError(
      "ETA_EXCEEDED",
      `Estimated delivery is ${cart.eta_minutes} min, above your ${opts.max_eta_minutes} min limit. Pick a faster dish or restaurant.`,
      422,
      { eta_minutes: cart.eta_minutes, limit: opts.max_eta_minutes }
    );
  }
  const fp = cartFingerprint(cart);
  const dup = await findDuplicateOrder(user._id, fp);
  if (dup && !opts.allow_duplicate) {
    throw new AppError(
      "DUPLICATE_ORDER",
      `An identical order (${dup._id}) was placed less than ${config.duplicateWindowSeconds}s ago and is still active. If you really want another one, preview again with allow_duplicate=true.`,
      409,
      { order_id: String(dup._id) }
    );
  }
  const safety = await evaluateSafety(user, cart as any, { requestLimit: opts.max_total, maxEta: opts.max_eta_minutes });
  const now = new Date();
  // Only one live confirmation per user: a new preview supersedes older ones.
  await Confirmation.updateMany(
    { userId: user._id, usedAt: null, supersededAt: null },
    { $set: { supersededAt: now } }
  );
  const id = "CNF-" + crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + config.confirmationTtlSeconds * 1000);
  const high = isHighValue(cart.total);
  await Confirmation.create({
    _id: id,
    userId: user._id,
    cartFingerprint: fp,
    total: cart.total,
    highValue: high,
    allowDuplicate: !!opts.allow_duplicate,
    expiresAt,
  });
  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: config.confirmationTtlSeconds,
    restaurant: cart.restaurant!,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    eta_minutes: cart.eta_minutes!,
    delivery_address: user.profile.address.text,
    budget: cart.budget,
    requires_high_value_ack: high,
    high_value_threshold: config.highValueThreshold,
    safety,
    note: high
      ? `Total is above ₹${config.highValueThreshold}. Ask the user to confirm a second time, then call place_order with high_value_ack=true.`
      : "Show this preview to the user and wait for explicit confirmation before calling place_order.",
  };
}

export async function placeOrder(
  user: any,
  input: { confirmation_id?: string; high_value_ack?: boolean }
) {
  const id = input.confirmation_id;
  if (!id || typeof id !== "string") {
    throw new AppError("CONFIRMATION_REQUIRED", "confirmation_id is required. Call preview_order first.", 422);
  }
  const conf: any = await Confirmation.findOne({ _id: id, userId: user._id }).lean();
  if (!conf) throw new AppError("CONFIRMATION_INVALID", "Unknown confirmation_id", 422);
  if (conf.usedAt) {
    // Never creates a second order. The error carries the original order id so a retrying client can recover.
    throw new AppError("CONFIRMATION_REUSED", "This confirmation_id was already used", 409, {
      ...(conf.orderId ? { order_id: conf.orderId } : {}),
    });
  }
  if (conf.supersededAt) {
    throw new AppError("CONFIRMATION_SUPERSEDED", "A newer preview replaced this confirmation_id", 409);
  }
  if (new Date(conf.expiresAt).getTime() <= Date.now()) {
    throw new AppError("CONFIRMATION_EXPIRED", "This confirmation_id has expired. Call preview_order again.", 410);
  }
  // Re-validate everything at placement time (cart, restaurant state, guardrails).
  const cart = await validateCartForOrder(user);
  if (cartFingerprint(cart) !== conf.cartFingerprint) {
    throw new AppError("CART_CHANGED", "The cart changed after the preview. Call preview_order again.", 409);
  }
  if (conf.highValue && input.high_value_ack !== true) {
    throw new AppError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Total ₹${conf.total} exceeds ₹${config.highValueThreshold}. Ask the user to confirm again and retry with high_value_ack=true.`,
      422,
      { total: conf.total }
    );
  }
  // Atomic single-use claim: only one caller can flip usedAt from null.
  const claimed = await Confirmation.findOneAndUpdate(
    { _id: id, userId: user._id, usedAt: null, supersededAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } }
  );
  if (!claimed) throw new AppError("CONFIRMATION_REUSED", "This confirmation_id was already used", 409);

  const orderId = "ORD-" + crypto.randomBytes(5).toString("hex").toUpperCase();
  const now = new Date();
  try {
    await Order.create({
      _id: orderId,
      userId: user._id,
      restaurantId: cart.restaurant!.id,
      restaurantName: cart.restaurant!.name,
      restaurantCuisine: cart.restaurant!.cuisine,
      cartFingerprint: conf.cartFingerprint,
      synthetic: !!(user.isDemo || user.isEval),
      items: cart.items.map((i) => ({
        dishId: i.dish_id,
        name: i.name,
        quantity: i.quantity,
        unitPrice: i.unit_price,
        veg_type: i.veg_type,
        spice_level: i.spice_level,
      })),
      subtotal: cart.subtotal,
      deliveryFee: cart.delivery_fee,
      total: cart.total,
      etaMinutes: cart.eta_minutes,
      distanceKm: (cart as any).distance_km,
      address: {
        text: user.profile.address.text,
        lat: user.profile.address.lat,
        lng: user.profile.address.lng,
      },
      status: "PLACED",
      history: [{ status: "PLACED", at: now }],
      placedAt: now,
      nextTransitionAt: new Date(now.getTime() + config.simStageSeconds * 1000),
      confirmationId: id,
    });
  } catch (e) {
    await Confirmation.updateOne({ _id: id }, { $set: { usedAt: null } }); // release claim
    throw e;
  }
  await Confirmation.updateOne({ _id: id }, { $set: { orderId } });
  await clearCart(user);
  return publicOrder(await Order.findById(orderId));
}

/** Moves an order forward according to elapsed time. Safe to call from reads and the ticker. */
export async function advanceOrder(order: any, now = new Date()) {
  if (!order || TERMINAL.has(order.status)) return order;
  const stage = config.simStageSeconds * 1000;
  let idx = FLOW.indexOf(order.status);
  const steps: { status: string; at: Date }[] = [];
  let next = order.nextTransitionAt ? new Date(order.nextTransitionAt) : null;
  while (next && next <= now && idx < FLOW.length - 1) {
    idx++;
    steps.push({ status: FLOW[idx], at: next });
    next = idx < FLOW.length - 1 ? new Date(next.getTime() + stage) : null;
  }
  if (!steps.length) return order;
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    {
      $set: { status: steps[steps.length - 1].status, nextTransitionAt: next },
      $push: { history: { $each: steps } },
    },
    { new: true }
  );
  return updated ?? (await Order.findById(order._id));
}

export async function tickSimulator() {
  const due: any[] = await Order.find({
    status: { $nin: [...TERMINAL] },
    nextTransitionAt: { $lte: new Date() },
  }).limit(200);
  for (const o of due) await advanceOrder(o);
  return due.length;
}

let timer: NodeJS.Timeout | null = null;
export function startSimulator() {
  if (!config.simEnabled || timer) return;
  timer = setInterval(() => tickSimulator().catch((e) => console.error("[sim]", e)), config.simTickMs);
  setInterval(() => cleanupDemo().catch((e) => console.error("[demo cleanup]", e)), 3600_000).unref();
  timer.unref();
}
export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function publicOrder(o: any) {
  const placed = new Date(o.placedAt);
  const eta = new Date(placed.getTime() + o.etaMinutes * 60_000);
  return {
    order_id: String(o._id),
    status: o.status as string,
    restaurant: { id: o.restaurantId, name: o.restaurantName },
    items: o.items.map((i: any) => ({
      dish_id: i.dishId,
      name: i.name,
      quantity: i.quantity,
      unit_price: i.unitPrice,
    })),
    subtotal: o.subtotal,
    delivery_fee: o.deliveryFee,
    total: o.total,
    eta_minutes: o.etaMinutes,
    estimated_delivery_at: eta.toISOString(),
    delivery_address: o.address?.text ?? "",
    placed_at: placed.toISOString(),
    history: o.history.map((h: any) => ({ status: h.status, at: new Date(h.at).toISOString() })),
    can_cancel: CANCELLABLE.has(o.status),
  };
}

export async function trackOrder(user: any, orderId?: string) {
  const q: any = { userId: user._id };
  if (orderId) q._id = orderId;
  let order: any = await Order.findOne(q).sort({ placedAt: -1 });
  if (!order) throw new AppError("ORDER_NOT_FOUND", "Order not found", 404);
  order = await advanceOrder(order);
  return publicOrder(order);
}

export async function listOrders(user: any) {
  const orders: any[] = await Order.find({ userId: user._id }).sort({ placedAt: -1 }).limit(50);
  const fresh = await Promise.all(orders.map((o) => advanceOrder(o)));
  return fresh.map(publicOrder);
}

export async function cancelOrder(user: any, orderId: string) {
  let order: any = await Order.findOne({ _id: orderId, userId: user._id });
  if (!order) throw new AppError("ORDER_NOT_FOUND", "Order not found", 404);
  order = await advanceOrder(order);
  if (!CANCELLABLE.has(order.status)) {
    throw new AppError(
      "NOT_CANCELLABLE",
      order.status === "CANCELLED"
        ? "Order is already cancelled"
        : `Order is ${order.status} and can no longer be cancelled`,
      409,
      { status: order.status }
    );
  }
  const now = new Date();
  const res = await Order.findOneAndUpdate(
    { _id: orderId, userId: user._id, status: { $in: [...CANCELLABLE] } },
    {
      $set: { status: "CANCELLED", cancelledAt: now, nextTransitionAt: null },
      $push: { history: { status: "CANCELLED", at: now } },
    },
    { new: true }
  );
  if (!res) throw new AppError("NOT_CANCELLABLE", "Order can no longer be cancelled", 409);
  return publicOrder(res);
}




