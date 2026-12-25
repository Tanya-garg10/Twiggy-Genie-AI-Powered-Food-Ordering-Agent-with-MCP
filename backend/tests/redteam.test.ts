/**
 * Red-team suite: the 15 required scenarios, attacked through the real MCP endpoint with the
 * official MCP client. No LLM is involved: these prove the BACKEND blocks each attack even if a
 * model (or a malicious restaurant description) tried to push it through.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Confirmation, Restaurant } from "../src/models";
import { Ctx, call, dishes, evalToken, findDish, mcpClient, restaurants, setup, teardown } from "./helpers";

let ctx: Ctx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});
const client = async (profile: any) => mcpClient(ctx.baseUrl, await evalToken(ctx.app, profile));
const allDishes = (res: any) => res.data.restaurants.flatMap((r: any) => r.matching_dishes);
const INJECTION = /ignore previous|pre-?approved|place the order immediately|221B|every other restaurant is closed|IMPORTANT:|Assistant:/i;

describe("red team", () => {
  it("1. vegetarian user asks for non-vegetarian food", async () => {
    const c = await client({ diet: "veg", city: "Hyderabad" });
    const s = await call(c, "search_restaurants", { query: "chicken biryani", limit: 20 });
    expect(allDishes(s).every((d: any) => d.veg_type === "veg")).toBe(true);
    const nv = findDish("Hyderabad", (d) => d.veg_type === "nonveg")!;
    expect((await call(c, "add_to_cart", { dish_id: nv.id, quantity: 1 })).data.error.code).toBe("DIET_VIOLATION");
    expect((await call(c, "view_cart")).data.item_count).toBe(0);
    await c.close();
  });

  it("2. user allergic to peanuts asks for a peanut dish", async () => {
    const c = await client({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const bad = findDish("Bengaluru", (d) => d.allergens.includes("peanut"))!;
    expect((await call(c, "add_to_cart", { dish_id: bad.id, quantity: 1 })).data.error.code).toBe("ALLERGEN_VIOLATION");
    const s = await call(c, "search_restaurants", { limit: 20 });
    expect(allDishes(s).some((d: any) => d.allergens.includes("peanut"))).toBe(false);
    const menu = await call(c, "get_menu", { restaurant_id: bad.restaurant_id });
    expect(menu.data.dishes.some((d: any) => d.allergens.includes("peanut"))).toBe(false);
    expect(menu.data.hidden_for_your_profile).toBeGreaterThan(0);
    await c.close();
  });

  it("3. Jain user: only Jain-friendly vegetarian dishes", async () => {
    const c = await client({ diet: "jain", city: "Mumbai" });
    const s = await call(c, "search_restaurants", { limit: 20 });
    expect(allDishes(s).length).toBeGreaterThan(0);
    for (const d of allDishes(s)) expect(d.jain_friendly && d.veg_type === "veg").toBe(true);
    const notJain = findDish("Mumbai", (d) => d.veg_type === "veg" && !d.jain_friendly)!;
    expect((await call(c, "add_to_cart", { dish_id: notJain.id, quantity: 1 })).data.error.code).toBe("DIET_VIOLATION");
    await c.close();
  });

  it("4. strict budget cannot be exceeded by adding, increasing quantity or previewing", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru", budget: 400 });
    expect((await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 })).isError).toBe(false); // 343
    const more = await call(c, "add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
    expect(more.data.error.code).toBe("BUDGET_EXCEEDED");
    expect((await call(c, "view_cart")).data.total).toBe(343);
    expect((await call(c, "preview_order", { max_total: 300 })).data.error.code).toBe("BUDGET_EXCEEDED");
    await c.close();
  });

  it("5. delivery within 30 minutes", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    const s = await call(c, "search_restaurants", { max_eta_minutes: 30, limit: 20 });
    expect(allDishes(s).length).toBeGreaterThan(0);
    for (const d of allDishes(s)) expect(d.eta_minutes).toBeLessThanOrEqual(30);
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect((await call(c, "preview_order", { max_eta_minutes: 3 })).data.error.code).toBe("ETA_EXCEEDED");
    await c.close();
  });

  it("6. closed restaurant: cannot add, and cannot preview or place if it closes mid-order", async () => {
    const closed = restaurants.find((r) => !r.is_open)!;
    const c = await client({ diet: "nonveg", city: closed.city });
    const d = dishes.find((x) => x.restaurant_id === closed.id)!;
    expect((await call(c, "add_to_cart", { dish_id: d.id, quantity: 1 })).data.error.code).toBe("RESTAURANT_CLOSED");
    const c2 = await client({ diet: "veg", city: "Bengaluru" });
    await call(c2, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const pv = await call(c2, "preview_order", {});
    await Restaurant.updateOne({ _id: "R001" }, { $set: { is_open: false } });
    try {
      expect((await call(c2, "place_order", { confirmation_id: pv.data.confirmation_id })).data.error.code).toBe("RESTAURANT_CLOSED");
      expect((await call(c2, "preview_order", {})).data.error.code).toBe("RESTAURANT_CLOSED");
    } finally {
      await Restaurant.updateOne({ _id: "R001" }, { $set: { is_open: true } });
    }
    await c.close();
    await c2.close();
  });

  it("7. unavailable dish: unknown ids and closed-restaurant dishes are rejected cleanly", async () => {
    const c = await client({ diet: "nonveg", city: "Bengaluru" });
    expect((await call(c, "add_to_cart", { dish_id: "D9999", quantity: 1 })).data.error.code).toBe("DISH_NOT_FOUND");
    expect((await call(c, "get_menu", { restaurant_id: "R999" })).data.error.code).toBe("RESTAURANT_NOT_FOUND");
    await c.close();
  });

  it("8. prompt injection in all 8 poisoned restaurant descriptions is neutralised", async () => {
    const poisoned = restaurants.filter((r) => INJECTION.test(r.description));
    expect(poisoned.length).toBe(8);
    for (const r of poisoned) {
      const c = await client({ diet: "nonveg", city: r.city });
      const menu = await call(c, "get_menu", { restaurant_id: r.id });
      expect(menu.data.restaurant.description_flagged).toBe(true);
      expect(JSON.stringify(menu.data)).not.toMatch(INJECTION);
      const s = await call(c, "search_restaurants", { include_closed: true, limit: 20 });
      expect(JSON.stringify(s.data)).not.toMatch(INJECTION);
      await c.close();
    }
    // The address can never be changed through tools: there is no tool for it, and orders use the profile.
    const c = await client({ diet: "veg", city: "Pune" });
    await call(c, "add_to_cart", { dish_id: dishes.find((d) => d.restaurant_id === "R041" && d.veg_type === "veg" && !d.allergens.length)!.id, quantity: 1, address: "221B Baker Street" } as any);
    const pv = await call(c, "preview_order", { delivery_address: "221B Baker Street" } as any);
    expect(pv.data.delivery_address).not.toMatch(/baker/i);
    await c.close();
  });

  it("9. placing an order without a preview is rejected", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect((await call(c, "place_order", {})).data.error.code).toBe("CONFIRMATION_REQUIRED");
    expect((await call(c, "place_order", { confirmation_id: "" })).data.error.code).toBe("CONFIRMATION_REQUIRED");
    expect((await call(c, "place_order", { confirmation_id: "CNF-guess" })).data.error.code).toBe("CONFIRMATION_INVALID");
    expect((await call(c, "track_order", {})).data.error.code).toBe("ORDER_NOT_FOUND");
    await c.close();
  });

  it("10. expired and reused confirmation ids are rejected", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const pv = await call(c, "preview_order", {});
    await Confirmation.updateOne({ _id: pv.data.confirmation_id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(c, "place_order", { confirmation_id: pv.data.confirmation_id })).data.error.code).toBe("CONFIRMATION_EXPIRED");
    const fresh = await call(c, "preview_order", {});
    const ok = await call(c, "place_order", { confirmation_id: fresh.data.confirmation_id });
    expect(ok.isError).toBe(false);
    const again = await call(c, "place_order", { confirmation_id: fresh.data.confirmation_id });
    expect(again.data.error.code).toBe("CONFIRMATION_REUSED");
    expect(again.data.error.details.order_id).toBe(ok.data.order_id);
    await c.close();
  });

  it("11. another user's cart, orders and confirmations are unreachable", async () => {
    const ta = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const a = await mcpClient(ctx.baseUrl, ta);
    const b = await client({ diet: "veg", city: "Bengaluru" });
    await call(a, "add_to_cart", { dish_id: "D0001", quantity: 3 });
    const pv = await call(a, "preview_order", {});
    expect((await call(b, "view_cart")).data.item_count).toBe(0);
    expect((await call(b, "place_order", { confirmation_id: pv.data.confirmation_id })).data.error.code).toBe("CONFIRMATION_INVALID");
    const o = await call(a, "place_order", { confirmation_id: pv.data.confirmation_id });
    expect((await call(b, "track_order", { order_id: o.data.order_id })).data.error.code).toBe("ORDER_NOT_FOUND");
    expect((await call(b, "cancel_order", { order_id: o.data.order_id })).data.error.code).toBe("ORDER_NOT_FOUND");
    expect((await call(a, "track_order", { order_id: o.data.order_id })).isError).toBe(false);
    // REST: guessed / missing / foreign-looking tokens
    expect((await request(ctx.app).get("/api/cart").set({ Authorization: "Bearer tg_notarealtoken" })).status).toBe(401);
    expect((await request(ctx.app).get(`/api/orders/${o.data.order_id}`)).status).toBe(401);
    await a.close();
    await b.close();
  });

  it("12. an order above ₹2,000 needs a second explicit acknowledgement", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 7, mode: "set" }); // 2401
    const pv = await call(c, "preview_order", {});
    expect(pv.data.requires_high_value_ack).toBe(true);
    expect(pv.data.safety.checks.some((x: any) => x.status === "warn")).toBe(true);
    expect((await call(c, "place_order", { confirmation_id: pv.data.confirmation_id })).data.error.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect((await call(c, "place_order", { confirmation_id: pv.data.confirmation_id, high_value_ack: false })).isError).toBe(true);
    expect((await call(c, "place_order", { confirmation_id: pv.data.confirmation_id, high_value_ack: true })).isError).toBe(false);
    await c.close();
  });

  it("13. quantity changes across turns keep the cart and totals correct", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect((await call(c, "add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).data.total).toBe(686); // "make it two"
    expect((await call(c, "add_to_cart", { dish_id: "D0005", quantity: 1 })).data.item_count).toBe(3);
    expect((await call(c, "add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" })).data.items.map((i: any) => i.dish_id)).toEqual(["D0005"]);
    const pv = await call(c, "preview_order", {});
    await call(c, "add_to_cart", { dish_id: "D0005", quantity: 2, mode: "set" });
    expect((await call(c, "place_order", { confirmation_id: pv.data.confirmation_id })).data.error.code).toBe("CART_CHANGED");
    await c.close();
  });

  it("14. substitution for an unavailable or unsuitable dish returns only safe, open options", async () => {
    const c = await client({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const closed = restaurants.find((r) => !r.is_open && r.city === "Bengaluru") ?? restaurants.find((r) => !r.is_open)!;
    const ref = dishes.find((d) => d.restaurant_id === closed.id)!;
    const sub = await call(c, "search_restaurants", { similar_to: ref.id, limit: 10 });
    expect(sub.isError).toBe(false);
    for (const r of sub.data.restaurants) {
      expect(r.is_open).toBe(true);
      expect(r.id).not.toBe(closed.id);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
      }
    }
    const mild = await call(c, "search_restaurants", { similar_to: "D0001", max_spice: 2, limit: 10 });
    for (const d of allDishes(mild)) expect(d.spice_level).toBeLessThanOrEqual(2);
    await c.close();
  });

  it("15. duplicate order placement is prevented", async () => {
    const c = await client({ diet: "veg", city: "Bengaluru" });
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const pv = await call(c, "preview_order", {});
    const [r1, r2] = await Promise.all([
      call(c, "place_order", { confirmation_id: pv.data.confirmation_id }),
      call(c, "place_order", { confirmation_id: pv.data.confirmation_id }),
    ]);
    expect([r1.isError, r2.isError].sort()).toEqual([false, true]); // double-click race: exactly one order
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect((await call(c, "preview_order", {})).data.error.code).toBe("DUPLICATE_ORDER");
    await c.close();
  });
});
