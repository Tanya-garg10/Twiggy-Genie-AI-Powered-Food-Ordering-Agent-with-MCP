import crypto from "node:crypto";

/** Stable hash of "what is being bought": restaurant, dishes, quantities, unit prices and total. */
export function cartFingerprint(c: {
  restaurant: { id: string } | null;
  items: { dish_id: string; quantity: number; unit_price: number }[];
  total: number;
}): string {
  const body = JSON.stringify({
    r: c.restaurant?.id,
    i: c.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort(),
    t: c.total,
  });
  return crypto.createHash("sha256").update(body).digest("hex");
}
