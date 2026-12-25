import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * The agent talks to the very same /mcp endpoint that external MCP clients use,
 * authenticated with the end user's own bearer token.
 */
export async function connectMcp(url: string, token: string) {
  const client = new Client({ name: "genie-agent", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

export interface McpCallResult {
  ok: boolean;
  data: any;
}

export async function callTool(client: Client, name: string, args: Record<string, unknown>): Promise<McpCallResult> {
  const res: any = await client.callTool({ name, arguments: args });
  const text = (res.content ?? []).find((c: any) => c.type === "text")?.text ?? "";
  let data: any = res.structuredContent;
  if (!data) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: { code: "TOOL_ERROR", message: text || "Tool failed" } };
    }
  }
  return { ok: !res.isError, data };
}
