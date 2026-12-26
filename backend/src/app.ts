import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { config } from "./config";
import { AppError, toErrorBody } from "./lib/errors";
import { buildMcpServer } from "./mcp/server";
import { agentRouter } from "./routes/agent";
import { apiRouter } from "./routes/api";
import { authenticate, bearerFrom } from "./services/auth";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());

  // The MCP endpoint is bearer-authenticated (no cookies), so any origin may call it (e.g. MCP Inspector).
  app.use(
    "/mcp",
    cors({
      origin: "*",
      allowedHeaders: ["Content-Type", "Authorization", "Mcp-Session-Id", "Mcp-Protocol-Version", "Accept"],
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );
  app.use(cors({ origin: config.corsOrigins, credentials: false }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => void res.json({ service: "twiggy-genie-api", status: "running", health: "/health", mcp: "/mcp (POST, Bearer token)", evalToken: "POST /api/eval/token", note: "This is the API. The web app is a separate service." }));

  app.get("/health", (_req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({ ok: connected, db: connected ? "connected" : "disconnected", service: "twiggy-genie", time: new Date().toISOString() });
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    try {
      const user = await authenticate(bearerFrom(req.header("authorization")));
      const server = buildMcpServer(user);
      // Stateless: each request gets its own transport. All state lives in MongoDB.
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        transport.close().catch(() => {});
        server.close().catch(() => {});
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (res.headersSent) return;
      if (e instanceof AppError && e.status === 401) {
        res
          .status(401)
          .set("WWW-Authenticate", 'Bearer realm="twiggy-genie"')
          .json({ jsonrpc: "2.0", error: { code: -32001, message: e.message }, id: null });
        return;
      }
      console.error("[mcp]", e);
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  });
  const notAllowed = (_req: Request, res: Response) =>
    void res
      .status(405)
      .set("Allow", "POST")
      .json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Use POST." }, id: null });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  app.use("/api", apiRouter());
  app.use("/api/agent", agentRouter());

  app.use("/api", (_req, res) => void res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found" } }));

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === "entity.parse.failed") {
      return void res.status(400).json({ error: { code: "BAD_JSON", message: "Invalid JSON body" } });
    }
    if (!(err instanceof AppError)) console.error("[error]", err);
    const status = err instanceof AppError ? err.status : 500;
    res.status(status).json(toErrorBody(err));
  });
  return app;
}
