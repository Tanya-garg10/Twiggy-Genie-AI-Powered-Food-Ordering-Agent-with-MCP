import { createApp } from "./app";
import { config } from "./config";
import { connectDb, disconnectDb, ensureDemoUser, ensureSeeded } from "./db";
import { startSimulator, stopSimulator } from "./services/orders";

async function main() {
  if (process.env.NODE_ENV === "production" && !config.mongoUri && !config.allowMemoryDb) {
    throw new Error("MONGODB_URI is required in production (ALLOW_MEMORY_DB=false).");
  }
  await connectDb();
  await ensureSeeded();
  if (process.env.DEMO_USER !== "false") await ensureDemoUser();
  startSimulator();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Twiggy Genie API listening on :${config.port}  (MCP: /mcp, health: /health)`);
    if (!config.geminiApiKey) console.warn("[agent] GEMINI_API_KEY is not set: /api/agent/chat will return an error.");
  });

  // Graceful shutdown so deploys do not cut orders or streams mid-write.
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[server] ${signal} received, shutting down`);
    stopSimulator();
    server.close(async () => {
      await disconnectDb().catch(() => { });
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref(); // long-lived SSE connections must not block a deploy
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", e));

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
