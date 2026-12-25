import crypto from "node:crypto";
import { ToolLog } from "../models";

/** Persists every MCP tool call (any client) so users can inspect what ran on their behalf. */
export async function logToolCall(entry: {
  userId: any;
  tool: string;
  args: unknown;
  ok: boolean;
  errorCode?: string;
  result: unknown;
  ms: number;
}) {
  try {
    const preview = JSON.stringify(entry.result ?? null);
    await ToolLog.create({
      userId: entry.userId,
      requestId: crypto.randomBytes(6).toString("hex"),
      tool: entry.tool,
      args: entry.args,
      ok: entry.ok,
      errorCode: entry.errorCode,
      resultPreview: preview.length > 1500 ? preview.slice(0, 1500) + "…" : preview,
      ms: entry.ms,
    });
  } catch (e) {
    console.error("[toolLog]", (e as Error).message); // logging must never break a tool call
  }
}

export async function listToolLogs(user: any, limit = 50) {
  const rows: any[] = await ToolLog.find({ userId: user._id }).sort({ at: -1 }).limit(Math.min(limit, 200)).lean();
  return rows.map((r) => ({
    id: String(r._id),
    request_id: r.requestId,
    tool: r.tool,
    args: r.args,
    ok: r.ok,
    error_code: r.errorCode ?? null,
    result_preview: r.resultPreview,
    ms: r.ms,
    at: new Date(r.at).toISOString(),
  }));
}
