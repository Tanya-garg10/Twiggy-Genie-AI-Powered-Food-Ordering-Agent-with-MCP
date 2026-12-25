import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupDemo } from "../src/services/demo";
import { Order, User } from "../src/models";
import { Ctx, call, dishes, evalToken, mcpClient, setup, teardown } from "./helpers";

let ctx: Ctx;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

describe("demo mode", () => {
  it("creates isolated demo accounts that use the real MCP endpoint and safety rules", async () => {
    const list = await request(ctx.app).get("/api/demo/personas");
    expect(list.body.personas.length).toBeGreaterThanOrEqual(3);
    const res = await request(ctx.app).post("/api/demo/session").send({ persona: "veg_spicy" });
    expect(res.status).toBe(201);
    expect(res.body.user.is_demo).toBe(true);
    expect(res.body.sample_prompts.length).toBeGreaterThan(0);
    const t = res.body.token;
    const c = await mcpClient(ctx.baseUrl, t);
    const nv = dishes.find((d) => d.veg_type === "nonveg" && d.restaurant_id === "R001")!;
    const bad = await call(c, "add_to_cart", { dish_id: nv?.id ?? "D0002", quantity: 1 });
    expect(bad.isError).toBe(true); // safety is not bypassed in demo mode
    expect((await call(c, "place_order", { confirmation_id: "CNF-x" })).isError).toBe(true);
    await c.close();
    expect((await request(ctx.app).post("/api/demo/session").send({ persona: "nope" })).status).toBe(400);
  });
  it("keeps demo data apart from real users and cleans it up", async () => {
    const real = await request(ctx.app).post("/api/auth/register").send({ email: `r${Date.now()}@t.com`, password: "password123" });
    const demo = await request(ctx.app).post("/api/demo/session").send({ persona: "veg_spicy" });
    await request(ctx.app).post("/api/cart/items").set(auth(demo.body.token)).send({ dish_id: "D0001", quantity: 1 });
    expect((await request(ctx.app).get("/api/cart").set(auth(real.body.token))).body.items).toHaveLength(0);
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(demo.body.token)).send({});
    const o = await request(ctx.app).post("/api/orders").set(auth(demo.body.token)).send({ confirmation_id: pv.body.confirmation_id });
    expect(((await Order.findById(o.body.order_id)) as any).synthetic).toBe(true);
    // excluded from public trending
    const d = await request(ctx.app).get("/api/discover").set(auth(real.body.token));
    expect(d.body.trending_basis).toBe("top_rated");
    // a fresh demo account is kept; an expired one and its data are deleted
    expect(await cleanupDemo()).toBe(0);
    expect(await cleanupDemo(new Date(Date.now() + 48 * 3600_000))).toBeGreaterThanOrEqual(1);
    expect(await User.findOne({ _id: demo.body.user.id })).toBeNull();
    expect(await Order.findById(o.body.order_id)).toBeNull();
    expect(await User.findOne({ email: real.body.user.email })).toBeTruthy();
  });
});

describe("group ordering", () => {
  async function setupGroup() {
    const owner = await evalToken(ctx.app, { diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 1500 });
    const g = await request(ctx.app).post("/api/groups").set(auth(owner)).send({ restaurant_id: "R001" });
    expect(g.status).toBe(201);
    const code = g.body.code;
    const join = async (name: string, diet: string, allergens: string[] = []) =>
      (await request(ctx.app).post(`/api/groups/${code}/join`).send({ name, diet, allergens })).body;
    return { owner, code, join };
  }
  const hdr = (p: any) => ({ "x-participant": `${p.participant_id}.${p.participant_secret}` });

  it("lets friends add items validated against their OWN diet and allergens, and tracks contributions", async () => {
    const { code, join } = await setupGroup();
    const veg = await join("Asha", "veg");
    const nonveg = await join("Ravi", "nonveg", ["tree nuts"]);
    const nvDish = dishes.find((d) => d.restaurant_id === "R001" && d.veg_type === "nonveg" && !d.allergens.includes("tree_nut") && !d.allergens.includes("peanut"))!;
    const dairyDish = dishes.find((d) => d.restaurant_id === "R001" && d.allergens.includes("tree_nut") && d.veg_type === "veg")!;
    const nope = await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(veg)).send({ dish_id: nvDish.id, quantity: 1 });
    expect(nope.body.error.code).toBe("DIET_VIOLATION");
    const nope2 = await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(nonveg)).send({ dish_id: dairyDish.id, quantity: 1 });
    expect(nope2.body.error.code).toBe("ALLERGEN_VIOLATION");
    await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(veg)).send({ dish_id: "D0001", quantity: 2 }).expect(200);
    const v = await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(nonveg)).send({ dish_id: nvDish.id, quantity: 1 });
    expect(v.body.participants.map((p: any) => p.name)).toEqual(["Asha", "Ravi"]);
    expect(v.body.participants[0].subtotal).toBe(686);
    expect(v.body.total).toBe(686 + nvDish.price);
    expect(JSON.stringify(v.body)).not.toContain("tree_nut"); // allergens are never exposed
    const menu = await request(ctx.app).get(`/api/groups/${code}/menu`).set(hdr(veg));
    expect(menu.body.dishes.every((d: any) => d.veg_type === "veg")).toBe(true);
  });
  it("requires a valid participant secret", async () => {
    const { code, join } = await setupGroup();
    const p = await join("Neha", "veg");
    const noAuth = await request(ctx.app).post(`/api/groups/${code}/items`).send({ dish_id: "D0001", quantity: 1 });
    expect(noAuth.status).toBe(401);
    const forged = await request(ctx.app).post(`/api/groups/${code}/items`).set({ "x-participant": `${p.participant_id}.wrong` }).send({ dish_id: "D0001", quantity: 1 });
    expect(forged.status).toBe(401);
    expect((await request(ctx.app).get("/api/groups/ZZZZZZZZ")).status).toBe(404);
  });
  it("checkout re-validates for the host, rejects unsafe items, and does not place an order", async () => {
    const { owner, code, join } = await setupGroup();
    const friend = await join("Ravi", "nonveg"); // no allergies declared by the friend
    const peanut = dishes.find((d) => d.restaurant_id === "R001" && d.allergens.includes("peanut") && d.veg_type === "veg")!;
    await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(friend)).send({ dish_id: peanut.id, quantity: 1 }).expect(200);
    await request(ctx.app).post(`/api/groups/${code}/items`).set(hdr(friend)).send({ dish_id: "D0001", quantity: 2 }).expect(200);
    const other = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    expect((await request(ctx.app).post(`/api/groups/${code}/checkout`).set(auth(other))).status).toBe(403);
    const co = await request(ctx.app).post(`/api/groups/${code}/checkout`).set(auth(owner));
    expect(co.status).toBe(200);
    expect(co.body.added.map((a: any) => a.dish_id)).toEqual(["D0001"]);
    expect(co.body.rejected[0]).toMatchObject({ dish_id: peanut.id, code: "ALLERGEN_VIOLATION" });
    expect((await request(ctx.app).get("/api/orders").set(auth(owner))).body.orders).toHaveLength(0);
    const cart = await request(ctx.app).get("/api/cart").set(auth(owner));
    expect(cart.body.items[0]).toMatchObject({ dish_id: "D0001", quantity: 2 });
    // the host still needs the normal preview + confirmation
    expect((await request(ctx.app).post("/api/orders").set(auth(owner)).send({})).body.error.code).toBe("CONFIRMATION_REQUIRED");
  });
});

describe("live order stream (SSE)", () => {
  it("pushes status changes from the backend simulator", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    const o = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    const ctrl = new AbortController();
    const res = await fetch(ctx.baseUrl + "/api/orders/stream", { headers: auth(t), signal: ctrl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    const statuses = new Set<string>();
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !statuses.has("PREPARING")) {
      const { value } = await reader.read();
      buf += dec.decode(value);
      for (const m of buf.matchAll(/"status":"([A-Z_]+)"/g)) statuses.add(m[1]);
    }
    ctrl.abort();
    expect(statuses.has("PLACED") || statuses.has("ACCEPTED")).toBe(true);
    expect(statuses.has("PREPARING")).toBe(true); // SIM_STAGE_SECONDS=1 in tests
    expect(o.body.status).toBe("PLACED");
    expect((await fetch(ctx.baseUrl + "/api/orders/stream")).status).toBe(401);
  });
});

