"use client";
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DishRow, RestaurantCard } from "@/components/Cards";
import { api, ApiError } from "@/lib/api";
import { CUISINES } from "@/lib/images";
import { useSession } from "@/lib/session";
import type { Dish, Restaurant, SearchRestaurant } from "@/lib/types";

export default function ExplorePage() {
  const { user, toast } = useSession();
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [minRating, setMinRating] = useState("");
  const [sort, setSort] = useState("relevance");
  const [rows, setRows] = useState<SearchRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState<{ restaurant: Restaurant; dishes: Dish[]; hidden: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.search({
        query,
        cuisine,
        max_price: maxPrice,
        max_eta_minutes: maxEta,
        min_rating: minRating,
        sort_by: sort,
        limit: 24,
      });
      setRows(r.restaurants);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Search failed", "err");
    } finally {
      setLoading(false);
    }
  }, [query, cuisine, maxPrice, maxEta, minRating, sort, toast]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  async function openMenu(id: string) {
    try {
      const m = await api.menu(id);
      setMenu({ restaurant: m.restaurant, dishes: m.dishes, hidden: m.hidden_for_your_profile });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not load menu", "err");
    }
  }

  return (
    <div className="px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Explore {user?.profile.city}</h1>
      <p className="mt-1 text-sm text-mute">
        Only dishes that fit your <b className="text-cream">{user?.profile.diet}</b> diet
        {user && user.profile.allergens.length > 0 ? ` and ${user.profile.allergens.join(", ")}-free` : ""} are shown. Closed restaurants are hidden.
      </p>

      <div className="glass mt-5 grid gap-3 rounded-3xl p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <div className="relative sm:col-span-2 lg:col-span-3 2xl:col-span-2">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
          <input className="input !pl-9" placeholder="Biryani, dosa, paneer…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className="input" value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
          <option value="" className="bg-char">All cuisines</option>
          {CUISINES.map((c) => (
            <option key={c} className="bg-char">{c}</option>
          ))}
        </select>
        <input className="input" type="number" min={0} placeholder="Max ₹ / dish" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <input className="input" type="number" min={0} placeholder="Max ETA (min)" value={maxEta} onChange={(e) => setMaxEta(e.target.value)} />
        <select className="input" value={minRating} onChange={(e) => setMinRating(e.target.value)} aria-label="Minimum rating">
          <option value="" className="bg-char">Any rating</option>
          <option value="4" className="bg-char">4.0+</option>
          <option value="4.5" className="bg-char">4.5+</option>
        </select>
        <select className="input sm:col-span-2 lg:col-span-1 2xl:col-span-2" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="relevance" className="bg-char">Sort: relevance</option>
          <option value="rating" className="bg-char">Sort: rating</option>
          <option value="eta" className="bg-char">Sort: fastest</option>
          <option value="price" className="bg-char">Sort: cheapest</option>
        </select>
      </div>

      {loading ? (
        <div className="mt-10 flex justify-center gap-1.5">
          <span className="dot" /><span className="dot" /><span className="dot" />
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-10 text-center text-mute">Nothing matches those filters. Try loosening one.</p>
      ) : (
        <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((r) => (
            <RestaurantCard key={r.id} r={r} onOpen={() => openMenu(r.id)} />
          ))}
        </div>
      )}

      {menu && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={() => setMenu(null)}>
          <div className="glass scroll-thin rise h-full w-full max-w-lg overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="font-display text-2xl font-extrabold">{menu.restaurant.name}</h2>
                <div className="text-xs text-mute">
                  {menu.restaurant.cuisine} · ★ {menu.restaurant.rating} · {menu.restaurant.open_hours}
                </div>
                {menu.restaurant.description && <p className="mt-2 text-xs text-mute">{menu.restaurant.description}</p>}
                {menu.restaurant.description_flagged && (
                  <p className="mt-2 rounded-lg bg-amber-300/10 p-2 text-[11px] text-amber-200">
                    Suspicious instruction-like text was removed from this restaurant’s description.
                  </p>
                )}
              </div>
              <button onClick={() => setMenu(null)} aria-label="Close menu" className="rounded-lg p-1.5 hover:bg-white/10">
                <X size={18} />
              </button>
            </div>
            {menu.hidden > 0 && (
              <p className="mb-3 text-xs text-ember-soft">{menu.hidden} dishes hidden because they don’t fit your diet or allergens.</p>
            )}
            <div className="space-y-2">
              {menu.dishes.map((d) => (
                <DishRow key={d.id} dish={d} restaurantName={menu.restaurant.name} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
