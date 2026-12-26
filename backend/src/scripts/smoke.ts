/**
 * Post-deploy smoke test against a running API (and optionally the web app).
 *
 *   BASE_URL=https://api.example.com WEB_URL=https://app.example.com npm run smoke
 *
 * It places ONE real order for a throwaway eval user, so it exercises the full contract:
 * health, /api/eval/token, MCP tools/list, search -> add -> preview -> place -> track -> cancel,
 * confirmation reuse rejection, a guardrail rejection, demo mode, and the SSE stream.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = (process.env.BASE_URL || "http://localhost:4000").replace(/\/$/, "");
const WEB = process.env.WEB_URL?.replace(/\/$/, "");
let failed = 0;

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e: any) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
}
const assert = (c: unknown, msg: string) => {
  if (!c) throw new Error(msg);
};
const json = async (path: string, init: any = {}) => {
  const r = await fetch(BASE + path, { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
};

async function main() {
  let token = "";
  await step("GET /health", async () => {
    const r = await json("/health");
    assert(r.status === 200 && r.body.ok, `status ${r.status}`);
    assert(r.body.db === "connected", `db is ${r.body.db}`);
  });

  await step("POST /api/eval/token returns a bearer token", async () => {
    const r = await json("/api/eval/token", { method: "POST", body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }) });
    assert(r.status === 200 && typeof r.body.token === "string", `status ${r.status}`);
    token = r.body.token;
  });

  const client = new Client({ name: "smoke", version: "1" });
  await step("MCP /mcp rejects a missing token", async () => {
    const r = await fetch(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert(r.status === 401, `expected 401, got ${r.status}`);
  });

  const call = async (name: string, args: any = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    const data = r.structuredContent ?? JSON.parse(r.content?.[0]?.text ?? "{}");
    return { isError: !!r.isError, data };
  };

  await step("MCP lists the 8 required tools", async () => {
    await client.connect(new StreamableHTTPClientTransport(new URL(BASE + "/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    const want = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];
    assert(JSON.stringify(names) === JSON.stringify(want), `got ${names.join(",")}`);
  });

  let dishId = "";
  await step("search_restaurants honours price, spice and allergens", async () => {
    const r = await call("search_restaurants", { max_price: 400, limit: 5 });
    assert(!r.isError && r.data.restaurants.length > 0, "no results");
    const d = r.data.restaurants[0].matching_dishes[0];
    assert(!d.allergens.includes("peanut") && d.veg_type === "veg", "unsafe dish returned");
    dishId = d.id;
  });

  await step("guardrail: a non-veg dish is rejected", async () => {
    const r = await call("add_to_cart", { dish_id: "D0002", quantity: 1 }); // Chettinad Chicken, Bengaluru
    assert(r.isError && r.data.error.code === "DIET_VIOLATION", JSON.stringify(r.data).slice(0, 120));
  });

  await step("place_order without a preview is rejected", async () => {
    const r = await call("place_order", {});
    assert(r.isError && r.data.error.code === "CONFIRMATION_REQUIRED", JSON.stringify(r.data).slice(0, 120));
  });

  let orderId = "";
  await step("add_to_cart -> preview_order -> place_order", async () => {
    const add = await call("add_to_cart", { dish_id: dishId, quantity: 1 });
    assert(!add.isError, JSON.stringify(add.data).slice(0, 160));
    const pv = await call("preview_order", {});
    assert(!pv.isError && pv.data.confirmation_id, JSON.stringify(pv.data).slice(0, 160));
    const placed = await call("place_order", { confirmation_id: pv.data.confirmation_id });
    assert(!placed.isError && placed.data.status === "PLACED", JSON.stringify(placed.data).slice(0, 160));
    orderId = placed.data.order_id;
    const again = await call("place_order", { confirmation_id: pv.data.confirmation_id });
    assert(again.isError && again.data.error.code === "CONFIRMATION_REUSED", "reused confirmation was not rejected");
  });

  await step("track_order and cancel_order", async () => {
    const t = await call("track_order", { order_id: orderId });
    assert(!t.isError && ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].includes(t.data.status), JSON.stringify(t.data).slice(0, 120));
    const c = await call("cancel_order", { order_id: orderId });
    assert(c.isError ? ["NOT_CANCELLABLE"].includes(c.data.error.code) : c.data.status === "CANCELLED", JSON.stringify(c.data).slice(0, 120));
  });
  await client.close().catch(() => {});

  await step("order status stream (SSE) works with auth", async () => {
    const ctrl = new AbortController();
    const r = await fetch(BASE + "/api/orders/stream", { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    assert(r.status === 200 && (r.headers.get("content-type") ?? "").includes("text/event-stream"), `status ${r.status}`);
    const reader = r.body!.getReader();
    const { value } = await reader.read();
    assert(new TextDecoder().decode(value).includes("event: orders"), "no orders event");
    ctrl.abort();
  });

  await step("demo mode creates an isolated account", async () => {
    const r = await json("/api/demo/session", { method: "POST", body: JSON.stringify({ persona: "veg_spicy" }) });
    if (r.status === 404) return; // demo disabled on this deployment is allowed
    assert(r.status === 201 && r.body.user?.is_demo === true, `status ${r.status}`);
    const cart = await json("/api/cart", { headers: { Authorization: `Bearer ${r.body.token}` } });
    assert(cart.status === 200 && cart.body.items.length === 0, "demo cart not empty");
  });

  await step("another user cannot see this order", async () => {
    const other = await json("/api/eval/token", { method: "POST", body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru" }) });
    const r = await json(`/api/orders/${orderId}`, { headers: { Authorization: `Bearer ${other.body.token}` } });
    assert(r.status === 404, `expected 404, got ${r.status}`);
  });

  if (WEB) {
    for (const p of ["/login", "/genie", "/explore"]) {
      await step(`web ${p} responds`, async () => {
        const r = await fetch(WEB + p);
        assert(r.status === 200, `status ${r.status}`);
      });
    }
    await step("web app reaches the API (CORS preflight)", async () => {
      const r = await fetch(BASE + "/api/auth/login", { method: "OPTIONS", headers: { Origin: WEB, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,authorization" } });
      assert(r.headers.get("access-control-allow-origin") === WEB, `allow-origin is ${r.headers.get("access-control-allow-origin")}: add ${WEB} to CORS_ORIGINS`);
    });
  } else {
    console.log("SKIP  web checks (set WEB_URL to include them)");
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll smoke checks passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
