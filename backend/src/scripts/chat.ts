/** Tiny CLI to talk to the agent: tsx src/scripts/chat.ts "message" [conversation_id] [token] */
const base = process.env.BASE_URL || "http://127.0.0.1:4000";

async function main() {
  const [message, conv, tokenArg] = process.argv.slice(2);
  let token = tokenArg;
  if (!token) {
    const r = await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
    });
    token = (await r.json()).token;
    console.log("TOKEN", token);
  }
  const res = await fetch(base + "/api/agent/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, conversation_id: conv || undefined }),
  });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, "");
      buf = buf.slice(i + 2);
      const e = JSON.parse(line);
      if (e.type === "text") process.stdout.write(e.delta);
      else if (e.type === "tool_call") console.log(`\n[call] ${e.name} ${JSON.stringify(e.args)}`);
      else if (e.type === "tool_result") console.log(`[result] ${e.ok ? "ok" : "ERR"} ${JSON.stringify(e.result).slice(0, 200)}`);
      else console.log(`\n[${e.type}]`, e.conversation_id ?? e.message ?? JSON.stringify(e));
    }
  }
}
main();
