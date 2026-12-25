"use client";
import { AlertTriangle, Clock, MapPin, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { Preview } from "@/lib/types";
import { SafeOrderPanel } from "./SafeOrderPanel";

export function PreviewModal({
  preview,
  onConfirm,
  onClose,
}: {
  preview: Preview;
  onConfirm: (highValueAck: boolean) => void;
  onClose: () => void;
}) {
  const [left, setLeft] = useState(() => Math.max(0, Math.floor((new Date(preview.expires_at).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.floor((new Date(preview.expires_at).getTime() - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [preview.expires_at]);
  const expired = left === 0;
  const [ack, setAck] = useState(false);
  const needAck = preview.requires_high_value_ack;

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/70 p-0 backdrop-blur-sm sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Confirm your order">
      <div className="glass rise scroll-thin max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-6 sm:rounded-3xl">
        <div className="text-xs font-bold uppercase tracking-[0.18em] text-ember">Review before ordering</div>
        <h2 className="mt-1 font-display text-2xl font-extrabold">{preview.restaurant.name}</h2>
        <ul className="mt-4 space-y-2">
          {preview.items.map((i) => (
            <li key={i.dish_id} className="flex justify-between text-sm">
              <span>
                <span className="mr-2 font-bold text-lime">{i.quantity}×</span>
                {i.name}
              </span>
              <span className="tabular-nums">₹{i.line_total}</span>
            </li>
          ))}
        </ul>
        <div className="my-4 h-px bg-line" />
        <div className="flex items-baseline justify-between">
          <span className="font-display font-bold">Total</span>
          <span className="font-display text-3xl font-extrabold text-lime tabular-nums">₹{preview.total}</span>
        </div>
        <div className="mt-3 space-y-1.5 text-xs text-mute">
          <div className="flex items-center gap-2"><Clock size={13} /> Arrives in about {preview.eta_minutes} min</div>
          <div className="flex items-center gap-2"><MapPin size={13} /> {preview.delivery_address}</div>
          <div className="flex items-center gap-2"><ShieldCheck size={13} className="text-lime" /> Checked against your diet, allergens and budget</div>
        </div>
        <div className="mt-4"><SafeOrderPanel safety={preview.safety} compact /></div>
        {needAck && (
          <label className="mt-4 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300/40 bg-amber-300/10 p-3 text-xs text-amber-100">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              <input type="checkbox" className="mr-2 accent-orange-500" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              This order is above ₹{preview.high_value_threshold}. I confirm the total of ₹{preview.total} is intended.
            </span>
          </label>
        )}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button onClick={onClose} className="rounded-2xl bg-white/10 py-3 font-semibold transition hover:bg-white/15">
            Not yet
          </button>
          <button onClick={() => onConfirm(needAck && ack)} disabled={expired || (needAck && !ack)} className="btn-ember rounded-2xl py-3">
            {expired ? "Expired" : "Confirm & place"}
          </button>
        </div>
        <div className="mt-3 text-center text-[11px] text-mute">
          {expired ? "Ask Genie for a fresh preview." : `Confirmation valid for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
        </div>
      </div>
    </div>
  );
}

