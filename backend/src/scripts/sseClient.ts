export interface ChatOutcome {
  conversationId: string;
  text: string;
  toolCalls: { name: string; args: any; ok: boolean; result: any }[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  error?: string;
}

/** Calls POST /api/agent/chat and folds the SSE stream into one outcome. */
export async function chatTurn(
  base: string,
  token: string,
  message: string,
  conversationId?: string
): Promise<ChatOutcome> {
  const t0 = Date.now();
  const out: ChatOutcome = {
    conversationId: conversationId ?? "",
    text: "",
    toolCalls: [],
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: 0,
  };
  const res = await fetch(base + "/api/agent/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, conversation_id: conversationId }),
  });
  if (!res.ok || !res.body) {
    out.error = `HTTP ${res.status}`;
    out.latencyMs = Date.now() - t0;
    return out;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const calls = new Map<string, { name: string; args: any; ok: boolean; result: any }>();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, "");
      buf = buf.slice(i + 2);
      let e: any;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (e.type === "conversation") out.conversationId = e.conversation_id;
      else if (e.type === "text") out.text += e.delta;
      else if (e.type === "tool_call") calls.set(e.id, { name: e.name, args: e.args, ok: false, result: null });
      else if (e.type === "tool_result") {
        const c = calls.get(e.id);
        if (c) Object.assign(c, { ok: e.ok, result: e.result });
      } else if (e.type === "usage") {
        out.inputTokens = e.input_tokens;
        out.outputTokens = e.output_tokens;
        out.costUsd = e.cost_usd;
      } else if (e.type === "error") out.error = e.message;
    }
  }
  out.toolCalls = [...calls.values()];
  out.latencyMs = Date.now() - t0;
  return out;
}
