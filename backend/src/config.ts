import "dotenv/config";
import path from "node:path";

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : d;
};

/** localhost and 127.0.0.1 are different origins to a browser; treat them as the same machine. */
export function expandLocalOrigins(list: string[]): string[] {
  const out = new Set(list);
  for (const o of list) {
    const m = /^(https?):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.exec(o);
    if (m) {
      out.add(`${m[1]}://localhost${m[3] ?? ""}`);
      out.add(`${m[1]}://127.0.0.1${m[3] ?? ""}`);
    }
  }
  return [...out];
}

export const config = {
  port: num(process.env.PORT, 4000),
  mongoUri: process.env.MONGODB_URI || "",
  // When true and MONGODB_URI is empty, an in-memory MongoDB is started (dev only).
  allowMemoryDb: process.env.ALLOW_MEMORY_DB !== "false",
  corsOrigins: expandLocalOrigins(
    (process.env.CORS_ORIGINS || "http://localhost:3000")
      .split(",")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean)
  ),
  dataDir: process.env.DATASET_DIR || path.resolve(__dirname, "..", "data"),
  tokenTtlHours: num(process.env.TOKEN_TTL_HOURS, 24 * 7),
  evalTokenTtlHours: num(process.env.EVAL_TOKEN_TTL_HOURS, 24),
  evalTokenEnabled: process.env.EVAL_TOKEN_ENABLED !== "false",
  confirmationTtlSeconds: num(process.env.CONFIRMATION_TTL_SECONDS, 300),
  highValueThreshold: num(process.env.HIGH_VALUE_THRESHOLD, 2000),
  deliveryFee: num(process.env.DELIVERY_FEE, 0),
  // An identical order placed within this window and still active is treated as a duplicate.
  duplicateWindowSeconds: num(process.env.DUPLICATE_WINDOW_SECONDS, 60),
  demoEnabled: process.env.DEMO_MODE_ENABLED !== "false",
  demoTtlHours: num(process.env.DEMO_TTL_HOURS, 12),
  timezoneOffsetMinutes: num(process.env.TZ_OFFSET_MINUTES, 330),
  travelSpeedKmph: num(process.env.TRAVEL_SPEED_KMPH, 25),
  handoffMinutes: num(process.env.HANDOFF_MINUTES, 5),
  // Order simulator: seconds spent in each stage before advancing.
  simStageSeconds: num(process.env.SIM_STAGE_SECONDS, 20),
  simTickMs: num(process.env.SIM_TICK_MS, 5000),
  simEnabled: process.env.SIM_ENABLED !== "false",
  // Agent
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  geminiPriceInPerM: num(process.env.GEMINI_PRICE_IN_PER_M_USD, 0.3),
  geminiPriceOutPerM: num(process.env.GEMINI_PRICE_OUT_PER_M_USD, 2.5),
  usdToInr: num(process.env.USD_TO_INR, 85),
  agentMaxSteps: num(process.env.AGENT_MAX_STEPS, 10),
  agentRateLimitPerMin: num(process.env.AGENT_RATE_LIMIT_PER_MIN, 40),
  // URL the agent uses to reach this server's own /mcp endpoint
  mcpInternalUrl: process.env.MCP_INTERNAL_URL || "",
};

export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};
export const CITIES = Object.keys(CITY_CENTERS);

