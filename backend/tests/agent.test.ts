import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fallbackParams } from "../src/agent/agent";
import { config } from "../src/config";
import { Ctx, evalToken, setup, teardown } from "./helpers";

// A scripted stand-in for Gemini so the real agent loop, MCP client, confirmation gate,
// retry/fallback and decision summary can be tested without API quota.
const mock = vi.hoisted(() => ({ handler: null as null | ((params: any) => any) }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContentStream: async (params: any) => {
        const r = mock.handler!(params);
        if (r instanceof Error) throw r;
        return (async function* () {
          yield { candidates: [{ content: { parts: r } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 } };
        })();
      },
    };
  },
}));

let ctx: Ctx;
beforeAll(async () => {
  config.geminiApiKey = "test-key";
  ctx = await setup();
});
afterAll(async () => {
  await teardown(ctx);
});

async function chat(token: string, message: string, conversation_id?: string) {
  const res = await fetch(ctx.baseUrl + "/api/agent/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, conversation_id }),
  });
  const text = await res.text();
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l.replace(/^data: /, "")));
}
const lastResponses = (params: any) =>
  params.contents.filter((c: any) => c.role === "user" && c.parts.some((p: any) => p.functionResponse)).at(-1)?.parts ?? [];
const fc = (name: string, args: any) => [{ functionCall: { name, args } }];

describe("agent loop with a scripted model", () => {
  it("blocks place_order in the same turn as the preview, then allows it after the user's next message", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru", budget: 500 });
    let step = 0;
    mock.handler = (params) => {
      step++;
      if (step === 1) return fc("add_to_cart", { dish_id: "D0001", quantity: 1 });
      if (step === 2) return fc("preview_order", {});
      if (step === 3) {
        const preview = lastResponses(params)[0].functionResponse.response.output;
        return fc("place_order", { confirmation_id: preview.confirmation_id }); // model tries to skip the user
      }
      return [{ text: "Here is your preview. Shall I place it?" }];
    };
    const ev1 = await chat(token, "order a dosa");
    const results = ev1.filter((e) => e.type === "tool_result");
    expect(results.map((r) => r.name)).toEqual(["add_to_cart", "preview_order", "place_order"]);
    expect(results[2].ok).toBe(false);
    expect(results[2].result.error.code).toBe("CONFIRMATION_FROM_USER_REQUIRED");
    expect(ev1.find((e) => e.type === "decision").summary.join(" ")).toMatch(/preview/i);
    expect((await request(ctx.app).get("/api/orders").set({ Authorization: `Bearer ${token}` })).body.orders).toHaveLength(0);

    const conv = ev1.find((e) => e.type === "conversation").conversation_id;
    step = 0;
    let previewId = "";
    mock.handler = (params) => {
      step++;
      if (step === 1) {
        // the model finds the id in its own history, as a real model would
        previewId = JSON.stringify(params.contents).match(/CNF-[a-f0-9]{32}/g)!.at(-1)!;
        return fc("place_order", { confirmation_id: previewId });
      }
      return [{ text: "Placed!" }];
    };
    const ev2 = await chat(token, "yes confirm", conv);
    const placed = ev2.find((e) => e.type === "tool_result" && e.name === "place_order");
    expect(placed.ok).toBe(true);
    expect(placed.result.status).toBe("PLACED");
    expect((await request(ctx.app).get("/api/orders").set({ Authorization: `Bearer ${token}` })).body.orders).toHaveLength(1);
  });

  it("never lets the model invent a confirmation id", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    mock.handler = (params) =>
      lastResponses(params).length ? [{ text: "done" }] : fc("place_order", { confirmation_id: "CNF-00000000000000000000000000000000" });
    const ev = await chat(token, "place my order now");
    const r = ev.find((e) => e.type === "tool_result");
    expect(r.ok).toBe(false);
    expect(r.result.error.code).toBe("CONFIRMATION_FROM_USER_REQUIRED");
  });

  it("degrades gracefully when the AI provider fails: keyword results, explicit error, nothing ordered", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    mock.handler = () => Object.assign(new Error("API key not valid"), { status: 400 });
    const ev = await chat(token, "dosa");
    expect(ev.find((e) => e.type === "fallback").results.restaurants.length).toBeGreaterThan(0);
    expect(ev.find((e) => e.type === "error").message).toBe("AI_UNAVAILABLE");
    expect(ev.find((e) => e.type === "text").delta).toMatch(/temporarily unavailable/);
    expect(ev.at(-1).type).toBe("done");
    expect((await request(ctx.app).get("/api/orders").set({ Authorization: `Bearer ${token}` })).body.orders).toHaveLength(0);
  });

  it("reports retries on rate limits and then succeeds", async () => {
    const token = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    let n = 0;
    mock.handler = () => (n++ === 0 ? Object.assign(new Error("429 quota exceeded. Please retry in 1s."), { status: 429 }) : [{ text: "Hi!" }]);
    const ev = await chat(token, "hello");
    expect(ev.find((e) => e.type === "retry")).toMatchObject({ attempt: 1, reason: "AI rate limit" });
    expect(ev.filter((e) => e.type === "text").map((e) => e.delta).join("")).toContain("Hi!");
  });

  it("gives the model the user's real memory in its instructions and keeps users isolated", async () => {
    const a = await evalToken(ctx.app, { diet: "veg", city: "Bengaluru" });
    await request(ctx.app).put("/api/me").set({ Authorization: `Bearer ${a}` }).send({ spice: 4, cuisines: ["South Indian"] });
    let sys = "";
    mock.handler = (p) => {
      sys = p.config.systemInstruction;
      return [{ text: "ok" }];
    };
    await chat(a, "hi");
    expect(sys).toContain("Spice preference: 4/5");
    expect(sys).toContain("Allergens to avoid: none declared");
    const b = await evalToken(ctx.app, { diet: "jain", allergens: ["soy"], city: "Pune" });
    await chat(b, "hi");
    expect(sys).toContain("Diet: jain");
    expect(sys).toContain("soy");
    expect(sys).not.toContain("South Indian");
  });

  it("keyword fallback only extracts explicit numbers and obvious words", () => {
    expect(fallbackParams("Order something spicy under ₹300 that arrives within 30 minutes")).toMatchObject({ max_price: 300, max_eta_minutes: 30, min_spice: 3 });
    expect(fallbackParams("mujhe 250 rupaye ke andar paneer chahiye")).toMatchObject({ max_price: 250, query: "paneer" });
    expect(fallbackParams("dosa").max_price).toBeUndefined();
  });
});
