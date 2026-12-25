import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Ctx, call, dishes, evalToken, mcpClient, setup, teardown } from "./helpers";

let ctx: Ctx;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const get = (t: string, p: string) => request(ctx.app).get(p).set(auth(t));
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

describe("recommendations", () => {
  it("only recommends dishes that pass the profile, with real reasons", async () => {
    const t = await evalToken(ctx.app, { diet: "jain", allergens: ["gluten"], city: "Delhi", budget: 400 });
    const res = await get(t, "/api/recommendations?limit=8");
    expect(res.status).toBe(200);
    expect(res.body.recommendations.length).toBeGreaterThan(0);
    for (const d of res.body.recommendations) {
      const src = dishes.find((x) => x.id === d.id)!;
      expect(src.veg_type).toBe("veg");
      expect(src.jain_friendly).toBe(true);
      expect(src.allergens).not.toContain("gluten");
      expect(d.price).toBeLessThanOrEqual(400);
      expect(Array.isArray(d.why)).toBe(true);
    }
  });
  it("mood=quick favours fast dishes and healthy favours healthy kitchens", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const quick = await get(t, "/api/recommendations?mood=quick&limit=5");
    expect(quick.body.recommendations[0].eta_minutes).toBeLessThanOrEqual(30);
    expect(quick.body.recommendations[0].why.join(" ")).toMatch(/Quick|min/);
    const th = await evalToken(ctx.app, { diet: "veg", city: "Mumbai" });
    const healthy = await get(th, "/api/recommendations?mood=healthy&limit=5");
    expect(healthy.body.recommendations.some((d: any) => d.restaurant.cuisine === "Healthy")).toBe(true);
    expect((await get(t, "/api/recommendations?mood=nope")).status).toBe(400);
  });
  it("stated spice preference changes the ranking and is explained", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).put("/api/me").set(auth(t)).send({ spice: 5 });
    const hot = (await get(t, "/api/recommendations?limit=5")).body.recommendations;
    await request(ctx.app).put("/api/me").set(auth(t)).send({ spice: 0 });
    const mild = (await get(t, "/api/recommendations?limit=5")).body.recommendations;
    const avg = (xs: any[]) => xs.reduce((s, d) => s + d.spice_level, 0) / xs.length;
    expect(avg(hot)).toBeGreaterThan(avg(mild));
  });
  it("search results carry why[] and similar_to returns safe, milder substitutes", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const c = await mcpClient(ctx.baseUrl, t);
    const s = await call(c, "search_restaurants", { sort_by: "recommended", mood: "comfort" });
    expect(s.data.restaurants[0].matching_dishes[0].why).toBeDefined();
    const sub = await call(c, "search_restaurants", { similar_to: "D0001", max_spice: 2, limit: 5 });
    expect(sub.isError).toBe(false);
    for (const r of sub.data.restaurants)
      for (const d of r.matching_dishes) {
        expect(d.id).not.toBe("D0001");
        expect(d.spice_level).toBeLessThanOrEqual(2);
        expect(d.allergens).not.toContain("peanut");
        expect(d.veg_type).toBe("veg");
      }
    await c.close();
  });
  it("suggests cheaper alternatives and mild substitutes", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const cheaper = await get(t, "/api/dishes/D0001/alternatives?mode=budget");
    expect(cheaper.status).toBe(200);
    for (const a of cheaper.body.alternatives) expect(a.price).toBeLessThan(cheaper.body.reference.price);
    const mild = await get(t, "/api/dishes/D0001/alternatives?mode=substitute&max_spice=2");
    for (const a of mild.body.alternatives) expect(a.spice_level).toBeLessThanOrEqual(2);
    expect((await get(t, "/api/dishes/D9999/alternatives")).status).toBe(404);
  });
  it("compares prices across restaurants, cheapest first", async () => {
    const t = await evalToken(ctx.app, { diet: "nonveg", city: "Mumbai" });
    const res = await get(t, "/api/price-compare?q=chicken biryani");
    expect(res.body.results.length).toBeGreaterThan(1);
    const prices = res.body.results.map((r: any) => r.price);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
    expect(res.body.results[0].extra_vs_cheapest).toBe(0);
    expect((await get(t, "/api/price-compare?q=ab")).status).toBe(400);
  });
  it("builds a safe combo within budget, or says none fits", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", allergens: ["dairy"], city: "Pune" });
    const res = await get(t, "/api/recommendations/combo?budget=700&people=2");
    expect(res.status).toBe(200);
    expect(res.body.total).toBeLessThanOrEqual(700);
    for (const i of res.body.items) expect(dishes.find((d) => d.id === i.id)!.allergens).not.toContain("dairy");
    const none = await get(t, "/api/recommendations/combo?budget=10");
    expect(none.status).toBe(404);
  });
  it("discover is honest about its basis", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const res = await get(t, "/api/discover");
    expect(["top_rated", "orders_last_7_days"]).toContain(res.body.trending_basis);
    expect(res.body.popular_restaurants.length).toBeGreaterThan(0);
    expect(res.body.moods).toContain("late_night");
  });
});

describe("memory, favourites and Budget Guardian", () => {
  async function order(t: string, dish: string, qty = 1) {
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: dish, quantity: qty, mode: "set" }).expect(200);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({ allow_duplicate: true });
    return request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
  }
  it("learns from real orders, and the user can forget a dish or reset everything", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    expect((await get(t, "/api/memory")).body.frequent_dishes).toHaveLength(0);
    await order(t, "D0001", 2);
    const m = (await get(t, "/api/memory")).body;
    expect(m.frequent_dishes[0]).toMatchObject({ dish_id: "D0001", times_ordered: 2 });
    expect(m.avg_spice).toBe(4);
    expect(m.top_cuisines[0].cuisine).toBe("South Indian");
    const reco = (await get(t, "/api/recommendations?limit=20")).body.recommendations;
    const mine = reco.find((d: any) => d.id === "D0001");
    if (mine) expect(mine.why.join(" ")).toMatch(/ordered this/);
    await request(ctx.app).put("/api/favourites/D0003").set(auth(t)).expect(200);
    expect((await get(t, "/api/memory")).body.favourites.map((f: any) => f.dish_id)).toContain("D0003");
    await request(ctx.app).delete("/api/memory/dishes/D0001").set(auth(t)).expect(200);
    expect((await get(t, "/api/memory")).body.frequent_dishes).toHaveLength(0);
    await request(ctx.app).delete("/api/memory").set(auth(t)).expect(200);
    const cleared = (await get(t, "/api/memory")).body;
    expect(cleared.favourites).toHaveLength(0);
    expect(cleared.memory_reset_at).toBeTruthy();
    expect((await request(ctx.app).put("/api/favourites/D9999").set(auth(t))).status).toBe(404);
  });
  it("keeps memory per user", async () => {
    const a = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const b = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await order(a, "D0001");
    expect((await get(b, "/api/memory")).body.frequent_dishes).toHaveLength(0);
  });
  it("summarises spend and raises alerts against daily/weekly limits", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).put("/api/me").set(auth(t)).send({ daily_budget: 400, weekly_budget: 2000 });
    expect((await get(t, "/api/insights")).body.today.spent).toBe(0);
    await order(t, "D0001"); // 343
    const ins = (await get(t, "/api/insights")).body;
    expect(ins.today.spent).toBe(343);
    expect(ins.today.percent_used).toBe(86);
    expect(ins.alerts.some((a: any) => a.level === "warn")).toBe(true);
    expect(ins.spend_by_cuisine[0].cuisine).toBe("South Indian");
    for (const s of ins.cheaper_swaps) expect(s.saves).toBeGreaterThan(0);
    await order(t, "D0001");
    expect((await get(t, "/api/insights")).body.alerts.some((a: any) => a.level === "danger")).toBe(true);
  });
});

