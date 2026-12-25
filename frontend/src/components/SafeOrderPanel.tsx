"use client";
import { AlertTriangle, CheckCircle2, Circle, ShieldCheck, XCircle } from "lucide-react";
import type { Safety, SafetyCheck } from "@/lib/types";

const ICON: Record<SafetyCheck["status"], React.ReactNode> = {
  pass: <CheckCircle2 size={16} className="text-lime" />,
  fail: <XCircle size={16} className="text-red-400" />,
  warn: <AlertTriangle size={16} className="text-amber-300" />,
  pending: <Circle size={16} className="text-mute" />,
};

/** Shows the backend's real validation report (diet, allergen, budget, availability, ETA, confirmation). */
export function SafeOrderPanel({ safety, compact }: { safety?: Safety; compact?: boolean }) {
  if (!safety) return null;
  const failed = safety.checks.filter((c) => c.status === "fail").length;
  return (
    <section aria-label="SafeOrder validation" className={`rounded-2xl border border-line bg-black/25 ${compact ? "p-3" : "p-4"}`}>
      <header className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em]">
        <ShieldCheck size={14} className={failed ? "text-red-400" : "text-lime"} />
        <span className="text-mute">SafeOrder checks</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] ${failed ? "bg-red-500/20 text-red-300" : "bg-lime/15 text-lime"}`}>
          {failed ? `${failed} failed` : "all clear"}
        </span>
      </header>
      <ul className="space-y-1.5">
        {safety.checks.map((c, i) => (
          <li key={`${c.id}-${i}`} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5 shrink-0">{ICON[c.status]}</span>
            <div className="min-w-0">
              <div className="font-semibold text-cream">{c.label}</div>
              {(!compact || c.status !== "pass") && <div className="text-mute">{c.detail}</div>}
            </div>
          </li>
        ))}
      </ul>
      {safety.rejected_items.length > 0 && (
        <div className="mt-3 rounded-xl bg-red-500/10 p-2.5 text-xs text-red-200">
          <div className="mb-1 font-semibold">Rejected items</div>
          {safety.rejected_items.map((r) => (
            <div key={r.dish_id}>
              <b>{r.name}</b>: {r.reason}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
