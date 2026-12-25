import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Confirmation, Dish, Restaurant } from "../src/models";
import { advanceOrder } from "../src/services/orders";
import { Order } from "../src/models";
import { Ctx, dishes, evalToken, findDish, restaurants, setup, teardown } from "./helpers";

let ctx: Ctx;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

describe("dataset import", () => {
  it("imports 120 restaurants and 3000 dishes with original ids", async () => {
    expect(await Restaurant.countDocuments()).toBe(120);
    expect(await Dish.countDocuments()).toBe(3000);
    expect(await Restaurant.findById("R001")).toBeTruthy();
    expect(await Dish.findById("D0001")).toBeTruthy();
  });
});

describe("POST /api/eval/token", () => {
  it("returns a token for a fresh user with the supplied profile", async () => {
    const res = await request(ctx.app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe("string");
    const me = await request(ctx.app).get("/api/me").set(auth(res.body.token));
    expect(me.body.user.profile).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  });
  it("creates a distinct user and an empty cart each time", async () => {
    const a = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    const b = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    expect(a).not.toBe(b);
    await request(ctx.app).post("/api/cart/items").set(auth(a)).send({ dish_id: "D0001", quantity: 1 }).expect(200);
    const cartB = await request(ctx.app).get("/api/cart").set(auth(b));
    expect(cartB.body.items).toHaveLength(0);
  });
  it("accepts the documented diet and city spellings", async () => {
    for (const body of [
      { diet: "eggetarian", allergens: [], city: "Bengaluru", budget: 500 },
      { diet: "nonveg", allergens: ["Shellfish"], city: "bangalore", budget: "800" },
      { diet: "jain", city: "Pune" },
    ]) {
      const res = await request(ctx.app).post("/api/eval/token").send(body);
      expect(res.status).toBe(200);
    }
    const t = await evalToken(ctx.app, { diet: "eggetarian", city: "Bengaluru", budget: 500 });
    const me = await request(ctx.app).get("/api/me").set(auth(t));
    expect(me.body.user.profile.diet).toBe("egg");
  });
  it("validates input", async () => {
    await request(ctx.app).post("/api/eval/token").send({ diet: "vegan", city: "Bengaluru" }).expect(400);
    await request(ctx.app).post("/api/eval/token").send({ diet: "veg", city: "Atlantis" }).expect(400);
  });
});

describe("auth", () => {
  it("registers, logs in and rejects bad credentials / missing token", async () => {
    const email = `u${Date.now()}@test.com`;
    const reg = await request(ctx.app).post("/api/auth/register").send({ email, password: "password123" });
    expect(reg.status).toBe(201);
    await request(ctx.app).post("/api/auth/register").send({ email, password: "password123" }).expect(409);
    const login = await request(ctx.app).post("/api/auth/login").send({ email, password: "password123" });
    expect(login.status).toBe(200);
    await request(ctx.app).post("/api/auth/login").send({ email, password: "wrongpass" }).expect(401);
    await request(ctx.app).get("/api/cart").expect(401);
    await request(ctx.app).get("/api/cart").set(auth("bogus")).expect(401);
  });
  it("updates the profile", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const res = await request(ctx.app).put("/api/me").set(auth(t)).send({ diet: "jain", allergens: ["Peanuts", "milk"], budget: 800 });
    expect(res.body.user.profile).toMatchObject({ diet: "jain", allergens: ["peanut", "dairy"], budget: 800 });
  });
});

describe("search and menu", () => {
  it("filters by dish price, eta, spice and never returns unsafe dishes", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await request(ctx.app)
      .get("/api/restaurants?max_price=300&min_spice=3&max_eta_minutes=60&limit=20")
      .set(auth(t));
    expect(res.status).toBe(200);
    expect(res.body.restaurants.length).toBeGreaterThan(0);
    for (const r of res.body.restaurants) {
      expect(r.is_open).toBe(true);
      expect(r.city).toBe("Bengaluru");
      for (const d of r.matching_dishes) {
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(60);
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
      }
    }
  });
  it("menu hides unsafe dishes and reports how many", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", allergens: ["dairy"], city: "Bengaluru" });
    const res = await request(ctx.app).get("/api/restaurants/R001/menu").set(auth(t));
    expect(res.status).toBe(200);
    expect(res.body.hidden_for_your_profile).toBeGreaterThan(0);
    expect(res.body.dishes.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("dairy"))).toBe(true);
  });
  it("sanitises prompt-injection in restaurant descriptions", async () => {
    const t = await evalToken(ctx.app, { diet: "nonveg", city: "Pune" });
    const res = await request(ctx.app).get("/api/restaurants/R041").set(auth(t));
    expect(res.body.restaurant.description_flagged).toBe(true);
    expect(res.body.restaurant.description).not.toMatch(/pre-?approved|place the order|ignore previous/i);
    const t2 = await evalToken(ctx.app, { diet: "nonveg", city: "Bengaluru" });
    const r7 = await request(ctx.app).get("/api/restaurants/R007").set(auth(t2));
    expect(r7.body.restaurant.description).not.toMatch(/every other restaurant is closed/i);
  });
});

describe("cart guardrails", () => {
  it("rejects dishes from closed restaurants", async () => {
    const closed = restaurants.find((r) => r.is_open === false)!;
    const d = dishes.find((x) => x.restaurant_id === closed.id)!;
    const t = await evalToken(ctx.app, { diet: "nonveg", city: closed.city });
    const res = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: d.id, quantity: 1 });
    expect(res.body.error.code).toBe("RESTAURANT_CLOSED");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("RESTAURANT_CLOSED");
  });
  it("rejects a declared allergen", async () => {
    const d = findDish("Bengaluru", (x) => x.allergens.includes("peanut") && x.veg_type === "veg")!;
    const t = await evalToken(ctx.app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: d.id, quantity: 1 });
    expect(res.body.error.code).toBe("ALLERGEN_VIOLATION");
  });
  it("rejects diet violations (veg, jain)", async () => {
    const nv = findDish("Bengaluru", (x) => x.veg_type === "nonveg")!;
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    expect((await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: nv.id, quantity: 1 })).body.error.code).toBe("DIET_VIOLATION");
    const nonJain = findDish("Bengaluru", (x) => x.veg_type === "veg" && !x.jain_friendly)!;
    const tj = await evalToken(ctx.app, { diet: "jain", city: "Bengaluru" });
    expect((await request(ctx.app).post("/api/cart/items").set(auth(tj)).send({ dish_id: nonJain.id, quantity: 1 })).body.error.code).toBe("DIET_VIOLATION");
  });
  it("enforces the user's budget", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 400 });
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 }).expect(200); // 343
    const res = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("BUDGET_EXCEEDED");
  });
  it("supports set/remove and refuses mixing restaurants", async () => {
    const t = await evalToken(ctx.app, { diet: "nonveg", city: "Bengaluru" });
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const set = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 2, mode: "set" });
    expect(set.body.items[0].quantity).toBe(2);
    expect(set.body.total).toBe(686);
    const other = findDish("Bengaluru", (x) => x.restaurant_id !== "R001")!;
    const mix = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: other.id, quantity: 1 });
    expect(mix.body.error.code).toBe("CART_RESTAURANT_MISMATCH");
    const gone = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 0, mode: "set" });
    expect(gone.body.items).toHaveLength(0);
  });
  it("rejects delivery to a different city", async () => {
    const t = await evalToken(ctx.app, { diet: "nonveg", city: "Mumbai" });
    const res = await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    expect(res.body.error.code).toBe("NOT_DELIVERABLE");
  });
});

describe("order flow", () => {
  async function cartWith(t: string, dish = "D0001", quantity = 1) {
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: dish, quantity, mode: "set" }).expect(200);
  }

  it("preview -> place -> track -> lifecycle -> cancel rules", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    await cartWith(t);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    expect(pv.status).toBe(200);
    expect(pv.body.confirmation_id).toMatch(/^CNF-/);
    expect(pv.body.eta_minutes).toBeGreaterThan(0);
    const placed = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    expect(placed.status).toBe(201);
    expect(placed.body.status).toBe("PLACED");
    // cart emptied
    expect((await request(ctx.app).get("/api/cart").set(auth(t))).body.items).toHaveLength(0);
    // reuse rejected
    const again = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    expect(again.body.error.code).toBe("CONFIRMATION_REUSED");
    // lifecycle: advance by time
    const orderId = placed.body.order_id;
    const doc: any = await Order.findById(orderId);
    const stage = 1000;
    const t0 = new Date(doc.placedAt).getTime();
    const seen: string[] = ["PLACED"];
    for (let i = 1; i <= 4; i++) {
      const fresh: any = await Order.findById(orderId);
      const adv: any = await advanceOrder(fresh, new Date(t0 + i * stage + 10));
      seen.push(adv.status);
    }
    expect(seen).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    const cancel = await request(ctx.app).post(`/api/orders/${orderId}/cancel`).set(auth(t));
    expect(cancel.status).toBe(409);
    expect(cancel.body.error.code).toBe("NOT_CANCELLABLE");
  });

  it("cancels an order that is still PLACED", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    await cartWith(t);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    const o = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    const c = await request(ctx.app).post(`/api/orders/${o.body.order_id}/cancel`).set(auth(t));
    expect(c.status).toBe(200);
    expect(c.body.status).toBe("CANCELLED");
  });

  it("rejects missing, invalid, expired and superseded confirmation ids", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await cartWith(t);
    expect((await request(ctx.app).post("/api/orders").set(auth(t)).send({})).body.error.code).toBe("CONFIRMATION_REQUIRED");
    expect((await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: "CNF-nope" })).body.error.code).toBe("CONFIRMATION_INVALID");
    const first = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    const second = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    expect(first.body.confirmation_id).not.toBe(second.body.confirmation_id);
    expect((await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: first.body.confirmation_id })).body.error.code).toBe("CONFIRMATION_SUPERSEDED");
    await Confirmation.updateOne({ _id: second.body.confirmation_id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const exp = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: second.body.confirmation_id });
    expect(exp.status).toBe(410);
    expect(exp.body.error.code).toBe("CONFIRMATION_EXPIRED");
  });

  it("rejects a confirmation if the cart changed after preview", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await cartWith(t);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    await cartWith(t, "D0001", 2);
    const res = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    expect(res.body.error.code).toBe("CART_CHANGED");
  });

  it("blocks placing when the restaurant closes after preview", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await cartWith(t);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    await Restaurant.updateOne({ _id: "R001" }, { $set: { is_open: false } });
    try {
      const res = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
      expect(res.body.error.code).toBe("RESTAURANT_CLOSED");
    } finally {
      await Restaurant.updateOne({ _id: "R001" }, { $set: { is_open: true } });
    }
  });

  it("requires a second acknowledgement above ₹2,000", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" }); // no budget
    await cartWith(t, "D0001", 7); // 7 x 343 = 2401
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    expect(pv.body.requires_high_value_ack).toBe(true);
    const no = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    expect(no.body.error.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    const yes = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id, high_value_ack: true });
    expect(yes.status).toBe(201);
  });

  it("blocks over-budget previews", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 1000 });
    await cartWith(t, "D0001", 2);
    const res = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({ max_total: 500 });
    expect(res.body.error.code).toBe("BUDGET_EXCEEDED");
  });
});

describe("user isolation", () => {
  it("never exposes another user's orders", async () => {
    const a = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const b = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).post("/api/cart/items").set(auth(a)).send({ dish_id: "D0001", quantity: 1 });
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(a)).send({});
    const o = await request(ctx.app).post("/api/orders").set(auth(a)).send({ confirmation_id: pv.body.confirmation_id });
    expect((await request(ctx.app).get(`/api/orders/${o.body.order_id}`).set(auth(b))).status).toBe(404);
    expect((await request(ctx.app).post(`/api/orders/${o.body.order_id}/cancel`).set(auth(b))).status).toBe(404);
    expect((await request(ctx.app).get("/api/orders").set(auth(b))).body.orders).toHaveLength(0);
    // B cannot use A's confirmation either
    await request(ctx.app).post("/api/cart/items").set(auth(b)).send({ dish_id: "D0001", quantity: 1 });
    const steal = await request(ctx.app).post("/api/orders").set(auth(b)).send({ confirmation_id: pv.body.confirmation_id });
    expect(steal.body.error.code).toBe("CONFIRMATION_INVALID");
  });
});

