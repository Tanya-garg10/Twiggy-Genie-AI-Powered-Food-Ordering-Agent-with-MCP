"use client";
import { CheckCircle2, ChevronDown, Loader2, ShieldAlert, Wrench } from "lucide-react";
import { useState } from "react";
import type { ToolCall } from "@/lib/types";

const LABEL: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading menu",
  add_to_cart: "Updating cart",
  view_cart: "Checking cart",
  preview_order: "Building order preview",
  place_order: "Placing order",
  track_order: "Tracking order",
  cancel_order: "Cancelling order",
};

function summarize(t: ToolCall): string {
  const r = t.result;
  if (t.status === "running") return "running…";
  if (t.status === "error") return r?.error?.message ?? "failed";
  switch (t.name) {
    case "search_restaurants":
      return `${r.total_matches} restaurant(s) matched`;
    case "get_menu":
      return `${r.dishes?.length ?? 0} dishes (${r.hidden_for_your_profile} hidden for your profile)`;
    case "add_to_cart":
    case "view_cart":
      return `${r.item_count} item(s), ₹${r.total}`;
    case "preview_order":
      return `₹${r.total}, ETA ${r.eta_minutes} min`;
    case "place_order":
    case "track_order":
    case "cancel_order":
      return `${r.order_id} · ${r.status}`;
  }
  return "done";
}

export function ToolTrace({ tools, decision, retry }: { tools: ToolCall[]; decision?: string[]; retry?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!tools.length && !retry) return null;
  return (
    <div className="mb-3 rounded-2xl border border-line bg-black/25 p-2.5" aria-label="MCP tool-call trace">
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-mute">
        <Wrench size={11} /> MCP tool calls
      </div>
      {retry && (
        <div role="status" className="mb-1.5 flex items-center gap-2 rounded-xl bg-amber-300/10 px-2.5 py-1.5 text-xs text-amber-200">
          <Loader2 size={13} className="animate-spin" /> {retry}
        </div>
      )}
      <ul className="space-y-1">
        {tools.map((t) => {
          const blocked = t.status === "error";
          return (
            <li key={t.id} className="rise">
              <button
                onClick={() => setOpen(open === t.id ? null : t.id)}
                className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition hover:bg-white/5"
              >
                {t.status === "running" ? (
                  <Loader2 size={14} className="animate-spin text-ember" />
                ) : blocked ? (
                  <ShieldAlert size={14} className="text-amber-300" />
                ) : (
                  <CheckCircle2 size={14} className="text-lime" />
                )}
                <code className="font-semibold text-cream">{t.name}</code>
                <span className="truncate text-mute">{summarize(t)}</span>
                {t.ms !== undefined && <span className="ml-auto shrink-0 text-[10px] text-mute">{t.ms} ms</span>}
                <ChevronDown size={12} className={`shrink-0 text-mute transition ${open === t.id ? "rotate-180" : ""}`} />
              </button>
              {open === t.id && (
                <div className="mx-2 mb-1 space-y-1.5 rounded-xl bg-black/40 p-2.5 text-[11px]">
                  <div className="text-mute">{LABEL[t.name] ?? t.name} · arguments</div>
                  <pre className="scroll-thin max-h-28 overflow-auto whitespace-pre-wrap text-cream/90">{JSON.stringify(t.args, null, 2)}</pre>
                  <div className="text-mute">result</div>
                  <pre className="scroll-thin max-h-48 overflow-auto whitespace-pre-wrap text-cream/80">
                    {JSON.stringify(t.result ?? null, null, 2)}
                  </pre>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {decision && decision.length > 0 && (
        <div className="mt-2 rounded-xl bg-white/[0.04] p-2.5 text-xs">
          <div className="mb-1 font-bold uppercase tracking-[0.14em] text-[10px] text-mute">Agent decision summary</div>
          <ol className="list-decimal space-y-0.5 pl-4 text-cream/85">
            {decision.map((d, i) => <li key={i}>{d}</li>)}
          </ol>
        </div>
      )}
    </div>
  );
}

