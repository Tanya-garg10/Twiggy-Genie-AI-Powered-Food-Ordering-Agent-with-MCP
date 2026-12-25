"use client";
import { Minus, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/Sidebar";
import { VegMark } from "@/components/Cards";
import { api, ApiError, getToken, groupApi } from "@/lib/api";
import type { Dish, GroupView } from "@/lib/types";

const ALLERGENS = ["peanut", "tree_nut", "gluten", "dairy", "egg", "soy", "shellfish"];

export default function GroupPage() {
  const { code } = useParams<{ code: string }>();
  const [view, setView] = useState<GroupView | null>(null);
  const [err, setErr] = useState("");
  const [me, setMe] = useState<string>(""); // "pid.secret"
  const [menu, setMenu] = useState<Dish[]>([]);
  const [hidden, setHidden] = useState(0);
  const [name, setName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [co, setCo] = useState<{ added: any[]; rejected: { dish_id: string; code: string; reason: string }[]; next: string } | null>(null);
  const key = `tg_group_${code}`;

  const refresh = useCallback(async () => {
    try {
      setView(await groupApi.view(code));
      setErr("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not load this group");
    }
  }, [code]);

  useEffect(() => {
    setMe(localStorage.getItem(key) || "");
    refresh();
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [key, refresh]);

  useEffect(() => {
    if (!me || !view?.restaurant) return;
    groupApi.menu(code, me).then((m) => { setMenu(m.dishes); setHidden(m.hidden_for_your_profile); }).catch(() => {});
  }, [me, view?.restaurant?.id, code]); // eslint-disable-line react-hooks/exhaustive-deps

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setMsg({ tone: "err", text: "Please enter your name" });
    try {
      const r = await groupApi.join(code, { name: name.trim(), diet, allergens });
      const v = `${r.participant_id}.${r.participant_secret}`;
      localStorage.setItem(key, v);
      setMe(v);
      setMsg(null);
      refresh();
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof ApiError ? e.message : "Could not join" });
    }
  }

  async function setQty(dish: Dish, qty: number) {
    try {
      setView(await groupApi.setItem(code, me, dish.id, qty));
      setMsg(null);
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof ApiError ? e.message : "Could not update" });
    }
  }

  async function checkout() {
    try {
      setCo(await api.groupCheckout(code));
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof ApiError ? (e.status === 401 ? "Sign in as the host to check out." : e.message) : "Checkout failed" });
    }
  }

  const mine = view?.participants.find((p) => me.startsWith(p.participant_id + "."));
  const qtyOf = (id: string) => mine?.items.find((i) => i.dish_id === id)?.quantity ?? 0;

  return (
    <div className="mx-auto max-w-3xl px-5 py-6">
      <Logo />
      <h1 className="mt-6 flex items-center gap-2 font-display text-3xl font-extrabold"><Users className="text-lime" /> Group order</h1>
      {err && <p role="alert" className="mt-4 rounded-2xl bg-red-500/10 p-4 text-red-200">{err}</p>}
      {!view && !err && <div className="mt-8 flex gap-1.5"><span className="dot" /><span className="dot" /><span className="dot" /></div>}
      {view && (
        <>
          <p className="mt-1 text-sm text-mute">
            Hosted by <b className="text-cream">{view.owner_name}</b> · {view.city}
            {view.restaurant ? <> · from <b className="text-cream">{view.restaurant.name}</b></> : " · restaurant not chosen yet"}
            {view.status === "checked_out" && <span className="ml-2 rounded bg-lime/15 px-1.5 py-0.5 text-lime">checked out</span>}
          </p>

          {msg && <p role="alert" className={`mt-3 rounded-xl p-3 text-sm ${msg.tone === "err" ? "bg-red-500/10 text-red-200" : "bg-lime/10 text-lime"}`}>{msg.text}</p>}

          {!me && view.status === "open" && (
            <form onSubmit={join} className="glass mt-5 space-y-3 rounded-3xl p-5">
              <h2 className="font-display text-lg font-bold">Join to add your items</h2>
              <input className="input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Your name" />
              <select className="input" value={diet} onChange={(e) => setDiet(e.target.value)} aria-label="Your diet">
                <option value="veg" className="bg-char">Vegetarian</option>
                <option value="egg" className="bg-char">Eggetarian</option>
                <option value="jain" className="bg-char">Jain</option>
                <option value="nonveg" className="bg-char">Non-veg</option>
              </select>
              <div className="flex flex-wrap gap-2" aria-label="Your allergies">
                {ALLERGENS.map((a) => (
                  <button type="button" key={a} aria-pressed={allergens.includes(a)} onClick={() => setAllergens(allergens.includes(a) ? allergens.filter((x) => x !== a) : [...allergens, a])} className={`rounded-full border px-3 py-1 text-xs ${allergens.includes(a) ? "border-ember bg-ember/15 text-ember-soft" : "border-line text-mute"}`}>{a.replace("_", " ")}</button>
                ))}
              </div>
              <p className="text-[11px] text-mute">Your diet and allergies are used only to check your own picks. They are not shown to others.</p>
              <button className="btn-ember w-full rounded-2xl py-3">Join group</button>
            </form>
          )}

          {me && view.restaurant && view.status === "open" && (
            <section className="mt-5">
              <h2 className="font-display text-lg font-bold">Menu for you{mine ? `, ${mine.name}` : ""}</h2>
              {hidden > 0 && <p className="text-xs text-ember-soft">{hidden} dishes hidden because they don’t fit your diet or allergies.</p>}
              <ul className="mt-3 space-y-2">
                {menu.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3">
                    <VegMark type={d.veg_type} />
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{d.name}</div><div className="text-[11px] text-mute">spice {d.spice_level}/5 · ★ {d.rating}</div></div>
                    <div className="tabular-nums font-semibold">₹{d.price}</div>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => setQty(d, Math.max(qtyOf(d.id) - 1, 0))} disabled={!qtyOf(d.id)} aria-label={`Remove one ${d.name}`} className="grid h-7 w-7 place-items-center rounded-lg bg-white/10 disabled:opacity-30"><Minus size={13} /></button>
                      <span className="w-5 text-center text-sm font-bold tabular-nums">{qtyOf(d.id)}</span>
                      <button onClick={() => setQty(d, qtyOf(d.id) + 1)} aria-label={`Add one ${d.name}`} className="btn-lime grid h-7 w-7 place-items-center rounded-lg"><Plus size={13} /></button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {me && !view.restaurant && <p className="mt-5 text-sm text-mute">Waiting for the host to pick a restaurant (the host starts a group from their cart).</p>}

          <section className="glass mt-6 rounded-3xl p-5">
            <h2 className="font-display text-lg font-bold">Who ordered what</h2>
            {view.participants.length === 0 ? <p className="mt-2 text-sm text-mute">Nobody has joined yet. Share this page’s link.</p> : (
              <ul className="mt-3 space-y-3">
                {view.participants.map((p) => (
                  <li key={p.participant_id} className="text-sm">
                    <div className="flex justify-between font-semibold"><span>{p.name} <span className="text-xs font-normal text-mute">({p.diet})</span></span><span className="tabular-nums">₹{p.subtotal}</span></div>
                    {p.items.length ? <div className="text-xs text-mute">{p.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</div> : <div className="text-xs text-mute">nothing yet</div>}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3"><span className="font-display font-bold">Combined total</span><span className="font-display text-2xl font-extrabold text-lime tabular-nums">₹{view.total}</span></div>
          </section>

          {getToken() && view.status === "open" && (
            <div className="mt-5">
              <button onClick={checkout} disabled={!view.item_count} className="btn-ember w-full rounded-2xl py-3.5">Host: validate &amp; move to my cart</button>
              <p className="mt-1 text-center text-[11px] text-mute">Items are re-checked against the host’s diet, allergies and budget. Nothing is ordered until the host previews and confirms.</p>
            </div>
          )}
          {co && (
            <div className="glass rise mt-4 rounded-2xl p-4 text-sm">
              <div className="font-semibold">{co.next}</div>
              {co.rejected.map((r) => <div key={r.dish_id} className="mt-1 text-xs text-red-200">Not added ({r.code}): {r.reason}</div>)}
              {co.added.length > 0 && <Link href="/cart" className="btn-lime mt-3 inline-block rounded-xl px-4 py-2 text-xs">Go to cart</Link>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
