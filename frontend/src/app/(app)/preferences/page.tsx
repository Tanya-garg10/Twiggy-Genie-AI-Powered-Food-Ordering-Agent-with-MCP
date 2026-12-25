"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";

const DIETS = [
  ["veg", "Vegetarian", "No egg, no meat"],
  ["egg", "Eggetarian", "Veg plus egg"],
  ["jain", "Jain", "Veg, Jain-friendly dishes only"],
  ["nonveg", "Non-veg", "Everything"],
] as const;
const ALLERGENS = ["peanut", "tree_nut", "gluten", "dairy", "egg", "soy", "shellfish"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export default function PreferencesPage() {
  const { user, setUser, toast } = useSession();
  const p = user!.profile;
  const [diet, setDiet] = useState(p.diet);
  const [allergens, setAllergens] = useState<string[]>(p.allergens);
  const [budget, setBudget] = useState(p.budget ? String(p.budget) : "");
  const [city, setCity] = useState(p.city);
  const [address, setAddress] = useState(p.address.text);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const r = await api.updateMe({
        diet,
        allergens,
        city,
        budget: budget ? Number(budget) : null,
        address_text: address,
      });
      setUser(r.user);
      toast("Preferences saved. Every search and order now uses them.");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not save", "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Preferences</h1>
      <p className="mt-1 text-sm text-mute">These are enforced by the server on every search, cart change and order, not just by the AI.</p>

      <section className="glass mt-6 rounded-3xl p-5">
        <h2 className="mb-3 font-display text-lg font-bold">Diet</h2>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {DIETS.map(([v, label, hint]) => (
            <button
              key={v}
              onClick={() => setDiet(v)}
              className={`rounded-2xl border p-3.5 text-left transition ${diet === v ? "border-lime bg-lime/10" : "border-line bg-white/[0.03] hover:bg-white/[0.07]"}`}
              aria-pressed={diet === v}
            >
              <div className="font-semibold">{label}</div>
              <div className="text-xs text-mute">{hint}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="glass mt-4 rounded-3xl p-5">
        <h2 className="mb-3 font-display text-lg font-bold">Allergies</h2>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = allergens.includes(a);
            return (
              <button
                key={a}
                aria-pressed={on}
                onClick={() => setAllergens(on ? allergens.filter((x) => x !== a) : [...allergens, a])}
                className={`rounded-full border px-3.5 py-1.5 text-sm transition ${on ? "border-ember bg-ember/15 text-ember-soft" : "border-line text-mute hover:text-cream"}`}
              >
                {a.replace("_", " ")}
              </button>
            );
          })}
        </div>
      </section>

      <section className="glass mt-4 grid gap-4 rounded-3xl p-5 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1.5 block text-mute">City</span>
          <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>
            {CITIES.map((c) => <option key={c} className="bg-char">{c}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block text-mute">Budget per order (₹, optional)</span>
          <input className="input" type="number" min={1} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No limit" />
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1.5 block text-mute">Delivery address</span>
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} />
          <span className="mt-1 block text-[11px] text-mute">
            Only you can change this, here. Chat and restaurant text can never change the delivery address.
          </span>
        </label>
      </section>

      <button onClick={save} disabled={busy} className="btn-ember mt-5 w-full rounded-2xl py-3">
        {busy ? "Saving…" : "Save preferences"}
      </button>
    </div>
  );
}
