"use client";
import { AlertTriangle, Info, OctagonAlert, PiggyBank } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Insights } from "@/lib/types";

function Meter({ label, spent, limit, pct, orders }: { label: string; spent: number; limit: number | null; pct: number | null; orders: number }) {
  const w = Math.min(pct ?? 0, 100);
  return (
    <div className="glass rounded-3xl p-5">
      <div className="text-xs uppercase tracking-widest text-mute">{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold tabular-nums">₹{spent}</div>
      <div className="text-xs text-mute">{orders} order(s){limit ? ` · limit ₹${limit}` : " · no limit set"}</div>
      {limit ? (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full transition-all duration-700 ${(pct ?? 0) >= 100 ? "bg-red-400" : (pct ?? 0) >= 80 ? "bg-amber-300" : "bg-lime"}`} style={{ width: `${w}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export default function InsightsPage() {
  const [data, setData] = useState<Insights | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.insights().then(setData).catch((e) => setErr(e instanceof ApiError ? e.message : "Could not load insights"));
  }, []);
  const ICON = { info: Info, warn: AlertTriangle, danger: OctagonAlert };
  return (
    <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8">
      <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold"><PiggyBank className="text-lime" /> Budget Guardian</h1>
      <p className="mt-1 text-sm text-mute">Computed from your real, non-cancelled orders. Daily and weekly limits raise alerts; your per-order budget is the one enforced at checkout.</p>
      {err && <p role="alert" className="mt-4 text-red-300">{err}</p>}
      {!data && !err && <div className="mt-8 flex gap-1.5"><span className="dot" /><span className="dot" /><span className="dot" /></div>}
      {data && (
        <>
          <div className="mt-5 space-y-2" aria-live="polite">
            {data.alerts.map((a, i) => {
              const I = ICON[a.level];
              return (
                <div key={i} className={`flex items-start gap-2 rounded-2xl border p-3 text-sm ${a.level === "danger" ? "border-red-400/40 bg-red-500/10 text-red-200" : a.level === "warn" ? "border-amber-300/40 bg-amber-300/10 text-amber-100" : "border-line bg-white/5 text-mute"}`}>
                  <I size={16} className="mt-0.5 shrink-0" /> {a.message}
                </div>
              );
            })}
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Meter label="Today" spent={data.today.spent} limit={data.today.limit} pct={data.today.percent_used} orders={data.today.orders} />
            <Meter label="This week" spent={data.this_week.spent} limit={data.this_week.limit} pct={data.this_week.percent_used} orders={data.this_week.orders} />
          </div>
          {data.average_order_value !== null && <p className="mt-4 text-sm text-mute">Average order value: <b className="text-cream">₹{data.average_order_value}</b></p>}
          {data.spend_by_cuisine.length > 0 && (
            <section className="glass mt-5 rounded-3xl p-5">
              <h2 className="font-display text-lg font-bold">Spend by cuisine (this week)</h2>
              <ul className="mt-3 space-y-2">
                {data.spend_by_cuisine.map((c) => (
                  <li key={c.cuisine} className="text-sm">
                    <div className="flex justify-between"><span>{c.cuisine}</span><span className="tabular-nums">₹{c.spent}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-ember" style={{ width: `${(c.spent / data.spend_by_cuisine[0].spent) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="glass mt-5 rounded-3xl p-5">
            <h2 className="font-display text-lg font-bold">Cheaper alternatives to what you ordered</h2>
            {data.cheaper_swaps.length === 0 ? (
              <p className="mt-2 text-sm text-mute">No cheaper like-for-like options found for this week's orders{data.this_week.orders === 0 ? " (you have no orders yet)" : ""}.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {data.cheaper_swaps.map((s) => (
                  <li key={s.ordered.dish_id} className="rounded-2xl bg-white/5 p-3 text-sm">
                    <div>You ordered <b>{s.ordered.name}</b> at ₹{s.ordered.unit_price}</div>
                    <div className="text-mute">{s.cheaper.name} at {s.cheaper.restaurant.name} is ₹{s.cheaper.price} <b className="text-lime">(save ₹{s.saves})</b></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="mt-4 text-[11px] text-mute">Set daily/weekly limits in <Link href="/profile" className="text-ember">Profile</Link>.</p>
        </>
      )}
    </div>
  );
}
