"use client";
import { Clock, Copy, Minus, Plus, ShoppingBag, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PreviewModal } from "@/components/PreviewModal";
import { SafeOrderPanel } from "@/components/SafeOrderPanel";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Preview } from "@/lib/types";

export default function CartPage() {
  const { cart, refreshCart, toast } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [groupLink, setGroupLink] = useState<{ code: string; url: string } | null>(null);

  async function setQty(dish_id: string, quantity: number) {
    setBusy(dish_id);
    try {
      await api.addToCart({ dish_id, quantity, mode: "set" });
      await refreshCart();
      setPreview(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not update cart", "err");
    } finally {
      setBusy(null);
    }
  }

  async function doPreview(allow_duplicate = false) {
    setError(null);
    setBusy("preview");
    try {
      setPreview(await api.preview({ allow_duplicate }));
      await refreshCart();
    } catch (e) {
      if (e instanceof ApiError) setError({ code: e.code, message: e.message });
      else toast("Could not reach the server", "err");
      await refreshCart();
    } finally {
      setBusy(null);
    }
  }

  async function confirm(ack: boolean) {
    if (!preview) return;
    setPlacing(true);
    try {
      const o = await api.placeOrder(preview.confirmation_id, preview.requires_high_value_ack ? ack : undefined);
      toast(`Order ${o.order_id} placed`);
      setPreview(null);
      await refreshCart();
      router.push("/orders");
    } catch (e) {
      if (e instanceof ApiError) setError({ code: e.code, message: e.message });
      setPreview(null);
      await refreshCart();
    } finally {
      setPlacing(false);
    }
  }

  async function startGroup() {
    try {
      const g = await api.createGroup(cart?.restaurant?.id);
      setGroupLink({ code: g.code, url: `${window.location.origin}/group/${g.code}` });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not start a group order", "err");
    }
  }

  if (!cart) return <div className="p-10 text-mute">Loading cart…</div>;
  const empty = cart.items.length === 0;
  const unsafe = cart.safety && !cart.safety.ok;

  return (
    <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Smart cart</h1>
      <p className="mt-1 text-sm text-mute">Every change is validated by the server against your diet, allergens, budget and the restaurant.</p>

      {empty ? (
        <div className="glass mt-8 rounded-3xl p-10 text-center">
          <ShoppingBag className="mx-auto text-mute" />
          <p className="mt-3 font-display text-lg font-bold">Your cart is empty</p>
          <div className="mt-4 flex justify-center gap-3">
            <Link href="/chat" className="btn-ember rounded-2xl px-5 py-2.5 text-sm">Ask Genie</Link>
            <Link href="/explore" className="rounded-2xl bg-white/10 px-5 py-2.5 text-sm font-semibold hover:bg-white/15">Explore</Link>
          </div>
        </div>
      ) : (
        <>
          <section className="glass mt-6 rounded-3xl p-5">
            <div className="text-xs uppercase tracking-widest text-mute">From</div>
            <div className="font-display text-xl font-bold">{cart.restaurant?.name}</div>
            <div className="text-xs text-mute">{cart.restaurant?.cuisine} · {cart.restaurant?.distance_km} km</div>
            <ul className="mt-4 space-y-2.5">
              {cart.items.map((i) => (
                <li key={i.dish_id} className="rise flex items-center gap-3 rounded-2xl bg-white/5 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{i.name}</div>
                    <div className="text-xs text-mute">₹{i.unit_price} each</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button disabled={busy === i.dish_id} onClick={() => setQty(i.dish_id, i.quantity - 1)} aria-label={`Decrease ${i.name}`} className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 hover:bg-white/20"><Minus size={14} /></button>
                    <span className="w-6 text-center font-bold tabular-nums">{i.quantity}</span>
                    <button disabled={busy === i.dish_id} onClick={() => setQty(i.dish_id, i.quantity + 1)} aria-label={`Increase ${i.name}`} className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 hover:bg-white/20"><Plus size={14} /></button>
                  </div>
                  <div className="w-16 text-right font-semibold tabular-nums">₹{i.line_total}</div>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1.5 rounded-2xl bg-black/30 p-4 text-sm">
              <div className="flex justify-between text-mute"><dt>Subtotal</dt><dd className="tabular-nums text-cream">₹{cart.subtotal}</dd></div>
              <div className="flex justify-between text-mute"><dt>Delivery fee</dt><dd className="tabular-nums text-cream">{cart.delivery_fee ? `₹${cart.delivery_fee}` : "Free"}</dd></div>
              <div className="flex justify-between text-mute"><dt>Taxes &amp; other charges</dt><dd className="text-cream">None</dd></div>
              <div className="h-px bg-line" />
              <div className="flex items-baseline justify-between"><dt className="font-display font-bold">Total</dt><dd className="font-display text-2xl font-extrabold text-lime tabular-nums">₹{cart.total}</dd></div>
              <div className="flex flex-wrap justify-between gap-2 pt-1 text-xs text-mute">
                <span className="flex items-center gap-1"><Clock size={12} /> Arrives in about {cart.eta_minutes} min</span>
                {cart.budget !== null && <span className="flex items-center gap-1"><Wallet size={12} /> ₹{cart.budget_remaining} left of ₹{cart.budget}</span>}
              </div>
            </dl>
          </section>

          <div className="mt-4"><SafeOrderPanel safety={cart.safety} /></div>

          {error && (
            <div role="alert" className="mt-4 rounded-2xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">
              <div className="font-semibold">{error.code.replaceAll("_", " ")}</div>
              <div>{error.message}</div>
              {error.code === "DUPLICATE_ORDER" && (
                <button onClick={() => doPreview(true)} className="mt-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20">I do want another one</button>
              )}
            </div>
          )}

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button onClick={() => doPreview()} disabled={busy === "preview" || !!unsafe} className="btn-ember rounded-2xl py-3.5">
              {busy === "preview" ? "Checking…" : unsafe ? "Fix the failed checks first" : "Preview & confirm order"}
            </button>
            <button onClick={startGroup} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-3.5 font-semibold transition hover:bg-white/15">
              <Users size={16} /> Start a group order
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-mute">Nothing is ordered until you confirm the preview. Group orders also end here for a final preview.</p>
        </>
      )}

      {groupLink && (
        <div className="glass rise mt-5 rounded-2xl p-4 text-sm">
          <div className="font-semibold">Share this link with friends</div>
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-black/30 p-2.5 text-xs">
            <code className="flex-1 truncate">{groupLink.url}</code>
            <button aria-label="Copy link" onClick={() => navigator.clipboard.writeText(groupLink.url).then(() => toast("Link copied"))}><Copy size={14} /></button>
          </div>
          <Link href={`/group/${groupLink.code}`} className="mt-2 inline-block text-xs text-ember">Open the group page (check out from there)</Link>
        </div>
      )}

      {preview && <PreviewModal preview={preview} onClose={() => setPreview(null)} onConfirm={placing ? () => {} : confirm} />}
    </div>
  );
}
