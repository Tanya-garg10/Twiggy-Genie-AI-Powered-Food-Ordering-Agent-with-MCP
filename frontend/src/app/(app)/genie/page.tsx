"use client";
import { ArrowUp, Clock, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DishRow, RestaurantCard } from "@/components/Cards";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Discover, Order, RecoDish } from "@/lib/types";

const MOODS = [
  { id: "comfort", label: "Comfort food", emoji: "🍛" },
  { id: "healthy", label: "Healthy eating", emoji: "🥗" },
  { id: "celebration", label: "Celebration", emoji: "🎉" },
  { id: "late_night", label: "Late-night cravings", emoji: "🌙" },
  { id: "quick", label: "Quick meal", emoji: "⚡" },
];

const PROMPTS = [
  "Order something spicy under ₹300 that arrives within 30 minutes. I'm vegetarian and allergic to peanuts.",
  "Genie, 250 rupaye ke andar kuch spicy veg khana suggest karo",
  "Order my usual",
  "Build me a combo for 2 people under ₹600",
];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Late-night cravings" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Late-night cravings";
}

export default function HomePage() {
  const { user, toast } = useSession();
  const router = useRouter();
  const [text, setText] = useState("");
  const [disc, setDisc] = useState<Discover | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [mood, setMood] = useState<string | null>(null);
  const [moodDishes, setMoodDishes] = useState<RecoDish[] | null>(null);
  const [loadingMood, setLoadingMood] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.discover().then(setDisc).catch((e) => setErr(e instanceof ApiError ? e.message : "Could not load discovery"));
    api.orders().then((r) => setOrders(r.orders.slice(0, 3))).catch(() => { });
  }, []);

  function ask(p: string) {
    if (!p.trim()) return;
    sessionStorage.setItem("tg_prefill", p.trim());
    router.push("/chat");
  }

  async function pickMood(id: string) {
    setMood(id);
    setLoadingMood(true);
    try {
      setMoodDishes((await api.recommend({ mood: id, limit: 4 })).recommendations);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not load picks", "err");
    } finally {
      setLoadingMood(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-6 sm:px-8">
      <section className="glass relative overflow-hidden rounded-[2rem] p-6 sm:p-9">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-ember/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-60 w-60 rounded-full bg-lime/10 blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-ember">
            <Sparkles size={14} /> {greeting()}, {user?.name.split(" ")[0]}
          </div>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
            What are you <span className="bg-gradient-to-r from-ember to-lime bg-clip-text text-transparent">craving?</span>
          </h1>
          <p className="mt-2 max-w-xl text-sm text-mute">
            Tell Genie taste, budget and time, in English or Hinglish. It respects your <b className="text-cream">{user?.profile.diet}</b> diet
            {user && user.profile.allergens.length > 0 ? ` and ${user.profile.allergens.join(", ")} allergy` : ""} and never orders without your yes.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
            className="glass mt-5 flex items-center gap-2 rounded-3xl p-2 focus-within:border-ember/60"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              placeholder="Try: “spicy veg under ₹300, within 30 min, no peanuts”"
              className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-mute"
              aria-label="Ask Genie"
            />
            <button disabled={!text.trim()} className="btn-ember grid h-11 w-11 place-items-center rounded-2xl" aria-label="Ask Genie">
              <ArrowUp size={18} />
            </button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            {PROMPTS.map((p) => (
              <button key={p} onClick={() => ask(p)} className="rounded-full border border-line bg-white/5 px-3 py-1.5 text-left text-xs text-cream/90 transition hover:border-ember/50 hover:bg-white/10">
                {p.length > 62 ? p.slice(0, 60) + "…" : p}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-xl font-extrabold">Pick a mood</h2>
        <div className="mt-3 flex flex-wrap gap-2.5">
          {MOODS.map((m) => (
            <button
              key={m.id}
              onClick={() => pickMood(m.id)}
              aria-pressed={mood === m.id}
              className={`flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold transition hover:-translate-y-0.5 ${mood === m.id ? "border-lime bg-lime/10 text-lime" : "border-line bg-white/5"}`}
            >
              <span aria-hidden>{m.emoji}</span> {m.label}
            </button>
          ))}
        </div>
        {mood && (
          <div className="mt-4 space-y-2" aria-live="polite">
            {loadingMood ? (
              <div className="flex gap-1.5 py-4"><span className="dot" /><span className="dot" /><span className="dot" /></div>
            ) : moodDishes && moodDishes.length > 0 ? (
              moodDishes.map((d) => (
                <div key={d.id}>
                  <div className="mb-1 pl-1 text-[11px] text-mute">{d.restaurant.name} · {d.restaurant.cuisine}</div>
                  <DishRow dish={d} restaurantName={d.restaurant.name} />
                </div>
              ))
            ) : (
              <p className="text-sm text-mute">No safe dishes match this mood in your city right now.</p>
            )}
          </div>
        )}
      </section>

      {err && <p role="alert" className="mt-6 text-sm text-red-300">{err}</p>}

      {orders.length > 0 && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl font-extrabold">Recent orders</h2>
            <Link href="/orders" className="text-xs text-ember">See all</Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {orders.map((o) => (
              <Link key={o.order_id} href="/orders" className="glass rounded-2xl p-4 transition hover:-translate-y-0.5">
                <div className="font-semibold">{o.restaurant.name}</div>
                <div className="mt-0.5 text-xs text-mute">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ").slice(0, 60)}</div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="rounded-full bg-lime/15 px-2 py-0.5 font-semibold text-lime">{o.status.replaceAll("_", " ")}</span>
                  <span className="flex items-center gap-1 text-mute"><Clock size={11} /> ₹{o.total}</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl font-extrabold">{disc?.trending_basis === "orders_last_7_days" ? "Trending dishes" : "Top-rated picks for you"}</h2>
          <span className="text-[11px] text-mute">
            {disc?.trending_basis === "orders_last_7_days" ? "Most ordered by real users in the last 7 days" : "Ranked by rating, safe for your profile"}
          </span>
        </div>
        <div className="mt-3 grid gap-2.5 md:grid-cols-2">
          {disc ? (
            disc.trending_dishes.map((d) => (
              <div key={d.id}>
                <div className="mb-1 pl-1 text-[11px] text-mute">{d.restaurant.name}</div>
                <DishRow dish={d} restaurantName={d.restaurant.name} />
              </div>
            ))
          ) : (
            <div className="flex gap-1.5 py-4"><span className="dot" /><span className="dot" /><span className="dot" /></div>
          )}
        </div>
      </section>

      <section className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl font-extrabold">Popular in {user?.profile.city}</h2>
          <Link href="/explore" className="text-xs text-ember">Explore all</Link>
        </div>
        <div className="mt-3 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {disc?.popular_restaurants.slice(0, 3).map((r) => <RestaurantCard key={r.id} r={r} compact />)}
        </div>
      </section>
    </div>
  );
}
