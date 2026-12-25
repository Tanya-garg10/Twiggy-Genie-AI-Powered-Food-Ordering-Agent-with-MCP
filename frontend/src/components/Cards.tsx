"use client";
import { Clock, Flame, Heart, MapPin, Plus, Star } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { cuisineImage } from "@/lib/images";
import { useSession } from "@/lib/session";
import type { Dish, Restaurant, SearchRestaurant } from "@/lib/types";

export const VegMark = ({ type }: { type: string }) => (
  <span
    title={type}
    className={`grid h-4 w-4 shrink-0 place-items-center rounded-[4px] border-2 ${
      type === "nonveg" ? "border-red-400" : type === "egg" ? "border-amber-300" : "border-lime"
    }`}
  >
    <span
      className={`h-1.5 w-1.5 rounded-full ${type === "nonveg" ? "bg-red-400" : type === "egg" ? "bg-amber-300" : "bg-lime"}`}
    />
  </span>
);

export const Spice = ({ level }: { level: number }) => (
  <span className="flex items-center" title={`Spice ${level}/5`}>
    {Array.from({ length: 5 }).map((_, i) => (
      <Flame key={i} size={11} className={i < level ? "text-ember" : "text-white/15"} />
    ))}
  </span>
);

export function AddDishButton({ dish, restaurantName }: { dish: Dish; restaurantName?: string }) {
  const { refreshCart, toast, cart } = useSession();
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try {
      try {
        await api.addToCart({ dish_id: dish.id, quantity: 1 });
      } catch (e) {
        if (e instanceof ApiError && e.code === "CART_RESTAURANT_MISMATCH") {
          if (!confirm("Your cart has items from another restaurant. Start a new cart with this dish?")) return;
          await api.addToCart({ dish_id: dish.id, quantity: 1, replace_cart: true });
        } else throw e;
      }
      await refreshCart();
      toast(`Added ${dish.name}${restaurantName ? ` from ${restaurantName}` : ""}`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not add", "err");
    } finally {
      setBusy(false);
    }
  }
  void cart;
  return (
    <button
      onClick={add}
      disabled={busy}
      aria-label={`Add ${dish.name}`}
      className="btn-lime grid h-8 w-8 shrink-0 place-items-center rounded-xl"
    >
      <Plus size={16} />
    </button>
  );
}

export function FavButton({ dishId }: { dishId: string }) {
  const { favs, setFav, toast } = useSession();
  const [busy, setBusy] = useState(false);
  const on = favs.has(dishId);
  async function toggle() {
    setBusy(true);
    try {
      await api.favourite(dishId, !on);
      setFav(dishId, !on);
      toast(!on ? "Saved to favourites" : "Removed from favourites");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not save", "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button onClick={toggle} disabled={busy} aria-label={on ? "Remove favourite" : "Save favourite"} aria-pressed={on} className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/8 transition hover:bg-white/15">
      <Heart size={15} className={on ? "fill-ember text-ember" : "text-mute"} />
    </button>
  );
}

export function DishRow({ dish, restaurantName, compact }: { dish: Dish; restaurantName?: string; compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 transition hover:bg-white/[0.07]">
      <VegMark type={dish.veg_type} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{dish.name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mute">
          <Spice level={dish.spice_level} />
          <span className="flex items-center gap-1">
            <Star size={11} className="fill-ember text-ember" /> {dish.rating}
          </span>
          <span className="flex items-center gap-1">
            <Clock size={11} /> {dish.eta_minutes} min
          </span>
          {dish.allergens.length > 0 && <span>Contains {dish.allergens.join(", ")}</span>}
        </div>
        {!compact && dish.why && dish.why.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {dish.why.map((w) => (
              <span key={w} className="rounded-full bg-lime/10 px-2 py-0.5 text-[10px] text-lime">
                {w}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="font-display text-base font-extrabold tabular-nums">₹{dish.price}</div>
      <AddDishButton dish={dish} restaurantName={restaurantName} />
    </div>
  );
}

export function RestaurantCard({
  r,
  onOpen,
  compact,
}: {
  r: Restaurant | SearchRestaurant;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const s = r as SearchRestaurant;
  const eta = s.best_eta_minutes;
  return (
    <article className="glass group overflow-hidden rounded-3xl transition hover:-translate-y-0.5 hover:border-white/20">
      <div
        className={`relative ${compact ? "h-28" : "h-40"} bg-cover bg-center`}
        style={{ backgroundImage: `url(${cuisineImage(r.cuisine)})` }}
      >
        <div className="absolute inset-0 bg-gradient-to-t from-char/90 via-transparent" />
        <div className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold backdrop-blur">
          {r.cuisine}
        </div>
        <div className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-lime px-2 py-1 text-[11px] font-bold text-black">
          <Star size={11} className="fill-black" /> {r.rating}
        </div>
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-lg font-bold leading-tight">{r.name}</h3>
          <span className="shrink-0 text-xs text-mute">{"₹".repeat(r.price_band)}</span>
        </div>
        <div className="mt-1 flex items-center gap-3 text-xs text-mute">
          <span className="flex items-center gap-1">
            <MapPin size={12} /> {r.distance_km} km
          </span>
          {eta !== undefined && (
            <span className="flex items-center gap-1 text-lime">
              <Clock size={12} /> from {eta} min
            </span>
          )}
          {!r.is_open && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-red-300">Closed</span>}
        </div>
        {s.matching_dishes && s.matching_dishes.length > 0 && (
          <div className="mt-3 space-y-2">
            {s.matching_dishes.slice(0, compact ? 2 : 3).map((d) => (
              <DishRow key={d.id} dish={d} restaurantName={r.name} compact={compact} />
            ))}
          </div>
        )}
        {onOpen && (
          <button onClick={onOpen} className="mt-3 w-full rounded-xl bg-white/8 py-2 text-sm font-semibold transition hover:bg-white/15">
            View full menu
          </button>
        )}
      </div>
    </article>
  );
}


