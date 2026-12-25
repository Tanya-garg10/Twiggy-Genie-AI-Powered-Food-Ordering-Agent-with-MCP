import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { AgentEvent, runAgent } from "../agent/agent";
import { config } from "../config";
import { AppError, toErrorBody } from "../lib/errors";
import { Conversation } from "../models";
import { authenticate, bearerFrom } from "../services/auth";
import { parse, wrap } from "./api";

export function agentRouter(): Router {
  const r = Router();
  r.use(rateLimit({ windowMs: 60_000, limit: config.agentRateLimitPerMin, standardHeaders: true, legacyHeaders: false }));

  r.post(
    "/chat",
    wrap(async (req, res) => {
      const token = bearerFrom(req.header("authorization"));
      const user = await authenticate(token);
      const body = parse(
        z.object({ message: z.string().min(1).max(2000), conversation_id: z.string().max(40).optional() }),
        req.body
      );
      const mcpUrl = config.mcpInternalUrl || `http://127.0.0.1:${(req.socket.localPort as number) || config.port}/mcp`;

      res.status(200).set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      const send = (e: AgentEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      try {
        await runAgent({
          user,
          token: token!,
          message: body.message,
          conversationId: body.conversation_id,
          mcpUrl,
          emit: send,
        });
      } catch (e: any) {
        const msg = e instanceof AppError ? e.message : "The assistant hit an error. Please try again.";
        if (!(e instanceof AppError)) console.error("[agent]", e?.message ?? e);
        send({ type: "error", message: msg });
        send({ type: "done" });
      }
      res.end();
    })
  );

  r.get(
    "/conversations",
    wrap(async (req, res) => {
      const user = await authenticate(bearerFrom(req.header("authorization")));
      const list: any[] = await Conversation.find({ userId: user._id }).sort({ updatedAt: -1 }).limit(20).lean();
      res.json({ conversations: list.map((c) => ({ id: String(c._id), title: c.title, updated_at: c.updatedAt })) });
    })
  );

  return r;
}

export { toErrorBody };
