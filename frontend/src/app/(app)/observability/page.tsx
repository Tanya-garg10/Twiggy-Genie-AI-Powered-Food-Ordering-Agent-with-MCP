"use client";
import { Activity, CheckCircle2, ChevronDown, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { API, api, ApiError, getToken } from "@/lib/api";
import type { ToolLogRow } from "@/lib/types";

export default function ObservabilityPage() {
  const [logs, setLogs] = useState<ToolLogRow[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);

  const load = useCallback(async () => {
    try {
      setLogs((await api.toolLogs(80)).logs);
      setErr("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not load logs");
    }
  }, []);
  useEffect(() => {
    load();
    if (!auto) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load, auto]);

  const failed = logs?.filter((l) => !l.ok).length ?? 0;
  const avg = logs?.length ? Math.round(logs.reduce((s, l) => s + l.ms, 0) / logs.length) : 0;
  return (
    <div className="mx-auto max-w-4xl px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold"><Activity className="text-ember" /> MCP observability</h1>
        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-mute"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-orange-500" /> Auto-refresh</label>
          <button onClick={load} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 font-semibold hover:bg-white/15"><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>
      <p className="mt-1 text-sm text-mute">
        Every MCP tool call made with your account, whether by Genie or by an external client (MCP Inspector, Claude Desktop), is recorded by the server with its input,
        output, status and duration. Endpoint: <code className="text-cream">{API}/mcp</code>
      </p>
      {err && <p role="alert" className="mt-4 text-red-300">{err}</p>}
      {logs && (
        <div className="mt-4 grid grid-cols-3 gap-3 text-center text-xs">
          <div className="glass rounded-2xl p-3"><div className="font-display text-2xl font-extrabold">{logs.length}</div>calls shown</div>
          <div className="glass rounded-2xl p-3"><div className={`font-display text-2xl font-extrabold ${failed ? "text-amber-300" : "text-lime"}`}>{failed}</div>rejected / errors</div>
          <div className="glass rounded-2xl p-3"><div className="font-display text-2xl font-extrabold">{avg} ms</div>average duration</div>
        </div>
      )}
      {!logs && !err && <div className="mt-8 flex gap-1.5"><span className="dot" /><span className="dot" /><span className="dot" /></div>}
      {logs && logs.length === 0 && <div className="glass mt-6 rounded-3xl p-8 text-center text-mute">No tool calls yet. Ask Genie for something, or connect an MCP client with your token (Profile page).</div>}
      <ul className="mt-4 space-y-2">
        {logs?.map((l) => (
          <li key={l.id} className="glass rise overflow-hidden rounded-2xl">
            <button onClick={() => setOpen(open === l.id ? null : l.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm">
              {l.ok ? <CheckCircle2 size={16} className="shrink-0 text-lime" /> : <XCircle size={16} className="shrink-0 text-amber-300" />}
              <code className="font-semibold">{l.tool}</code>
              {!l.ok && <span className="rounded bg-amber-300/15 px-1.5 py-0.5 text-[11px] text-amber-200">{l.error_code}</span>}
              <span className="ml-auto shrink-0 text-xs text-mute">{l.ms} ms · {new Date(l.at).toLocaleTimeString("en-IN")}</span>
              <ChevronDown size={14} className={`shrink-0 text-mute transition ${open === l.id ? "rotate-180" : ""}`} />
            </button>
            {open === l.id && (
              <div className="space-y-2 border-t border-line bg-black/30 p-4 text-xs">
                <div className="text-mute">request id {l.request_id}</div>
                <div className="font-semibold text-mute">Input</div>
                <pre className="scroll-thin max-h-40 overflow-auto whitespace-pre-wrap">{JSON.stringify(l.args, null, 2)}</pre>
                <div className="font-semibold text-mute">Output {l.result_preview.endsWith("…") ? "(truncated)" : ""}</div>
                <pre className="scroll-thin max-h-60 overflow-auto whitespace-pre-wrap">{(() => { try { return JSON.stringify(JSON.parse(l.result_preview.replace(/…$/, "")), null, 2); } catch { return l.result_preview; } })()}</pre>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-6 text-[11px] text-mute">Token in use: {getToken() ? "yours (hidden)" : "none"}. Logs are kept for 7 days.</p>
    </div>
  );
}
