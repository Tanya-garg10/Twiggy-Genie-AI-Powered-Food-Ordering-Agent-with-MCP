"use client";
import { Clock, Minus, Plus, ShoppingBag, Wallet, X } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import Link from "next/link";
import { SafeOrderPanel } from "./SafeOrderPanel";

export function CartContent() {
  const { cart, refreshCart, toast } = useSession();
  const [busy, setBusy] = useState<string | null>(null);

  async function setQty(dish_id: string, quantity: number) {
    setBusy(dish_id);
    try {
      await api.addToCart({ dish_id, quantity, mode: "set" });
      await refreshCart();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not update cart", "err");
    } finally {
      setBusy(null);
    }
  }

  if (!cart || !cart.items.length) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div>
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-white/5">
            <ShoppingBag className="text-mute" />
          </div>
          <div className="font-display text-lg font-bold">Your cart is empty</div>
          <p className="mt-1 text-sm text-mute">Ask Genie for something tasty, or browse Explore.</p>
        </div>
      </div>
    );
  }
  const over = cart.budget_remaining !== null && cart.budget_remaining < 0;
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3">
        <div className="text-xs uppercase tracking-widest text-mute">From</div>
        <div className="font-display text-lg font-bold">{cart.restaurant?.name}</div>
        <div className="text-xs text-mute">{cart.restaurant?.cuisine}</div>
      </div>
      <ul className="scroll-thin -mr-2 flex-1 space-y-2.5 overflow-y-auto pr-2">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="rise flex items-center gap-3 rounded-2xl bg-white/5 p-3">
            <span
              className={`h-3 w-3 shrink-0 rounded-sm border-2 ${
                i.veg_type === "nonveg" ? "border-red-400" : "border-lime"
              }`}
              title={i.veg_type}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{i.name}</div>
              <div className="text-xs text-mute">₹{i.unit_price} each</div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                disabled={busy === i.dish_id}
                onClick={() => setQty(i.dish_id, i.quantity - 1)}
                className="grid h-7 w-7 place-items-center rounded-lg bg-white/10 transition hover:bg-white/20"
                aria-label="Decrease"
              >
                {i.quantity === 1 ? <X size={13} /> : <Minus size={13} />}
              </button>
              <span className="w-5 text-center text-sm font-bold tabular-nums">{i.quantity}</span>
              <button
                disabled={busy === i.dish_id}
                onClick={() => setQty(i.dish_id, i.quantity + 1)}
                className="grid h-7 w-7 place-items-center rounded-lg bg-white/10 transition hover:bg-white/20"
                aria-label="Increase"
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="w-14 text-right text-sm font-semibold tabular-nums">₹{i.line_total}</div>
          </li>
        ))}
      </ul>
      <div className="mt-4 space-y-2 rounded-2xl bg-black/30 p-4 text-sm">
        <Row k="Subtotal" v={`₹${cart.subtotal}`} />
        <Row k="Delivery" v={cart.delivery_fee ? `₹${cart.delivery_fee}` : "Free"} />
        <div className="h-px bg-line" />
        <div className="flex items-baseline justify-between">
          <span className="font-display font-bold">Total</span>
          <span className="font-display text-2xl font-extrabold text-lime tabular-nums">₹{cart.total}</span>
        </div>
        <div className="flex items-center justify-between text-xs text-mute">
          <span className="flex items-center gap-1">
            <Clock size={12} /> ETA {cart.eta_minutes} min
          </span>
          {cart.budget !== null && (
            <span className={`flex items-center gap-1 ${over ? "text-red-300" : ""}`}>
              <Wallet size={12} /> ₹{cart.budget_remaining} left of ₹{cart.budget}
            </span>
          )}
        </div>
      </div>
      <div className="mt-3"><SafeOrderPanel safety={cart.safety} compact /></div>
      <Link href="/cart" className="btn-ember mt-3 block rounded-2xl py-2.5 text-center text-sm">
        Review &amp; order
      </Link>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between text-mute">
    <span>{k}</span>
    <span className="tabular-nums text-cream">{v}</span>
  </div>
);

export function CartPanel() {
  return (
    <aside className="glass sticky top-0 hidden h-[calc(100vh-var(--banner,0px))] w-[22rem] shrink-0 flex-col border-y-0 border-r-0 p-5 xl:flex">
      <div className="mb-4 flex items-center gap-2 font-display text-xl font-extrabold">
        <ShoppingBag size={20} className="text-ember" /> Live cart
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <CartContent />
      </div>
    </aside>
  );
}

