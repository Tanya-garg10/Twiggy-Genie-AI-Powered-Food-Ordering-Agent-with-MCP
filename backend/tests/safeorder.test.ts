import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expandLocalOrigins } from "../src/config";
import { dishViolation } from "../src/services/guardrails";
import { Ctx, call, evalToken, mcpClient, setup, teardown } from "./helpers";

let ctx: Ctx;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

describe("SafeOrder guardrail rules", () => {
  const profile = { diet: "nonveg", allergens: ["peanut"], city: "Pune" };
  it("treats missing allergen data as unsafe for users with allergies", () => {
    const v = dishViolation(profile, { _id: "X", name: "Mystery", veg_type: "veg", jain_friendly: true, allergens: undefined as any, price: 100 });
    expect(v?.code).toBe("ALLERGEN_DATA_MISSING");
  });
  it("allows missing data only when the user has no allergens", () => {
    const v = dishViolation({ ...profile, allergens: [] }, { _id: "X", name: "Mystery", veg_type: "veg", jain_friendly: true, allergens: undefined as any, price: 100 });
    expect(v).toBeNull();
  });
  it("catches an allergen implied by the dish name even if untagged", () => {
    const v = dishViolation(profile, { _id: "X", name: "Peanut Chikki", veg_type: "veg", jain_friendly: true, allergens: [], price: 100 });
    expect(v?.code).toBe("ALLERGEN_VIOLATION");
  });
});

describe("SafeOrder report, ETA, duplicates, logs", () => {
  it("returns the six checks on view_cart and a failing allergen check never appears for safe carts", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 1000 });
    const empty = await request(ctx.app).get("/api/cart").set(auth(t));
    expect(empty.body.safety.checks.map((c: any) => c.id)).toEqual(["diet", "allergen", "budget", "availability", "eta", "confirmation"]);
    expect(empty.body.safety.checks.every((c: any) => c.status === "pending")).toBe(true);
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const c = await request(ctx.app).get("/api/cart").set(auth(t));
    const by = Object.fromEntries(c.body.safety.checks.map((x: any) => [x.id, x]));
    expect(by.diet.status).toBe("pass");
    expect(by.allergen.status).toBe("pass");
    expect(by.budget.status).toBe("pass");
    expect(by.availability.status).toBe("pass");
    expect(by.confirmation.status).toBe("pending");
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    expect(pv.body.safety.ok).toBe(true);
    const after = await request(ctx.app).get("/api/cart").set(auth(t));
    expect(after.body.safety.checks.find((x: any) => x.id === "confirmation").status).toBe("pass");
  });

  it("rejects a preview whose ETA is above the requested limit", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const res = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({ max_eta_minutes: 5 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ETA_EXCEEDED");
  });

  it("blocks a duplicate order unless allow_duplicate is set, and reuse reports the original order", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const place = async (extra: any = {}) => {
      await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1, mode: "set" });
      const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send(extra);
      return pv;
    };
    const pv1 = await place();
    const o1 = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv1.body.confirmation_id });
    expect(o1.status).toBe(201);
    const reuse = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv1.body.confirmation_id });
    expect(reuse.body.error.code).toBe("CONFIRMATION_REUSED");
    expect(reuse.body.error.details.order_id).toBe(o1.body.order_id);
    const dup = await place();
    expect(dup.body.error.code).toBe("DUPLICATE_ORDER");
    const ok = await place({ allow_duplicate: true });
    expect(ok.status).toBe(200);
    const o2 = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: ok.body.confirmation_id });
    expect(o2.status).toBe(201);
    expect(o2.body.order_id).not.toBe(o1.body.order_id);
  });

  it("cancelled orders do not count as duplicates", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const pv = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    const o = await request(ctx.app).post("/api/orders").set(auth(t)).send({ confirmation_id: pv.body.confirmation_id });
    await request(ctx.app).post(`/api/orders/${o.body.order_id}/cancel`).set(auth(t)).expect(200);
    await request(ctx.app).post("/api/cart/items").set(auth(t)).send({ dish_id: "D0001", quantity: 1 });
    const again = await request(ctx.app).post("/api/orders/preview").set(auth(t)).send({});
    expect(again.status).toBe(200);
  });

  it("logs every MCP tool call, including errors, per user", async () => {
    const t = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const other = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    const c = await mcpClient(ctx.baseUrl, t);
    await call(c, "view_cart");
    await call(c, "place_order", { confirmation_id: "CNF-nope" });
    await c.close();
    await new Promise((r) => setTimeout(r, 300));
    const logs = await request(ctx.app).get("/api/tool-logs").set(auth(t));
    const tools = logs.body.logs.map((l: any) => l.tool);
    expect(tools).toContain("view_cart");
    const bad = logs.body.logs.find((l: any) => l.tool === "place_order");
    expect(bad.ok).toBe(false);
    expect(bad.error_code).toBe("CONFIRMATION_INVALID");
    expect(typeof bad.ms).toBe("number");
    expect((await request(ctx.app).get("/api/tool-logs").set(auth(other))).body.logs).toHaveLength(0);
  });
});

describe("CORS origins", () => {
  it("treats localhost and 127.0.0.1 as the same machine, and leaves real hosts alone", () => {
    expect(expandLocalOrigins(["http://127.0.0.1:3000"]).sort()).toEqual(["http://127.0.0.1:3000", "http://localhost:3000"]);
    expect(expandLocalOrigins(["https://app.example.com"])).toEqual(["https://app.example.com"]);
  });
});
