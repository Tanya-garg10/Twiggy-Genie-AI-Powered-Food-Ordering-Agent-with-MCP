"use client";
import { Check, Clock, MapPin, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, streamOrders } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Order } from "@/lib/types";

const STEPS = [
  ["PLACED", "Placed"],
  ["ACCEPTED", "Accepted"],
  ["PREPARING", "Preparing"],
  ["OUT_FOR_DELIVERY", "On the way"],
  ["DELIVERED", "Delivered"],
] as const;

function Tracker({ order }: { order: Order }) {
  if (order.status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">
        <XCircle size={16} /> Cancelled
      </div>
    );
  }
  const idx = STEPS.findIndex(([s]) => s === order.status);
  return (
    <ol className="flex items-start justify-between gap-1" aria-label="Order progress">
      {STEPS.map(([s, label], i) => {
        const done = i <= idx;
        return (
          <li key={s} className="flex flex-1 flex-col items-center gap-1.5 text-center">
            <div className="relative flex w-full items-center">
              <div className={`h-0.5 flex-1 ${i === 0 ? "opacity-0" : done ? "bg-lime" : "bg-white/10"}`} />
              <div
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs transition ${
                  done ? "bg-lime text-black" : "bg-white/10 text-mute"
                } ${i === idx && s !== "DELIVERED" ? "ring-4 ring-lime/25" : ""}`}
              >
                {done ? <Check size={14} /> : i + 1}
              </div>
              <div className={`h-0.5 flex-1 ${i === STEPS.length - 1 ? "opacity-0" : i < idx ? "bg-lime" : "bg-white/10"}`} />
            </div>
            <span className={`text-[11px] ${done ? "text-cream" : "text-mute"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function OrdersPage() {
  const { toast } = useSession();
  const [orders, setOrders] = useState<Order[] | null>(null);

  const load = useCallback(async () => {
    try {
      setOrders((await api.orders()).orders);
    } catch {
      /* keep previous */
    }
  }, []);

  const [live, setLive] = useState(false);
  useEffect(() => {
    // Preferred: server-sent events from the backend simulator. Fallback: poll every 4 s.
    let poll: ReturnType<typeof setInterval> | null = null;
    load();
    const stop = streamOrders(
      (o) => {
        setOrders(o);
        setLive(true);
      },
      () => {
        setLive(false);
        if (!poll) poll = setInterval(load, 4000);
      }
    );
    return () => {
      stop();
      if (poll) clearInterval(poll);
    };
  }, [load]);

  async function cancel(id: string) {
    if (!confirm("Cancel this order?")) return;
    try {
      await api.cancel(id);
      toast("Order cancelled");
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not cancel", "err");
      load();
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Orders</h1>
      <p className="mt-1 flex items-center gap-2 text-sm text-mute">
        <span className={`inline-block h-2 w-2 rounded-full ${live ? "animate-pulse bg-lime" : "bg-mute"}`} />
        {live ? "Live: updates pushed from the order simulator" : "Refreshing every few seconds"}
      </p>
      {orders === null ? (
        <div className="mt-10 flex justify-center gap-1.5"><span className="dot" /><span className="dot" /><span className="dot" /></div>
      ) : orders.length === 0 ? (
        <div className="glass mt-8 rounded-3xl p-10 text-center text-mute">No orders yet. Ask Genie to get you something.</div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((o) => (
            <article key={o.order_id} className="glass rise rounded-3xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-display text-lg font-bold">{o.restaurant.name}</div>
                  <div className="text-xs text-mute">{o.order_id} · {new Date(o.placed_at).toLocaleString()}</div>
                </div>
                <div className="text-right">
                  <div className="font-display text-xl font-extrabold text-lime tabular-nums">₹{o.total}</div>
                  <div className="text-[11px] text-mute">{o.status.replaceAll("_", " ")}</div>
                </div>
              </div>
              <div className="my-4"><Tracker order={o} /></div>
              {o.status !== "CANCELLED" && o.status !== "DELIVERED" && (
                <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
                  <div className="h-full rounded-full bg-gradient-to-r from-ember to-lime transition-all duration-1000" style={{ width: `${(STEPS.findIndex(([s]) => s === o.status) + 0.5) * 20}%` }} />
                </div>
              )}
              <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
                {o.status === "DELIVERED" ? <span className="text-lime">Delivered</span> : o.status !== "CANCELLED" && <span>Estimated arrival {new Date(o.estimated_delivery_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>}
                {o.history.map((h) => <span key={h.status}>{h.status.replaceAll("_", " ").toLowerCase()} {new Date(h.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>)}
              </div>
              <ul className="space-y-1 text-sm">
                {o.items.map((i) => (
                  <li key={i.dish_id} className="flex justify-between text-mute">
                    <span><b className="text-cream">{i.quantity}×</b> {i.name}</span>
                    <span className="tabular-nums">₹{i.unit_price * i.quantity}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-mute">
                <span className="flex items-center gap-1"><Clock size={12} /> ETA {o.eta_minutes} min</span>
                <span className="flex items-center gap-1"><MapPin size={12} /> {o.delivery_address}</span>
                {o.can_cancel && (
                  <button onClick={() => cancel(o.order_id)} className="rounded-xl bg-red-500/15 px-3 py-1.5 font-semibold text-red-300 transition hover:bg-red-500/25">
                    Cancel order
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

