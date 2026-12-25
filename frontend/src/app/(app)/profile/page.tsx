"use client";
import { Copy, Eye, EyeOff, Flame, Heart, LogOut, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { API, api, ApiError, getToken } from "@/lib/api";
import { CUISINES } from "@/lib/images";
import { useSession } from "@/lib/session";
import type { Memory, Order } from "@/lib/types";

const DIETS = [
  ["veg", "Vegetarian", "No egg, no meat"],
  ["egg", "Eggetarian", "Veg plus egg"],
  ["jain", "Jain", "Veg, Jain-friendly only"],
  ["nonveg", "Non-veg", "Everything"],
] as const;
const ALLERGENS = ["peanut", "tree_nut", "gluten", "dairy", "egg", "soy", "shellfish"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="glass mt-4 rounded-3xl p-5">
    <h2 className="font-display text-lg font-bold">{title}</h2>
    {hint && <p className="mb-3 text-xs text-mute">{hint}</p>}
    {children}
  </section>
);

export default function ProfilePage() {
  const { user, setUser, logout, toast, setFav } = useSession();
  const p = user!.profile;
  const [name, setName] = useState(user!.name);
  const [diet, setDiet] = useState(p.diet);
  const [allergens, setAllergens] = useState<string[]>(p.allergens);
  const [city, setCity] = useState(p.city);
  const [address, setAddress] = useState(p.address.text);
  const [budget, setBudget] = useState(p.budget ? String(p.budget) : "");
  const [daily, setDaily] = useState(p.daily_budget ? String(p.daily_budget) : "");
  const [weekly, setWeekly] = useState(p.weekly_budget ? String(p.weekly_budget) : "");
  const [spice, setSpice] = useState<number | null>(p.spice);
  const [cuisines, setCuisines] = useState<string[]>(p.cuisines);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [memory, setMemory] = useState<Memory | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [show, setShow] = useState(false);
  const token = getToken() ?? "";

  const loadMem = useCallback(() => api.memory().then(setMemory).catch(() => {}), []);
  useEffect(() => {
    loadMem();
    api.orders().then((r) => setOrders(r.orders)).catch(() => setOrders([]));
  }, [loadMem]);

  function validate() {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = "Name is required";
    for (const [k, v] of [["budget", budget], ["daily", daily], ["weekly", weekly]] as const) {
      if (v && (!Number.isFinite(Number(v)) || Number(v) <= 0)) e[k] = "Enter a positive amount or leave empty";
    }
    if (daily && weekly && Number(daily) > Number(weekly)) e.daily = "Daily limit cannot exceed the weekly limit";
    if (!address.trim()) e.address = "Address is required";
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function save() {
    if (!validate()) return;
    setBusy(true);
    try {
      const num = (v: string) => (v ? Number(v) : null);
      const r = await api.updateMe({ name, diet, allergens, city, address_text: address, budget: num(budget), daily_budget: num(daily), weekly_budget: num(weekly), spice, cuisines });
      setUser(r.user);
      toast("Saved. Every search and order now uses these settings.");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not save", "err");
    } finally {
      setBusy(false);
    }
  }

  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast("Copied"));
  const toggle = (list: string[], v: string, set: (l: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const err = (k: string) => errs[k] && <span role="alert" className="mt-1 block text-[11px] text-red-300">{errs[k]}</span>;

  return (
    <div className="mx-auto max-w-2xl px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Profile &amp; preferences</h1>
      <p className="mt-1 text-sm text-mute">{user!.email}{user!.is_demo ? " · demo account (deleted automatically)" : ""}. Diet, allergens and budget are enforced by the server on every action.</p>

      <Section title="You">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Name" />
        {err("name")}
      </Section>

      <Section title="Diet">
        <div className="grid gap-2.5 sm:grid-cols-2">
          {DIETS.map(([v, label, hint]) => (
            <button key={v} onClick={() => setDiet(v)} aria-pressed={diet === v} className={`rounded-2xl border p-3.5 text-left transition ${diet === v ? "border-lime bg-lime/10" : "border-line bg-white/[0.03] hover:bg-white/[0.07]"}`}>
              <div className="font-semibold">{label}</div><div className="text-xs text-mute">{hint}</div>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Allergies" hint="Dishes with these are hidden and can never be added.">
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <button key={a} aria-pressed={allergens.includes(a)} onClick={() => toggle(allergens, a, setAllergens)} className={`rounded-full border px-3.5 py-1.5 text-sm transition ${allergens.includes(a) ? "border-ember bg-ember/15 text-ember-soft" : "border-line text-mute hover:text-cream"}`}>
              {a.replace("_", " ")}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Taste" hint="Genie uses these to rank dishes and explains each pick.">
        <div className="mb-1 text-xs text-mute">Spice preference</div>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Spice preference">
          {[0, 1, 2, 3, 4, 5].map((lvl) => (
            <button key={lvl} role="radio" aria-checked={spice === lvl} onClick={() => setSpice(spice === lvl ? null : lvl)} className={`flex h-10 w-10 items-center justify-center rounded-xl border text-sm font-bold transition ${spice === lvl ? "border-ember bg-ember/20 text-ember" : "border-line text-mute"}`} title={lvl === 0 ? "Not spicy" : `Spice ${lvl}/5`}>
              {lvl === 0 ? "0" : <span className="flex items-center"><Flame size={12} />{lvl}</span>}
            </button>
          ))}
          <span className="ml-1 text-xs text-mute">{spice === null ? "not set" : `${spice}/5`}</span>
        </div>
        <div className="mb-1 mt-4 text-xs text-mute">Favourite cuisines</div>
        <div className="flex flex-wrap gap-2">
          {CUISINES.map((c) => (
            <button key={c} aria-pressed={cuisines.includes(c)} onClick={() => toggle(cuisines, c, setCuisines)} className={`rounded-full border px-3 py-1 text-xs transition ${cuisines.includes(c) ? "border-lime bg-lime/10 text-lime" : "border-line text-mute"}`}>{c}</button>
          ))}
        </div>
      </Section>

      <Section title="Delivery &amp; budgets">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm"><span className="mb-1 block text-mute">City</span>
            <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>{CITIES.map((c) => <option key={c} className="bg-char">{c}</option>)}</select></label>
          <label className="block text-sm"><span className="mb-1 block text-mute">Default budget per order (₹)</span>
            <input className="input" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No limit" />{err("budget")}</label>
          <label className="block text-sm sm:col-span-2"><span className="mb-1 block text-mute">Delivery address</span>
            <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} />{err("address")}
            <span className="mt-1 block text-[11px] text-mute">Only you can change this, here. Chat and restaurant text can never change it.</span></label>
          <label className="block text-sm"><span className="mb-1 block text-mute">Daily spending alert (₹)</span>
            <input className="input" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value)} placeholder="Optional" />{err("daily")}</label>
          <label className="block text-sm"><span className="mb-1 block text-mute">Weekly spending alert (₹)</span>
            <input className="input" inputMode="numeric" value={weekly} onChange={(e) => setWeekly(e.target.value)} placeholder="Optional" />{err("weekly")}</label>
        </div>
      </Section>

      <button onClick={save} disabled={busy} className="btn-ember mt-5 w-full rounded-2xl py-3">{busy ? "Saving…" : "Save changes"}</button>

      <Section title="Genie memory" hint="Learned only from your own orders and the settings above. Delete anything you like.">
        {!memory ? <p className="text-sm text-mute">Loading…</p> : (
          <>
            {memory.frequent_dishes.length === 0 && memory.favourites.length === 0 ? (
              <p className="text-sm text-mute">Nothing remembered yet. Place an order or save a favourite and Genie will use it for “order my usual”.</p>
            ) : null}
            {memory.frequent_dishes.length > 0 && (
              <>
                <div className="mb-1 text-xs font-semibold text-mute">Frequently ordered</div>
                <ul className="space-y-1.5">
                  {memory.frequent_dishes.map((d) => (
                    <li key={d.dish_id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{d.name} <span className="text-xs text-mute">· {d.restaurant_name} · {d.times_ordered}×</span></span>
                      <button aria-label={`Forget ${d.name}`} onClick={() => api.forgetDish(d.dish_id).then((m) => { setMemory(m); setFav(d.dish_id, false); toast("Forgotten"); })} className="text-mute hover:text-red-300"><Trash2 size={14} /></button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {memory.favourites.length > 0 && (
              <>
                <div className="mb-1 mt-3 flex items-center gap-1 text-xs font-semibold text-mute"><Heart size={12} /> Saved favourites</div>
                <ul className="space-y-1.5">
                  {memory.favourites.map((d) => (
                    <li key={d.dish_id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{d.name} <span className="text-xs text-mute">· {d.restaurant_name} · ₹{d.price}</span></span>
                      <button aria-label={`Remove ${d.name}`} onClick={() => api.favourite(d.dish_id, false).then(() => { setFav(d.dish_id, false); loadMem(); })} className="text-mute hover:text-red-300"><Trash2 size={14} /></button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {memory.avg_spice !== null && <p className="mt-3 text-xs text-mute">Average spice of your orders: {memory.avg_spice}/5. Top cuisines: {memory.top_cuisines.map((c) => c.cuisine).join(", ") || "none yet"}.</p>}
            <button onClick={() => confirm("Delete all Genie memory (favourites, order-based memory, spice and cuisine preferences)? Your orders stay.") && api.resetMemory().then((m) => { setMemory(m); setSpice(null); setCuisines([]); setUser({ ...user!, profile: { ...user!.profile, spice: null, cuisines: [] } }); toast("Memory deleted"); })} className="mt-4 flex items-center gap-2 rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/25"><Trash2 size={13} /> Delete all memory</button>
          </>
        )}
      </Section>

      <Section title="Order history">
        {orders === null ? <p className="text-sm text-mute">Loading…</p> : orders.length === 0 ? <p className="text-sm text-mute">No orders yet.</p> : (
          <ul className="space-y-1.5">
            {orders.slice(0, 8).map((o) => (
              <li key={o.order_id} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm">
                <span className="min-w-0 truncate">{o.restaurant.name} <span className="text-xs text-mute">· {new Date(o.placed_at).toLocaleDateString("en-IN")}</span></span>
                <span className="shrink-0 text-xs"><span className="text-mute">{o.status.replaceAll("_", " ").toLowerCase()}</span> · ₹{o.total}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/orders" className="mt-2 inline-block text-xs text-ember">Live tracking</Link>
      </Section>

      <Section title="Use Genie tools in other AI apps (MCP)" hint="Add this endpoint to MCP Inspector, Claude Desktop or Cursor with your token as a bearer token. The token gives full access to your cart and orders.">
        <div className="flex items-center gap-2 rounded-xl bg-black/30 p-2.5 text-xs"><code className="flex-1 truncate">{API}/mcp</code><button onClick={() => copy(`${API}/mcp`)} aria-label="Copy MCP URL"><Copy size={14} /></button></div>
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-black/30 p-2.5 text-xs">
          <code className="flex-1 truncate">{show ? token : "•".repeat(28)}</code>
          <button onClick={() => setShow(!show)} aria-label="Toggle token">{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          <button onClick={() => copy(token)} aria-label="Copy token"><Copy size={14} /></button>
        </div>
        <Link href="/observability" className="mt-2 inline-block text-xs text-ember">See every tool call made with this token</Link>
      </Section>

      <button onClick={logout} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 font-semibold transition hover:bg-white/15"><LogOut size={16} /> Sign out</button>
    </div>
  );
}
