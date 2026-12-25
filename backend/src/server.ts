import { createApp } from "./app";
import { config } from "./config";
import { connectDb, ensureDemoUser, ensureSeeded } from "./db";
import { startSimulator } from "./services/orders";

async function main() {
  await connectDb();
  await ensureSeeded();
  if (process.env.DEMO_USER !== "false") await ensureDemoUser();
  startSimulator();
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Twiggy Genie API listening on :${config.port}  (MCP: /mcp, health: /health)`);
    if (!config.geminiApiKey) console.warn("[agent] GEMINI_API_KEY is not set: /api/agent/chat will return an error.");
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
