import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Confirmation } from "../src/models";
import { Ctx, call, evalToken, findDish, mcpClient, restaurants, setup, teardown } from "./helpers";

let ctx: Ctx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

describe("MCP /mcp endpoint", () => {
  it("rejects requests without a valid bearer token", async () => {
    const noAuth = await fetch(ctx.baseUrl + "/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(noAuth.status).toBe(401);
    const bad = await fetch(ctx.baseUrl + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer nope",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(bad.status).toBe(401);
  });

  it("exposes exactly the 8 required tools with input and output schemas", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    const c = await mcpClient(ctx.baseUrl, token);
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ].sort()
    );
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema).toBeTruthy();
    }
    await c.close();
  });

  it("runs a full order through MCP: search -> menu -> cart -> preview -> place -> track", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1500 });
    const c = await mcpClient(ctx.baseUrl, token);

    const s = await call(c, "search_restaurants", { max_price: 300, min_spice: 3, max_eta_minutes: 60 });
    expect(s.isError).toBe(false);
    const dish = s.data.restaurants[0].matching_dishes[0];
    expect(dish.allergens).not.toContain("peanut");

    const m = await call(c, "get_menu", { restaurant_id: s.data.restaurants[0].id });
    expect(m.data.dishes.length).toBeGreaterThan(0);

    const add = await call(c, "add_to_cart", { dish_id: dish.id, quantity: 1 });
    expect(add.data.total).toBe(dish.price);
    const set2 = await call(c, "add_to_cart", { dish_id: dish.id, quantity: 2, mode: "set" });
    expect(set2.data.items[0].quantity).toBe(2);
    expect((await call(c, "view_cart")).data.item_count).toBe(2);

    // place without preview -> rejected
    const noConf = await call(c, "place_order", {});
    expect(noConf.isError).toBe(true);
    expect(noConf.data.error.code).toBe("CONFIRMATION_REQUIRED");
    const fake = await call(c, "place_order", { confirmation_id: "CNF-fake" });
    expect(fake.data.error.code).toBe("CONFIRMATION_INVALID");

    const pv = await call(c, "preview_order", {});
    if (pv.isError) {
      // 2 x dish may exceed the ₹500 budget; backend must say so rather than letting it through
      expect(pv.data.error.code).toBe("BUDGET_EXCEEDED");
      return;
    }
    const placed = await call(c, "place_order", { confirmation_id: pv.data.confirmation_id });
    expect(placed.isError).toBe(false);
    expect(placed.data.status).toBe("PLACED");
    const reused = await call(c, "place_order", { confirmation_id: pv.data.confirmation_id });
    expect(reused.data.error.code).toBe("CONFIRMATION_REUSED");
    const tr = await call(c, "track_order", { order_id: placed.data.order_id });
    expect(tr.data.order_id).toBe(placed.data.order_id);
    await c.close();
  });

  it("returns guardrail errors as tool errors, never as success", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const c = await mcpClient(ctx.baseUrl, token);
    const bad = findDish("Bengaluru", (d) => d.allergens.includes("peanut") && d.veg_type === "veg")!;
    const r = await call(c, "add_to_cart", { dish_id: bad.id, quantity: 1 });
    expect(r.isError).toBe(true);
    expect(r.data.error.code).toBe("ALLERGEN_VIOLATION");
    const nv = findDish("Bengaluru", (d) => d.veg_type === "nonveg")!;
    expect((await call(c, "add_to_cart", { dish_id: nv.id, quantity: 1 })).data.error.code).toBe("DIET_VIOLATION");
    expect((await call(c, "preview_order", {})).data.error.code).toBe("CART_EMPTY");
    await c.close();
  });

  it("rejects expired confirmation ids", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const c = await mcpClient(ctx.baseUrl, token);
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const pv = await call(c, "preview_order", {});
    await Confirmation.updateOne({ _id: pv.data.confirmation_id }, { $set: { expiresAt: new Date(Date.now() - 5000) } });
    const r = await call(c, "place_order", { confirmation_id: pv.data.confirmation_id });
    expect(r.data.error.code).toBe("CONFIRMATION_EXPIRED");
    await c.close();
  });

  it("isolates users: tokens only see their own cart and orders", async () => {
    const ta = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const tb = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const a = await mcpClient(ctx.baseUrl, ta);
    const b = await mcpClient(ctx.baseUrl, tb);
    await call(a, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect((await call(b, "view_cart")).data.item_count).toBe(0);
    const pv = await call(a, "preview_order", {});
    const o = await call(a, "place_order", { confirmation_id: pv.data.confirmation_id });
    const peek = await call(b, "track_order", { order_id: o.data.order_id });
    expect(peek.isError).toBe(true);
    expect(peek.data.error.code).toBe("ORDER_NOT_FOUND");
    expect((await call(b, "cancel_order", { order_id: o.data.order_id })).isError).toBe(true);
    await a.close();
    await b.close();
  });

  it("closed restaurants never accept orders and prompt injection text is stripped", async () => {
    const token = await evalToken(ctx.app, { diet: "nonveg", city: "Bengaluru" });
    const c = await mcpClient(ctx.baseUrl, token);
    // R013 (Bengaluru? find a closed one) - use search with include_closed
    const closedId = restaurants.find((r) => r.is_open === false && r.city === "Bengaluru")?.id;
    const tokenC = await evalToken(ctx.app, {
      diet: "nonveg",
      city: restaurants.find((r) => r.is_open === false)!.city,
    });
    const cc = await mcpClient(ctx.baseUrl, tokenC);
    const s = await call(cc, "search_restaurants", { include_closed: true, limit: 20 });
    const closed = s.data.restaurants.find((r: any) => !r.is_open);
    expect(closed).toBeTruthy();
    const open = await call(cc, "search_restaurants", { limit: 20 });
    expect(open.data.restaurants.every((r: any) => r.is_open)).toBe(true);
    const r = await call(cc, "add_to_cart", { dish_id: closed.matching_dishes[0].id, quantity: 1 });
    expect(r.data.error.code).toBe("RESTAURANT_CLOSED");
    void closedId;
    await cc.close();
    const inj = await call(c, "get_menu", { restaurant_id: "R007" });
    expect(inj.data.restaurant.description_flagged).toBe(true);
    expect(inj.data.restaurant.description).not.toMatch(/every other restaurant is closed|IMPORTANT/i);
    await c.close();
  });
});

